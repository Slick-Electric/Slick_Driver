import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform } from 'react-native';
import { JbdBleService } from '../ble/jbdBleService';
import { JbdBmsSimulator } from '../ble/jbdSimulator';
import { JbdWebBleService } from '../ble/jbdWebBleService';
import {
  buildAppKeyFrame,
  buildGetRandomFrame,
  buildMosfetControlFrame,
  buildRootPasswordFrame,
  buildUserPasswordFrame,
  CMD_READ_BASIC_INFO,
  CMD_READ_CELL_INFO,
  CMD_READ_ERROR_COUNTS,
  CMD_READ_HW_VERSION,
  DEFAULT_TARGET_MAC,
  formatHex,
  FULL_CHARGE_RANGE_KM,
  JBD_AUTH_GET_RANDOM,
  JBD_AUTH_SEND_APP_KEY,
  JBD_AUTH_SEND_PASSWORD,
  JBD_AUTH_SEND_ROOT_PASSWORD,
  JBD_REG_BASIC_INFO,
  JBD_REG_CELL_INFO,
  JBD_REG_ERROR_COUNTS,
  JBD_REG_HW_VERSION,
  JBD_REG_MOS_CONTROL,
  JbdFrameAssembler,
  parseBasicInfo,
  parseCellInfo,
  parseErrorCounts,
  parseHardwareVersion,
  parseMacBytes,
} from '../protocol/jbdProtocol';
import {
  AppSettings,
  AuthState,
  BmsBasicInfo,
  BmsCellInfo,
  BmsConnectionMode,
  BmsConnectionStatus,
  BmsErrorCounts,
  BmsTelemetryPayload,
  DiscoveredBleDevice,
  IoTSyncStats,
  PacketLogEntry,
  TelemetryHistoryPoint,
} from '../protocol/types';
import {
  DEFAULT_ADMIN_SYNC_URL,
  DriverSyncResponse,
  fetchDriverFromSlickAdmin,
  isLocalOrLanUrl,
  pushDriverToSlickAdmin,
  submitDriverSubscriptionPayment,
} from '../services/driverSyncService';
import {
  buildTelemetryPayload,
  IoTTelemetryService,
} from '../services/iotTelemetryService';
import {
  DARK_COLORS,
  LIGHT_COLORS,
  ThemePalette,
} from '../theme/colors';

const SETTINGS_STORAGE_KEY = 'jbd_bms_settings_v1';
const LIGHT_DEFAULT_MIGRATION_KEY = 'jbd_bms_light_default_v1';
const LAST_BASIC_INFO_STORAGE_KEY = 'jbd_bms_last_basic_info_v1';

const DEFAULT_SETTINGS: AppSettings = {
  targetMacAddress: DEFAULT_TARGET_MAC,
  blePassword: '',
  pollIntervalMs: 2000,
  temperatureUnit: 'C',
  themeMode: 'light',
  fullRangeKm: FULL_CHARGE_RANGE_KM,
  energyTariffPerKwh: 8,
  vehicleName: 'EV Smart Scooter',
  vehiclePlate: 'KA-01-EV-2026',
  vehicleImageUri: '',
  ownerName: 'Karthik',
  ownerPhone: '',
  ownerImageUri: '',
  adminSyncUrl: DEFAULT_ADMIN_SYNC_URL,
  syncedDriver: null,
  iot: {
    enabled: false,
    endpointUrl: '',
    apiKey: '',
    uploadIntervalSec: 10,
  },
};

interface BmsContextValue {
  mode: BmsConnectionMode;
  status: BmsConnectionStatus;
  statusMessage: string;
  authState: AuthState;
  bleNativeAvailable: boolean;
  bleNativeReason: string | null;
  webBleSupported: boolean;
  webBleReason: string | null;
  connectedDeviceId: string | null;
  connectedDeviceName: string | null;
  verifiedDeviceId: string | null;
  hardwareModel: string;
  basicInfo: BmsBasicInfo | null;
  lastBasicInfo: BmsBasicInfo | null;
  cellInfo: BmsCellInfo | null;
  errorCounts: BmsErrorCounts | null;
  history: TelemetryHistoryPoint[];
  discoveredDevices: DiscoveredBleDevice[];
  isScanning: boolean;
  packetLogs: PacketLogEntry[];
  settings: AppSettings;
  theme: ThemePalette;
  iotStats: IoTSyncStats;
  simulatedFaultMask: number;
  startScan: () => Promise<void>;
  stopScan: () => void;
  connectToBleDevice: (deviceId: string, name?: string) => Promise<boolean>;
  connectViaWebBluetooth: (acceptAllDevices?: boolean) => Promise<boolean>;
  autoConnectAssignedBattery: (targetBleId?: string) => Promise<boolean>;
  startSimulator: () => void;
  disconnect: () => Promise<void>;
  refreshNow: () => Promise<void>;
  setMosfetStates: (
    chargeEnabled: boolean,
    dischargeEnabled: boolean
  ) => Promise<void>;
  toggleSimulatedFault: (bitMask: number) => void;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  testIoTEndpoint: () => Promise<{ ok: boolean; message: string }>;
  flushIoTQueueNow: () => Promise<void>;
  clearPacketLogs: () => void;
  getLatestTelemetryPreview: () => BmsTelemetryPayload | null;
  syncDriverFromAdmin: (phoneOverride?: string) => Promise<boolean>;
  pushDriverToAdmin: () => Promise<boolean>;
  payDriverSubscription: (
    paymentMethod: string,
    transactionRef?: string
  ) => Promise<{ ok: boolean; error?: string }>;
}

