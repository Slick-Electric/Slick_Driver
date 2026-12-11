import { BleCallbacks } from './jbdBleService';

interface WebBluetoothCharacteristic {
  value?: DataView | null;
  properties?: {
    writeWithoutResponse?: boolean;
    write?: boolean;
    notify?: boolean;
    indicate?: boolean;
  };
  startNotifications: () => Promise<WebBluetoothCharacteristic>;
  stopNotifications?: () => Promise<WebBluetoothCharacteristic>;
  addEventListener: (
    type: string,
    listener: (ev: { target?: WebBluetoothCharacteristic }) => void
  ) => void;
  removeEventListener: (
    type: string,
    listener: (ev: { target?: WebBluetoothCharacteristic }) => void
  ) => void;
  writeValueWithoutResponse?: (data: BufferSource) => Promise<void>;
  writeValueWithResponse?: (data: BufferSource) => Promise<void>;
  writeValue?: (data: BufferSource) => Promise<void>;
}

interface WebBluetoothService {
  uuid: string;
  getCharacteristic: (uuid: number | string) => Promise<WebBluetoothCharacteristic>;
}

interface WebBluetoothGattServer {
  connected: boolean;
  connect: () => Promise<WebBluetoothGattServer>;
  disconnect: () => void;
  getPrimaryService: (uuid: number | string) => Promise<WebBluetoothService>;
}

interface WebBluetoothDevice {
  id: string;
  name?: string;
  gatt?: WebBluetoothGattServer;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

interface WebBluetoothApi {
  requestDevice: (options: {
    filters?: Array<{ services?: Array<number | string>; namePrefix?: string }>;
    optionalServices?: Array<number | string>;
    acceptAllDevices?: boolean;
  }) => Promise<WebBluetoothDevice>;
}

function getWebBluetooth(): WebBluetoothApi | null {
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as unknown as { bluetooth?: WebBluetoothApi })
      : null;
  return nav?.bluetooth ?? null;
}

export class JbdWebBleService {
  private device: WebBluetoothDevice | null = null;
  private writeChar: WebBluetoothCharacteristic | null = null;
  private notifyChar: WebBluetoothCharacteristic | null = null;
  private notifyListener:
    | ((ev: { target?: WebBluetoothCharacteristic }) => void)
    | null = null;
  private disconnectListener: (() => void) | null = null;

  static isSupported(): { supported: boolean; reason: string | null } {
    if (typeof window === 'undefined') {
      return { supported: false, reason: 'Not running in a browser.' };
    }
    if (!window.isSecureContext) {
      return {
        supported: false,
        reason: 'Web Bluetooth requires https:// or http://localhost.',
      };
    }
    if (!getWebBluetooth()) {
      return {
        supported: false,
        reason:
          'This browser does not expose navigator.bluetooth. Open in Google Chrome on macOS.',
      };
    }
    return { supported: true, reason: null };
  }

  async pickAndConnect(
    options: {
      acceptAllDevices?: boolean;
      validateSelected?: (deviceId: string, deviceName: string) => string | null;
    },
    callbacks: BleCallbacks
  ): Promise<{ deviceId: string; deviceName: string }> {
    const bt = getWebBluetooth();
    if (!bt) {
      throw new Error(
        'Web Bluetooth (navigator.bluetooth) is not supported in this browser. Use Google Chrome on macOS.'
      );
    }

    await this.disconnect();

    callbacks.onLog('Opening Chrome Web Bluetooth device picker...');
    const device = await bt.requestDevice(
      options.acceptAllDevices
        ? {
            acceptAllDevices: true,
            optionalServices: [0xff00, 0xffe0],
          }
        : {
            filters: [
              { services: [0xff00] },
              { services: [0xffe0] },
              { namePrefix: 'JBD' },
              { namePrefix: 'xiaoxiang' },
              { namePrefix: 'SP' },
            ],
            optionalServices: [0xff00, 0xffe0],
          }
    );

    const deviceName = device.name || 'Unnamed BLE Device';
    if (options.validateSelected) {
      const rejectionReason = options.validateSelected(device.id, deviceName);
      if (rejectionReason) {
        throw new Error(rejectionReason);
      }
    }

    if (!device.gatt) {
      throw new Error('Selected Bluetooth device does not expose a GATT server.');
    }

    callbacks.onLog(`Connecting GATT to ${deviceName} (${device.id})...`);
    const server = await device.gatt.connect();

    let service: WebBluetoothService | null = null;
    try {
      service = await server.getPrimaryService(0xff00);
    } catch {
      try {
        service = await server.getPrimaryService(0xffe0);
      } catch {
        device.gatt.disconnect();
        throw new Error(
          'Neither JBD service 0xFF00 nor 0xFFE0 was found on this device.'
        );
      }
    }

    const notifyChar = await service.getCharacteristic(0xff01);
    const writeChar = await service.getCharacteristic(0xff02);

    this.notifyListener = (event) => {
      const dv = event.target?.value;
      if (!dv) return;
      const bytes = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
      callbacks.onNotification(bytes);
    };

    this.disconnectListener = () => {
      this.cleanupHandles();
      callbacks.onDisconnect('Web Bluetooth device disconnected');
    };

    device.addEventListener('gattserverdisconnected', this.disconnectListener);
    notifyChar.addEventListener(
      'characteristicvaluechanged',
      this.notifyListener
    );
    await notifyChar.startNotifications();

    this.device = device;
    this.notifyChar = notifyChar;
    this.writeChar = writeChar;

    callbacks.onLog(
      `Web BLE GATT ready (${service.uuid}, notify 0xFF01, write 0xFF02)`
    );

    return {
      deviceId: device.id,
      deviceName,
    };
  }

  async writeFrame(frame: Uint8Array): Promise<void> {
    if (!this.writeChar || !this.device?.gatt?.connected) {
      throw new Error('Web Bluetooth device is not connected');
    }
    const copy = new Uint8Array(frame.length);
    copy.set(frame);
    if (
      this.writeChar.properties?.writeWithoutResponse &&
      this.writeChar.writeValueWithoutResponse
    ) {
      await this.writeChar.writeValueWithoutResponse(copy.buffer);
    } else if (this.writeChar.writeValueWithResponse) {
      await this.writeChar.writeValueWithResponse(copy.buffer);
    } else if (this.writeChar.writeValue) {
      await this.writeChar.writeValue(copy.buffer);
    } else {
      throw new Error('Write characteristic has no writable method');
    }
  }

  async disconnect(): Promise<void> {
    const dev = this.device;
    this.cleanupHandles();
    if (dev?.gatt?.connected) {
      try {
        dev.gatt.disconnect();
      } catch {
        // Ignore
      }
    }
  }

  private cleanupHandles(): void {
    if (this.notifyChar && this.notifyListener) {
      this.notifyChar.removeEventListener(
        'characteristicvaluechanged',
        this.notifyListener
      );
      void this.notifyChar.stopNotifications?.().catch(() => undefined);
    }
    if (this.device && this.disconnectListener) {
      this.device.removeEventListener(
        'gattserverdisconnected',
        this.disconnectListener
      );
    }
    this.notifyListener = null;
    this.disconnectListener = null;
    this.notifyChar = null;
    this.writeChar = null;
    this.device = null;
  }
}
