import { PermissionsAndroid, Platform } from 'react-native';
import type {
  BleManager as BleManagerType,
  Characteristic,
  Device,
  Subscription,
} from 'react-native-ble-plx';
import {
  base64ToUint8Array,
  JBD_ALT_SERVICE_UUID,
  JBD_NOTIFY_CHAR_UUID,
  JBD_SERVICE_UUID,
  JBD_WRITE_CHAR_UUID,
  uint8ArrayToBase64,
} from '../protocol/jbdProtocol';
import { DiscoveredBleDevice } from '../protocol/types';

function matchesShortUuid(uuid: string, shortHex: string): boolean {
  const norm = uuid.toLowerCase().replace(/-/g, '');
  const target = shortHex.toLowerCase();
  return (
    norm === target ||
    norm === `0000${target}00001000800000805f9b34fb` ||
    norm.startsWith(`0000${target}`)
  );
}

export interface BleCallbacks {
  onNotification: (bytes: Uint8Array) => void;
  onDisconnect: (reason?: string) => void;
  onLog: (msg: string) => void;
}

export class JbdBleService {
  private manager: BleManagerType | null = null;
  private nativeInitError: string | null = null;
  private connectedDevice: Device | null = null;
  private writeChar: Characteristic | null = null;
  private notifySub: Subscription | null = null;
  private disconnectSub: Subscription | null = null;

