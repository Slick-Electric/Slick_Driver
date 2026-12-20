import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useRef, useState } from 'react';
import {
  Image,
  LayoutChangeEvent,
  PanResponder,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle, Path, Polygon } from 'react-native-svg';
import { SyncedZoneInfo, ZonePinArea } from '../protocol/types';

interface ZoneMapViewProps {
  zone?: SyncedZoneInfo | null;
  zones?: SyncedZoneInfo[];
  liveLat?: number | null;
  liveLng?: number | null;
  isDark?: boolean;
  height?: number;
}

const TILE_PX = 256;

function worldPxX(lng: number, zoom: number): number {
  return ((lng + 180) / 360) * TILE_PX * Math.pow(2, zoom);
}

function worldPxY(lat: number, zoom: number): number {
  const clamped = Math.max(-85.05, Math.min(85.05, lat));
  const rad = (clamped * Math.PI) / 180;
  return (
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
    TILE_PX *
    Math.pow(2, zoom)
  );
}

function buildZoneWebHtml(
  areas: ZonePinArea[],
  liveLat?: number | null,
  liveLng?: number | null
): string {
  const safeAreas = JSON.stringify(
    areas.map((a) => ({
      pinCode: a.pinCode,
      city: a.city,
      state: a.state,
      centerLat: a.centerLat,
      centerLng: a.centerLng,
      polygons: a.polygons || [],
    }))
  ).replace(/</g, '\\u003c');
  const hasLive =
    typeof liveLat === 'number' &&
    typeof liveLng === 'number' &&
    Number.isFinite(liveLat) &&
    Number.isFinite(liveLng);

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <style>
    html, body, #map {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #e2e8f0;
      font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    }
    .zone-pin-label {
      background: #111827;
      color: #C8F23A;
      border: 1px solid #C8F23A;
      border-radius: 999px;
      padding: 2px 8px;
      font-size: 11px;
      font-weight: 800;
      white-space: nowrap;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.28);
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script>
    (function () {
      var areas = ${safeAreas};
      function boot() {
        if (typeof L === 'undefined') return;
        var defaultCenter = [20.5937, 78.9629];
        var defaultZoom = 5;
        if (areas.length > 0) {
          defaultCenter = [areas[0].centerLat || 20.5937, areas[0].centerLng || 78.9629];
          defaultZoom = 13;
        }
        var map = L.map('map', {
          center: defaultCenter,
          zoom: defaultZoom,
          zoomControl: true,
          attributionControl: false
        });
        L.tileLayer('https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
          subdomains: '0123',
          maxZoom: 19
        }).addTo(map);

        var outerWorld = [
          [85, -180],
          [85, 180],
          [-85, 180],
          [-85, -180],
          [85, -180]
        ];
        var holeRings = [];
        var allPoints = [];

        areas.forEach(function (area) {
          (area.polygons || []).forEach(function (ring) {
            if (!Array.isArray(ring) || ring.length < 3) return;
            holeRings.push(ring);
            ring.forEach(function (pt) { allPoints.push(pt); });
            L.polygon(ring, {
              color: '#65A30D',
              weight: 3,
              opacity: 1,
              fillColor: '#C8F23A',
              fillOpacity: 0.14
            }).addTo(map);
          });
          if (area.centerLat && area.centerLng) {
            var labelIcon = L.divIcon({
              className: '',
              html: '<div class="zone-pin-label">PIN ' + area.pinCode + '</div>',
              iconSize: [82, 22],
              iconAnchor: [41, 11]
            });
            L.marker([area.centerLat, area.centerLng], {
              icon: labelIcon,
              interactive: false
            }).addTo(map);
          }
        });

        if (holeRings.length > 0) {
          L.polygon([outerWorld].concat(holeRings), {
            stroke: false,
            fillColor: '#475569',
            fillOpacity: 0.58,
            interactive: false
          }).addTo(map);
        }

        ${
          hasLive
            ? `L.circleMarker([${Number(liveLat)}, ${Number(liveLng)}], {
                radius: 7,
                color: '#FFFFFF',
                weight: 2.5,
                fillColor: '#16A34A',
                fillOpacity: 1
              }).addTo(map);`
            : ''
        }

        if (allPoints.length > 0) {
          map.fitBounds(L.latLngBounds(allPoints), { padding: [42, 42], maxZoom: 14 });
        }
      }
      if (typeof L !== 'undefined') {
        boot();
      } else {
        var s = document.createElement('script');
        s.src = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js';
        s.onload = boot;
        document.body.appendChild(s);
      }
    })();
  </script>
