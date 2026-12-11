import AsyncStorage from '@react-native-async-storage/async-storage';

export const AJJAS_SHARE_TOKEN = '380cf93f248094a1e1ce8cdfb07ddd5e';
export const AJJAS_SHARE_URL = `https://community.ajjas.com/tlshared/?tkn=${AJJAS_SHARE_TOKEN}`;

const AJJAS_API_BASE = 'https://api.ajjas.com';
const AJJAS_WS_URL = 'wss://api.ajjas.com/wssSharing';
const AJJAS_TRIP_STORAGE_KEY = '@jbd_bms_ajjas_trip_stats_v1';

export interface AjjasTripStats {
  todayDate: string;
  todayKm: number;
  tripAKm: number;
  tripBKm: number;
  gpsOdoKm: number;
  baseVehicleId?: string | null;
  baseAdminOdoKm?: number | null;
  dailyHistory?: Record<string, number>;
  lastLat: number | null;
  lastLng: number | null;
  lastTs: number | null;
}

export function getLocalDateKey(ts: number = Date.now()): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

const createDefaultTripStats = (dateKey: string = getLocalDateKey()): AjjasTripStats => ({
  todayDate: dateKey,
  todayKm: 0,
  tripAKm: 0,
  tripBKm: 0,
  gpsOdoKm: 0,
  baseVehicleId: null,
  baseAdminOdoKm: null,
  dailyHistory: {},
  lastLat: null,
  lastLng: null,
  lastTs: null,
});

/** Compute great-circle Haversine distance in kilometers between two GPS points. */
export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371; // Earth radius in km
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export async function loadAjjasTripStats(): Promise<AjjasTripStats> {
  const todayKey = getLocalDateKey();
  try {
    const raw = await AsyncStorage.getItem(AJJAS_TRIP_STORAGE_KEY);
    if (!raw) return createDefaultTripStats(todayKey);
    const parsed = JSON.parse(raw) as Partial<AjjasTripStats>;
    const merged: AjjasTripStats = {
      ...createDefaultTripStats(todayKey),
      ...parsed,
    };
    if (parsed.todayDate !== todayKey) {
      merged.todayDate = todayKey;
      merged.todayKm = 0;
    }
    return merged;
  } catch {
    return createDefaultTripStats(todayKey);
  }
}

