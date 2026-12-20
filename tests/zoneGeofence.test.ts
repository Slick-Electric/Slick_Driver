import { describe, expect, it } from 'vitest';
import {
  isPointInAssignedZones,
  isPointInPolygon,
} from '../src/services/zoneGeofenceMath';
import { SyncedZoneInfo } from '../src/protocol/types';

const SAMPLE_ZONE: SyncedZoneInfo = {
  id: 'zone-1',
  code: 'SLK-ZN-001',
  name: 'Tiruvannamalai Central',
  city: 'Tiruvannamalai',
  state: 'Tamil Nadu',
  pincodes: ['606601'],
  centerLat: 12.23,
  centerLng: 79.07,
  isActive: true,
  areas: [
    {
      pinCode: '606601',
      city: 'Tiruvannamalai',
      state: 'Tamil Nadu',
      centerLat: 12.23,
      centerLng: 79.07,
      polygons: [
        [
          [12.18, 79.02],
          [12.28, 79.02],
          [12.28, 79.12],
          [12.18, 79.12],
          [12.18, 79.02],
        ],
      ],
    },
  ],
};

describe('Zone Geofence Verification', () => {
  it('detects when GPS coordinate is inside or outside polygon bounds', () => {
    const ring = SAMPLE_ZONE.areas[0].polygons[0];
    expect(isPointInPolygon(12.23, 79.07, ring)).toBe(true);
    expect(isPointInPolygon(12.35, 79.2, ring)).toBe(false);
  });

  it('evaluates assigned multi-zone boundaries cleanly', () => {
    const inside = isPointInAssignedZones(12.22, 79.08, [SAMPLE_ZONE]);
    expect(inside.checked).toBe(true);
    expect(inside.inside).toBe(true);

    const outside = isPointInAssignedZones(12.5, 79.25, [SAMPLE_ZONE]);
    expect(outside.checked).toBe(true);
    expect(outside.inside).toBe(false);
    expect(outside.zoneNames).toEqual(['Tiruvannamalai Central']);
    expect(outside.pincodes).toEqual(['606601']);

    const noGps = isPointInAssignedZones(null, null, [SAMPLE_ZONE]);
    expect(noGps.checked).toBe(false);
  });
});
