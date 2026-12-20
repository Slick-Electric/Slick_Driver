import {
  BmsBasicInfo,
  BmsCellInfo,
  BmsErrorCounts,
  BmsProtectionFlags,
} from './types';

// Standard JBD (Jiabaida / Xiaoxiang) BLE GATT UUIDs
export const JBD_SERVICE_UUID = '0000ff00-0000-1000-8000-00805f9b34fb';
export const JBD_ALT_SERVICE_UUID = '0000ffe0-0000-1000-8000-00805f9b34fb';
export const JBD_NOTIFY_CHAR_UUID = '0000ff01-0000-1000-8000-00805f9b34fb';
export const JBD_WRITE_CHAR_UUID = '0000ff02-0000-1000-8000-00805f9b34fb';

// Default MAC printed on the user's JBD battery sticker
export const DEFAULT_TARGET_MAC = 'A5:C2:3A:54:48:02';

// Standard JBD frame markers
export const JBD_PKT_START = 0xdd;
export const JBD_PKT_END = 0x77;
export const JBD_CMD_READ = 0xa5;
export const JBD_CMD_WRITE = 0x5a;

// Registers
export const JBD_REG_BASIC_INFO = 0x03;
export const JBD_REG_CELL_INFO = 0x04;
export const JBD_REG_HW_VERSION = 0x05;
export const JBD_REG_ERROR_COUNTS = 0xaa;
export const JBD_REG_MOS_CONTROL = 0xe1;

// BLE password handshake constants (0xFF 0xAA protocol)
export const JBD_AUTH_START = 0xff;
export const JBD_AUTH_SECOND = 0xaa;
export const JBD_AUTH_SEND_APP_KEY = 0x15;
export const JBD_AUTH_GET_RANDOM = 0x17;
export const JBD_AUTH_SEND_PASSWORD = 0x18;
export const JBD_AUTH_SEND_ROOT_PASSWORD = 0x1d;

const ROOT_PASSWORD = new Uint8Array([
  0x4a, 0x42, 0x44, 0x62, 0x74, 0x70, 0x77, 0x64,
  0x21, 0x40, 0x23, 0x32, 0x30, 0x32, 0x33,
]);

export const PROTECTION_LABELS: readonly string[] = [
  'Cell overvoltage',
  'Cell undervoltage',
  'Pack overvoltage',
  'Pack undervoltage',
  'Charging over temperature',
  'Charging under temperature',
  'Discharging over temperature',
  'Discharging under temperature',
  'Charging overcurrent',
  'Discharging overcurrent',
  'Short circuit',
  'IC front-end error',
  'MOSFET software lock',
  'Charge timeout close',
];

const BASE64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_CHARS[(triple >> 18) & 0x3f];
    out += BASE64_CHARS[(triple >> 12) & 0x3f];
    out += i + 1 < bytes.length ? BASE64_CHARS[(triple >> 6) & 0x3f] : '=';
    out += i + 2 < bytes.length ? BASE64_CHARS[triple & 0x3f] : '=';
  }
  return out;
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const byteLength = (clean.length * 3) / 4 - padding;
  const out = new Uint8Array(Math.max(0, byteLength));
  let offset = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = BASE64_CHARS.indexOf(clean[i]);
    const c1 = BASE64_CHARS.indexOf(clean[i + 1]);
    const c2 = clean[i + 2] === '=' ? 0 : BASE64_CHARS.indexOf(clean[i + 2]);
    const c3 = clean[i + 3] === '=' ? 0 : BASE64_CHARS.indexOf(clean[i + 3]);
    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (offset < out.length) out[offset++] = (triple >> 16) & 0xff;
    if (offset < out.length) out[offset++] = (triple >> 8) & 0xff;
    if (offset < out.length) out[offset++] = triple & 0xff;
  }
  return out;
}

export function formatHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
    .join(' ');
}