/** Record a new GPS ping and accumulate daily & total moved distance (filtering < 15m drift & > 50km jumps). */
export async function recordAjjasMovement(
  lat: number,
  lng: number,
  ts: number
): Promise<AjjasTripStats> {
  const current = await loadAjjasTripStats();
  const todayKey = getLocalDateKey();
  const baseTodayKm = current.todayDate === todayKey ? current.todayKm : 0;
  let deltaKm = 0;
  if (current.lastLat !== null && current.lastLng !== null) {
    const dist = haversineDistanceKm(current.lastLat, current.lastLng, lat, lng);
    if (dist >= 0.015 && dist <= 50) {
      deltaKm = dist;
    }
  }
  const prevHistory = current.dailyHistory ?? {};
  const nextTodayKm = Number((baseTodayKm + deltaKm).toFixed(2));
  const nextHistory: Record<string, number> = {
    ...prevHistory,
    [todayKey]: nextTodayKm,
  };
  const historyKeys = Object.keys(nextHistory).sort();
  if (historyKeys.length > 30) {
    for (const oldKey of historyKeys.slice(0, historyKeys.length - 30)) {
      delete nextHistory[oldKey];
    }
  }
  const next: AjjasTripStats = {
    ...current,
    todayDate: todayKey,
    todayKm: nextTodayKm,
    tripAKm: Number((current.tripAKm + deltaKm).toFixed(2)),
    tripBKm: Number((current.tripBKm + deltaKm).toFixed(2)),
    gpsOdoKm: Number((current.gpsOdoKm + deltaKm).toFixed(2)),
    dailyHistory: nextHistory,
    lastLat: lat,
    lastLng: lng,
    lastTs: ts,
  };
  await AsyncStorage.setItem(AJJAS_TRIP_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
  return next;
}

/** Sync Admin's database initial odometer baseline; resets accumulated GPS offset only if Admin updates the baseline. */
export async function syncAjjasOdometerBaseline(
  vehicleId?: string | null,
  adminOdoKm?: number | null
): Promise<AjjasTripStats> {
  const current = await loadAjjasTripStats();
  if (!vehicleId && (adminOdoKm === undefined || adminOdoKm === null)) {
    return current;
  }
  const normVehicleId = vehicleId ?? null;
  const normAdminOdo =
    adminOdoKm !== undefined && adminOdoKm !== null && Number.isFinite(adminOdoKm)
      ? Number(adminOdoKm)
      : null;

  const vehicleChanged =
    normVehicleId !== null &&
    current.baseVehicleId !== undefined &&
    current.baseVehicleId !== null &&
    current.baseVehicleId !== normVehicleId;
  const adminOdoChanged =
    normAdminOdo !== null &&
    current.baseAdminOdoKm !== undefined &&
    current.baseAdminOdoKm !== null &&
    current.baseAdminOdoKm !== normAdminOdo;

  if (
    current.baseVehicleId === normVehicleId &&
    current.baseAdminOdoKm === normAdminOdo
  ) {
    return current;
  }

  const next: AjjasTripStats = {
    ...current,
    baseVehicleId: normVehicleId,
    baseAdminOdoKm: normAdminOdo,
    gpsOdoKm: vehicleChanged || adminOdoChanged ? 0 : current.gpsOdoKm,
  };
  await AsyncStorage.setItem(AJJAS_TRIP_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
  return next;
}

export async function resetAjjasTrip(which: 'tripA' | 'tripB'): Promise<AjjasTripStats> {
  const current = await loadAjjasTripStats();
  const next: AjjasTripStats = {
    ...current,
    ...(which === 'tripA' ? { tripAKm: 0 } : { tripBKm: 0 }),
  };
  await AsyncStorage.setItem(AJJAS_TRIP_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
  return next;
}

export interface AjjasShareInfo {
  vid: number;
  fn: string;
  ln: string;
  reg: string;
  mo: string;
  liveSharing: boolean;
  ts: number;
}

export interface AjjasLocationPing {
  lat: number;
  lng: number;
  ts: number; // unix seconds or ms (normalized below)
  spd: number;
  brg: number;
  vid?: number;
}

export interface AjjasTileGrid {
  tiles: Array<{
    key: string;
    url: string;
    row: number;
    col: number;
  }>;
  /** Pin position within the center tile as 0..1 */
  pinFracX: number;
  /** Pin position within the center tile as 0..1 */
  pinFracY: number;
}

/** Normalize Ajjas unix timestamps (sometimes seconds, sometimes ms). */
export function normalizeAjjasTimestampMs(ts: number): number {
  if (!Number.isFinite(ts) || ts <= 0) return Date.now();
  return ts < 1e12 ? ts * 1000 : ts;
}

/** Extract Ajjas token from a full shared URL or raw token string. */
export function extractAjjasToken(input: string): string {
  const trimmed = input.trim();
  const match = /[?&]tkn=([a-zA-Z0-9_-]+)/.exec(trimmed);
  return match ? match[1] : trimmed;
}

/** Fetch shared vehicle metadata (plate number, vehicle name, live status). */
export async function fetchAjjasShareInfo(
  token: string = AJJAS_SHARE_TOKEN
): Promise<AjjasShareInfo | null> {
  try {
    const res = await fetch(
      `${AJJAS_API_BASE}/gl/users/getShareTlInfoByToken?tkn=${encodeURIComponent(token)}`
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: AjjasShareInfo };
    if (!json.data || typeof json.data !== 'object') return null;
    return json.data;
  } catch {
    return null;
  }
}

/** Reverse geocode coordinates into a compact readable street/city label. */
export async function reverseGeocodeCoords(
  lat: number,
  lng: number
): Promise<string | null> {
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat.toFixed(6)}&lon=${lng.toFixed(6)}`
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      display_name?: string;
      address?: Record<string, string>;
    };
    const addr = data.address;
    if (addr) {
      const road =
        addr.road ||
        addr.neighbourhood ||
        addr.suburb ||
        addr.village ||
        addr.town;
      const city =
        addr.city ||
        addr.town ||
        addr.state_district ||
        addr.county ||
        addr.state;
      const state = addr.state;
      const parts = [road, city && city !== road ? city : state].filter(
        Boolean
      );
      if (parts.length > 0) {
        return parts.join(', ');
      }
    }
    if (data.display_name) {
      return data.display_name.split(',').slice(0, 2).join(',').trim();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Convert lat/lng to a 3x3 raster map tile grid centered around the pin's tile,
 * compatible with Web & React Native Image without extra native dependencies.
 */
export function getAjjasMapTileGrid(
  lat: number,
  lng: number,
  zoom: number = 16,
  _darkTheme: boolean = false
): AjjasTileGrid {
  const n = Math.pow(2, zoom);
  const exactX = ((lng + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const exactY =
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) *
    n;

  const centerTileX = Math.floor(exactX);
  const centerTileY = Math.floor(exactY);
  const pinFracX = exactX - centerTileX;
  const pinFracY = exactY - centerTileY;

  const tiles: AjjasTileGrid['tiles'] = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const tx = centerTileX + dx;
      const ty = centerTileY + dy;
      tiles.push({
        key: `${zoom}-${tx}-${ty}`,
        url: `https://mt1.google.com/vt/lyrs=m&x=${tx}&y=${ty}&z=${zoom}`,
        row: dy + 1,
        col: dx + 1,
      });
    }
  }

  return { tiles, pinFracX, pinFracY };
}

