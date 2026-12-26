export type BmsConnectionMode = 'disconnected' | 'ble' | 'simulator';

export type BmsConnectionStatus =
  | 'disconnected'
  | 'scanning'
  | 'connecting'
  | 'authenticating'
  | 'connected'
  | 'error';

export type AuthState =
  | 'not_authenticated'
  | 'sending_app_key'
  | 'requesting_random'
  | 'sending_password'
  | 'requesting_root_random'
  | 'sending_root_password'
  | 'authenticated';

export interface BmsProtectionFlags {
  cellOvervoltage: boolean;
  cellUndervoltage: boolean;
  packOvervoltage: boolean;
  packUndervoltage: boolean;
  chargeOvertemp: boolean;
  chargeUndertemp: boolean;
  dischargeOvertemp: boolean;
  dischargeUndertemp: boolean;
  chargeOvercurrent: boolean;
  dischargeOvercurrent: boolean;
  shortCircuit: boolean;
  icFrontendError: boolean;
  mosfetSoftwareLock: boolean;
  chargeTimeoutClose: boolean;
}

export interface BmsBasicInfo {
  totalVoltageV: number;
  currentA: number;
  powerW: number;
  residualCapacityAh: number;
  nominalCapacityAh: number;
  cycles: number;
  productionDate: string;
  balanceMask: number;
  balancingCells: number[];
  protectionMask: number;
  activeProtections: string[];
  protectionFlags: BmsProtectionFlags;
  softwareVersion: string;
  socPercent: number;
  rawOperationStatus: number;
  chargeMosEnabled: boolean;
  dischargeMosEnabled: boolean;
  heatingActive: boolean;
  factoryMode: boolean;
  is100mAUnit: boolean;
  cellCount: number;
  temperatureCount: number;
  temperaturesC: number[];
  updatedAt: number;
}

export interface BmsCellInfo {
  cellsV: number[];
  minCellV: number;
  maxCellV: number;
  avgCellV: number;
  deltaMv: number;
  minCellIndex: number;
  maxCellIndex: number;
  updatedAt: number;
}

export interface BmsErrorCounts {
  shortCircuit: number;
  chargeOvercurrent: number;
  dischargeOvercurrent: number;
  cellOvervoltage: number;
  cellUndervoltage: number;
  chargeOvertemp: number;
  chargeUndertemp: number;
  dischargeOvertemp: number;
  dischargeUndertemp: number;
  packOvervoltage: number;
  packUndervoltage: number;
  updatedAt: number;
}

export interface TelemetryHistoryPoint {
  timestamp: number;
  voltageV: number;
  currentA: number;
  powerW: number;
  socPercent: number;
}

export interface PacketLogEntry {
  id: string;
  timestamp: number;
  direction: 'TX' | 'RX' | 'INFO' | 'ERR';
  hex: string;
  label: string;
}

export interface DiscoveredBleDevice {
  id: string;
  name: string;
  rssi: number | null;
  isJbdCandidate: boolean;
  serviceUUIDs: string[];
}

export interface IoTConfig {
  enabled: boolean;
  endpointUrl: string;
  apiKey: string;
  uploadIntervalSec: number;
}

export interface IoTSyncStats {
  sentCount: number;
  queuedCount: number;
  lastSyncedAt: number | null;
  lastStatusText: string;
  isSyncing: boolean;
}

export interface SyncedAssetMedia {
  id: string;
  slot: string;
  mediaType: 'image' | 'video' | 'document';
  originalFilename?: string;
  mimeType?: string;
  url: string;
  uploadedAt?: string;
}

export interface SyncedVehicleDetails {
  id: string;
  slickVehicleId: string;
  registrationNumber: string;
  brand: string;
  model: string;
  variant?: string;
  manufacturingYear?: number;
  colour?: string;
  fuelType?: string;
  engineCapacityCc?: number;
  chassisNumber?: string;
  engineNumber?: string;
  currentOdometerKm?: number;
  isGpsInstalled?: boolean;
  hasInsurance?: boolean;
  status: string;
  photoUrl?: string;
  media?: SyncedAssetMedia[];
}

export interface SyncedBatteryDetails {
  id: string;
  slickBatteryId: string;
  brand?: string;
  model?: string;
  serialNumber: string;
  identificationNumber?: string;
  bmsMacAddress?: string;
  voltage?: string;
  capacityAh?: string;
  chemistry?: string;
  warrantyExpiryDate?: string;
  status?: string;
  photoUrl?: string;
  media?: SyncedAssetMedia[];
}

export interface SyncedChargerDetails {
  id: string;
  slickChargerId: string;
  brand?: string;
  model?: string;
  serialNumber: string;
  identificationNumber?: string;
  outputVoltage?: string;
  outputCurrent?: string;
  wattage?: string;
  warrantyExpiryDate?: string;
  status?: string;
  photoUrl?: string;
  media?: SyncedAssetMedia[];
}

