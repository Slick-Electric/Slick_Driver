import {
  resolveCloudAdminBaseUrl,
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
} from './driverSyncService';
export {
  isPointInAssignedZones,
  isPointInPolygon,
  type ZoneGeofenceCheckResult,
} from './zoneGeofenceMath';

export interface ZoneOutAlertPayload {
  id?: string;
  driverId?: string;
  slickDriverId?: string;
  driverName: string;
  driverPhone: string;
  vehicleRegNo?: string;
  zoneNames: string[];
  pincodes: string[];
  lat: number;
  lng: number;
  message: string;
  status: 'Active' | 'Resolved';
  triggeredAt: string;
  resolvedAt?: string;
}

async function syncZoneAlertsToSupabase(
  mutator: (existing: ZoneOutAlertPayload[]) => ZoneOutAlertPayload[]
): Promise<void> {
  try {
    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/deposit_settings?id=eq.driver_zone_alerts&select=instructions&limit=1`,
      {
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        },
      }
    );
    let current: ZoneOutAlertPayload[] = [];
    if (r.ok) {
      const rows = (await r.json()) as Array<{ instructions?: string }>;
      const raw = rows?.[0]?.instructions;
      if (raw) {
        const parsed = JSON.parse(raw) as { alerts?: ZoneOutAlertPayload[] };
        if (Array.isArray(parsed?.alerts)) {
          current = parsed.alerts;
        }
      }
    }

    const updated = mutator(current).slice(0, 150);
    await fetch(`${SUPABASE_URL}/rest/v1/deposit_settings`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify({
        id: 'driver_zone_alerts',
        fixed_amount_inr: 0,
        title: 'Slick Driver Zone-Out Alerts',
        upi_id: null,
        instructions: JSON.stringify({ alerts: updated }),
        require_before_assignment: false,
        updated_at: new Date().toISOString(),
      }),
    });
  } catch {
    // Ignore Supabase alert sync error
  }
}

export async function submitDriverZoneAlert(
  payload: Omit<ZoneOutAlertPayload, 'id' | 'status'>,
  baseUrl?: string
): Promise<void> {
  const alertRecord: ZoneOutAlertPayload = {
    ...payload,
    id: `za-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    status: 'Active',
  };

  // 1. Send to configured remote Slick Admin API if present
  const apiBase = resolveCloudAdminBaseUrl(baseUrl);
  if (apiBase) {
    const apiUrl = `${apiBase}/api/zone-alerts`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(alertRecord),
        signal: controller.signal,
      });
      clearTimeout(timer);
    } catch {
      // Fall back to Supabase
    }
  }

  // 2. Persist directly in Supabase so Admin sees it immediately anywhere
  const cleanPhone = payload.driverPhone.replace(/\D/g, '').slice(-10);
  await syncZoneAlertsToSupabase((prev) => {
    const nowMs = new Date(alertRecord.triggeredAt).getTime();
    const recentDup = prev.find((a) => {
      const aPhone = String(a.driverPhone || '').replace(/\D/g, '').slice(-10);
      const sameDriver =
        (payload.driverId && a.driverId === payload.driverId) ||
        (cleanPhone && aPhone === cleanPhone);
      const ageMs = nowMs - new Date(a.triggeredAt).getTime();
      return sameDriver && a.status === 'Active' && ageMs >= 0 && ageMs < 3 * 60 * 1000;
    });
    if (recentDup) return prev;
    return [alertRecord, ...prev];
  });
}

export async function resolveDriverZoneAlerts(
  params: { driverId?: string; driverPhone: string },
  baseUrl?: string
): Promise<void> {
  const resolvedAt = new Date().toISOString();
  const cleanPhone = params.driverPhone.replace(/\D/g, '').slice(-10);

  const apiBase = resolveCloudAdminBaseUrl(baseUrl);
  if (apiBase) {
    const apiUrl = `${apiBase}/api/zone-alerts`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'resolve',
          driverId: params.driverId,
          driverPhone: params.driverPhone,
          resolvedAt,
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
    } catch {
      // Fall back to Supabase
    }
  }

  await syncZoneAlertsToSupabase((prev) =>
    prev.map((a) => {
      const aPhone = String(a.driverPhone || '').replace(/\D/g, '').slice(-10);
      const sameDriver =
        (params.driverId && a.driverId === params.driverId) ||
        (cleanPhone && aPhone === cleanPhone);
      if (sameDriver && a.status === 'Active') {
        return { ...a, status: 'Resolved' as const, resolvedAt };
      }
      return a;
    })
  );
}
