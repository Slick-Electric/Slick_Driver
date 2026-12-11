import {
  computeChecksum,
  JBD_CMD_READ,
  JBD_CMD_WRITE,
  JBD_PKT_END,
  JBD_PKT_START,
  JBD_REG_BASIC_INFO,
  JBD_REG_CELL_INFO,
  JBD_REG_ERROR_COUNTS,
  JBD_REG_HW_VERSION,
  JBD_REG_MOS_CONTROL,
} from '../protocol/jbdProtocol';

/**
 * Generates authentic JBD binary response frames and splits them into 20-byte
 * BLE notification chunks so simulator mode exercises the exact same frame
 * assembly, CRC verification, and byte-parsing pipeline as live hardware.
 */
export class JbdBmsSimulator {
  private tick = 0;
  private chargeMosEnabled = true;
  private dischargeMosEnabled = true;
  private simulatedFaultMask = 0;
  private readonly cellCount = 16; // Realistic 48V / 51.2V 16S LiFePO4 pack
  private baseCellMv = [
    3318, 3321, 3319, 3324, 3320, 3317, 3322, 3325,
    3319, 3320, 3323, 3321, 3318, 3326, 3322, 3319,
  ];
  private socPercent = 82;

  toggleSimulatedFault(bitMask: number): void {
    this.simulatedFaultMask =
      this.simulatedFaultMask === bitMask ? 0 : bitMask;
  }

  getSimulatedFaultMask(): number {
    return this.simulatedFaultMask;
  }

  setMosfets(chargeEnabled: boolean, dischargeEnabled: boolean): void {
    this.chargeMosEnabled = chargeEnabled;
    this.dischargeMosEnabled = dischargeEnabled;
  }

  /**
   * Accepts an outgoing command frame (e.g. DD A5 03 00 FF FD 77)
   * and returns an array of <=20-byte BLE notification chunks.
   */
  handleCommand(commandFrame: Uint8Array): Uint8Array[] {
    if (commandFrame.length < 7 || commandFrame[0] !== JBD_PKT_START) {
      return [];
    }

    const mode = commandFrame[1];
    const register = commandFrame[2];

    if (mode === JBD_CMD_WRITE && register === JBD_REG_MOS_CONTROL) {
      const controlByte = commandFrame[5] ?? 0x00;
      // Inverted bits: 1 = off, 0 = on
      this.chargeMosEnabled = (controlByte & 0x01) === 0;
      this.dischargeMosEnabled = (controlByte & 0x02) === 0;
      return this.chunkFrame(this.wrapResponse(JBD_REG_MOS_CONTROL, new Uint8Array(0)));
    }

    if (mode !== JBD_CMD_READ) {
      return [];
    }

    switch (register) {
      case JBD_REG_BASIC_INFO:
        this.tick += 1;
        return this.chunkFrame(this.buildBasicInfoResponse());
      case JBD_REG_CELL_INFO:
        return this.chunkFrame(this.buildCellInfoResponse());
      case JBD_REG_HW_VERSION:
        return this.chunkFrame(this.buildHwVersionResponse());
      case JBD_REG_ERROR_COUNTS:
        return this.chunkFrame(this.buildErrorCountsResponse());
      default:
        return [];
    }
  }

