import { Platform } from 'react-native';
import { uint8ArrayToBase64 } from '../protocol/jbdProtocol';
import { refreshSubscriptionPenalty } from './subscriptionPenalty';
import {
  DriverRequestItem,
  DriverSubscriptionInfo,
  SyncedAssetMedia,
  SyncedBatteryDetails,
  SyncedChargerDetails,
  SyncedDriverInfo,
  SyncedVehicleDetails,
} from '../protocol/types';

export const DEFAULT_ADMIN_SYNC_URL = '';

export const SUPABASE_URL = 'https://iumkeauihechqvndhdde.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_zx1oOtOhYm8bE_d6BVE15A_LVfasD_P';

const fallbackOtpSessions = new Map<
  string,
  { sessionId: string; apiKey: string; driver: DriverSyncResponse }
>();

export function isLocalOrLanUrl(url?: string): boolean {
  const target = (url || '').trim();
  if (!target) return true;
  return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})(:|\/|$)/i.test(
    target
  );
}

export function resolveCloudAdminBaseUrl(baseUrl?: string): string | null {
  const trimmed = (baseUrl || DEFAULT_ADMIN_SYNC_URL).trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  if (Platform.OS !== 'web' && isLocalOrLanUrl(trimmed)) {
    return null;
  }
  return trimmed;
}

function makeRazorpayAuthHeader(keyId: string, keySecret: string): string {
  const raw = `${keyId}:${keySecret}`;
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    bytes[i] = raw.charCodeAt(i);
  }
  return `Basic ${uint8ArrayToBase64(bytes)}`;
}

async function fetchCloudRazorpayConfig(): Promise<{
  keyId: string;
  keySecret: string;
} | null> {
  const rows = await sbRest<Array<Record<string, unknown>>>(
    'deposit_settings?id=eq.razorpay_config&select=instructions&limit=1'
  );
  if (!rows || rows.length === 0 || !rows[0].instructions) return null;
  try {
    const parsed = JSON.parse(String(rows[0].instructions)) as {
      keyId?: string;
      keySecret?: string;
    };
    if (parsed?.keyId && parsed?.keySecret) {
      return {
        keyId: String(parsed.keyId).trim(),
        keySecret: String(parsed.keySecret).trim(),
      };
    }
  } catch {
    // Ignore parse error
  }
  return null;
}

export interface DriverSyncResponse extends SyncedDriverInfo {
  found: boolean;
  fullName?: string;
  mobileNumber?: string;
  profilePhotoUrl?: string;
  assignedVehicle?: SyncedVehicleDetails | null;
  assignedBattery?: SyncedBatteryDetails | null;
  assignedCharger?: SyncedChargerDetails | null;
  updatedAt?: string;
}

async function fetchCloudOtpConfig(): Promise<{
  apiKey: string;
  templateName: string;
} | null> {
  const rows = await sbRest<Array<Record<string, unknown>>>(
    'deposit_settings?id=eq.otp_config&select=instructions&limit=1'
  );
  if (!rows || rows.length === 0 || !rows[0].instructions) return null;
  try {
    const parsed = JSON.parse(String(rows[0].instructions)) as {
      apiKey?: string;
      templateName?: string;
    };
    if (parsed?.apiKey) {
      return {
        apiKey: String(parsed.apiKey).trim(),
        templateName: String(parsed.templateName || '').trim(),
      };
    }
  } catch {
    // Ignore parse error
  }
  return null;
}

