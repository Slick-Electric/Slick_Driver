import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  PanResponder,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { getAjjasMapTileGrid } from '../services/ajjasLocationService';

interface LivePointMapProps {
  lat: number | null;
  lng: number | null;
  isDark: boolean;
  hasLiveFeed: boolean;
  statusMessage?: string | null;
  height?: number;
}

function buildWebMapHtml(initialLat: number, initialLng: number): string {
  const latStr = initialLat.toFixed(6);
  const lngStr = initialLng.toFixed(6);
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <style>
    html, body, #map {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #e5e7eb;
    }
    .leaflet-control-zoom {
      border: none !important;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.22) !important;
      border-radius: 10px !important;
      overflow: hidden;
    }
    .leaflet-control-zoom a {
      width: 28px !important;
      height: 28px !important;
      line-height: 28px !important;
      font-size: 16px !important;
      color: #111827 !important;
      background: rgba(255, 255, 255, 0.94) !important;
    }
    .slick-live-dot-wrap {
      position: relative;
      width: 26px;
      height: 26px;
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: none;
    }
    .slick-live-halo {
      position: absolute;
      width: 26px;
      height: 26px;
      border-radius: 50%;
      background: rgba(34, 197, 94, 0.34);
      animation: slickPulse 2s ease-out infinite;
    }
    .slick-live-core {
      position: relative;
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: #22C55E;
      border: 2.5px solid #FFFFFF;
      box-shadow: 0 1px 6px rgba(0, 0, 0, 0.35);
    }
    @keyframes slickPulse {
      0% { transform: scale(0.85); opacity: 0.9; }
      70% { transform: scale(1.45); opacity: 0.25; }
      100% { transform: scale(0.85); opacity: 0.9; }
    }
    #recenterBtn {
      display: none;
      position: absolute;
      right: 10px;
      bottom: 10px;
      z-index: 1000;
      width: 32px;
      height: 32px;
      border-radius: 16px;
      border: none;
      background: rgba(255, 255, 255, 0.94);
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.24);
      cursor: pointer;
      align-items: center;
      justify-content: center;
      padding: 0;
    }
    #recenterBtn.visible {
      display: flex;
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <button id="recenterBtn" type="button" aria-label="Center on vehicle" title="Center on vehicle">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#111827" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="3"></circle>
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3"></path>
      <circle cx="12" cy="12" r="7"></circle>
    </svg>
  </button>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script>
    (function () {
      function boot() {
        if (typeof L === 'undefined') return;
        var currentPos = [${latStr}, ${lngStr}];
        var followMode = true;
        var recenterBtn = document.getElementById('recenterBtn');

        var map = L.map('map', {
          center: currentPos,
          zoom: 16,
          zoomControl: true,
          attributionControl: false
        });

        L.tileLayer('https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}', {
          subdomains: '0123',
          maxZoom: 20
        }).addTo(map);

        var dotIcon = L.divIcon({
          className: '',
          html: '<div class="slick-live-dot-wrap"><div class="slick-live-halo"></div><div class="slick-live-core"></div></div>',
          iconSize: [26, 26],
          iconAnchor: [13, 13]
        });

        var marker = L.marker(currentPos, {
          icon: dotIcon,
          interactive: false,
          keyboard: false
        }).addTo(map);

        map.on('dragstart', function () {
          followMode = false;
          if (recenterBtn) recenterBtn.classList.add('visible');
        });

        if (recenterBtn) {
          recenterBtn.addEventListener('click', function () {
            followMode = true;
            recenterBtn.classList.remove('visible');
            map.panTo(currentPos, { animate: true });
          });
        }

        window.addEventListener('message', function (event) {
          var data = event && event.data;
          if (!data || data.type !== 'SET_POS') return;
          var nextLat = Number(data.lat);
          var nextLng = Number(data.lng);
          if (!isFinite(nextLat) || !isFinite(nextLng)) return;
          currentPos = [nextLat, nextLng];
          marker.setLatLng(currentPos);
          if (followMode) {
            map.panTo(currentPos, { animate: true });
          }
        });
      }

      if (typeof L !== 'undefined') {
        boot();
      } else {
        var fallback = document.createElement('script');
        fallback.src = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js';
        fallback.onload = boot;
        document.body.appendChild(fallback);
      }
    })();
  </script>