</body>
</html>`;
}

export const ZoneMapView: React.FC<ZoneMapViewProps> = ({
  zone,
  zones,
  liveLat,
  liveLng,
  isDark = false,
  height = 320,
}) => {
  const effectiveZones = useMemo<SyncedZoneInfo[]>(
    () => (zones && zones.length > 0 ? zones : zone ? [zone] : []),
    [zones, zone]
  );
  const areas = useMemo<ZonePinArea[]>(
    () => effectiveZones.flatMap((z) => z.areas || []),
    [effectiveZones]
  );

  const [size, setSize] = useState({ width: 340, height });
  const [zoomDelta, setZoomDelta] = useState(0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragOriginRef = useRef({ x: 0, y: 0 });

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, gs) =>
          Math.abs(gs.dx) > 3 || Math.abs(gs.dy) > 3,
        onPanResponderGrant: () => {
          dragOriginRef.current = { x: pan.x, y: pan.y };
        },
        onPanResponderMove: (_, gs) => {
          setPan({
            x: dragOriginRef.current.x + gs.dx,
            y: dragOriginRef.current.y + gs.dy,
          });
        },
      }),
    [pan.x, pan.y]
  );

  const boundsInfo = useMemo(() => {
    let minLat = 90;
    let maxLat = -90;
    let minLng = 180;
    let maxLng = -180;
    let count = 0;

    for (const area of areas) {
      for (const ring of area.polygons || []) {
        for (const pt of ring) {
          if (Array.isArray(pt) && pt.length >= 2) {
            const lat = Number(pt[0]);
            const lng = Number(pt[1]);
            if (Number.isFinite(lat) && Number.isFinite(lng)) {
              minLat = Math.min(minLat, lat);
              maxLat = Math.max(maxLat, lat);
              minLng = Math.min(minLng, lng);
              maxLng = Math.max(maxLng, lng);
              count += 1;
            }
          }
        }
      }
    }

    if (count === 0) {
      const cLat = effectiveZones[0]?.centerLat || 20.5937;
      const cLng = effectiveZones[0]?.centerLng || 78.9629;
      return {
        centerLat: cLat,
        centerLng: cLng,
        minLat: cLat - 0.02,
        maxLat: cLat + 0.02,
        minLng: cLng - 0.02,
        maxLng: cLng + 0.02,
      };
    }

    return {
      centerLat: (minLat + maxLat) / 2,
      centerLng: (minLng + maxLng) / 2,
      minLat,
      maxLat,
      minLng,
      maxLng,
    };
  }, [areas, effectiveZones]);

  const baseZoom = useMemo(() => {
    if (areas.length === 0) return 5;
    const availW = Math.max(160, size.width * 0.72);
    const availH = Math.max(160, size.height * 0.72);
    for (let z = 14; z >= 9; z -= 1) {
      const spanX =
        worldPxX(boundsInfo.maxLng, z) - worldPxX(boundsInfo.minLng, z);
      const spanY =
        worldPxY(boundsInfo.minLat, z) - worldPxY(boundsInfo.maxLat, z);
      if (spanX <= availW && spanY <= availH) {
        return z;
      }
    }
    return 9;
  }, [areas.length, boundsInfo, size.width, size.height]);

  const zoom = Math.max(8, Math.min(16, baseZoom + zoomDelta));

  const webHtml = useMemo(
    () => buildZoneWebHtml(areas, liveLat, liveLng),
    [areas, liveLat, liveLng]
  );

  const handleLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    const h = Math.round(e.nativeEvent.layout.height);
    if (w > 0 && h > 0 && (w !== size.width || h !== size.height)) {
      setSize({ width: w, height: h });
    }
  };

  if (Platform.OS === 'web') {
    const iframeProps: Record<string, unknown> = {
      srcDoc: webHtml,
      title: zone?.name || 'Driver Zone Map',
      style: {
        width: '100%',
        height: '100%',
        border: 'none',
        display: 'block',
      },
    };
    return (
      <View style={[styles.container, { height }]}>
        {React.createElement('iframe', iframeProps)}
        <View style={styles.legendPill}>
          <View style={[styles.legendDot, { backgroundColor: '#84CC16' }]} />
          <Text style={styles.legendText}>Your Zone</Text>
          <Text style={styles.legendDivider}>|</Text>
          <View style={[styles.legendDot, { backgroundColor: '#64748B' }]} />
          <Text style={styles.legendText}>Outside (Grey)</Text>
        </View>
      </View>
    );
  }

  const centerWX = worldPxX(boundsInfo.centerLng, zoom);
  const centerWY = worldPxY(boundsInfo.centerLat, zoom);
  const originX = centerWX - size.width / 2 - pan.x;
  const originY = centerWY - size.height / 2 - pan.y;

  const maxTiles = Math.pow(2, zoom);
  const txMin = Math.floor(originX / TILE_PX) - 1;
  const txMax = Math.floor((originX + size.width) / TILE_PX) + 1;
  const tyMin = Math.floor(originY / TILE_PX) - 1;
  const tyMax = Math.floor((originY + size.height) / TILE_PX) + 1;

  const tileItems: Array<{ key: string; url: string; left: number; top: number }> = [];
  for (let ty = tyMin; ty <= tyMax; ty += 1) {
    if (ty < 0 || ty >= maxTiles) continue;
    for (let tx = txMin; tx <= txMax; tx += 1) {
      const wrappedTx = ((tx % maxTiles) + maxTiles) % maxTiles;
      const serverIdx = Math.abs(tx + ty) % 4;
      tileItems.push({
        key: `${zoom}-${tx}-${ty}`,
        url: `https://mt${serverIdx}.google.com/vt/lyrs=m&x=${wrappedTx}&y=${ty}&z=${zoom}`,
        left: tx * TILE_PX - originX,
        top: ty * TILE_PX - originY,
      });
    }
  }

  // Build SVG inverted mask: outer bounding box minus all polygon holes (evenodd)
  const holePaths: string[] = [];
  const projectedRings: Array<{ key: string; pointsStr: string }> = [];

  areas.forEach((area, areaIdx) => {
    (area.polygons || []).forEach((ring, ringIdx) => {
      if (!Array.isArray(ring) || ring.length < 3) return;
      const pts: string[] = [];
      let pathCmd = '';
      ring.forEach((pt, ptIdx) => {
        const x = worldPxX(Number(pt[1]), zoom) - originX;
        const y = worldPxY(Number(pt[0]), zoom) - originY;
        const xf = x.toFixed(1);
        const yf = y.toFixed(1);
        pts.push(`${xf},${yf}`);
        pathCmd += ptIdx === 0 ? `M ${xf} ${yf}` : ` L ${xf} ${yf}`;
      });
      pathCmd += ' Z';
      holePaths.push(pathCmd);
      projectedRings.push({
        key: `${area.pinCode}-${areaIdx}-${ringIdx}`,
        pointsStr: pts.join(' '),
      });
    });
  });

  const maskPathD =
    holePaths.length > 0
      ? `M -4000 -4000 H 8000 V 8000 H -4000 Z ${holePaths.join(' ')}`
      : '';

  const hasLive =
    typeof liveLat === 'number' &&
    typeof liveLng === 'number' &&
    Number.isFinite(liveLat) &&
    Number.isFinite(liveLng);
  const liveDotX = hasLive ? worldPxX(liveLng!, zoom) - originX : null;
  const liveDotY = hasLive ? worldPxY(liveLat!, zoom) - originY : null;

  return (
    <View
      style={[
        styles.container,
        {
          height,
          backgroundColor: isDark ? '#1E293B' : '#E2E8F0',
        },
      ]}
      onLayout={handleLayout}
      {...panResponder.panHandlers}
    >
      {/* Street Map Tiles */}
      {tileItems.map((tile) => (
        <Image
          key={tile.key}
          source={{ uri: tile.url }}
          style={[
            styles.tileImage,
            {
              left: tile.left,
              top: tile.top,
            },
          ]}
          resizeMode="cover"
        />
      ))}

      {/* Grey Overlay on Unselected Areas + Lime Border on Selected PIN Code */}
      <Svg
        width={size.width}
        height={size.height}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      >
        {maskPathD ? (
          <Path
            d={maskPathD}
            fill="rgba(71, 85, 105, 0.58)"
            fillRule="evenodd"
          />
        ) : null}
        {projectedRings.map((r) => (
          <Polygon
            key={r.key}
            points={r.pointsStr}
            fill="rgba(200, 242, 58, 0.14)"
            stroke="#65A30D"
            strokeWidth={2.5}
          />
        ))}
        {liveDotX !== null && liveDotY !== null ? (
          <>
            <Circle
              cx={liveDotX}
              cy={liveDotY}
              r={12}
              fill="rgba(22, 163, 74, 0.25)"
            />
            <Circle
              cx={liveDotX}
              cy={liveDotY}
              r={6.5}
              fill="#16A34A"
              stroke="#FFFFFF"
              strokeWidth={2}
            />
          </>
        ) : null}
      </Svg>

      {/* PIN Code Badges at Area Centers */}
      {areas.map((area) => {
        if (!area.centerLat || !area.centerLng) return null;
        const bx = worldPxX(area.centerLng, zoom) - originX;
        const by = worldPxY(area.centerLat, zoom) - originY;
        if (bx < -40 || bx > size.width + 40 || by < -20 || by > size.height + 20) {
          return null;
        }
        return (
          <View
            key={area.pinCode}
            pointerEvents="none"
            style={[
              styles.pinBadge,
              {
                left: bx - 38,
                top: by - 12,
              },
            ]}
          >
            <Text style={styles.pinBadgeText}>PIN {area.pinCode}</Text>
          </View>
        );
      })}

      {/* Legend Pill */}
      <View style={styles.legendPill}>
        <View style={[styles.legendDot, { backgroundColor: '#84CC16' }]} />
        <Text style={styles.legendText}>Your Zone</Text>
        <Text style={styles.legendDivider}>|</Text>
        <View style={[styles.legendDot, { backgroundColor: '#64748B' }]} />
        <Text style={styles.legendText}>Outside (Grey)</Text>
      </View>

      {/* Zoom & Recenter Controls */}
      <View style={styles.controlsCol}>
        <TouchableOpacity
          style={styles.ctrlBtn}
          onPress={() => setZoomDelta((d) => Math.min(4, d + 1))}
          activeOpacity={0.8}
        >
          <Ionicons name="add" size={16} color="#111827" />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.ctrlBtn}
          onPress={() => setZoomDelta((d) => Math.max(-4, d - 1))}
          activeOpacity={0.8}
        >
          <Ionicons name="remove" size={16} color="#111827" />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.ctrlBtn}
          onPress={() => {
            setZoomDelta(0);
            setPan({ x: 0, y: 0 });
          }}
          activeOpacity={0.8}
        >
          <Ionicons name="locate" size={15} color="#111827" />
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    borderRadius: 18,
    overflow: 'hidden',
    position: 'relative',
  },
  tileImage: {
    position: 'absolute',
    width: TILE_PX,
    height: TILE_PX,
  },
  pinBadge: {
    position: 'absolute',
    width: 76,
    height: 24,
    borderRadius: 999,
    backgroundColor: '#111827',
    borderWidth: 1,
    borderColor: '#C8F23A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinBadgeText: {
    color: '#C8F23A',
    fontSize: 10.5,
    fontWeight: '800',
  },
  legendPill: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.94)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    color: '#334155',
    fontSize: 10.5,
    fontWeight: '700',
  },
  legendDivider: {
    color: '#CBD5E1',
    fontSize: 10.5,
    marginHorizontal: 1,
  },
  controlsCol: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    gap: 6,
  },
  ctrlBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.95)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 3,
  },
});