export async function sendDriverAppOtp(
  phoneDigits: string,
  baseUrl?: string
): Promise<{ ok: boolean; error?: string; message?: string }> {
  const cleanDigits = phoneDigits.replace(/\D/g, '').slice(-10);
  if (cleanDigits.length !== 10) {
    return { ok: false, error: 'Enter a valid 10-digit mobile number.' };
  }

  // 1. Try configured remote Slick Admin API if present
  const apiBase = resolveCloudAdminBaseUrl(baseUrl);
  if (apiBase) {
    const url = `${apiBase}/api/auth/driver-otp/send`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobileNumber: cleanDigits }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        message?: string;
      };
      if (!res.ok) {
        return {
          ok: false,
          error: json.error || 'Unable to send OTP. Ensure your number is registered in Slick Admin.',
        };
      }
      fallbackOtpSessions.delete(cleanDigits);
      return { ok: true, message: json.message };
    } catch {
      // Fall back to direct Supabase check + 2Factor HTTPS API (works on mobile 4G/5G anywhere)
    }
  }

  try {
    const sbDriver = await fetchDriverFromSupabase(cleanDigits);
    if (!sbDriver || !sbDriver.found) {
      return {
        ok: false,
        error: 'Mobile number is not registered in Slick Admin. Complete driver onboarding in Slick Admin first.',
      };
    }

    const cfg = await fetchCloudOtpConfig();
    if (!cfg?.apiKey) {
      return {
        ok: false,
        error: '2Factor SMS gateway is not synced yet. Ensure Slick Admin server has started once.',
      };
    }

    const endpoint = cfg.templateName
      ? `https://2factor.in/API/V1/${encodeURIComponent(cfg.apiKey)}/SMS/+91${cleanDigits}/AUTOGEN/${encodeURIComponent(cfg.templateName)}`
      : `https://2factor.in/API/V1/${encodeURIComponent(cfg.apiKey)}/SMS/+91${cleanDigits}/AUTOGEN`;

    const tfRes = await fetch(endpoint);
    const tfJson = (await tfRes.json().catch(() => ({}))) as {
      Status?: string;
      Details?: string;
    };
    if (!tfRes.ok || tfJson.Status !== 'Success' || !tfJson.Details) {
      return {
        ok: false,
        error: tfJson.Details || '2Factor SMS gateway failed to send OTP.',
      };
    }

    fallbackOtpSessions.set(cleanDigits, {
      sessionId: String(tfJson.Details),
      apiKey: cfg.apiKey,
      driver: sbDriver,
    });

    return {
      ok: true,
      message: `SMS OTP sent to +91 ${cleanDigits}`,
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Unable to send OTP (${err.message}). Check internet connection.`
          : 'Unable to send OTP. Check internet connection.',
    };
  }
}

export async function verifyDriverAppOtp(
  phoneDigits: string,
  otp: string,
  baseUrl?: string
): Promise<{ verified: boolean; error?: string; driver?: DriverSyncResponse | null }> {
  const cleanDigits = phoneDigits.replace(/\D/g, '').slice(-10);
  const code = otp.trim();

  // 1. If OTP was sent via cloud HTTPS fallback, verify directly with 2Factor HTTPS
  const cloudSession = fallbackOtpSessions.get(cleanDigits);
  if (cloudSession) {
    try {
      const verifyUrl = `https://2factor.in/API/V1/${encodeURIComponent(cloudSession.apiKey)}/SMS/VERIFY/${encodeURIComponent(cloudSession.sessionId)}/${encodeURIComponent(code)}`;
      const tfRes = await fetch(verifyUrl);
      const tfJson = (await tfRes.json().catch(() => ({}))) as {
        Status?: string;
        Details?: string;
      };
      if (tfRes.ok && tfJson.Status === 'Success') {
        fallbackOtpSessions.delete(cleanDigits);
        return { verified: true, driver: cloudSession.driver };
      }
      return {
        verified: false,
        error: tfJson.Details || 'Invalid or expired OTP.',
      };
    } catch {
      return {
        verified: false,
        error: 'Unable to verify OTP. Check internet connection.',
      };
    }
  }

  // 2. Otherwise verify via configured remote Slick Admin API (if set)
  const apiBase = resolveCloudAdminBaseUrl(baseUrl);
  if (!apiBase) {
    return {
      verified: false,
      error: 'OTP session expired. Please tap Resend OTP.',
    };
  }
  const url = `${apiBase}/api/auth/driver-otp/verify`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobileNumber: cleanDigits, otp: code }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const json = (await res.json().catch(() => ({}))) as {
      verified?: boolean;
      error?: string;
      driver?: DriverSyncResponse | null;
    };
    if (!res.ok || !json.verified) {
      return {
        verified: false,
        error: json.error || 'Invalid or expired OTP.',
      };
    }
    return { verified: true, driver: json.driver || null };
  } catch {
    return {
      verified: false,
      error: 'Cannot reach Slick Admin server to verify OTP.',
    };
  }
}

async function sbRest<T>(
  path: string,
  init?: RequestInit,
  timeoutMs = 8000
): Promise<T | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
        ...(init?.headers || {}),
      },
      ...init,
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function createSupabaseSignedUrl(
  bucket: string,
  storagePath?: unknown
): Promise<string | undefined> {
  if (!storagePath || typeof storagePath !== 'string') return undefined;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const encodedPath = storagePath
      .split('/')
      .map((part) => encodeURIComponent(part))
      .join('/');
    const res = await fetch(
      `${SUPABASE_URL}/storage/v1/object/sign/${bucket}/${encodedPath}`,
      {
        method: 'POST',
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ expiresIn: 3600 }),
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
    if (!res.ok) return undefined;
    const data = (await res.json()) as { signedURL?: string; signedUrl?: string };
    const signedPath = data?.signedURL || data?.signedUrl;
    if (!signedPath) return undefined;
    return signedPath.startsWith('http')
      ? signedPath
      : `${SUPABASE_URL}/storage/v1${signedPath}`;
  } catch {
    return undefined;
  }
}

async function hydrateSupabaseMediaList(
  bucket: string,
  rows: unknown,
  excludeInsurance = false
): Promise<SyncedAssetMedia[]> {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const filtered = (rows as Array<Record<string, unknown>>).filter(
    (m) =>
      m &&
      typeof m.storage_path === 'string' &&
      (!excludeInsurance || m.slot !== 'insurance_document')
  );
  const signed = await Promise.all(
    filtered.map(async (m): Promise<SyncedAssetMedia | null> => {
      const url = await createSupabaseSignedUrl(bucket, m.storage_path);
      if (!url) return null;
      const rawType = String(m.media_type || 'image');
      const mediaType: SyncedAssetMedia['mediaType'] =
        rawType === 'video' ? 'video' : rawType === 'document' ? 'document' : 'image';
      return {
        id: String(m.id),
        slot: String(m.slot || 'photo'),
        mediaType,
        originalFilename: m.original_filename ? String(m.original_filename) : undefined,
        mimeType: m.mime_type ? String(m.mime_type) : undefined,
        url,
        uploadedAt: m.uploaded_at ? String(m.uploaded_at) : undefined,
      };
    })
  );
  return signed.filter((item): item is SyncedAssetMedia => item !== null);
}