</body>
</html>`;
}

/** Clean interactive map showing only the live moving vehicle point with no popups or third-party branding. */
export const LivePointMap: React.FC<LivePointMapProps> = ({
  lat,
  lng,
  isDark,
  hasLiveFeed,
  statusMessage,
  height = 240,
}) => {
  const [mapWidth, setMapWidth] = useState(324);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const panOffsetRef = useRef({ x: 0, y: 0 });
  const panStartRef = useRef({ x: 0, y: 0 });
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const initialCoordsRef = useRef<{ lat: number; lng: number } | null>(null);

  if (lat !== null && lng !== null && initialCoordsRef.current === null) {
    initialCoordsRef.current = { lat, lng };
  }
  if ((lat === null || lng === null) && initialCoordsRef.current !== null) {
    initialCoordsRef.current = null;
  }

  const initialCoords = initialCoordsRef.current;
  const webHtml = useMemo(() => {
    if (!initialCoords) return '';
    return buildWebMapHtml(initialCoords.lat, initialCoords.lng);
  }, [initialCoords]);

  useEffect(() => {
    if (Platform.OS !== 'web' || lat === null || lng === null) return;
    iframeRef.current?.contentWindow?.postMessage(
      { type: 'SET_POS', lat, lng },
      '*'
    );
  }, [lat, lng]);

  const nativePanResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, gs) =>
        Math.abs(gs.dx) > 2 || Math.abs(gs.dy) > 2,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        panStartRef.current = { ...panOffsetRef.current };
      },
      onPanResponderMove: (_, gs) => {
        const next = {
          x: Math.max(-140, Math.min(140, panStartRef.current.x + gs.dx)),
          y: Math.max(-140, Math.min(140, panStartRef.current.y + gs.dy)),
        };
        panOffsetRef.current = next;
        setPanOffset(next);
      },
    })
  ).current;

  const hasCoords = lat !== null && lng !== null;

  return (
    <View
      style={[styles.box, { height }]}
      onLayout={(e) => {
        const w = e.nativeEvent.layout.width;
        if (w > 40 && Math.abs(w - mapWidth) > 1) {
          setMapWidth(w);
        }
      }}
    >
      {Platform.OS === 'web' && hasCoords ? (
        React.createElement('iframe', {
          ref: iframeRef,
          srcDoc: webHtml,
          title: 'Live Vehicle Map',
          onLoad: () => {
            if (lat !== null && lng !== null) {
              iframeRef.current?.contentWindow?.postMessage(
                { type: 'SET_POS', lat, lng },
                '*'
              );
            }
          },
          style: {
            width: '100%',
            height: '100%',
            border: 0,
            display: 'block',
          },
        })
      ) : hasCoords ? (
        (() => {
          const tilePx = 180;
          const tileGrid = getAjjasMapTileGrid(lat, lng, 16, isDark);
          const baseOffsetX = mapWidth / 2 - tilePx * (1 + tileGrid.pinFracX);
          const baseOffsetY = height / 2 - tilePx * (1 + tileGrid.pinFracY);
          const offsetX = baseOffsetX + panOffset.x;
          const offsetY = baseOffsetY + panOffset.y;
          const hasPanned =
            Math.abs(panOffset.x) > 4 || Math.abs(panOffset.y) > 4;

          return (
            <View
              style={StyleSheet.absoluteFill}
              {...nativePanResponder.panHandlers}
            >
              <View
                style={{
                  width: tilePx * 3,
                  height: tilePx * 3,
                  transform: [{ translateX: offsetX }, { translateY: offsetY }],
                }}
              >
                {tileGrid.tiles.map((t) => (
                  <Image
                    key={t.key}
                    source={{ uri: t.url }}
                    style={{
                      position: 'absolute',
                      left: t.col * tilePx,
                      top: t.row * tilePx,
                      width: tilePx,
                      height: tilePx,
                    }}
                  />
                ))}
              </View>
              <View
                pointerEvents="none"
                style={[
                  styles.pinWrap,
                  {
                    transform: [
                      { translateX: panOffset.x },
                      { translateY: panOffset.y },
                    ],
                  },
                ]}
              >
                <View style={styles.livePinHalo}>
                  <View style={styles.livePinCore} />
                </View>
              </View>
              {hasPanned ? (
                <TouchableOpacity
                  style={styles.recenterBtn}
                  activeOpacity={0.85}
                  onPress={() => {
                    const reset = { x: 0, y: 0 };
                    panOffsetRef.current = reset;
                    setPanOffset(reset);
                  }}
                  accessibilityLabel="Center on vehicle"
                >
                  <Ionicons name="locate" size={16} color="#111827" />
                </TouchableOpacity>
              ) : null}
            </View>
          );
        })()
      ) : hasLiveFeed ? (
        <View style={styles.emptyState}>
          <View style={styles.livePinHalo}>
            <View style={styles.livePinCore} />
          </View>
          <Text
            style={[
              styles.statusText,
              { color: isDark ? '#9CA3AF' : '#475569' },
            ]}
          >
            {statusMessage || 'Loading live map...'}
          </Text>
        </View>
      ) : (
        <View style={styles.emptyState}>
          <Ionicons
            name="map-outline"
            size={24}
            color={isDark ? '#6B7280' : '#94A3B8'}
          />
          <Text
            style={[
              styles.statusText,
              { color: isDark ? '#6B7280' : '#64748B' },
            ]}
          >
            No live map assigned in Slick Admin yet
          </Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  box: {
    width: '100%',
    overflow: 'hidden',
    position: 'relative',
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  statusText: {
    marginTop: 10,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  pinWrap: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  livePinHalo: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(34, 197, 94, 0.34)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  livePinCore: {
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: '#22C55E',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  recenterBtn: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.22,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
});
