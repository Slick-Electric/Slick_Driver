import { Platform } from 'react-native';
import {
  DriverRequestItem,
  DriverSubscriptionInfo,
  SyncedAssetMedia,
  SyncedBatteryDetails,
  SyncedChargerDetails,
  SyncedDriverInfo,
  SyncedVehicleDetails,
} from '../protocol/types';

export const DEFAULT_ADMIN_SYNC_URL =
  Platform.OS === 'web' ? 'http://localhost:4100' : 'http://192.168.97.92:4100';

export const SUPABASE_URL = 'https://iumkeauihechqvndhdde.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_zx1oOtOhYm8bE_d6BVE15A_LVfasD_P';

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

export async function sendDriverAppOtp(
  phoneDigits: string,
  baseUrl?: string
): Promise<{ ok: boolean; error?: string; message?: string }> {
  const cleanDigits = phoneDigits.replace(/\D/g, '').slice(-10);
  const url = `${(baseUrl || DEFAULT_ADMIN_SYNC_URL).replace(/\/+$/, '')}/api/auth/driver-otp/send`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobileNumber: cleanDigits }),
    });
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
    return { ok: true, message: json.message };
  } catch {
    return {
      ok: false,
      error: 'Cannot reach Slick Admin server. Make sure Slick Admin API is running on port 4100.',
    };
  }
}

export async function verifyDriverAppOtp(
  phoneDigits: string,
  otp: string,
  baseUrl?: string
): Promise<{ verified: boolean; error?: string; driver?: DriverSyncResponse | null }> {
  const cleanDigits = phoneDigits.replace(/\D/g, '').slice(-10);
  const url = `${(baseUrl || DEFAULT_ADMIN_SYNC_URL).replace(/\/+$/, '')}/api/auth/driver-otp/verify`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobileNumber: cleanDigits, otp: otp.trim() }),
    });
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

async function sbRest<T>(path: string, init?: RequestInit): Promise<T | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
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
    const timer = setTimeout(() => controller.abort(), 3500);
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

  return {
    found: true,
    driverUuid: String(d.id),
    driverId: String(d.slick_driver_id),
    applicationId: String(d.application_id),
    fullName: String(d.full_name),
    mobileNumber: String(d.mobile_number),
    email: d.email ? String(d.email) : undefined,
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
    subscription: (d.subscription as DriverSubscriptionInfo) || null,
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

  // Query Supabase directly first (works across Vercel/mobile even when local server has stale db.json)
  const sbRes = await fetchDriverFromSupabase(cleanDigits);

  // Also check local/configured Slick Admin API when reachable (for local media signed URLs or local-only drivers)
  let apiRes: DriverSyncResponse | null = null;
  const url = `${(baseUrl || DEFAULT_ADMIN_SYNC_URL).replace(/\/+$/, '')}/api/sync/driver?phone=${encodeURIComponent(cleanDigits)}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as DriverSyncResponse;
      if (json?.found) apiRes = json;
    }
  } catch {
    // Ignore local API unreachable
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
      liveMapUrl: sbRes.liveMapUrl || apiRes.liveMapUrl || '',
      subscription: sbRes.subscription || apiRes.subscription || null,
      assignedVehicle: mergeAsset(sbRes.assignedVehicle, apiRes.assignedVehicle),
      assignedBattery: mergeAsset(sbRes.assignedBattery, apiRes.assignedBattery),
      assignedCharger: mergeAsset(sbRes.assignedCharger, apiRes.assignedCharger),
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

  const url = `${(baseUrl || DEFAULT_ADMIN_SYNC_URL).replace(/\/+$/, '')}/api/sync/driver`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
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

  const formattedPhone = `+91 ${cleanDigits}`;
  const existing = await sbRest<Array<Record<string, unknown>>>(
    `drivers?mobile_number=eq.${encodeURIComponent(formattedPhone)}&select=id&limit=1`
  );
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

  // Try Slick Admin API first when reachable
  const lookupId = params.driverUuid || params.driverId || cleanDigits;
  if (lookupId) {
    const url = `${(params.baseUrl || DEFAULT_ADMIN_SYNC_URL).replace(/\/+$/, '')}/api/drivers/${encodeURIComponent(lookupId)}/subscription/payment`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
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

  // Fallback: update directly in Supabase if driver row exists
  if (cleanDigits.length === 10) {
    const formattedPhone = `+91 ${cleanDigits}`;
    const existing = await sbRest<Array<Record<string, unknown>>>(
      `drivers?mobile_number=eq.${encodeURIComponent(formattedPhone)}&select=id&limit=1`
    );
    if (existing && existing.length > 0) {
      await sbRest(`drivers?id=eq.${existing[0].id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          subscription: paidSub,
          last_app_sync_at: now,
        }),
      });
    }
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
  const url = `${(params.baseUrl || DEFAULT_ADMIN_SYNC_URL).replace(/\/+$/, '')}/api/drivers/${encodeURIComponent(lookupId)}/subscription/razorpay-link`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mobileNumber: params.mobileNumber,
        driverName: params.driverName || 'Slick Driver',
        planName: params.planName || 'Subscription',
        amountInr: params.amountInr,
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
    if (!res.ok || !json.shortUrl) {
      return {
        ok: false,
        error: json.error || 'Unable to start Razorpay checkout from Slick Admin.',
      };
    }
    return {
      ok: true,
      paymentLinkId: json.paymentLinkId,
      shortUrl: json.shortUrl,
      amountInr: json.amountInr,
    };
  } catch {
    return {
      ok: false,
      error: 'Cannot reach Slick Admin server (port 4100) for Razorpay checkout.',
    };
  }
}

export async function checkSubscriptionRazorpayStatus(params: {
  driverUuid?: string;
  driverId?: string;
  mobileNumber: string;
  paymentLinkId: string;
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
  const url = `${(params.baseUrl || DEFAULT_ADMIN_SYNC_URL).replace(/\/+$/, '')}/api/drivers/${encodeURIComponent(lookupId)}/subscription/razorpay-status`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        paymentLinkId: params.paymentLinkId,
        mobileNumber: params.mobileNumber,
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
    if (!res.ok) {
      return { paid: false, error: json.error || 'Unable to verify Razorpay payment.' };
    }
    return {
      paid: Boolean(json.paid),
      status: json.status,
      paymentId: json.paymentId,
      subscription: json.subscription || null,
    };
  } catch {
    return { paid: false, error: 'Unable to reach Slick Admin server to verify payment.' };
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

  // 2. Fall back to local Slick Admin API
  const url = `${(baseUrl || DEFAULT_ADMIN_SYNC_URL).replace(/\/+$/, '')}/api/terms`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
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

  // 1. Try Slick Admin API first
  const url = `${(baseUrl || DEFAULT_ADMIN_SYNC_URL).replace(/\/+$/, '')}/api/driver-requests${
    digits ? `?phone=${encodeURIComponent(digits)}` : ''
  }`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as DriverRequestItem[];
      if (Array.isArray(json)) return json;
    }
  } catch {
    // Fall back to Supabase mirror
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
    kind: 'service' | 'leave';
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
    createdAt: string;
  },
  baseUrl?: string
): Promise<DriverRequestItem | null> {
  const url = `${(baseUrl || DEFAULT_ADMIN_SYNC_URL).replace(/\/+$/, '')}/api/driver-requests`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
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