async function fetchDriverFromSupabase(cleanDigits: string): Promise<DriverSyncResponse | null> {
  const formatted = encodeURIComponent(`+91 ${cleanDigits}`);
  let rows = await sbRest<Array<Record<string, unknown>>>(
    `drivers?mobile_number=eq.${formatted}&select=*,driver_documents(*)&limit=1`
  );
  if (!rows || rows.length === 0) {
    rows = await sbRest<Array<Record<string, unknown>>>(
      `drivers?mobile_number=ilike.*${encodeURIComponent(cleanDigits)}&select=*,driver_documents(*)&limit=1`
    );
  }
  if (!rows || rows.length === 0) return null;
  const d = rows[0];

  let assignedVehicle: SyncedVehicleDetails | null = null;
  if (d.assigned_vehicle_id) {
    const vRows = await sbRest<Array<Record<string, unknown>>>(
      `vehicles?id=eq.${d.assigned_vehicle_id}&select=*,vehicle_media(*)&limit=1`
    );
    const v = vRows?.[0];
    if (v) {
      const media = await hydrateSupabaseMediaList('vehicle-media', v.vehicle_media, true);
      assignedVehicle = {
        id: String(v.id),
        slickVehicleId: String(v.slick_vehicle_id),
        registrationNumber: String(v.registration_number),
        brand: String(v.brand),
        model: String(v.model),
        variant: v.variant ? String(v.variant) : undefined,
        manufacturingYear: v.manufacturing_year ? Number(v.manufacturing_year) : undefined,
        colour: v.colour ? String(v.colour) : undefined,
        fuelType: v.fuel_type ? String(v.fuel_type) : undefined,
        engineCapacityCc: v.engine_capacity_cc ? Number(v.engine_capacity_cc) : undefined,
        chassisNumber: v.chassis_number ? String(v.chassis_number) : undefined,
        engineNumber: v.engine_number ? String(v.engine_number) : undefined,
        currentOdometerKm: v.current_odometer_km ? Number(v.current_odometer_km) : 0,
        isGpsInstalled: Boolean(v.is_gps_installed),
        hasInsurance: Boolean(v.has_insurance),
        status: String(v.status),
        photoUrl: media.find((m) => m.mediaType === 'image')?.url,
        media,
      };
    }
  }

  let assignedBattery: SyncedBatteryDetails | null = null;
  if (d.assigned_battery_id) {
    const bRows = await sbRest<Array<Record<string, unknown>>>(
      `batteries?id=eq.${d.assigned_battery_id}&select=*,battery_media(*)&limit=1`
    );
    const b = bRows?.[0];
    if (b) {
      const media = await hydrateSupabaseMediaList('battery-media', b.battery_media, false);
      assignedBattery = {
        id: String(b.id),
        slickBatteryId: String(b.slick_battery_id),
        brand: b.brand ? String(b.brand) : undefined,
        model: b.model ? String(b.model) : undefined,
        serialNumber: String(b.serial_number),
        identificationNumber: b.identification_number ? String(b.identification_number) : undefined,
        bmsMacAddress: b.bms_mac_address ? String(b.bms_mac_address) : undefined,
        voltage: b.voltage ? String(b.voltage) : undefined,
        capacityAh: b.capacity_ah ? String(b.capacity_ah) : undefined,
        chemistry: b.chemistry ? String(b.chemistry) : undefined,
        warrantyExpiryDate: b.warranty_expiry_date ? String(b.warranty_expiry_date) : undefined,
        status: b.status ? String(b.status) : undefined,
        photoUrl: media.find((m) => m.mediaType === 'image')?.url,
        media,
      };
    }
  }

  let assignedCharger: SyncedChargerDetails | null = null;
  if (d.assigned_charger_id) {
    const cRows = await sbRest<Array<Record<string, unknown>>>(
      `chargers?id=eq.${d.assigned_charger_id}&select=*,charger_media(*)&limit=1`
    );
    const c = cRows?.[0];
    if (c) {
      const media = await hydrateSupabaseMediaList('charger-media', c.charger_media, false);
      assignedCharger = {
        id: String(c.id),
        slickChargerId: String(c.slick_charger_id),
        brand: c.brand ? String(c.brand) : undefined,
        model: c.model ? String(c.model) : undefined,
        serialNumber: String(c.serial_number),
        identificationNumber: c.identification_number ? String(c.identification_number) : undefined,
        outputVoltage: c.output_voltage ? String(c.output_voltage) : undefined,
        outputCurrent: c.output_current ? String(c.output_current) : undefined,
        wattage: c.wattage ? String(c.wattage) : undefined,
        warrantyExpiryDate: c.warranty_expiry_date ? String(c.warranty_expiry_date) : undefined,
        status: c.status ? String(c.status) : undefined,
        photoUrl: media.find((m) => m.mediaType === 'image')?.url,
        media,
      };
    }
  }

  const docs = (d.driver_documents || []) as Array<Record<string, unknown>>;
  const selfieDoc = docs.find(
    (x) => x.doc_type === 'profile_selfie' && typeof x.storage_path === 'string' && x.storage_path
  );
  const profilePhotoStoragePath =
    (typeof d.profile_photo_path === 'string' && d.profile_photo_path) ||
    (selfieDoc ? String(selfieDoc.storage_path) : undefined);
  const profilePhotoUrl = profilePhotoStoragePath
    ? await createSupabaseSignedUrl('driver-documents', profilePhotoStoragePath)
    : undefined;

  const kycSummary = {
    verified: docs.filter((x) => x.verification_status === 'Verified').length,
    uploaded: docs.filter(
      (x) =>
        x.verification_status === 'Uploaded' ||
        x.verification_status === 'Under Verification'
    ).length,
    pending: docs.filter((x) => x.verification_status === 'Not Uploaded').length,
    rejected: docs.filter((x) => x.verification_status === 'Rejected').length,
    total: docs.length || 6,
  };

  let assignedZones: NonNullable<DriverSyncResponse['assignedZones']> = [];
  try {
    const zRows = await sbRest<Array<Record<string, unknown>>>(
      'deposit_settings?id=eq.driver_zones&select=instructions&limit=1'
    );
    const rawZoneData = zRows?.[0]?.instructions;
    const parsedZoneStore =
      typeof rawZoneData === 'string'
        ? (JSON.parse(rawZoneData) as {
            zones?: NonNullable<DriverSyncResponse['assignedZones']>;
            assignments?: Record<string, string | string[]>;
          })
        : (rawZoneData as {
            zones?: NonNullable<DriverSyncResponse['assignedZones']>;
            assignments?: Record<string, string | string[]>;
          } | null);
    if (parsedZoneStore && Array.isArray(parsedZoneStore.zones)) {
      const toList = (v?: string | string[] | null): string[] => {
        if (Array.isArray(v)) return v.map((x) => String(x || '').trim()).filter(Boolean);
        const s = String(v || '').trim();
        return s ? [s] : [];
      };
      const assignments = parsedZoneStore.assignments || {};
      const driverKey = String(d.id || '');
      const phoneKey = `phone:${cleanDigits}`;
      const matchedIds = Array.from(
        new Set([...toList(assignments[driverKey]), ...toList(assignments[phoneKey])])
      );
      if (matchedIds.length > 0) {
        const zonesById = new Map(parsedZoneStore.zones.map((z) => [z.id, z]));
        assignedZones = matchedIds
          .map((id) => zonesById.get(id))
          .filter((z): z is NonNullable<DriverSyncResponse['assignedZone']> => Boolean(z));
      }
    }
  } catch {
    // Ignore zone lookup error
  }
  const assignedZone = assignedZones[0] || null;

  return {
    found: true,
    driverUuid: String(d.id),
    driverId: String(d.slick_driver_id),
    applicationId: String(d.application_id),
    fullName: String(d.full_name),
    mobileNumber: String(d.mobile_number),
    email: d.email ? String(d.email) : undefined,
    profilePhotoUrl,
    otpVerified: d.otp_verified !== undefined ? Boolean(d.otp_verified) : undefined,
    applicationStatus: String(d.application_status),
    depositStatus: d.deposit_status ? String(d.deposit_status) : 'Pending',
    depositAmountInr: d.deposit_amount_inr ? Number(d.deposit_amount_inr) : 5000,
    depositPaymentMethod: d.deposit_payment_method
      ? String(d.deposit_payment_method)
      : undefined,
    depositTransactionRef: d.deposit_transaction_ref
      ? String(d.deposit_transaction_ref)
      : undefined,
    depositPaidAt: d.deposit_paid_at ? String(d.deposit_paid_at) : undefined,
    deliveryCompany: d.delivery_company ? String(d.delivery_company) : undefined,
    workingCity: d.working_city ? String(d.working_city) : undefined,
    workingState: d.working_state ? String(d.working_state) : undefined,
    hubName: d.hub_name ? String(d.hub_name) : undefined,
    assignedVehicleId: assignedVehicle?.slickVehicleId,
    liveMapUrl: d.live_map_url ? String(d.live_map_url) : undefined,
    assignedBatteryId: assignedBattery?.slickBatteryId,
    assignedChargerId: assignedCharger?.slickChargerId,
    assignedVehicle,
    assignedBattery,
    assignedCharger,
    assignedZoneId: assignedZone?.id,
    assignedZone,
    assignedZoneIds: assignedZones.map((z) => z.id),
    assignedZones,
    subscription: refreshSubscriptionPenalty(
      (d.subscription as DriverSubscriptionInfo) || null
    ),
    kycSummary,
    updatedAt: String(d.updated_at || new Date().toISOString()),
  };
}

