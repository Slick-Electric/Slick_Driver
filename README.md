# JBD Smart BMS — React Native IoT App

End-to-end React Native (Expo TypeScript) mobile application and Node.js IoT telemetry receiver for **JBD (Jiabaida / Xiaoxiang) Smart BMS** lithium batteries over **Bluetooth Low Energy (BLE)**.

Pre-configured for target BMS MAC from your battery sticker: **`A5:C2:3A:54:48:02`**.

## Architecture

- **Protocol Engine (`src/protocol/jbdProtocol.ts`)**
  - BLE GATT Service `0xFF00` (with fallback `0xFFE0`), Notify `0xFF01`, Write `0xFF02`
  - Frame builder & 16-bit CRC verification (`0xDD ... 0x77`)
  - Chunked 20-byte BLE notification reassembler (`JbdFrameAssembler`)
  - Parsers for `0x03` (Basic Info, MOS flags, NTC temperatures, protection bitmask), `0x04` (Cell Voltages), `0x05` (Model/HW version), `0xAA` (Error counts), and `0xE1` (Charge/Discharge MOSFET control)
  - Optional `0xFF 0xAA` BLE password challenge-response handshake
- **BLE Transport (`src/ble/jbdBleService.ts`) & Binary Simulator (`src/ble/jbdSimulator.ts`)**
  - Uses `react-native-ble-plx` with Android 12+ (`BLUETOOTH_SCAN`, `BLUETOOTH_CONNECT`) & iOS permissions
  - Includes a built-in binary JBD simulator emitting real 20-byte chunked `0xDD` frames so you can test the app even without hardware connected
- **IoT Cloud Sync (`src/services/iotTelemetryService.ts` + `server/index.js`)**
  - Queues telemetry offline in `AsyncStorage` and uploads JSON batches to your HTTP IoT endpoint
  - Includes a zero-dependency Node.js telemetry server (`npm run iot-server`)

## Quick Verification (Tests & TypeScript)

```bash
npm run typecheck
npm test
```

## Running the IoT Backend Server

```bash
npm run iot-server
```

Then in the app's **IoT** tab, set the endpoint URL to `http://<YOUR_MAC_LAN_IP>:4000/api/telemetry` and enable **IoT Cloud Telemetry Sync**.

## Running on a Real Phone (Live Bluetooth LE)

> **Note:** Expo Go does not include custom native Bluetooth modules (`react-native-ble-plx`). To connect to your physical JBD battery over BLE, create a native Development Build:

```bash
# 1. Generate native android/ and ios/ projects
npx expo prebuild

# 2a. Run on Android device (requires Android SDK + USB debugging)
npx expo run:android

# 2b. Or run on iPhone (requires Xcode + CocoaPods)
npx expo run:ios
```

*(Alternatively, build a cloud APK/dev-client via `eas build --profile development --platform android` if you don't want to install Android Studio locally).*

Close the official JBD BMS app before scanning, as JBD BLE modules allow only **one active BLE connection** at a time.