export function parseHex(hexString: string): Uint8Array {
  const clean = hexString.replace(/[^0-9A-Fa-f]/g, '');
  if (clean.length % 2 !== 0) {
    throw new Error('Hex string must have an even number of characters');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < clean.length; i += 2) {
    out[i / 2] = parseInt(clean.slice(i, i + 2), 16);
  }
  return out;
}

/**
 * Computes the JBD 16-bit checksum: (0 - sum(bytes)) & 0xFFFF.
 * Applied over [register/status, dataLength, ...payload].
 */
export function computeChecksum(bytes: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < bytes.length; i++) {
    sum = (sum + bytes[i]) & 0xffff;
  }
  return (0x10000 - sum) & 0xffff;
}

/**
 * Computes the 8-bit checksum used by 0xFF 0xAA BLE auth frames.
 */
export function computeAuthChecksum(bytes: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < bytes.length; i++) {
    sum = (sum + bytes[i]) & 0xff;
  }
  return sum;
}

/**
 * Builds a standard JBD 0xDD command frame:
 * [0xDD, command, register, len, ...payload, crcHi, crcLo, 0x77]
 */
export function buildCommandFrame(
  command: number,
  register: number,
  payload: Uint8Array = new Uint8Array(0)
): Uint8Array {
  const frame = new Uint8Array(payload.length + 7);
  frame[0] = JBD_PKT_START;
  frame[1] = command;
  frame[2] = register;
  frame[3] = payload.length;
  frame.set(payload, 4);
  const crc = computeChecksum(frame.subarray(2, 4 + payload.length));
  frame[4 + payload.length] = (crc >> 8) & 0xff;
  frame[5 + payload.length] = crc & 0xff;
  frame[6 + payload.length] = JBD_PKT_END;
  return frame;
}

export const CMD_READ_BASIC_INFO = buildCommandFrame(JBD_CMD_READ, JBD_REG_BASIC_INFO);
export const CMD_READ_CELL_INFO = buildCommandFrame(JBD_CMD_READ, JBD_REG_CELL_INFO);
export const CMD_READ_HW_VERSION = buildCommandFrame(JBD_CMD_READ, JBD_REG_HW_VERSION);
export const CMD_READ_ERROR_COUNTS = buildCommandFrame(JBD_CMD_READ, JBD_REG_ERROR_COUNTS);

/**
 * Builds the 0xE1 MOS control write frame.
 * Note: In JBD status byte 20, 1 = ON, 0 = OFF.
 * In register 0xE1 write payload, bits are INVERTED: 1 = turn OFF, 0 = turn ON.
 */
export function buildMosfetControlFrame(
  chargeEnabled: boolean,
  dischargeEnabled: boolean
): Uint8Array {
  let controlByte = 0x00;
  if (!chargeEnabled) controlByte |= 0x01;
  if (!dischargeEnabled) controlByte |= 0x02;
  const payload = new Uint8Array([0x00, controlByte]);
  return buildCommandFrame(JBD_CMD_WRITE, JBD_REG_MOS_CONTROL, payload);
}

/**
 * Builds BLE authentication frames (0xFF 0xAA ...).
 */
export function buildAppKeyFrame(): Uint8Array {
  const frame = new Uint8Array(11);
  frame[0] = JBD_AUTH_START;
  frame[1] = JBD_AUTH_SECOND;
  frame[2] = JBD_AUTH_SEND_APP_KEY;
  frame[3] = 0x06;
  // ASCII "000000"
  frame.set([0x30, 0x30, 0x30, 0x30, 0x30, 0x30], 4);
  frame[10] = computeAuthChecksum(frame.subarray(2, 10));
  return frame;
}

export function buildGetRandomFrame(): Uint8Array {
  const frame = new Uint8Array(5);
  frame[0] = JBD_AUTH_START;
  frame[1] = JBD_AUTH_SECOND;
  frame[2] = JBD_AUTH_GET_RANDOM;
  frame[3] = 0x00;
  frame[4] = computeAuthChecksum(frame.subarray(2, 4));
  return frame;
}