export async function fetchDriverFromSlickAdmin(
  phone: string,
  baseUrl?: string
): Promise<DriverSyncResponse | null> {
  const cleanDigits = phone.replace(/\D/g, '').slice(-10);
  if (cleanDigits.length !== 10) return null;

  // Query Supabase directly first (works across mobile 4G/5G and web)
  const sbRes = await fetchDriverFromSupabase(cleanDigits);

  // Also check configured remote Slick Admin API if present
  let apiRes: DriverSyncResponse | null = null;
  const apiBase = resolveCloudAdminBaseUrl(baseUrl);
  if (apiBase) {
    const url = `${apiBase}/api/sync/driver?phone=${encodeURIComponent(cleanDigits)}`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const json = (await res.json()) as DriverSyncResponse;
        if (json?.found) apiRes = json;
      }
    } catch {
      // Ignore unreachable remote API
    }
  }

  if (sbRes && apiRes) {
    const mergeAsset = <T extends { photoUrl?: string; media?: SyncedAssetMedia[] }>(
      sbAsset?: T | null,
      apiAsset?: T | null
    ): T | null => {
      if (!sbAsset && !apiAsset) return null;
      if (!sbAsset) return apiAsset ?? null;
      if (!apiAsset) return sbAsset;
      const mergedMedia =
        sbAsset.media && sbAsset.media.length > 0 ? sbAsset.media : apiAsset.media;
      return {
        ...apiAsset,
        ...sbAsset,
        photoUrl: sbAsset.photoUrl || apiAsset.photoUrl,
        media: mergedMedia,
      };
    };

    return {
      ...apiRes,
      ...sbRes,
      email: sbRes.email || apiRes.email || undefined,
      profilePhotoUrl: sbRes.profilePhotoUrl || apiRes.profilePhotoUrl || undefined,
      liveMapUrl: sbRes.liveMapUrl || apiRes.liveMapUrl || '',
      subscription: refreshSubscriptionPenalty(
        (() => {
          const sbSub = sbRes.subscription || null;
          const apiSub = apiRes.subscription || null;
          if (!sbSub) return apiSub;
          if (!apiSub) return sbSub;
          const sbUpdated = sbSub.updatedAt ? new Date(sbSub.updatedAt).getTime() : 0;
          const apiUpdated = apiSub.updatedAt ? new Date(apiSub.updatedAt).getTime() : 0;
          if (apiUpdated > sbUpdated) return apiSub;
          if (sbUpdated > apiUpdated) return sbSub;
          return apiSub;
        })()
      ),
      assignedVehicle: mergeAsset(sbRes.assignedVehicle, apiRes.assignedVehicle),
      assignedBattery: mergeAsset(sbRes.assignedBattery, apiRes.assignedBattery),
      assignedCharger: mergeAsset(sbRes.assignedCharger, apiRes.assignedCharger),
      assignedZoneId:
        sbRes.assignedZone?.id ||
        apiRes.assignedZone?.id ||
        sbRes.assignedZoneId ||
        apiRes.assignedZoneId,
      assignedZone: sbRes.assignedZone || apiRes.assignedZone || null,
      assignedZoneIds:
        sbRes.assignedZones && sbRes.assignedZones.length > 0
          ? sbRes.assignedZones.map((z) => z.id)
          : apiRes.assignedZones && apiRes.assignedZones.length > 0
            ? apiRes.assignedZones.map((z) => z.id)
            : sbRes.assignedZoneIds || apiRes.assignedZoneIds || [],
      assignedZones:
        sbRes.assignedZones && sbRes.assignedZones.length > 0
          ? sbRes.assignedZones
          : apiRes.assignedZones && apiRes.assignedZones.length > 0
            ? apiRes.assignedZones
            : sbRes.assignedZone
              ? [sbRes.assignedZone]
              : apiRes.assignedZone
                ? [apiRes.assignedZone]
                : [],
    };
  }
  return sbRes || apiRes;
}

