import { SyncedZoneInfo } from '../protocol/types';

export interface ZoneGeofenceCheckResult {
  checked: boolean;
  inside: boolean;
  zoneNames: string[];
  pincodes: string[];
}

/**
 * Ray-casting point-in-polygon test.
 * Points in ring are [lat, lng] tuples.
 */
export function isPointInPolygon(
  lat: number,
  lng: number,
  ring: number[][]
): boolean {
  if (!Array.isArray(ring) || ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = Number(ring[i]?.[1]); // lng
    const yi = Number(ring[i]?.[0]); // lat
    const xj = Number(ring[j]?.[1]); // lng
    const yj = Number(ring[j]?.[0]); // lat
    if (
      !Number.isFinite(xi) ||
      !Number.isFinite(yi) ||
      !Number.isFinite(xj) ||
      !Number.isFinite(yj)
    ) {
      continue;
    }
    const intersects =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi + Number.EPSILON) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/**
 * Checks whether a live GPS coordinate lies within any active assigned zone polygon.
 */
export function isPointInAssignedZones(
  lat: number | null | undefined,
  lng: number | null | undefined,
  zones: SyncedZoneInfo[]
): ZoneGeofenceCheckResult {
  if (
    typeof lat !== 'number' ||
    typeof lng !== 'number' ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    (lat === 0 && lng === 0) ||
    !Array.isArray(zones) ||
    zones.length === 0
  ) {
    return { checked: false, inside: true, zoneNames: [], pincodes: [] };
  }

  const activeZones = zones.filter((z) => z && z.isActive !== false);
  const candidateZones = activeZones.length > 0 ? activeZones : zones;
  const zoneNames = candidateZones.map((z) => z.name).filter(Boolean);
  const pincodes = Array.from(
    new Set(candidateZones.flatMap((z) => z.pincodes || []))
  );

  let hasAnyPolygon = false;
  for (const zone of candidateZones) {
    for (const area of zone.areas || []) {
      for (const ring of area.polygons || []) {
        if (Array.isArray(ring) && ring.length >= 3) {
          hasAnyPolygon = true;
          if (isPointInPolygon(lat, lng, ring)) {
            return { checked: true, inside: true, zoneNames, pincodes };
          }
        }
      }
    }
  }

  if (!hasAnyPolygon) {
    return { checked: false, inside: true, zoneNames, pincodes };
  }

  return { checked: true, inside: false, zoneNames, pincodes };
}