export interface DriverSubscriptionInfo {
  planId: string;
  planName: string;
  frequency: 'daily' | 'weekly' | 'monthly' | 'custom';
  startDateMode?: 'today' | 'custom';
  prorationMode?: 'prorated' | 'full_cycle';
  assignedDate?: string;
  cycleStartDate: string;
  cycleEndDate: string;
  activeDays: number;
  cycleTotalDays: number;
  isProrated?: boolean;
  baseAmountInr: number;
  gstEnabled: boolean;
  gstPercent: number;
  gstAmountInr: number;
  totalAmountInr: number;
  gracePeriodHours: number;
  graceEndsAt?: string;
  penaltyType?: 'percentage' | 'fixed';
  penaltyValue?: number;
  penaltyFrequency?: 'one_time' | 'per_day';
  penaltyAmountInr: number;
  finalPayableInr: number;
  paymentStatus: 'Pending' | 'Paid' | 'Overdue' | 'Waived';
  paymentMethod?: string;
  transactionRef?: string;
  paidAt?: string;
  cycleScheduleLabel?: string;
  updatedAt?: string;
}

export interface SyncedDriverInfo {
  driverUuid?: string;
  driverId?: string;
  applicationId?: string;
  applicationStatus?: string;
  email?: string;
  profilePhotoUrl?: string;
  otpVerified?: boolean;
  depositStatus?: string;
  depositAmountInr?: number;
  depositPaymentMethod?: string;
  depositTransactionRef?: string;
  depositPaidAt?: string;
  deliveryCompany?: string;
  workingCity?: string;
  workingState?: string;
  hubName?: string;
  assignedVehicleId?: string;
  liveMapUrl?: string;
  assignedBatteryId?: string;
  assignedChargerId?: string;
  assignedVehicle?: SyncedVehicleDetails | null;
  assignedBattery?: SyncedBatteryDetails | null;
  assignedCharger?: SyncedChargerDetails | null;
  assignedZoneId?: string;
  assignedZone?: SyncedZoneInfo | null;
  assignedZoneIds?: string[];
  assignedZones?: SyncedZoneInfo[];
  subscription?: DriverSubscriptionInfo | null;
  kycSummary?: {
    verified: number;
    uploaded: number;
    pending: number;
    rejected: number;
    total: number;
  };
  lastSyncedAt?: string;
}

export interface ZonePinArea {
  pinCode: string;
  city: string;
  state: string;
  centerLat: number;
  centerLng: number;
  polygons: number[][][];
}

export interface SyncedZoneInfo {
  id: string;
  code: string;
  name: string;
  city?: string;
  state?: string;
  pincodes: string[];
  areas: ZonePinArea[];
  centerLat: number;
  centerLng: number;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type DriverRequestKind = 'service' | 'leave' | 'issue';
export type DriverRequestStatus =
  | 'Pending'
  | 'Approved'
  | 'Scheduled'
  | 'In Progress'
  | 'Completed'
  | 'Rejected';

export type LeaveOdoStage =
  | 'before_required'
  | 'before_submitted'
  | 'after_required'
  | 'after_submitted'
  | 'approved_no_bill';

export interface DriverRequestItem {
  id: string;
  kind: DriverRequestKind;
  driverId?: string;
  slickDriverId?: string;
  driverName?: string;
  driverPhone?: string;
  driverEmail?: string;
  vehicleRegNo?: string;
  title: string;
  details?: string;
  fromDate?: string;
  toDate?: string;
  issuePhotoUrl?: string;
  issuePhotoPath?: string;
  voiceNoteUrl?: string;
  voiceNotePath?: string;
  voiceDurationSec?: number;
  scheduledDate?: string;
  scheduledTime?: string;
  assignedAgentName?: string;
  assignedAgentPhone?: string;
  odoStage?: LeaveOdoStage;
  beforeOdoPhotoUrl?: string;
  beforeOdoKm?: number;
  beforeOdoSubmittedAt?: string;
  afterOdoPhotoUrl?: string;
  afterOdoKm?: number;
  afterOdoSubmittedAt?: string;
  deductedAmountInr?: number;
  status: DriverRequestStatus;
  adminNote?: string;
  reviewedAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface AppSettings {
  targetMacAddress: string;
  blePassword: string;
  pollIntervalMs: number;
  temperatureUnit: 'C' | 'F';
  themeMode: 'dark' | 'light';
  fullRangeKm: number;
  energyTariffPerKwh: number;
  vehicleName: string;
  vehiclePlate: string;
  vehicleImageUri: string;
  ownerName: string;
  ownerPhone: string;
  ownerImageUri?: string;
  adminSyncUrl?: string;
  syncedDriver?: SyncedDriverInfo | null;
  iot: IoTConfig;
}

export interface BmsTelemetryPayload {
  deviceId: string;
  macAddress: string;
  model: string;
  source: BmsConnectionMode;
  timestamp: string;
  pack: {
    voltageV: number;
    currentA: number;
    powerW: number;
    socPercent: number;
    residualCapacityAh: number;
    nominalCapacityAh: number;
    cycles: number;
    chargeMosEnabled: boolean;
    dischargeMosEnabled: boolean;
    heatingActive: boolean;
  };
  cells: {
    count: number;
    voltagesV: number[];
    minV: number;
    maxV: number;
    deltaMv: number;
    balancingCells: number[];
  } | null;
  temperaturesC: number[];
  activeProtections: string[];
}