export async function pushDriverToSlickAdmin(
  payload: {
    mobileNumber: string;
    fullName: string;
    workingCity?: string;
    deliveryCompany?: string;
  },
  baseUrl?: string
): Promise<DriverSyncResponse | null> {
  const cleanDigits = payload.mobileNumber.replace(/\D/g, '').slice(-10);
  if (cleanDigits.length !== 10) return null;

  const apiBase = resolveCloudAdminBaseUrl(baseUrl);
  if (apiBase) {
    const url = `${apiBase}/api/sync/driver`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) return (await res.json()) as DriverSyncResponse;
    } catch {
      // Fallback below
    }
  }

  const formattedPhone = `+91 ${cleanDigits}`;
  let existing = await sbRest<Array<Record<string, unknown>>>(
    `drivers?mobile_number=eq.${encodeURIComponent(formattedPhone)}&select=id&limit=1`
  );
  if (!existing || existing.length === 0) {
    existing = await sbRest<Array<Record<string, unknown>>>(
      `drivers?mobile_number=ilike.*${encodeURIComponent(cleanDigits)}&select=id&limit=1`
    );
  }
  if (existing && existing.length > 0) {
    await sbRest(`drivers?id=eq.${existing[0].id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        full_name: payload.fullName,
        working_city: payload.workingCity || null,
        delivery_company: payload.deliveryCompany || null,
        last_app_sync_at: new Date().toISOString(),
      }),
    });
    return fetchDriverFromSupabase(cleanDigits);
  }
  return null;
}

async function findDriverRowInSupabase(params: {
  driverUuid?: string;
  cleanDigits: string;
  select?: string;
}): Promise<Record<string, unknown> | null> {
  const selectCols = params.select || 'id,email,subscription';
  if (params.driverUuid) {
    const byId = await sbRest<Array<Record<string, unknown>>>(
      `drivers?id=eq.${encodeURIComponent(params.driverUuid)}&select=${selectCols}&limit=1`
    );
    if (byId && byId.length > 0) return byId[0];
  }
  if (params.cleanDigits.length === 10) {
    const formattedPhone = `+91 ${params.cleanDigits}`;
    const byExact = await sbRest<Array<Record<string, unknown>>>(
      `drivers?mobile_number=eq.${encodeURIComponent(formattedPhone)}&select=${selectCols}&limit=1`
    );
    if (byExact && byExact.length > 0) return byExact[0];
    const byLike = await sbRest<Array<Record<string, unknown>>>(
      `drivers?mobile_number=ilike.*${encodeURIComponent(params.cleanDigits)}&select=${selectCols}&limit=1`
    );
    if (byLike && byLike.length > 0) return byLike[0];
  }
  return null;
}

export async function submitDriverSubscriptionPayment(params: {
  driverUuid?: string;
  driverId?: string;
  mobileNumber: string;
  subscription: DriverSubscriptionInfo;
  paymentMethod: string;
  transactionRef?: string;
  baseUrl?: string;
}): Promise<{ ok: boolean; subscription: DriverSubscriptionInfo }> {
  const cleanDigits = params.mobileNumber.replace(/\D/g, '').slice(-10);
  const now = new Date().toISOString();
  const paidSub: DriverSubscriptionInfo = {
    ...params.subscription,
    paymentStatus: 'Paid',
    paymentMethod: params.paymentMethod || 'UPI',
    transactionRef: params.transactionRef || '',
    paidAt: now,
    updatedAt: now,
  };

  // Try configured remote Slick Admin API if present
  const lookupId = params.driverUuid || params.driverId || cleanDigits;
  const apiBase = resolveCloudAdminBaseUrl(params.baseUrl);
  if (lookupId && apiBase) {
    const url = `${apiBase}/api/drivers/${encodeURIComponent(lookupId)}/subscription/payment`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'pay',
          mobileNumber: params.mobileNumber,
          paymentMethod: params.paymentMethod,
          transactionRef: params.transactionRef || '',
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const json = (await res.json()) as {
          ok?: boolean;
          subscription?: DriverSubscriptionInfo;
        };
        if (json.subscription) {
          return { ok: true, subscription: json.subscription };
        }
      }
    } catch {
      // Fall back to Supabase REST
    }
  }

  // Cloud update directly in Supabase
  const row = await findDriverRowInSupabase({
    driverUuid: params.driverUuid,
    cleanDigits,
    select: 'id',
  });
  if (row?.id) {
    await sbRest(`drivers?id=eq.${encodeURIComponent(String(row.id))}`, {
      method: 'PATCH',
      body: JSON.stringify({
        subscription: paidSub,
        last_app_sync_at: now,
      }),
    });
  }

  return { ok: true, subscription: paidSub };
}

export async function createSubscriptionRazorpayLink(params: {
  driverUuid?: string;
  driverId?: string;
  mobileNumber: string;
  driverName?: string;
  planName?: string;
  amountInr: number;
  targetSubscription?: DriverSubscriptionInfo | null;
  baseUrl?: string;
}): Promise<{
  ok: boolean;
  paymentLinkId?: string;
  shortUrl?: string;
  amountInr?: number;
  error?: string;
}> {
  const cleanDigits = params.mobileNumber.replace(/\D/g, '').slice(-10);
  const lookupId = params.driverUuid || params.driverId || cleanDigits;
  if (!lookupId) {
    return { ok: false, error: 'Driver account is not synced yet.' };
  }

  // 1. Try configured remote Slick Admin API if present (never localhost/LAN on mobile)
  const apiBase = resolveCloudAdminBaseUrl(params.baseUrl);
  if (apiBase) {
    const url = `${apiBase}/api/drivers/${encodeURIComponent(lookupId)}/subscription/razorpay-link`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mobileNumber: params.mobileNumber,
          driverName: params.driverName || 'Slick Driver',
          planName: params.planName || 'Subscription',
          amountInr: params.amountInr,
          targetSubscription: params.targetSubscription || undefined,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        paymentLinkId?: string;
        shortUrl?: string;
        amountInr?: number;
        error?: string;
      };
      if (res.ok && json.shortUrl) {
        return {
          ok: true,
          paymentLinkId: json.paymentLinkId,
          shortUrl: json.shortUrl,
          amountInr: json.amountInr,
        };
      }
    } catch {
      // Fall back to direct Razorpay cloud checkout below
    }
  }

  // 2. Direct Razorpay Cloud Checkout (works on mobile 4G/5G anywhere)
  try {
    const cfg = await fetchCloudRazorpayConfig();
    if (!cfg) {
      return {
        ok: false,
        error: 'Unable to load Razorpay config from cloud. Check your internet connection and try again.',
      };
    }

    const sbRow = await findDriverRowInSupabase({
      driverUuid: params.driverUuid,
      cleanDigits,
      select: 'id,email',
    });
    const resolvedDriverId = sbRow?.id ? String(sbRow.id) : lookupId;
    const driverName = (params.driverName || 'Slick Driver').trim();
    const driverEmail = sbRow?.email ? String(sbRow.email).trim() : '';
    const planName = (params.planName || 'Subscription').trim();
    const referenceId = `slksub_${resolvedDriverId.replace(/[^a-zA-Z0-9]/g, '').slice(-10)}_${Date.now()}`.slice(0, 40);

    const customer: Record<string, string> = { name: driverName };
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(driverEmail)) {
      customer.email = driverEmail;
    }
    if (cleanDigits.length === 10) {
      customer.contact = `+91${cleanDigits}`;
    }

    const rzpRes = await fetch('https://api.razorpay.com/v1/payment_links', {
      method: 'POST',
      headers: {
        Authorization: makeRazorpayAuthHeader(cfg.keyId, cfg.keySecret),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: Math.round(params.amountInr * 100),
        currency: 'INR',
        accept_partial: false,
        reference_id: referenceId,
        description: `Slick Driver ${planName} Subscription — ${driverName}`,
        customer,
        notify: { sms: false, email: false },
        reminder_enable: false,
        notes: {
          kind: 'subscription',
          driver_id: resolvedDriverId,
          mobile_number: cleanDigits,
          plan_name: planName,
          amount_inr: String(params.amountInr),
        },
      }),
    });

    const rzpJson = (await rzpRes.json().catch(() => ({}))) as {
      id?: string;
      short_url?: string;
      error?: { description?: string };
    };

    if (!rzpRes.ok || !rzpJson.short_url || !rzpJson.id) {
      return {
        ok: false,
        error:
          rzpJson?.error?.description || 'Unable to start Razorpay checkout.',
      };
    }

    return {
      ok: true,
      paymentLinkId: rzpJson.id,
      shortUrl: rzpJson.short_url,
      amountInr: params.amountInr,
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Unable to start payment (${err.message}). Check internet connection.`
          : 'Unable to start Razorpay payment. Check internet connection.',
    };
  }
}