  private ensureManager(): BleManagerType | null {
    if (Platform.OS === 'web') {
      this.nativeInitError = 'Web browser does not support native BLE PLX.';
      return null;
    }
    if (this.manager) return this.manager;
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { BleManager } = require('react-native-ble-plx');
      this.manager = new BleManager();
      this.nativeInitError = null;
      return this.manager;
    } catch (err) {
      this.nativeInitError =
        err instanceof Error
          ? err.message
          : 'Native BLE module unavailable (requires Expo Dev Build).';
      return null;
    }
  }

  isNativeBleAvailable(): { available: boolean; reason: string | null } {
    const mgr = this.ensureManager();
    return { available: mgr !== null, reason: this.nativeInitError };
  }

  async requestPermissions(): Promise<boolean> {
    if (Platform.OS !== 'android') {
      return true;
    }

    const apiLevel =
      typeof Platform.Version === 'number'
        ? Platform.Version
        : parseInt(String(Platform.Version), 10);

    if (apiLevel >= 31) {
      const result = await PermissionsAndroid.requestMultiple([
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      ]);
      return (
        result[PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN] ===
          PermissionsAndroid.RESULTS.GRANTED &&
        result[PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT] ===
          PermissionsAndroid.RESULTS.GRANTED
      );
    }

    const fine = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
    );
    return fine === PermissionsAndroid.RESULTS.GRANTED;
  }

  async startScan(
    onDevice: (device: DiscoveredBleDevice) => void,
    onError: (message: string) => void
  ): Promise<void> {
    const manager = this.ensureManager();
    if (!manager) {
      onError(
        this.nativeInitError ??
          'BLE native module not available. Build with npx expo prebuild / Dev Client.'
      );
      return;
    }

    const granted = await this.requestPermissions();
    if (!granted) {
      onError('Bluetooth permissions were denied.');
      return;
    }

    const state = await manager.state();
    if (state !== 'PoweredOn') {
      onError(`Bluetooth adapter state is "${state}". Turn Bluetooth ON.`);
      return;
    }

    manager.startDeviceScan(null, { allowDuplicates: false }, (error, device) => {
      if (error) {
        onError(error.message);
        return;
      }
      if (!device) return;

      const uuids = device.serviceUUIDs ?? [];
      const name = device.name || device.localName || 'Unnamed BLE Device';
      const isJbdService = uuids.some(
        (u) => matchesShortUuid(u, 'ff00') || matchesShortUuid(u, 'ffe0')
      );
      const isJbdName =
        /jbd|xiaoxiang|bms|xiaobai|daly|jiabaida/i.test(name) ||
        device.id.toUpperCase().startsWith('A5:C2:');

      onDevice({
        id: device.id,
        name,
        rssi: device.rssi ?? null,
        isJbdCandidate: isJbdService || isJbdName,
        serviceUUIDs: uuids,
      });
    });
  }

  stopScan(): void {
    this.manager?.stopDeviceScan();
  }

  async connect(
    deviceId: string,
    callbacks: BleCallbacks
  ): Promise<{ connectedId: string }> {
    const manager = this.ensureManager();
    if (!manager) {
      throw new Error(
        this.nativeInitError ??
          'BLE native module unavailable (use Dev Build or Simulator).'
      );
    }

    this.stopScan();
    await this.disconnect();

    const granted = await this.requestPermissions();
    if (!granted) {
      throw new Error('Bluetooth permission denied.');
    }

    callbacks.onLog(`Connecting to ${deviceId}...`);
    let device = await manager.connectToDevice(deviceId, {
      timeout: 12000,
    });

    if (Platform.OS === 'android') {
      try {
        device = await device.requestMTU(185);
      } catch {
        callbacks.onLog('MTU negotiation skipped (using default 20-byte chunks)');
      }
    }

    callbacks.onLog('Discovering GATT services...');
    device = await device.discoverAllServicesAndCharacteristics();

    const services = await device.services();
    const targetService =
      services.find((s) => matchesShortUuid(s.uuid, 'ff00')) ??
      services.find((s) => matchesShortUuid(s.uuid, 'ffe0')) ??
      services.find(
        (s) =>
          s.uuid.toLowerCase() === JBD_SERVICE_UUID ||
          s.uuid.toLowerCase() === JBD_ALT_SERVICE_UUID
      );

    if (!targetService) {
      await device.cancelConnection().catch(() => undefined);
      throw new Error(
        'JBD GATT service (0xFF00 / 0xFFE0) not found on this device.'
      );
    }

    const chars = await targetService.characteristics();
    const notifyChar =
      chars.find((c) => matchesShortUuid(c.uuid, 'ff01')) ??
      chars.find((c) => c.uuid.toLowerCase() === JBD_NOTIFY_CHAR_UUID) ??
      chars.find((c) => c.isNotifiable || c.isIndicatable);

    const writeChar =
      chars.find((c) => matchesShortUuid(c.uuid, 'ff02')) ??
      chars.find((c) => c.uuid.toLowerCase() === JBD_WRITE_CHAR_UUID) ??
      chars.find((c) => c.isWritableWithoutResponse || c.isWritableWithResponse);

    if (!notifyChar || !writeChar) {
      await device.cancelConnection().catch(() => undefined);
      throw new Error(
        'Required JBD characteristics (0xFF01 notify, 0xFF02 write) missing.'
      );
    }

    this.connectedDevice = device;
    this.writeChar = writeChar;

    this.disconnectSub = manager.onDeviceDisconnected(
      device.id,
      (error, disconnectedDevice) => {
        if (disconnectedDevice?.id === this.connectedDevice?.id) {
          this.cleanupLocalHandles();
          callbacks.onDisconnect(error?.message);
        }
      }
    );

    this.notifySub = notifyChar.monitor((error, char) => {
      if (error) {
        callbacks.onLog(`Notify error: ${error.message}`);
        return;
      }
      if (char?.value) {
        callbacks.onNotification(base64ToUint8Array(char.value));
      }
    });

    callbacks.onLog(
      `GATT ready (service ${targetService.uuid}, notify ${notifyChar.uuid}, write ${writeChar.uuid})`
    );
    return { connectedId: device.id };
  }

  async writeFrame(frame: Uint8Array): Promise<void> {
    if (!this.writeChar || !this.connectedDevice) {
      throw new Error('Not connected to a BMS device');
    }
    const base64 = uint8ArrayToBase64(frame);
    if (this.writeChar.isWritableWithoutResponse) {
      await this.writeChar.writeWithoutResponse(base64);
    } else {
      await this.writeChar.writeWithResponse(base64);
    }
  }

  async disconnect(): Promise<void> {
    const dev = this.connectedDevice;
    this.cleanupLocalHandles();
    if (dev) {
      try {
        await dev.cancelConnection();
      } catch {
        // Ignore already disconnected errors
      }
    }
  }

  private cleanupLocalHandles(): void {
    this.notifySub?.remove();
    this.notifySub = null;
    this.disconnectSub?.remove();
    this.disconnectSub = null;
    this.writeChar = null;
    this.connectedDevice = null;
  }
}