  private buildBasicInfoResponse(): Uint8Array {
    // Payload: 23 fixed bytes + 3 NTC sensors (6 bytes) = 29 bytes
    const payload = new Uint8Array(29);
    const cellVoltages = this.getLiveCellsMv();
    const totalMv = cellVoltages.reduce((acc, v) => acc + v, 0);
    const totalVoltage10mV = Math.round(totalMv / 10);

    // Oscillating discharge/charge current around -14.5A to +12.0A
    let current10mA = Math.round(Math.sin(this.tick * 0.35) * 1450);
    if (!this.dischargeMosEnabled && current10mA < 0) current10mA = 0;
    if (!this.chargeMosEnabled && current10mA > 0) current10mA = 0;
    if (this.simulatedFaultMask !== 0) current10mA = 0;

    const nominalCap10mAh = 10000; // 100.00 Ah
    const residualCap10mAh = Math.round((nominalCap10mAh * this.socPercent) / 100);
    const cycles = 142;

    // Production date 2025-08-14 -> ((25 << 9) | (8 << 5) | 14)
    const prodDate = (25 << 9) | (8 << 5) | 14;
    // Simulate cell 14 balancing when charging
    const balanceLow = current10mA > 0 ? 1 << 13 : 0;
    const balanceHigh = 0;
    const protectionMask = this.simulatedFaultMask;

    let opStatus = 0x00;
    if (this.chargeMosEnabled) opStatus |= 0x01;
    if (this.dischargeMosEnabled) opStatus |= 0x02;

    const writeU16 = (offset: number, val: number) => {
      payload[offset] = (val >> 8) & 0xff;
      payload[offset + 1] = val & 0xff;
    };

    writeU16(0, totalVoltage10mV);
    writeU16(2, current10mA & 0xffff);
    writeU16(4, residualCap10mAh);
    writeU16(6, nominalCap10mAh);
    writeU16(8, cycles);
    writeU16(10, prodDate);
    writeU16(12, balanceLow);
    writeU16(14, balanceHigh);
    writeU16(16, protectionMask);
    payload[18] = 0x24; // Software v2.4
    payload[19] = this.socPercent;
    payload[20] = opStatus;
    payload[21] = this.cellCount;
    payload[22] = 3; // 3 NTC probes

    const temp1 = 2731 + Math.round((27.4 + Math.sin(this.tick * 0.2) * 0.8) * 10);
    const temp2 = 2731 + Math.round((29.1 + Math.cos(this.tick * 0.2) * 0.6) * 10);
    const temp3 = 2731 + Math.round((31.2 + Math.sin(this.tick * 0.15) * 1.1) * 10);
    writeU16(23, temp1);
    writeU16(25, temp2);
    writeU16(27, temp3);

    return this.wrapResponse(JBD_REG_BASIC_INFO, payload);
  }

  private getLiveCellsMv(): number[] {
    return this.baseCellMv.map((mv, idx) => {
      const ripple = Math.round(Math.sin(this.tick * 0.4 + idx * 0.7) * 4);
      return mv + ripple;
    });
  }

  private buildCellInfoResponse(): Uint8Array {
    const cells = this.getLiveCellsMv();
    const payload = new Uint8Array(cells.length * 2);
    cells.forEach((mv, idx) => {
      payload[idx * 2] = (mv >> 8) & 0xff;
      payload[idx * 2 + 1] = mv & 0xff;
    });
    return this.wrapResponse(JBD_REG_CELL_INFO, payload);
  }

  private buildHwVersionResponse(): Uint8Array {
    const model = 'JBD-SP16S020-L16S-100A-B';
    const payload = new Uint8Array(model.length);
    for (let i = 0; i < model.length; i++) {
      payload[i] = model.charCodeAt(i);
    }
    return this.wrapResponse(JBD_REG_HW_VERSION, payload);
  }

  private buildErrorCountsResponse(): Uint8Array {
    const payload = new Uint8Array(22);
    // Sample historical counts: 1 cell OVP, 2 discharge UVP, 1 discharge OCP
    payload[7] = 1; // cell overvoltage
    payload[9] = 2; // cell undervoltage
    payload[5] = 1; // discharge overcurrent
    return this.wrapResponse(JBD_REG_ERROR_COUNTS, payload);
  }

  private wrapResponse(register: number, payload: Uint8Array): Uint8Array {
    const frame = new Uint8Array(payload.length + 7);
    frame[0] = JBD_PKT_START;
    frame[1] = register;
    frame[2] = 0x00; // OK status
    frame[3] = payload.length;
    frame.set(payload, 4);
    const crc = computeChecksum(frame.subarray(2, 4 + payload.length));
    frame[4 + payload.length] = (crc >> 8) & 0xff;
    frame[5 + payload.length] = crc & 0xff;
    frame[6 + payload.length] = JBD_PKT_END;
    return frame;
  }

  private chunkFrame(frame: Uint8Array): Uint8Array[] {
    const chunks: Uint8Array[] = [];
    for (let i = 0; i < frame.length; i += 20) {
      chunks.push(frame.slice(i, i + 20));
    }
    return chunks;
  }
}
