import { describe, expect, it } from 'vitest';
import { JbdBmsSimulator } from '../src/ble/jbdSimulator';
import {
  base64ToUint8Array,
  buildAppKeyFrame,
  buildMosfetControlFrame,
  buildUserPasswordFrame,
  calculateEstimatedRangeKm,
  calculateModeRangeKm,
  CMD_READ_BASIC_INFO,
  CMD_READ_CELL_INFO,
  CMD_READ_HW_VERSION,
  extractMacFromQr,
  formatHex,
  JbdFrameAssembler,
  parseBasicInfo,
  parseCellInfo,
  parseHardwareVersion,
  parseHex,
  parseMacBytes,
  uint8ArrayToBase64,
} from '../src/protocol/jbdProtocol';

describe('JBD Protocol Frame Builders', () => {
  it('builds exact standard read frames with valid 16-bit checksums', () => {
    expect(formatHex(CMD_READ_BASIC_INFO)).toBe('DD A5 03 00 FF FD 77');
    expect(formatHex(CMD_READ_CELL_INFO)).toBe('DD A5 04 00 FF FC 77');
    expect(formatHex(CMD_READ_HW_VERSION)).toBe('DD A5 05 00 FF FB 77');
  });

  it('builds MOS control frames with inverted disable bits', () => {
    // Both ON -> control byte 0x00
    expect(formatHex(buildMosfetControlFrame(true, true))).toBe(
      'DD 5A E1 02 00 00 FF 1D 77'
    );
    // Charge OFF, Discharge ON -> control byte 0x01
    expect(formatHex(buildMosfetControlFrame(false, true))).toBe(
      'DD 5A E1 02 00 01 FF 1C 77'
    );
    // Charge ON, Discharge OFF -> control byte 0x02
    expect(formatHex(buildMosfetControlFrame(true, false))).toBe(
      'DD 5A E1 02 00 02 FF 1B 77'
    );
    // Both OFF -> control byte 0x03
    expect(formatHex(buildMosfetControlFrame(false, false))).toBe(
      'DD 5A E1 02 00 03 FF 1A 77'
    );
  });

  it('round-trips Base64 encoding without Node Buffer dependency', () => {
    const raw = parseHex('DD A5 03 00 FF FD 77 0B 8D');
    const b64 = uint8ArrayToBase64(raw);
    expect(formatHex(base64ToUint8Array(b64))).toBe(formatHex(raw));
  });
});

describe('JBD Frame Assembler & Parsers', () => {
  it('reassembles a 20-byte chunked JBD 0x03 Basic Info response', () => {
    // Real JBD example frame (36 bytes total)
    const realFrame = parseHex(
      'DD 03 00 1D 06 17 00 00 01 F3 01 F4 00 00 2C 7C ' +
        '00 00 00 00 00 00 80 64 03 04 03 0B 8D 0B 8C 0B 88 FA 85 77'
    );

    const assembler = new JbdFrameAssembler();
    const chunk1 = realFrame.slice(0, 20);
    const chunk2 = realFrame.slice(20);

    const res1 = assembler.push(chunk1);
    expect(res1.frames).toHaveLength(0);
    expect(res1.errors).toHaveLength(0);

    const res2 = assembler.push(chunk2);
    expect(res2.errors).toHaveLength(0);
    expect(res2.frames).toHaveLength(1);

    const frame = res2.frames[0];
    expect(frame.kind).toBe('telemetry');
    if (frame.kind !== 'telemetry') return;

    const info = parseBasicInfo(frame.payload);
    expect(info.totalVoltageV).toBe(15.59);
    expect(info.currentA).toBe(0);
    expect(info.is100mAUnit).toBe(false);
    expect(info.softwareVersion).toBe('8.0');
    expect(info.residualCapacityAh).toBe(4.99);
    expect(info.nominalCapacityAh).toBe(5);
    expect(info.socPercent).toBe(100);
    expect(info.chargeMosEnabled).toBe(true);
    expect(info.dischargeMosEnabled).toBe(true);
    expect(info.cellCount).toBe(4);
    expect(info.temperaturesC).toEqual([22.6, 22.5, 22.1]);
    expect(info.productionDate).toBe('2022-03-28');
  });

  it('decodes negative discharge current and 100mA scaling bit (0x80)', () => {
    const payload = new Uint8Array(25);
    payload[0] = 0x14;
    payload[1] = 0x82; // 5250 -> 52.50V
    // -150 * 0.1A = -15.0A -> 0xFF6A
    payload[2] = 0xff;
    payload[3] = 0x6a;
    payload[4] = 0x03;
    payload[5] = 0x20; // 800 * 0.1Ah = 80.0Ah
    payload[6] = 0x03;
    payload[7] = 0xe8; // 1000 * 0.1Ah = 100.0Ah
    payload[18] = 0x24;
    payload[19] = 80;
    payload[20] = 0x83; // 0x80 (100mA unit) + 0x03 (both MOS on)
    payload[21] = 16;
    payload[22] = 1;
    payload[23] = 0x0b;
    payload[24] = 0xb8; // 3000 -> (3000 - 2731)*0.1 = 26.9C

    const info = parseBasicInfo(payload);
    expect(info.is100mAUnit).toBe(true);
    expect(info.totalVoltageV).toBe(52.5);
    expect(info.currentA).toBe(-15);
    expect(info.powerW).toBe(-787.5);
    expect(info.residualCapacityAh).toBe(80);
    expect(info.nominalCapacityAh).toBe(100);
    expect(info.temperaturesC).toEqual([26.9]);
  });

  it('parses BLE auth frames (0xFF 0xAA) and builds encrypted password frame', () => {
    const appKey = buildAppKeyFrame();
    expect(appKey[0]).toBe(0xff);
    expect(appKey[1]).toBe(0xaa);
    expect(appKey[2]).toBe(0x15);

    const mac = parseMacBytes('A5:C2:3A:54:48:02');
    expect(mac).not.toBeNull();
    const pwdFrame = buildUserPasswordFrame(mac!, '123456', 0x2a);
    expect(pwdFrame.length).toBe(11);
    expect(pwdFrame[0]).toBe(0xff);
    expect(pwdFrame[1]).toBe(0xaa);
    expect(pwdFrame[2]).toBe(0x18);

    const assembler = new JbdFrameAssembler();
    // Auth reply: FF AA 15 01 02 18 (cmd 0x15, len 1, data 0x02, checksum 0x18)
    const reply = parseHex('FF AA 15 01 02 18');
    const out = assembler.push(reply);
    expect(out.errors).toHaveLength(0);
    expect(out.frames).toHaveLength(1);
    expect(out.frames[0].kind).toBe('auth');
  });

  it('extracts MAC addresses from QR sticker payloads', () => {
    expect(extractMacFromQr('A5:C2:3A:54:48:02')).toBe('A5:C2:3A:54:48:02');
    expect(
      extractMacFromQr('https://jbd.example/bind?mac=a5-c2-3a-54-48-02')
    ).toBe('A5:C2:3A:54:48:02');
    expect(extractMacFromQr('{"bleMac":"a5c23a544802"}')).toBe(
      'A5:C2:3A:54:48:02'
    );
    expect(extractMacFromQr('invalid-qr')).toBeNull();
  });
});