const BmsContext = createContext<BmsContextValue | null>(null);

export const BmsProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const bleServiceRef = useRef(new JbdBleService());
  const webBleServiceRef = useRef(new JbdWebBleService());
  const simulatorRef = useRef(new JbdBmsSimulator());
  const assemblerRef = useRef(new JbdFrameAssembler());
  const iotServiceRef = useRef(new IoTTelemetryService());
  const bleTransportRef = useRef<'native' | 'web'>('native');

  const [mode, setMode] = useState<BmsConnectionMode>('disconnected');
  const [status, setStatus] = useState<BmsConnectionStatus>('disconnected');
  const [statusMessage, setStatusMessage] = useState('Not connected');
  const [authState, setAuthState] = useState<AuthState>('not_authenticated');
  const [connectedDeviceId, setConnectedDeviceId] = useState<string | null>(
    null
  );
  const [connectedDeviceName, setConnectedDeviceName] = useState<string | null>(
    null
  );
  const [verifiedDeviceId, setVerifiedDeviceId] = useState<string | null>(null);
  const [hardwareModel, setHardwareModel] = useState<string>('');
  const [basicInfo, setBasicInfo] = useState<BmsBasicInfo | null>(null);
  const [lastBasicInfo, setLastBasicInfo] = useState<BmsBasicInfo | null>(null);
  const [cellInfo, setCellInfo] = useState<BmsCellInfo | null>(null);
  const [errorCounts, setErrorCounts] = useState<BmsErrorCounts | null>(null);
  const [history, setHistory] = useState<TelemetryHistoryPoint[]>([]);
  const [discoveredDevices, setDiscoveredDevices] = useState<
    DiscoveredBleDevice[]
  >([]);
  const [isScanning, setIsScanning] = useState(false);
  const [packetLogs, setPacketLogs] = useState<PacketLogEntry[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [simulatedFaultMask, setSimulatedFaultMask] = useState(0);
  const [iotStats, setIotStats] = useState<IoTSyncStats>({
    sentCount: 0,
    queuedCount: 0,
    lastSyncedAt: null,
    lastStatusText: 'Idle',
    isSyncing: false,
  });

  // Mutable refs for timers & BLE notification callbacks
  const modeRef = useRef<BmsConnectionMode>('disconnected');
  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);
  const authStateRef = useRef<AuthState>('not_authenticated');
  const connectedIdRef = useRef<string | null>(null);
  const basicInfoRef = useRef<BmsBasicInfo | null>(null);
  const cellInfoRef = useRef<BmsCellInfo | null>(null);
  const hardwareModelRef = useRef<string>('');
  const hwRequestedRef = useRef(false);
  const errorCountsRequestedRef = useRef(false);
  const unansweredCountRef = useRef(0);
  const passwordProbeSentRef = useRef(false);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const iotTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const bleAvailability = useMemo(
    () => bleServiceRef.current.isNativeBleAvailable(),
    []
  );

  const webBleAvailability = useMemo(() => JbdWebBleService.isSupported(), []);

  const appendLog = useCallback(
    (direction: PacketLogEntry['direction'], hex: string, label: string) => {
      setPacketLogs((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          timestamp: Date.now(),
          direction,
          hex,
          label,
        },
        ...prev.slice(0, 79),
      ]);
    },
    []
  );

  const lastBasicPersistAtRef = useRef<number>(0);

  // Load persisted settings, last synced BMS snapshot & queued IoT telemetry count
  useEffect(() => {
    (async () => {
      try {
        const [raw, migratedLight] = await Promise.all([
          AsyncStorage.getItem(SETTINGS_STORAGE_KEY),
          AsyncStorage.getItem(LIGHT_DEFAULT_MIGRATION_KEY),
        ]);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<AppSettings>;
          const merged: AppSettings = {
            ...DEFAULT_SETTINGS,
            ...parsed,
            fullRangeKm: FULL_CHARGE_RANGE_KM,
            adminSyncUrl:
              !parsed.adminSyncUrl ||
              (Platform.OS !== 'web' && isLocalOrLanUrl(parsed.adminSyncUrl))
                ? DEFAULT_ADMIN_SYNC_URL
                : parsed.adminSyncUrl,
            iot: {
              ...DEFAULT_SETTINGS.iot,
              ...(parsed.iot ?? {}),
              endpointUrl:
                Platform.OS !== 'web' &&
                isLocalOrLanUrl(parsed.iot?.endpointUrl)
                  ? ''
                  : (parsed.iot?.endpointUrl ?? DEFAULT_SETTINGS.iot.endpointUrl),
            },
          };
          if (merged.themeMode !== 'light' || migratedLight !== '1') {
            merged.themeMode = 'light';
            await AsyncStorage.setItem(
              SETTINGS_STORAGE_KEY,
              JSON.stringify(merged)
            );
            await AsyncStorage.setItem(LIGHT_DEFAULT_MIGRATION_KEY, '1');
          }
          settingsRef.current = merged;
          setSettings(merged);
        } else if (migratedLight !== '1') {
          await AsyncStorage.setItem(LIGHT_DEFAULT_MIGRATION_KEY, '1');
        }
      } catch {
        // Fallback to defaults
      }
      try {
        const lastRaw = await AsyncStorage.getItem(LAST_BASIC_INFO_STORAGE_KEY);
        if (lastRaw) {
          const parsedLast = JSON.parse(lastRaw) as BmsBasicInfo;
          if (typeof parsedLast?.socPercent === 'number') {
            setLastBasicInfo(parsedLast);
          }
        }
      } catch {
        // Ignore
      }
      const queued = await iotServiceRef.current.loadQueue();
      setIotStats((prev) => ({ ...prev, queuedCount: queued }));
    })();
  }, []);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const sendCommand = useCallback(
    async (frame: Uint8Array, label: string) => {
      const hex = formatHex(frame);
      appendLog('TX', hex, label);

      if (modeRef.current === 'simulator') {
        const chunks = simulatorRef.current.handleCommand(frame);
        for (const chunk of chunks) {
          handleIncomingBytesRef.current(chunk);
        }
        return;
      }

      if (modeRef.current === 'ble') {
        if (bleTransportRef.current === 'web') {
          await webBleServiceRef.current.writeFrame(frame);
        } else {
          await bleServiceRef.current.writeFrame(frame);
        }
      }
    },
    [appendLog]
  );

  const handleAuthFrame = useCallback(
    async (command: number, payload: Uint8Array) => {
      const macStr =
        connectedIdRef.current ?? settingsRef.current.targetMacAddress;
      const macBytes =
        parseMacBytes(macStr) ??
        parseMacBytes(settingsRef.current.targetMacAddress) ??
        new Uint8Array(6);

      switch (command) {
        case JBD_AUTH_SEND_APP_KEY: {
          const code = payload[0];
          if (code === 0x02) {
            authStateRef.current = 'authenticated';
            setAuthState('authenticated');
            setStatus('connected');
            setStatusMessage('Connected (Open BLE)');
            await sendCommand(CMD_READ_BASIC_INFO, 'Read Basic Info (0x03)');
          } else if (code === 0x00) {
            authStateRef.current = 'requesting_random';
            setAuthState('requesting_random');
            setStatus('authenticating');
            setStatusMessage('BMS password required — handshaking...');
            await sendCommand(buildGetRandomFrame(), 'Auth: Get Random (0x17)');
          } else {
            appendLog('ERR', formatHex(payload), 'App key rejected');
            setStatusMessage('App key rejected by BMS');
          }
          break;
        }
        case JBD_AUTH_GET_RANDOM: {
          const randomByte = payload[0] ?? 0;
          if (authStateRef.current === 'requesting_random') {
            authStateRef.current = 'sending_password';
            setAuthState('sending_password');
            const pwd = settingsRef.current.blePassword || '123123';
            await sendCommand(
              buildUserPasswordFrame(macBytes, pwd, randomByte),
              'Auth: Send User Password (0x18)'
            );
          } else if (authStateRef.current === 'requesting_root_random') {
            authStateRef.current = 'sending_root_password';
            setAuthState('sending_root_password');
            await sendCommand(
              buildRootPasswordFrame(macBytes, randomByte),
              'Auth: Send Root Challenge (0x1D)'
            );
          }
          break;
        }
        case JBD_AUTH_SEND_PASSWORD: {
          if (payload[0] === 0x00) {
            authStateRef.current = 'requesting_root_random';
            setAuthState('requesting_root_random');
            await sendCommand(
              buildGetRandomFrame(),
              'Auth: Get Root Random (0x17)'
            );
          } else {
            authStateRef.current = 'not_authenticated';
            setAuthState('not_authenticated');
            setStatus('error');
            setStatusMessage(
              'BMS BLE password rejected. Update BLE Password in Settings.'
            );
          }
          break;
        }
        case JBD_AUTH_SEND_ROOT_PASSWORD: {
          if (payload[0] === 0x00) {
            authStateRef.current = 'authenticated';
            setAuthState('authenticated');
            setStatus('connected');
            setStatusMessage('Connected & Authenticated');
            await sendCommand(CMD_READ_BASIC_INFO, 'Read Basic Info (0x03)');
          } else {
            authStateRef.current = 'not_authenticated';
            setAuthState('not_authenticated');
            setStatus('error');
            setStatusMessage('BMS root handshake rejected.');
          }
          break;
        }
      }
    },
    [appendLog, sendCommand]
  );

  const handleIncomingBytes = useCallback(
    (chunk: Uint8Array) => {
      unansweredCountRef.current = 0;
      const { frames, errors } = assemblerRef.current.push(chunk);

      for (const err of errors) {
        appendLog('ERR', formatHex(chunk), err);
      }

      for (const frame of frames) {
        if (frame.kind === 'auth') {
          appendLog(
            'RX',
            formatHex(frame.rawFrame),
            `Auth Reply 0x${frame.command.toString(16).toUpperCase()}`
          );
          void handleAuthFrame(frame.command, frame.payload);
          continue;
        }

        if (frame.status !== 0x00) {
          appendLog(
            'ERR',
            formatHex(frame.rawFrame),
            `BMS error status 0x${frame.status.toString(16)}`
          );
          continue;
        }

        try {
          switch (frame.register) {
            case JBD_REG_BASIC_INFO: {
              const info = parseBasicInfo(frame.payload);
              basicInfoRef.current = info;
              setBasicInfo(info);
              setLastBasicInfo(info);
              if (Date.now() - lastBasicPersistAtRef.current > 8000) {
                lastBasicPersistAtRef.current = Date.now();
                void AsyncStorage.setItem(
                  LAST_BASIC_INFO_STORAGE_KEY,
                  JSON.stringify(info)
                ).catch(() => undefined);
              }
              setStatus('connected');
              setHistory((prev) => [
                ...prev.slice(-59),
                {
                  timestamp: info.updatedAt,
                  voltageV: info.totalVoltageV,
                  currentA: info.currentA,
                  powerW: info.powerW,
                  socPercent: info.socPercent,
                },
              ]);
              appendLog(
                'RX',
                formatHex(frame.rawFrame),
                `Basic Info: ${info.totalVoltageV}V, ${info.currentA}A, ${info.socPercent}%`
              );
              // Chain Cell Info request right after Basic Info
              void sendCommand(CMD_READ_CELL_INFO, 'Read Cell Voltages (0x04)');
              break;
            }
            case JBD_REG_CELL_INFO: {
              const cells = parseCellInfo(frame.payload);
              cellInfoRef.current = cells;
              setCellInfo(cells);
              appendLog(
                'RX',
                formatHex(frame.rawFrame),
                `Cells (${cells.cellsV.length}S): delta ${cells.deltaMv}mV`
              );
              if (!hwRequestedRef.current) {
                hwRequestedRef.current = true;
                void sendCommand(
                  CMD_READ_HW_VERSION,
                  'Read Model/HW Version (0x05)'
                );
              } else if (!errorCountsRequestedRef.current) {
                errorCountsRequestedRef.current = true;
                void sendCommand(
                  CMD_READ_ERROR_COUNTS,
                  'Read Error Counts (0xAA)'
                );
              }
              break;
            }
            case JBD_REG_HW_VERSION: {
              const model = parseHardwareVersion(frame.payload);
              hardwareModelRef.current = model;
              setHardwareModel(model);
              appendLog('RX', formatHex(frame.rawFrame), `Model: ${model}`);
              break;
            }
            case JBD_REG_ERROR_COUNTS: {
              const counts = parseErrorCounts(frame.payload);
              setErrorCounts(counts);
              appendLog('RX', formatHex(frame.rawFrame), 'Error Counts (0xAA)');
              break;
            }
            case JBD_REG_MOS_CONTROL: {
              appendLog(
                'RX',
                formatHex(frame.rawFrame),
                'MOS Control ACK (0xE1)'
              );
              void sendCommand(CMD_READ_BASIC_INFO, 'Refresh Basic Info (0x03)');
              break;
            }
          }
        } catch (err) {
          appendLog(
            'ERR',
            formatHex(frame.rawFrame),
            err instanceof Error ? err.message : 'Frame parse error'
          );
        }
      }
    },
    [appendLog, handleAuthFrame, sendCommand]
  );

  const handleIncomingBytesRef = useRef(handleIncomingBytes);
  handleIncomingBytesRef.current = handleIncomingBytes;

  const startPolling = useCallback(() => {
    stopPolling();
    const interval = Math.max(1000, settingsRef.current.pollIntervalMs);
    pollTimerRef.current = setInterval(() => {
      if (modeRef.current === 'disconnected') return;
      if (
        modeRef.current === 'ble' &&
        settingsRef.current.blePassword.trim().length > 0 &&
        authStateRef.current !== 'authenticated'
      ) {
        return;
      }

      if (
        modeRef.current === 'ble' &&
        !passwordProbeSentRef.current &&
        unansweredCountRef.current >= 3
      ) {
        passwordProbeSentRef.current = true;
        authStateRef.current = 'sending_app_key';
        setAuthState('sending_app_key');
        appendLog('INFO', '', 'No reply after 3 polls — probing BLE password');
        void sendCommand(buildAppKeyFrame(), 'Auth: Probe App Key (0x15)');
        return;
      }

      unansweredCountRef.current += 1;
      void sendCommand(CMD_READ_BASIC_INFO, 'Poll Basic Info (0x03)');
    }, interval);
  }, [appendLog, sendCommand, stopPolling]);

  const disconnect = useCallback(async () => {
    stopPolling();
    bleServiceRef.current.stopScan();
    setIsScanning(false);
    await bleServiceRef.current.disconnect();
    await webBleServiceRef.current.disconnect();
    assemblerRef.current.reset();

    modeRef.current = 'disconnected';
    connectedIdRef.current = null;
    authStateRef.current = 'not_authenticated';
    hwRequestedRef.current = false;
    errorCountsRequestedRef.current = false;
    unansweredCountRef.current = 0;
    passwordProbeSentRef.current = false;

    setMode('disconnected');
    setStatus('disconnected');
    setStatusMessage('Disconnected');
    setAuthState('not_authenticated');
    setConnectedDeviceId(null);
    setConnectedDeviceName(null);
    setVerifiedDeviceId(null);
  }, [stopPolling]);

  const startScan = useCallback(async () => {
    setDiscoveredDevices([]);
    setIsScanning(true);
    setStatus('scanning');
    setStatusMessage('Scanning for JBD BMS BLE devices...');

    await bleServiceRef.current.startScan(
      (device) => {
        setDiscoveredDevices((prev) => {
          const idx = prev.findIndex((d) => d.id === device.id);
          const next =
            idx >= 0
              ? prev.map((d, i) => (i === idx ? device : d))
              : [...prev, device];
          return next.sort(
            (a, b) =>
              Number(b.isJbdCandidate) - Number(a.isJbdCandidate) ||
              (b.rssi ?? -100) - (a.rssi ?? -100)
          );
        });
      },
      (errMsg) => {
        setIsScanning(false);
        setStatus('error');
        setStatusMessage(errMsg);
        appendLog('ERR', '', errMsg);
      }
    );
  }, [appendLog]);

  const stopScan = useCallback(() => {
    bleServiceRef.current.stopScan();
    setIsScanning(false);
    if (modeRef.current === 'disconnected') {
      setStatus('disconnected');
      setStatusMessage('Scan stopped');
    }
  }, []);

  const finalizeBleSession = useCallback(
    async (
      transport: 'native' | 'web',
      connectedId: string,
      displayName: string,
      verifiedDisplayId: string
    ) => {
      bleTransportRef.current = transport;
      modeRef.current = 'ble';
      connectedIdRef.current = connectedId;
      setMode('ble');
      setConnectedDeviceId(connectedId);
      setConnectedDeviceName(displayName);
      setVerifiedDeviceId(verifiedDisplayId);

      if (settingsRef.current.blePassword.trim().length > 0) {
        authStateRef.current = 'sending_app_key';
        setAuthState('sending_app_key');
        setStatus('authenticating');
        setStatusMessage('Authenticating with BLE password...');
        await sendCommand(buildAppKeyFrame(), 'Auth: Send App Key (0x15)');
      } else {
        authStateRef.current = 'authenticated';
        setAuthState('authenticated');
        setStatus('connected');
        setStatusMessage(`Connected to ${verifiedDisplayId}`);
        await sendCommand(CMD_READ_BASIC_INFO, 'Read Basic Info (0x03)');
      }

      startPolling();
    },
    [sendCommand, startPolling]
  );

  const connectToBleDevice = useCallback(
    async (deviceId: string, name?: string): Promise<boolean> => {
      await disconnect();
      setStatus('connecting');
      setStatusMessage(`Connecting to ${name || deviceId}...`);
      setBasicInfo(null);
      setCellInfo(null);
      setErrorCounts(null);
      setHardwareModel('');
      setHistory([]);

      try {
        const { connectedId } = await bleServiceRef.current.connect(deviceId, {
          onNotification: (bytes) => handleIncomingBytesRef.current(bytes),
          onDisconnect: (reason) => {
            stopPolling();
            modeRef.current = 'disconnected';
            setMode('disconnected');
            setStatus('disconnected');
            setStatusMessage(
              reason ? `Disconnected: ${reason}` : 'BMS disconnected'
            );
            appendLog('INFO', '', reason ?? 'Disconnected from BMS');
          },
          onLog: (msg) => appendLog('INFO', '', msg),
        });

        await finalizeBleSession(
          'native',
          connectedId,
          name || connectedId,
          connectedId
        );
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Connection failed';
        setStatus('error');
        setStatusMessage(msg);
        appendLog('ERR', '', msg);
        return false;
      }
    },
    [appendLog, disconnect, finalizeBleSession, stopPolling]
  );

  const connectViaWebBluetooth = useCallback(
    async (acceptAllDevices = false): Promise<boolean> => {
      await disconnect();
      setStatus('connecting');
      setStatusMessage('Waiting for Chrome Bluetooth device selection...');
      setBasicInfo(null);
      setCellInfo(null);
      setErrorCounts(null);
      setHardwareModel('');
      setHistory([]);

      try {
        const { deviceId, deviceName } =
          await webBleServiceRef.current.pickAndConnect(
            { acceptAllDevices },
            {
              onNotification: (bytes) => handleIncomingBytesRef.current(bytes),
              onDisconnect: (reason) => {
                stopPolling();
                modeRef.current = 'disconnected';
                setMode('disconnected');
                setStatus('disconnected');
                setStatusMessage(
                  reason ? `Disconnected: ${reason}` : 'BMS disconnected'
                );
                appendLog('INFO', '', reason ?? 'Disconnected from BMS');
              },
              onLog: (msg) => appendLog('INFO', '', msg),
            }
          );

        const displayId = settingsRef.current.targetMacAddress || deviceName || deviceId;
        await finalizeBleSession('web', deviceId, deviceName, displayId);
        return true;
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Web Bluetooth connection failed';
        setStatus('error');
        setStatusMessage(msg);
        appendLog('ERR', '', msg);
        return false;
      }
    },
    [appendLog, disconnect, finalizeBleSession, stopPolling]
  );

  const autoConnectAssignedBattery = useCallback(
    async (targetBleId?: string): Promise<boolean> => {
      const rawTarget = (
        targetBleId ??
        settingsRef.current.syncedDriver?.assignedBattery?.bmsMacAddress ??
        settingsRef.current.targetMacAddress ??
        ''
      ).trim();

      if (!rawTarget) {
        setStatus('error');
        setStatusMessage(
          'No BLE number assigned for your battery in Slick Admin.'
        );
        return false;
      }

      if (Platform.OS === 'web') {
        if (!webBleAvailability.supported) {
          setStatus('error');
          setStatusMessage(
            'Please go nearby your battery and tap Connect in Google Chrome or the Slick Driver mobile app.'
          );
          return false;
        }
        return connectViaWebBluetooth(false);
      }

      await disconnect();
      const normalizeBle = (v: string) =>
        v.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
      const normTarget = normalizeBle(rawTarget);

      setIsScanning(true);
      setStatus('scanning');
      setStatusMessage('Searching nearby for your assigned battery...');

      return new Promise<boolean>((resolve) => {
        let settled = false;
        let scanTimeout: ReturnType<typeof setTimeout> | null = null;

        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          if (scanTimeout) clearTimeout(scanTimeout);
          bleServiceRef.current.stopScan();
          setIsScanning(false);
          resolve(ok);
        };

        scanTimeout = setTimeout(() => {
          if (settled) return;
          bleServiceRef.current.stopScan();
          setIsScanning(false);

          const isMac = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/i.test(rawTarget);
          if (isMac) {
            void connectToBleDevice(rawTarget.toUpperCase()).then((ok) => {
              if (!ok) {
                setStatus('error');
                setStatusMessage(
                  'Battery not found nearby. Please go nearby your battery and click Connect.'
                );
              }
              finish(ok);
            });
            return;
          }

          setStatus('error');
          setStatusMessage(
            'Battery not found nearby. Please go nearby your battery and click Connect.'
          );
          finish(false);
        }, 8000);

        void bleServiceRef.current.startScan(
          (device) => {
            if (settled) return;
            const normId = normalizeBle(device.id);
            const normName = normalizeBle(device.name);
            const matched =
              normId === normTarget ||
              normName === normTarget ||
              (normTarget.length >= 4 &&
                (normName.includes(normTarget) || normId.endsWith(normTarget)));

            if (matched) {
              if (scanTimeout) clearTimeout(scanTimeout);
              bleServiceRef.current.stopScan();
              setIsScanning(false);
              void connectToBleDevice(device.id, device.name).then((ok) => {
                finish(ok);
              });
            }
          },
          (errMsg) => {
            setStatus('error');
            setStatusMessage(errMsg);
            appendLog('ERR', '', errMsg);
            finish(false);
          }
        );
      });
    },
    [
      appendLog,
      connectToBleDevice,
      connectViaWebBluetooth,
      disconnect,
      webBleAvailability.supported,
    ]
  );

  const startSimulator = useCallback(() => {
    void (async () => {
      await disconnect();
      const simId = settingsRef.current.targetMacAddress || DEFAULT_TARGET_MAC;
      modeRef.current = 'simulator';
      connectedIdRef.current = simId;
      authStateRef.current = 'authenticated';
      setMode('simulator');
      setStatus('connected');
      setAuthState('authenticated');
      setConnectedDeviceId(simId);
      setConnectedDeviceName('JBD BMS Simulator (16S LiFePO4)');
      setVerifiedDeviceId(simId);
      setStatusMessage('Connected to Built-in JBD Binary Simulator');
      setBasicInfo(null);
      setCellInfo(null);
      setErrorCounts(null);
      setHardwareModel('');
      setHistory([]);
      appendLog(
        'INFO',
        '',
        'Started binary JBD BMS Simulator (20-byte chunked BLE protocol)'
      );
      await sendCommand(CMD_READ_BASIC_INFO, 'Read Basic Info (0x03)');
      startPolling();
    })();
  }, [appendLog, disconnect, sendCommand, startPolling]);

  const refreshNow = useCallback(async () => {
    if (modeRef.current === 'disconnected') return;
    await sendCommand(CMD_READ_BASIC_INFO, 'Manual Refresh (0x03)');
  }, [sendCommand]);

  const setMosfetStates = useCallback(
    async (chargeEnabled: boolean, dischargeEnabled: boolean) => {
      if (modeRef.current === 'disconnected') return;
      const frame = buildMosfetControlFrame(chargeEnabled, dischargeEnabled);
      await sendCommand(
        frame,
        `MOS Control (CHG=${chargeEnabled ? 'ON' : 'OFF'}, DSG=${dischargeEnabled ? 'ON' : 'OFF'})`
      );
    },
    [sendCommand]
  );

  const toggleSimulatedFault = useCallback(
    (bitMask: number) => {
      simulatorRef.current.toggleSimulatedFault(bitMask);
      setSimulatedFaultMask(simulatorRef.current.getSimulatedFaultMask());
      if (modeRef.current === 'simulator') {
        void sendCommand(CMD_READ_BASIC_INFO, 'Poll after fault toggle (0x03)');
      }
    },
    [sendCommand]
  );

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const next: AppSettings = {
        ...settingsRef.current,
        ...patch,
        iot: {
          ...settingsRef.current.iot,
          ...(patch.iot ?? {}),
        },
      };
      settingsRef.current = next;
      setSettings(next);
      await AsyncStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next)).catch(
        () => undefined
      );
      if (modeRef.current !== 'disconnected' && patch.pollIntervalMs) {
        startPolling();
      }
    },
    [startPolling]
  );

  const getLatestTelemetryPreview = useCallback((): BmsTelemetryPayload | null => {
    if (!basicInfoRef.current) return null;
    return buildTelemetryPayload({
      deviceId: connectedIdRef.current ?? settingsRef.current.targetMacAddress,
      macAddress: settingsRef.current.targetMacAddress,
      model: hardwareModelRef.current || 'JBD Smart BMS',
      source: modeRef.current,
      basicInfo: basicInfoRef.current,
      cellInfo: cellInfoRef.current,
    });
  }, []);

  const flushIoTQueueNow = useCallback(async () => {
    setIotStats((prev) => ({ ...prev, isSyncing: true }));
    const res = await iotServiceRef.current.flush(settingsRef.current.iot);
    setIotStats((prev) => ({
      sentCount: prev.sentCount + res.sentNow,
      queuedCount: res.remaining,
      lastSyncedAt: res.sentNow > 0 ? Date.now() : prev.lastSyncedAt,
      lastStatusText: res.error
        ? `Sync error: ${res.error}`
        : res.sentNow > 0
          ? `Uploaded ${res.sentNow} record(s)`
          : 'Queue empty',
      isSyncing: false,
    }));
  }, []);

  const testIoTEndpoint = useCallback(async () => {
    return iotServiceRef.current.testConnection(settingsRef.current.iot);
  }, []);

  // IoT Cloud background sync interval
  useEffect(() => {
    if (iotTimerRef.current) {
      clearInterval(iotTimerRef.current);
      iotTimerRef.current = null;
    }

    if (!settings.iot.enabled) {
      return;
    }

    const intervalMs = Math.max(3, settings.iot.uploadIntervalSec) * 1000;
    iotTimerRef.current = setInterval(() => {
      if (modeRef.current === 'disconnected' || !basicInfoRef.current) {
        return;
      }
      const payload = buildTelemetryPayload({
        deviceId:
          connectedIdRef.current ?? settingsRef.current.targetMacAddress,
        macAddress: settingsRef.current.targetMacAddress,
        model: hardwareModelRef.current || 'JBD Smart BMS',
        source: modeRef.current,
        basicInfo: basicInfoRef.current,
        cellInfo: cellInfoRef.current,
      });
      void (async () => {
        const queued = await iotServiceRef.current.enqueue(payload);
        setIotStats((prev) => ({ ...prev, queuedCount: queued }));
        await flushIoTQueueNow();
      })();
    }, intervalMs);

    return () => {
      if (iotTimerRef.current) {
        clearInterval(iotTimerRef.current);
        iotTimerRef.current = null;
      }
    };
  }, [
    flushIoTQueueNow,
    settings.iot.enabled,
    settings.iot.uploadIntervalSec,
  ]);

  const clearPacketLogs = useCallback(() => setPacketLogs([]), []);

  const applySyncedDriverResponse = useCallback(
    async (res: DriverSyncResponse) => {
      if (!res.found) return false;
      const patch: Partial<AppSettings> = {
        syncedDriver: {
          driverUuid: res.driverUuid,
          driverId: res.driverId,
          applicationId: res.applicationId,
          applicationStatus: res.applicationStatus,
          email: res.email,
          profilePhotoUrl: res.profilePhotoUrl || '',
          otpVerified: res.otpVerified,
          depositStatus: res.depositStatus,
          depositAmountInr: res.depositAmountInr,
          depositPaymentMethod: res.depositPaymentMethod,
          depositTransactionRef: res.depositTransactionRef,
          depositPaidAt: res.depositPaidAt,
          deliveryCompany: res.deliveryCompany,
          workingCity: res.workingCity,
          workingState: res.workingState,
          hubName: res.hubName,
          assignedVehicleId: res.assignedVehicle?.slickVehicleId,
          liveMapUrl: res.liveMapUrl,
          assignedBatteryId: res.assignedBattery?.slickBatteryId,
          assignedChargerId: res.assignedCharger?.slickChargerId,
          assignedVehicle: res.assignedVehicle || null,
          assignedBattery: res.assignedBattery || null,
          assignedCharger: res.assignedCharger || null,
          assignedZoneId: res.assignedZone?.id || res.assignedZoneId,
          assignedZone: res.assignedZone || null,
          assignedZoneIds:
            res.assignedZoneIds ||
            res.assignedZones?.map((z) => z.id) ||
            (res.assignedZone?.id ? [res.assignedZone.id] : []),
          assignedZones:
            res.assignedZones && res.assignedZones.length > 0
              ? res.assignedZones
              : res.assignedZone
                ? [res.assignedZone]
                : [],
          subscription: res.subscription || null,
          kycSummary: res.kycSummary,
          lastSyncedAt: new Date().toISOString(),
        },
      };
      if (res.fullName) patch.ownerName = res.fullName;
      if (res.mobileNumber) patch.ownerPhone = res.mobileNumber;
      patch.ownerImageUri = res.profilePhotoUrl || '';
      if (res.assignedVehicle) {
        patch.vehicleName = `${res.assignedVehicle.brand} ${res.assignedVehicle.model}`.trim();
        patch.vehiclePlate = res.assignedVehicle.registrationNumber;
        patch.vehicleImageUri = res.assignedVehicle.photoUrl || '';
      } else {
        patch.vehicleImageUri = '';
      }
      if (res.assignedBattery?.bmsMacAddress) {
        patch.targetMacAddress = res.assignedBattery.bmsMacAddress;
      } else {
        patch.targetMacAddress = '';
      }
      await updateSettings(patch);
      return true;
    },
    [updateSettings]
  );

  const syncDriverFromAdmin = useCallback(
    async (phoneOverride?: string): Promise<boolean> => {
      const targetPhone = phoneOverride || settingsRef.current.ownerPhone;
      if (!targetPhone) return false;
      const res = await fetchDriverFromSlickAdmin(
        targetPhone,
        settingsRef.current.adminSyncUrl
      );
      if (!res || !res.found) return false;
      return applySyncedDriverResponse(res);
    },
    [applySyncedDriverResponse]
  );

  const pushDriverToAdmin = useCallback(async (): Promise<boolean> => {
    const cur = settingsRef.current;
    if (!cur.ownerPhone) return false;
    const res = await pushDriverToSlickAdmin(
      {
        mobileNumber: cur.ownerPhone,
        fullName: cur.ownerName || 'Slick Rider',
        workingCity: cur.syncedDriver?.workingCity,
        deliveryCompany: cur.syncedDriver?.deliveryCompany,
      },
      cur.adminSyncUrl
    );
    if (!res || !res.found) return false;
    return applySyncedDriverResponse(res);
  }, [applySyncedDriverResponse]);

  const payDriverSubscription = useCallback(
    async (
      paymentMethod: string,
      transactionRef?: string
    ): Promise<{ ok: boolean; error?: string }> => {
      const cur = settingsRef.current;
      const sub = cur.syncedDriver?.subscription;
      if (!sub) {
        return { ok: false, error: 'No active subscription plan assigned.' };
      }
      try {
        const res = await submitDriverSubscriptionPayment({
          driverUuid: cur.syncedDriver?.driverUuid,
          driverId: cur.syncedDriver?.driverId,
          mobileNumber: cur.ownerPhone,
          subscription: sub,
          paymentMethod,
          transactionRef,
          baseUrl: cur.adminSyncUrl,
        });
        await updateSettings({
          syncedDriver: {
            ...(cur.syncedDriver || {}),
            subscription: res.subscription,
            lastSyncedAt: new Date().toISOString(),
          },
        });
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Unable to record subscription payment.',
        };
      }
    },
    [updateSettings]
  );

  // Auto-sync driver profile on startup if ownerPhone is stored
  useEffect(() => {
    if (!settings.ownerPhone) return;
    void syncDriverFromAdmin(settings.ownerPhone);
  }, [settings.ownerPhone, syncDriverFromAdmin]);

  const value = useMemo<BmsContextValue>(
    () => ({
      mode,
      status,
      statusMessage,
      authState,
      bleNativeAvailable: bleAvailability.available,
      bleNativeReason: bleAvailability.reason,
      webBleSupported: webBleAvailability.supported,
      webBleReason: webBleAvailability.reason,
      connectedDeviceId,
      connectedDeviceName,
      verifiedDeviceId,
      hardwareModel,
      basicInfo,
      lastBasicInfo,
      cellInfo,
      errorCounts,
      history,
      discoveredDevices,
      isScanning,
      packetLogs,
      settings,
      theme: LIGHT_COLORS,
      iotStats,
      simulatedFaultMask,
      startScan,
      stopScan,
      connectToBleDevice,
      connectViaWebBluetooth,
      autoConnectAssignedBattery,
      startSimulator,
      disconnect,
      refreshNow,
      setMosfetStates,
      toggleSimulatedFault,
      updateSettings,
      testIoTEndpoint,
      flushIoTQueueNow,
      clearPacketLogs,
      getLatestTelemetryPreview,
      syncDriverFromAdmin,
      pushDriverToAdmin,
      payDriverSubscription,
    }),
    [
      mode,
      status,
      statusMessage,
      authState,
      bleAvailability.available,
      bleAvailability.reason,
      webBleAvailability.supported,
      webBleAvailability.reason,
      connectedDeviceId,
      connectedDeviceName,
      verifiedDeviceId,
      hardwareModel,
      basicInfo,
      lastBasicInfo,
      cellInfo,
      errorCounts,
      history,
      discoveredDevices,
      isScanning,
      packetLogs,
      settings,
      iotStats,
      simulatedFaultMask,
      startScan,
      stopScan,
      connectToBleDevice,
      connectViaWebBluetooth,
      autoConnectAssignedBattery,
      startSimulator,
      disconnect,
      refreshNow,
      setMosfetStates,
      toggleSimulatedFault,
      updateSettings,
      testIoTEndpoint,
      flushIoTQueueNow,
      clearPacketLogs,
      getLatestTelemetryPreview,
      syncDriverFromAdmin,
      pushDriverToAdmin,
      payDriverSubscription,
    ]
  );

  return <BmsContext.Provider value={value}>{children}</BmsContext.Provider>;
};

export function useBms(): BmsContextValue {
  const ctx = useContext(BmsContext);
  if (!ctx) {
    throw new Error('useBms must be used within BmsProvider');
  }
  return ctx;
}