/** Open WebSocket subscription to Ajjas shared live tracking channel. */
export function subscribeAjjasLiveLocation(
  token: string,
  callbacks: {
    onPing: (ping: AjjasLocationPing) => void;
    onError?: (reason: string) => void;
  }
): () => void {
  let closed = false;
  let ws: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  const connect = () => {
    if (closed) return;
    try {
      ws = new WebSocket(AJJAS_WS_URL);
    } catch {
      callbacks.onError?.('Unable to connect Ajjas live tracker');
      return;
    }

    ws.onmessage = (evt) => {
      if (closed || typeof evt.data !== 'string') return;
      try {
        const msg = JSON.parse(evt.data) as {
          a?: string;
          d?: Record<string, unknown>;
        };
        if (msg.a === 'ready' && ws) {
          ws.send(
            JSON.stringify({
              a: 'timelineSharingSubscribe',
              d: { tkn: token, isWeb: true },
            })
          );
          return;
        }
        if (msg.a === 'sharedLastSeen' && msg.d) {
          const lat = Number(msg.d.lat);
          const lng = Number(msg.d.lng);
          if (Number.isFinite(lat) && Number.isFinite(lng)) {
            callbacks.onPing({
              lat,
              lng,
              ts: normalizeAjjasTimestampMs(Number(msg.d.ts)),
              spd: Number(msg.d.spd) || 0,
              brg: Number(msg.d.brg) || 0,
              vid: Number(msg.d.vid) || undefined,
            });
          }
        } else if (msg.a === 'sharingNotFound' || msg.a === 'lastLocNotFound') {
          callbacks.onError?.(String(msg.d ?? 'Location unavailable'));
        }
      } catch {
        // Ignore binary/non-JSON frames if not decoded here
      }
    };

    ws.onerror = () => {
      callbacks.onError?.('Live map connection interrupted');
    };

    ws.onclose = () => {
      if (!closed) {
        reconnectTimer = setTimeout(connect, 15000);
      }
    };
  };

  connect();

  return () => {
    closed = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (ws) {
      try {
        ws.close();
      } catch {
        // Ignore close error
      }
    }
  };
}