export function parseMacBytes(macOrId: string): Uint8Array | null {
  const clean = macOrId.replace(/[^0-9A-Fa-f]/g, '');
  if (clean.length !== 12) return null;
  const out = new Uint8Array(6);
  for (let i = 0; i < 6; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function buildUserPasswordFrame(
  macBytes: Uint8Array,
  password: string,
  randomByte: number
): Uint8Array {
  const pwd = (password || '123123').padEnd(6, '0').slice(0, 6);
  const frame = new Uint8Array(11);
  frame[0] = JBD_AUTH_START;
  frame[1] = JBD_AUTH_SECOND;
  frame[2] = JBD_AUTH_SEND_PASSWORD;
  frame[3] = 0x06;
  for (let i = 0; i < 6; i++) {
    frame[4 + i] = ((macBytes[i] ^ pwd.charCodeAt(i)) + randomByte) & 0xff;
  }
  frame[10] = computeAuthChecksum(frame.subarray(2, 10));
  return frame;
}

export function buildRootPasswordFrame(
  macBytes: Uint8Array,
  randomByte: number
): Uint8Array {
  const frame = new Uint8Array(5 + ROOT_PASSWORD.length);
  frame[0] = JBD_AUTH_START;
  frame[1] = JBD_AUTH_SECOND;
  frame[2] = JBD_AUTH_SEND_ROOT_PASSWORD;
  frame[3] = ROOT_PASSWORD.length;
  for (let i = 0; i < ROOT_PASSWORD.length; i++) {
    const macByte = i < 6 ? macBytes[i] : 0x00;
    frame[4 + i] = ((macByte ^ ROOT_PASSWORD[i]) + randomByte) & 0xff;
  }
  frame[4 + ROOT_PASSWORD.length] = computeAuthChecksum(
    frame.subarray(2, 4 + ROOT_PASSWORD.length)
  );
  return frame;
}

/**
 * Extracts a BLE MAC address from a JBD QR sticker payload (raw MAC, URL, or JSON).
 */
export function extractMacFromQr(qrContent: string): string | null {
  const colonMatch = qrContent.match(
    /([0-9A-Fa-f]{2}[:\-]){5}[0-9A-Fa-f]{2}/
  );
  if (colonMatch) {
    return colonMatch[0].replace(/-/g, ':').toUpperCase();
  }
  const compactMatch = qrContent.match(/\b[0-9A-Fa-f]{12}\b/);
  if (compactMatch) {
    const hex = compactMatch[0].toUpperCase();
    return hex.match(/.{2}/g)?.join(':') ?? null;
  }
  return null;
}

function getUint16BE(data: Uint8Array, offset: number): number {
  return (data[offset] << 8) | data[offset + 1];
}

function getInt16BE(data: Uint8Array, offset: number): number {
  const raw = getUint16BE(data, offset);
  return raw >= 0x8000 ? raw - 0x10000 : raw;
}

export function decodeProductionDate(packed: number): string {
  const year = 2000 + (packed >> 9);
  const month = (packed >> 5) & 0x0f;
  const day = packed & 0x1f;
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

// Mixed 1st/2nd/3rd mode full-charge baseline (100% = 95 km average across modes)
export const FULL_CHARGE_RANGE_KM = 95;

export type RideModeKey = 'economy' | 'ride' | 'sports';

export interface RideModeSpec {
  key: RideModeKey;
  label: string;
  topSpeedKmh: number;
  fullRangeKm: number;
}

export const RIDE_MODES: readonly RideModeSpec[] = [
  { key: 'economy', label: 'Economy', topSpeedKmh: 25, fullRangeKm: 110 },
  { key: 'ride', label: 'Ride', topSpeedKmh: 37, fullRangeKm: 95 },
  { key: 'sports', label: 'Sports', topSpeedKmh: 42, fullRangeKm: 80 },
];

/**
 * Computes remaining vehicle range (km) from battery SOC % and ride mode.
 * Calibrated from mixed 1st/2nd/3rd mode real-world testing = 95 km at 100%:
 * - 1st Mode / Economy (25 km/h): 110 km at 100%
 * - 2nd Mode / Ride (37 km/h):     95 km at 100%
 * - 3rd Mode / Sports (42 km/h):   80 km at 100%
 */
export function calculateEstimatedRangeKm(
  socPercent: number,
  fullRangeKm = FULL_CHARGE_RANGE_KM
): number {
  const clampedSoc = Math.max(0, Math.min(100, socPercent));
  const safeRange = Math.max(1, fullRangeKm);
  return Number(((clampedSoc / 100) * safeRange).toFixed(1));
}

export function calculateModeRangeKm(
  socPercent: number,
  modeKey: RideModeKey
): number {
  const spec = RIDE_MODES.find((m) => m.key === modeKey) ?? RIDE_MODES[0];
  return calculateEstimatedRangeKm(socPercent, spec.fullRangeKm);
}

export function parseBasicInfo(payload: Uint8Array): BmsBasicInfo {
  if (payload.length < 23) {
    throw new Error(`Basic info payload too short: ${payload.length} bytes`);
  }

  const rawOperationStatus = payload[20];
  const is100mAUnit = (rawOperationStatus & 0x80) !== 0;
  const unitScale = is100mAUnit ? 0.1 : 0.01;

  const totalVoltageV = Number((getUint16BE(payload, 0) * 0.01).toFixed(2));
  const currentA = Number((getInt16BE(payload, 2) * unitScale).toFixed(2));
  const powerW = Number((totalVoltageV * currentA).toFixed(1));
  const residualCapacityAh = Number(
    (getUint16BE(payload, 4) * unitScale).toFixed(2)
  );
  const nominalCapacityAh = Number(
    (getUint16BE(payload, 6) * unitScale).toFixed(2)
  );
  const cycles = getUint16BE(payload, 8);
  const productionDate = decodeProductionDate(getUint16BE(payload, 10));

  const balanceLow = getUint16BE(payload, 12);
  const balanceHigh = getUint16BE(payload, 14);
  const balanceMask = ((balanceHigh << 16) | balanceLow) >>> 0;

  const cellCount = payload[21];
  const clampedCells = Math.min(cellCount, 32);
  const balancingCells: number[] = [];
  for (let i = 0; i < clampedCells; i++) {
    if (((balanceMask >>> i) & 1) === 1) {
      balancingCells.push(i + 1);
    }
  }

  const protectionMask = getUint16BE(payload, 16);
  const activeProtections: string[] = [];
  for (let bit = 0; bit < PROTECTION_LABELS.length; bit++) {
    if ((protectionMask & (1 << bit)) !== 0) {
      activeProtections.push(PROTECTION_LABELS[bit]);
    }
  }

  const protectionFlags: BmsProtectionFlags = {
    cellOvervoltage: (protectionMask & (1 << 0)) !== 0,
    cellUndervoltage: (protectionMask & (1 << 1)) !== 0,
    packOvervoltage: (protectionMask & (1 << 2)) !== 0,
    packUndervoltage: (protectionMask & (1 << 3)) !== 0,
    chargeOvertemp: (protectionMask & (1 << 4)) !== 0,
    chargeUndertemp: (protectionMask & (1 << 5)) !== 0,
    dischargeOvertemp: (protectionMask & (1 << 6)) !== 0,
    dischargeUndertemp: (protectionMask & (1 << 7)) !== 0,
    chargeOvercurrent: (protectionMask & (1 << 8)) !== 0,
    dischargeOvercurrent: (protectionMask & (1 << 9)) !== 0,
    shortCircuit: (protectionMask & (1 << 10)) !== 0,
    icFrontendError: (protectionMask & (1 << 11)) !== 0,
    mosfetSoftwareLock: (protectionMask & (1 << 12)) !== 0,
    chargeTimeoutClose: (protectionMask & (1 << 13)) !== 0,
  };

  const versionByte = payload[18];
  const softwareVersion = `${versionByte >> 4}.${versionByte & 0x0f}`;
  const socPercent = payload[19];

  const chargeMosEnabled = (rawOperationStatus & 0x01) !== 0;
  const dischargeMosEnabled = (rawOperationStatus & 0x02) !== 0;
  const heatingActive = (rawOperationStatus & 0x18) !== 0;
  const factoryMode = (rawOperationStatus & 0x40) !== 0;

  const availableTempSensors = Math.floor((payload.length - 23) / 2);
  const temperatureCount = Math.min(payload[22], 6, availableTempSensors);
  const temperaturesC: number[] = [];
  for (let i = 0; i < temperatureCount; i++) {
    const rawKelvinTenths = getUint16BE(payload, 23 + i * 2);
    const tempC = Number(((rawKelvinTenths - 2731) * 0.1).toFixed(1));
    temperaturesC.push(tempC);
  }

  return {
    totalVoltageV,
    currentA,
    powerW,
    residualCapacityAh,
    nominalCapacityAh,
    cycles,
    productionDate,
    balanceMask,
    balancingCells,
    protectionMask,
    activeProtections,
    protectionFlags,
    softwareVersion,
    socPercent,
    rawOperationStatus,
    chargeMosEnabled,
    dischargeMosEnabled,
    heatingActive,
    factoryMode,
    is100mAUnit,
    cellCount,
    temperatureCount,
    temperaturesC,
    updatedAt: Date.now(),
  };
}

export function parseCellInfo(payload: Uint8Array): BmsCellInfo {
  if (payload.length < 2 || payload.length % 2 !== 0 || payload.length > 64) {
    throw new Error(`Invalid cell info payload length: ${payload.length}`);
  }
  const count = payload.length / 2;
  const cellsV: number[] = [];
  let minCellV = Infinity;
  let maxCellV = -Infinity;
  let minCellIndex = 1;
  let maxCellIndex = 1;
  let sumV = 0;

  for (let i = 0; i < count; i++) {
    const v = Number((getUint16BE(payload, i * 2) * 0.001).toFixed(3));
    cellsV.push(v);
    sumV += v;
    if (v < minCellV) {
      minCellV = v;
      minCellIndex = i + 1;
    }
    if (v > maxCellV) {
      maxCellV = v;
      maxCellIndex = i + 1;
    }
  }

  const avgCellV = Number((sumV / count).toFixed(3));
  const deltaMv = Math.round((maxCellV - minCellV) * 1000);

  return {
    cellsV,
    minCellV,
    maxCellV,
    avgCellV,
    deltaMv,
    minCellIndex,
    maxCellIndex,
    updatedAt: Date.now(),
  };
}

export function parseHardwareVersion(payload: Uint8Array): string {
  const nullIdx = payload.indexOf(0x00);
  const slice = nullIdx >= 0 ? payload.subarray(0, nullIdx) : payload;
  return Array.from(slice)
    .map((b) => String.fromCharCode(b))
    .join('')
    .trim();
}

export function parseErrorCounts(payload: Uint8Array): BmsErrorCounts {
  if (payload.length < 22) {
    throw new Error(`Error counts payload too short: ${payload.length}`);
  }
  return {
    shortCircuit: getUint16BE(payload, 0),
    chargeOvercurrent: getUint16BE(payload, 2),
    dischargeOvercurrent: getUint16BE(payload, 4),
    cellOvervoltage: getUint16BE(payload, 6),
    cellUndervoltage: getUint16BE(payload, 8),
    chargeOvertemp: getUint16BE(payload, 10),
    chargeUndertemp: getUint16BE(payload, 12),
    dischargeOvertemp: getUint16BE(payload, 14),
    dischargeUndertemp: getUint16BE(payload, 16),
    packOvervoltage: getUint16BE(payload, 18),
    packUndervoltage: getUint16BE(payload, 20),
    updatedAt: Date.now(),
  };
}

export type AssembledFrame =
  | {
      kind: 'telemetry';
      register: number;
      status: number;
      payload: Uint8Array;
      rawFrame: Uint8Array;
    }
  | {
      kind: 'auth';
      command: number;
      payload: Uint8Array;
      rawFrame: Uint8Array;
    };

/**
 * Reassembles fragmented BLE notifications (often 20 bytes each) into
 * validated JBD telemetry (0xDD...0x77) or auth (0xFF 0xAA...) frames.
 */
export class JbdFrameAssembler {
  private buffer: number[] = [];
  private readonly maxBufferSize = 128;

  reset(): void {
    this.buffer = [];
  }

  push(chunk: Uint8Array): {
    frames: AssembledFrame[];
    errors: string[];
  } {
    const frames: AssembledFrame[] = [];
    const errors: string[] = [];

    if (chunk.length === 0) return { frames, errors };

    // Auth packets (0xFF 0xAA) arrive in a single notification
    if (
      chunk.length >= 5 &&
      chunk[0] === JBD_AUTH_START &&
      chunk[1] === JBD_AUTH_SECOND
    ) {
      const command = chunk[2];
      const dataLen = chunk[3];
      const expectedLen = 4 + dataLen + 1;
      if (chunk.length >= expectedLen) {
        const computed = computeAuthChecksum(chunk.subarray(2, 4 + dataLen));
        const remote = chunk[4 + dataLen];
        if (computed === remote) {
          frames.push({
            kind: 'auth',
            command,
            payload: chunk.slice(4, 4 + dataLen),
            rawFrame: chunk.slice(0, expectedLen),
          });
        } else {
          errors.push(
            `Auth checksum mismatch: expected 0x${computed.toString(16)}, got 0x${remote.toString(16)}`
          );
        }
      }
      return { frames, errors };
    }

    if (this.buffer.length > this.maxBufferSize) {
      this.buffer = [];
      errors.push('RX buffer overflow, cleared');
    }

    // Start of a new standard telemetry frame
    if (
      chunk.length >= 3 &&
      chunk[0] === JBD_PKT_START &&
      (chunk[2] === 0x00 || chunk[2] === 0x80)
    ) {
      this.buffer = [];
    }

    for (let i = 0; i < chunk.length; i++) {
      this.buffer.push(chunk[i]);
    }

    while (this.buffer.length >= 7) {
      if (this.buffer[0] !== JBD_PKT_START) {
        this.buffer.shift();
        continue;
      }

      const dataLen = this.buffer[3];
      const frameLen = 4 + dataLen + 3;
      if (frameLen > this.maxBufferSize) {
        this.buffer = [];
        errors.push(`Invalid frame length announced: ${frameLen}`);
        break;
      }

      if (this.buffer.length < frameLen) {
        break;
      }

      const raw = new Uint8Array(this.buffer.slice(0, frameLen));
      if (raw[frameLen - 1] !== JBD_PKT_END) {
        errors.push(
          `Invalid frame footer: 0x${raw[frameLen - 1].toString(16)}`
        );
        this.buffer = [];
        break;
      }

      const computedCrc = computeChecksum(raw.subarray(2, 4 + dataLen));
      const remoteCrc = (raw[frameLen - 3] << 8) | raw[frameLen - 2];

      if (computedCrc !== remoteCrc) {
        errors.push(
          `CRC mismatch: computed 0x${computedCrc.toString(16)}, got 0x${remoteCrc.toString(16)}`
        );
      } else {
        frames.push({
          kind: 'telemetry',
          register: raw[1],
          status: raw[2],
          payload: raw.slice(4, 4 + dataLen),
          rawFrame: raw,
        });
      }

      this.buffer = this.buffer.slice(frameLen);
    }

    return { frames, errors };
  }
}