export async function checkSubscriptionRazorpayStatus(params: {
  driverUuid?: string;
  driverId?: string;
  mobileNumber: string;
  paymentLinkId: string;
  targetSubscription?: DriverSubscriptionInfo | null;
  baseUrl?: string;
}): Promise<{
  paid: boolean;
  status?: string;
  paymentId?: string;
  subscription?: DriverSubscriptionInfo | null;
  error?: string;
}> {
  const cleanDigits = params.mobileNumber.replace(/\D/g, '').slice(-10);
  const lookupId = params.driverUuid || params.driverId || cleanDigits;

  // 1. Try configured remote Slick Admin API if present
  const apiBase = resolveCloudAdminBaseUrl(params.baseUrl);
  if (apiBase) {
    const url = `${apiBase}/api/drivers/${encodeURIComponent(lookupId)}/subscription/razorpay-status`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentLinkId: params.paymentLinkId,
          mobileNumber: params.mobileNumber,
          targetSubscription: params.targetSubscription || undefined,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      const json = (await res.json().catch(() => ({}))) as {
        paid?: boolean;
        status?: string;
        paymentId?: string;
        subscription?: DriverSubscriptionInfo | null;
        error?: string;
      };
      if (res.ok) {
        return {
          paid: Boolean(json.paid),
          status: json.status,
          paymentId: json.paymentId,
          subscription: json.subscription || null,
        };
      }
    } catch {
      // Fall back to direct Razorpay cloud status verification below
    }
  }

  // 2. Direct Razorpay Cloud Verification + Supabase driver subscription update
  try {
    const cfg = await fetchCloudRazorpayConfig();
    if (!cfg) {
      return {
        paid: false,
        error: 'Unable to load Razorpay config from cloud. Check internet connection.',
      };
    }

    const rzpRes = await fetch(
      `https://api.razorpay.com/v1/payment_links/${encodeURIComponent(params.paymentLinkId)}`,
      {
        headers: {
          Authorization: makeRazorpayAuthHeader(cfg.keyId, cfg.keySecret),
        },
      }
    );
    const rzpJson = (await rzpRes.json().catch(() => ({}))) as {
      status?: string;
      payments?: Array<{ payment_id?: string }>;
      error?: { description?: string };
    };
    if (!rzpRes.ok) {
      return {
        paid: false,
        error: rzpJson?.error?.description || 'Unable to verify Razorpay payment.',
      };
    }

    const status = String(rzpJson.status || 'created');
    const paymentId = rzpJson.payments?.[0]?.payment_id || '';
    if (status === 'paid') {
      let updatedSub: DriverSubscriptionInfo | null = null;
      const row = await findDriverRowInSupabase({
        driverUuid: params.driverUuid,
        cleanDigits,
        select: 'id,subscription',
      });
      if (row?.id && (params.targetSubscription || (row.subscription && typeof row.subscription === 'object'))) {
        const now = new Date().toISOString();
        const baseSub = (params.targetSubscription || row.subscription) as DriverSubscriptionInfo;
        updatedSub = {
          ...baseSub,
          paymentStatus: 'Paid',
          paymentMethod: 'Razorpay',
          transactionRef: paymentId || params.paymentLinkId,
          paidAt: now,
          penaltyAmountInr: Number(baseSub.penaltyAmountInr || 0),
          finalPayableInr: Number(
            baseSub.finalPayableInr || baseSub.totalAmountInr || 0
          ),
          updatedAt: now,
        };
        const patched = await sbRest<Array<Record<string, unknown>>>(
          `drivers?id=eq.${encodeURIComponent(String(row.id))}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              subscription: updatedSub,
              last_app_sync_at: now,
            }),
          }
        );
        if (!patched || patched.length === 0) {
          updatedSub = null;
        }
      }
      return {
        paid: true,
        status: 'paid',
        paymentId: paymentId || params.paymentLinkId,
        subscription: updatedSub,
      };
    }

    return { paid: false, status };
  } catch {
    return {
      paid: false,
      error: 'Unable to check Razorpay payment status. Check internet connection.',
    };
  }
}

export interface TermsContent {
  title: string;
  content: string;
  updatedAt?: string;
}

export const DEFAULT_DRIVER_TERMS: TermsContent = {
  title: 'Slick Driver Terms & Conditions',
  content: `1. Vehicle & Battery Usage
You are responsible for operating the assigned Slick Electric vehicle, charger, and JBD Smart BMS battery safely and in accordance with traffic regulations.

2. Security Deposit & Subscription Payments
All scheduled subscription payments must be completed on or before the cycle due date. Late fees or grace-period penalties apply as configured in your assigned plan.

3. Telemetry, GPS & Maintenance
Live GPS tracking and BMS diagnostics may be monitored for fleet safety, theft prevention, and preventive maintenance. Report any vehicle or battery fault promptly via the Profile → Request Service option.

4. Account & Privacy
Your driver profile, KYC documents, and trip telemetry are used strictly for fleet operations and regulatory compliance.`,
};

export function getTermsAcceptanceStorageKey(phone?: string): string {
  const digits = (phone || '').replace(/\D/g, '').slice(-10) || 'default';
  return `slick_driver_terms_acceptance_v1_${digits}`;
}

export async function fetchTermsAndConditions(
  baseUrl?: string
): Promise<TermsContent> {
  // 1. Try Supabase deposit_settings (id = 'terms_conditions')
  const rows = await sbRest<Array<Record<string, unknown>>>(
    'deposit_settings?id=eq.terms_conditions&select=title,instructions,updated_at&limit=1'
  );
  if (rows && rows.length > 0 && rows[0].instructions) {
    return {
      title: String(rows[0].title || DEFAULT_DRIVER_TERMS.title),
      content: String(rows[0].instructions),
      updatedAt: rows[0].updated_at ? String(rows[0].updated_at) : undefined,
    };
  }

  // 2. Fall back to configured remote Slick Admin API if present
  const apiBase = resolveCloudAdminBaseUrl(baseUrl);
  if (apiBase) {
    const url = `${apiBase}/api/terms`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const json = (await res.json()) as {
          title?: string;
          content?: string;
          updatedAt?: string;
        };
        if (json.content) {
          return {
            title: json.title || DEFAULT_DRIVER_TERMS.title,
            content: json.content,
            updatedAt: json.updatedAt,
          };
        }
      }
    } catch {
      // Fall back to default
    }
  }

  return DEFAULT_DRIVER_TERMS;
}

function normalize10Digits(phone?: string): string {
  return (phone || '').replace(/\D/g, '').slice(-10);
}

export async function fetchDriverRequests(
  phone?: string,
  baseUrl?: string
): Promise<DriverRequestItem[]> {
  const digits = normalize10Digits(phone);

  // 1. Try configured remote Slick Admin API if present
  const apiBase = resolveCloudAdminBaseUrl(baseUrl);
  if (apiBase) {
    const url = `${apiBase}/api/driver-requests${
      digits ? `?phone=${encodeURIComponent(digits)}` : ''
    }`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const json = (await res.json()) as DriverRequestItem[];
        if (Array.isArray(json)) return json;
      }
    } catch {
      // Fall back to Supabase mirror
    }
  }

  // 2. Fallback to Supabase deposit_settings row (id = 'driver_requests')
  const rows = await sbRest<Array<Record<string, unknown>>>(
    'deposit_settings?id=eq.driver_requests&select=instructions&limit=1'
  );
  if (rows && rows.length > 0 && rows[0].instructions) {
    try {
      const parsed = JSON.parse(String(rows[0].instructions)) as DriverRequestItem[];
      if (Array.isArray(parsed)) {
        return digits
          ? parsed.filter((r) => normalize10Digits(r.driverPhone) === digits)
          : parsed;
      }
    } catch {
      // Ignore parse error
    }
  }

  return [];
}

export async function submitDriverRequest(
  payload: {
    id: string;
    kind: 'service' | 'leave' | 'issue';
    driverId?: string;
    slickDriverId?: string;
    driverName: string;
    driverPhone: string;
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
    createdAt: string;
  },
  baseUrl?: string
): Promise<DriverRequestItem | null> {
  const apiBase = resolveCloudAdminBaseUrl(baseUrl);
  if (apiBase) {
    const url = `${apiBase}/api/driver-requests`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        return (await res.json()) as DriverRequestItem;
      }
    } catch {
      // Fallback below to Supabase mirror
    }
  }

  // Fallback: merge directly into Supabase deposit_settings ('driver_requests')
  try {
    const existingRows = await sbRest<Array<Record<string, unknown>>>(
      'deposit_settings?id=eq.driver_requests&select=instructions&limit=1'
    );
    let currentList: DriverRequestItem[] = [];
    if (existingRows && existingRows[0]?.instructions) {
      const parsed = JSON.parse(String(existingRows[0].instructions));
      if (Array.isArray(parsed)) currentList = parsed;
    }
    const created: DriverRequestItem = {
      ...payload,
      status: 'Pending',
      updatedAt: payload.createdAt,
    };
    const merged = [created, ...currentList.filter((x) => x.id !== created.id)];
    await fetch(`${SUPABASE_URL}/rest/v1/deposit_settings`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify({
        id: 'driver_requests',
        fixed_amount_inr: 0,
        title: 'Slick Driver Service & Leave Requests',
        upi_id: null,
        instructions: JSON.stringify(merged),
        require_before_assignment: false,
        updated_at: new Date().toISOString(),
      }),
    });
    return created;
  } catch {
    return null;
  }
}

export async function updateDriverRequestOdo(
  requestId: string,
  patch: {
    odoStage: NonNullable<DriverRequestItem['odoStage']>;
    beforeOdoPhotoUrl?: string;
    beforeOdoKm?: number;
    beforeOdoSubmittedAt?: string;
    afterOdoPhotoUrl?: string;
    afterOdoKm?: number;
    afterOdoSubmittedAt?: string;
  },
  baseUrl?: string
): Promise<DriverRequestItem | null> {
  const apiBase = resolveCloudAdminBaseUrl(baseUrl);
  if (apiBase) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(
        `${apiBase}/api/driver-requests/${encodeURIComponent(requestId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
          signal: controller.signal,
        }
      );
      clearTimeout(timer);
      if (res.ok) {
        return (await res.json()) as DriverRequestItem;
      }
    } catch {
      // Fallback directly to Supabase below
    }
  }

  try {
    const existingRows = await sbRest<Array<Record<string, unknown>>>(
      'deposit_settings?id=eq.driver_requests&select=instructions&limit=1'
    );
    let currentList: DriverRequestItem[] = [];
    if (existingRows && existingRows[0]?.instructions) {
      const parsed = JSON.parse(String(existingRows[0].instructions));
      if (Array.isArray(parsed)) currentList = parsed;
    }
    const idx = currentList.findIndex((r) => r.id === requestId);
    if (idx < 0) return null;
    const nowIso = new Date().toISOString();
    const updated: DriverRequestItem = {
      ...currentList[idx],
      ...patch,
      updatedAt: nowIso,
    };
    const nextList = [...currentList];
    nextList[idx] = updated;
    await fetch(`${SUPABASE_URL}/rest/v1/deposit_settings`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify({
        id: 'driver_requests',
        fixed_amount_inr: 0,
        title: 'Slick Driver Service & Leave Requests',
        upi_id: null,
        instructions: JSON.stringify(nextList),
        require_before_assignment: false,
        updated_at: nowIso,
      }),
    });
    return updated;
  } catch {
    return null;
  }
}