describe('JBD Simulator End-to-End Round-Trip', () => {
  it('produces valid chunked 0x03, 0x04, 0x05, and 0xE1 frames', () => {
    const sim = new JbdBmsSimulator();
    const assembler = new JbdFrameAssembler();

    // 1. Read Basic Info
    for (const chunk of sim.handleCommand(CMD_READ_BASIC_INFO)) {
      const { frames, errors } = assembler.push(chunk);
      expect(errors).toHaveLength(0);
      if (frames.length > 0 && frames[0].kind === 'telemetry') {
        const info = parseBasicInfo(frames[0].payload);
        expect(info.cellCount).toBe(16);
        expect(info.socPercent).toBe(82);
        expect(info.chargeMosEnabled).toBe(true);
        expect(info.dischargeMosEnabled).toBe(true);
      }
    }

    // 2. Read Cell Info
    for (const chunk of sim.handleCommand(CMD_READ_CELL_INFO)) {
      const { frames, errors } = assembler.push(chunk);
      expect(errors).toHaveLength(0);
      if (frames.length > 0 && frames[0].kind === 'telemetry') {
        const cells = parseCellInfo(frames[0].payload);
        expect(cells.cellsV).toHaveLength(16);
        expect(cells.deltaMv).toBeGreaterThanOrEqual(0);
      }
    }

    // 3. Read Hardware Version
    for (const chunk of sim.handleCommand(CMD_READ_HW_VERSION)) {
      const { frames, errors } = assembler.push(chunk);
      expect(errors).toHaveLength(0);
      if (frames.length > 0 && frames[0].kind === 'telemetry') {
        expect(parseHardwareVersion(frames[0].payload)).toContain('JBD-');
      }
    }

    // 4. Disable Discharge MOSFET via 0xE1 and verify Basic Info reflects it
    const disableDsg = buildMosfetControlFrame(true, false);
    for (const chunk of sim.handleCommand(disableDsg)) {
      const { frames, errors } = assembler.push(chunk);
      expect(errors).toHaveLength(0);
      if (frames.length > 0) {
        expect(frames[0].kind).toBe('telemetry');
      }
    }

    for (const chunk of sim.handleCommand(CMD_READ_BASIC_INFO)) {
      const { frames } = assembler.push(chunk);
      if (frames.length > 0 && frames[0].kind === 'telemetry') {
        const updated = parseBasicInfo(frames[0].payload);
        expect(updated.chargeMosEnabled).toBe(true);
        expect(updated.dischargeMosEnabled).toBe(false);
      }
    }
  });
});

describe('Vehicle Range Estimation', () => {
  it('calculates remaining km linearly from SOC% and ride speed modes (25 / 37 / 42 km/h)', () => {
    expect(calculateEstimatedRangeKm(100)).toBe(95);
    expect(calculateEstimatedRangeKm(50)).toBe(47.5);
    expect(calculateEstimatedRangeKm(0)).toBe(0);
    expect(calculateModeRangeKm(100, 'economy')).toBe(110);
    expect(calculateModeRangeKm(50, 'economy')).toBe(55);
    expect(calculateModeRangeKm(100, 'ride')).toBe(95);
    expect(calculateModeRangeKm(50, 'ride')).toBe(47.5);
    expect(calculateModeRangeKm(100, 'sports')).toBe(80);
    expect(calculateModeRangeKm(50, 'sports')).toBe(40);
  });
});
