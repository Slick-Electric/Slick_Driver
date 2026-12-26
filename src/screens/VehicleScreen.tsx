import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  AppState,
  Easing,
  Image,
  Modal,
  PanResponder,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Svg, {
  Circle,
  ClipPath,
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  Rect,
  Stop,
} from 'react-native-svg';
import { LivePointMap } from '../components/LivePointMap';
import { ZoneMapView } from '../components/ZoneMapView';
import {
  calculateModeRangeKm,
  FULL_CHARGE_RANGE_KM,
  RIDE_MODES,
} from '../protocol/jbdProtocol';
import {
  AjjasLocationPing,
  AjjasTripStats,
  extractAjjasToken,
  getLocalDateKey,
  recordAjjasMovement,
  resetAjjasTrip,
  subscribeAjjasLiveLocation,
  syncAjjasOdometerBaseline,
} from '../services/ajjasLocationService';
import {
  isPointInAssignedZones,
  resolveDriverZoneAlerts,
  submitDriverZoneAlert,
} from '../services/zoneGeofenceService';
import {
  buildNextBillingCycle,
  getRentBannerState,
  refreshSubscriptionPenalty,
} from '../services/subscriptionPenalty';
import { DriverAvatar } from '../components/DriverAvatar';
import { useBms } from '../store/BmsContext';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const SLICK_BRAND_LOGO = require('../../assets/slick-brand-logo.png');
// 36 real 10°-step transparent cutouts from the Slick scooter 360° turntable sheet
// eslint-disable-next-line @typescript-eslint/no-var-requires
const SCOOTER_360_ANGLES = [
  require('../../assets/scooter-360/angle-000.png'),
  require('../../assets/scooter-360/angle-010.png'),
  require('../../assets/scooter-360/angle-020.png'),
  require('../../assets/scooter-360/angle-030.png'),
  require('../../assets/scooter-360/angle-040.png'),
  require('../../assets/scooter-360/angle-050.png'),
  require('../../assets/scooter-360/angle-060.png'),
  require('../../assets/scooter-360/angle-070.png'),
  require('../../assets/scooter-360/angle-080.png'),
  require('../../assets/scooter-360/angle-090.png'),
  require('../../assets/scooter-360/angle-100.png'),
  require('../../assets/scooter-360/angle-110.png'),
  require('../../assets/scooter-360/angle-120.png'),
  require('../../assets/scooter-360/angle-130.png'),
  require('../../assets/scooter-360/angle-140.png'),
  require('../../assets/scooter-360/angle-150.png'),
  require('../../assets/scooter-360/angle-160.png'),
  require('../../assets/scooter-360/angle-170.png'),
  require('../../assets/scooter-360/angle-180.png'),
  require('../../assets/scooter-360/angle-190.png'),
  require('../../assets/scooter-360/angle-200.png'),
  require('../../assets/scooter-360/angle-210.png'),
  require('../../assets/scooter-360/angle-220.png'),
  require('../../assets/scooter-360/angle-230.png'),
  require('../../assets/scooter-360/angle-240.png'),
  require('../../assets/scooter-360/angle-250.png'),
  require('../../assets/scooter-360/angle-260.png'),
  require('../../assets/scooter-360/angle-270.png'),
  require('../../assets/scooter-360/angle-280.png'),
  require('../../assets/scooter-360/angle-290.png'),
  require('../../assets/scooter-360/angle-300.png'),
  require('../../assets/scooter-360/angle-310.png'),
  require('../../assets/scooter-360/angle-320.png'),
  require('../../assets/scooter-360/angle-330.png'),
  require('../../assets/scooter-360/angle-340.png'),
  require('../../assets/scooter-360/angle-350.png'),
] as const;
const DEFAULT_SCOOTER_IMAGE = SCOOTER_360_ANGLES[4];
// eslint-disable-next-line @typescript-eslint/no-var-requires
const CHARGING_SCOOTER_IMAGE = require('../../assets/scooter-charging-clean.png');

interface VehicleScreenProps {
  onGoToConnect: () => void;
  onGoToFleet: (tab?: 'vehicle' | 'charger' | 'battery') => void;
  onGoToDiag: () => void;
  onGoToProfile: () => void;
  onGoToWallet?: () => void;
  onOpenMenu?: () => void;
}

function formatTimeAgo(timestampMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export const VehicleScreen: React.FC<VehicleScreenProps> = ({
  onGoToConnect,
  onGoToFleet,
  onGoToDiag,
  onGoToProfile,
  onGoToWallet,
  onOpenMenu,
}) => {
  const {
    mode,
    basicInfo,
    lastBasicInfo,
    settings,
    theme,
    setMosfetStates,
    syncDriverFromAdmin,
    refreshNow,
    updateSettings,
  } = useBms();

  const { width: windowWidth } = useWindowDimensions();
  const [stageMeasuredWidth, setStageMeasuredWidth] = useState(0);
  const stageWidth = Math.max(stageMeasuredWidth || windowWidth || 390, 320);
  const ctaDomeHalf = Math.min(108, stageWidth * 0.28);
  const ctaCurveSpan = 36;
  const ctaX1 = Math.max(0, stageWidth / 2 - ctaDomeHalf - ctaCurveSpan);
  const ctaX2 = stageWidth / 2 - ctaDomeHalf;
  const ctaX3 = stageWidth / 2 + ctaDomeHalf;
  const ctaX4 = Math.min(stageWidth, stageWidth / 2 + ctaDomeHalf + ctaCurveSpan);
  const ctaWavePath = `M 0 76 L ${ctaX1} 76 C ${ctaX1 + 22} 76 ${ctaX2 - 22} 6 ${ctaX2} 6 L ${ctaX3} 6 C ${ctaX3 + 22} 6 ${ctaX4 - 22} 76 ${ctaX4} 76 L ${stageWidth} 76 L ${stageWidth} 88 L 0 88 Z`;

  const [rideModeIndex, setRideModeIndex] = useState(0);
  const [tripView, setTripView] = useState<'today' | 'tripA' | 'tripB'>('today');
  const [showGpsOdoOnly, setShowGpsOdoOnly] = useState(false);
  const [sosOpen, setSosOpen] = useState(false);
  const [reminderModalOpen, setReminderModalOpen] = useState(false);
  const [zoneModalOpen, setZoneModalOpen] = useState(false);
  const [zoneAlertModalOpen, setZoneAlertModalOpen] = useState(false);
  const [zoneAlertTime, setZoneAlertTime] = useState<string | null>(null);
  const zoneAlertCooldownRef = useRef<number>(0);
  const wasOutOfZoneRef = useRef<boolean>(false);
  const [refreshingSync, setRefreshingSync] = useState(false);
  const assignedZones =
    settings.syncedDriver?.assignedZones &&
    settings.syncedDriver.assignedZones.length > 0
      ? settings.syncedDriver.assignedZones
      : settings.syncedDriver?.assignedZone
        ? [settings.syncedDriver.assignedZone]
        : [];
  const assignedZonePins = Array.from(
    new Set(assignedZones.flatMap((z) => z.pincodes || []))
  );
  const assignedZoneCities = Array.from(
    new Set(assignedZones.map((z) => z.city).filter(Boolean))
  );
  const hasAssignedZones = assignedZones.length > 0;
  const [reminderTargetPct, setReminderTargetPct] = useState<80 | 90 | 100>(100);
  const [reminderSavedTime, setReminderSavedTime] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(Date.now());
  const [ajjasPing, setAjjasPing] = useState<AjjasLocationPing | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [tripStats, setTripStats] = useState<AjjasTripStats>({
    todayDate: getLocalDateKey(),
    todayKm: 0,
    tripAKm: 0,
    tripBKm: 0,
    gpsOdoKm: 0,
    lastLat: null,
    lastLng: null,
    lastTs: null,
  });

  // Real charging state triggers the ZX animation automatically; preview stays off by default
  const [previewCharging] = useState(false);
  const [wavePhase, setWavePhase] = useState(0);
  const [glowPulse, setGlowPulse] = useState(0.75);

  // Interactive 360° angle for normal bike turntable (0..360 deg across 6 real angles)
  const [turntableDeg, setTurntableDeg] = useState(60);
  const turntableDegRef = useRef(60);
  const dragStartDeg = useRef(60);
  const spinAnim = useRef(new Animated.Value(60)).current;

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, gs) => Math.abs(gs.dx) > 4,
      onPanResponderGrant: () => {
        dragStartDeg.current = turntableDegRef.current;
      },
      onPanResponderMove: (_, gs) => {
        const nextDeg =
          (((dragStartDeg.current + gs.dx * 1.2) % 360) + 360) % 360;
        turntableDegRef.current = nextDeg;
        setTurntableDeg(nextDeg);
      },
    })
  ).current;

  const trigger360Spin = () => {
    const startDeg = turntableDegRef.current;
    spinAnim.setValue(startDeg);
    Animated.timing(spinAnim, {
      toValue: startDeg + 360,
      duration: 1400,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start(() => {
      const settled = ((turntableDegRef.current % 360) + 360) % 360;
      turntableDegRef.current = settled;
      setTurntableDeg(settled);
    });
  };

  useEffect(() => {
    const id = spinAnim.addListener(({ value }) => {
      const nextDeg = ((value % 360) + 360) % 360;
      turntableDegRef.current = nextDeg;
      setTurntableDeg(nextDeg);
    });
    return () => spinAnim.removeListener(id);
  }, [spinAnim]);

  const normalizedDeg = ((turntableDeg % 360) + 360) % 360;
  const activeAngleIdx =
    Math.floor(normalizedDeg / (360 / SCOOTER_360_ANGLES.length)) %
    SCOOTER_360_ANGLES.length;

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const activeSub = refreshSubscriptionPenalty(
    settings.syncedDriver?.subscription || null,
    new Date(nowMs)
  );
  const nowDate = new Date(nowMs);
  const todayStr = getLocalDateKey(nowMs);
  const hasCycleEnded = Boolean(
    activeSub && activeSub.cycleEndDate && todayStr > activeSub.cycleEndDate
  );
  const displaySub =
    activeSub &&
    (activeSub.paymentStatus === 'Paid' || activeSub.paymentStatus === 'Waived') &&
    hasCycleEnded
      ? buildNextBillingCycle(activeSub, nowDate)
      : activeSub;
  const rentBanner = getRentBannerState(displaySub, nowDate);

  const driverMapRaw = (settings.syncedDriver?.liveMapUrl || '').trim();
  const isAjjasTokenOnly = /^[a-f0-9]{24,64}$/i.test(driverMapRaw);
  const isAjjasMapUrl =
    /[?&]tkn=([a-zA-Z0-9_-]+)/i.test(driverMapRaw) || isAjjasTokenOnly;
  const activeAjjasToken = isAjjasMapUrl ? extractAjjasToken(driverMapRaw) : '';
  const staticCoordMatch = !activeAjjasToken
    ? /(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/.exec(driverMapRaw)
    : null;
  const staticLat = staticCoordMatch ? Number(staticCoordMatch[1]) : null;
  const staticLng = staticCoordMatch ? Number(staticCoordMatch[2]) : null;
  const liveLat = ajjasPing?.lat ?? (Number.isFinite(staticLat) ? staticLat : null);
  const liveLng = ajjasPing?.lng ?? (Number.isFinite(staticLng) ? staticLng : null);

  const geofenceStatus = useMemo(
    () => isPointInAssignedZones(liveLat, liveLng, assignedZones),
    [liveLat, liveLng, assignedZones]
  );
  const isOutOfZone = geofenceStatus.checked && !geofenceStatus.inside;

  useEffect(() => {
    if (isOutOfZone && liveLat !== null && liveLng !== null) {
      if (!wasOutOfZoneRef.current) {
        wasOutOfZoneRef.current = true;
        setZoneAlertTime(new Date().toISOString());
        setZoneAlertModalOpen(true);
      }
      const now = Date.now();
      if (now - zoneAlertCooldownRef.current > 3 * 60 * 1000) {
        zoneAlertCooldownRef.current = now;
        void submitDriverZoneAlert(
          {
            driverId: settings.syncedDriver?.driverUuid,
            slickDriverId: settings.syncedDriver?.driverId,
            driverName: settings.ownerName || 'Slick Driver',
            driverPhone: settings.ownerPhone || '',
            vehicleRegNo:
              settings.syncedDriver?.assignedVehicle?.registrationNumber || '',
            zoneNames: geofenceStatus.zoneNames,
            pincodes: geofenceStatus.pincodes,
            lat: liveLat,
            lng: liveLng,
            message:
              'Driver crossed outside assigned operating zone. Vehicle will turn off and penalty will apply.',
            triggeredAt: new Date().toISOString(),
          },
          settings.adminSyncUrl
        );
      }
    } else if (geofenceStatus.checked && geofenceStatus.inside) {
      if (wasOutOfZoneRef.current) {
        wasOutOfZoneRef.current = false;
        setZoneAlertModalOpen(false);
        setZoneAlertTime(null);
        void resolveDriverZoneAlerts(
          {
            driverId: settings.syncedDriver?.driverUuid,
            driverPhone: settings.ownerPhone || '',
          },
          settings.adminSyncUrl
        );
      }
    }
  }, [
    isOutOfZone,
    geofenceStatus.checked,
    geofenceStatus.inside,
    geofenceStatus.zoneNames,
    geofenceStatus.pincodes,
    liveLat,
    liveLng,
    settings.syncedDriver,
    settings.ownerName,
    settings.ownerPhone,
    settings.adminSyncUrl,
  ]);

  useEffect(() => {
    void syncDriverFromAdmin();
    const timer = setInterval(() => {
      void syncDriverFromAdmin();
    }, 30000);
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void syncDriverFromAdmin();
      }
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [syncDriverFromAdmin]);

  const assignedVehicle = settings.syncedDriver?.assignedVehicle || null;
  const syncedVehId = assignedVehicle?.id;
  const syncedAdminOdoKm = assignedVehicle?.currentOdometerKm;

  useEffect(() => {
    let active = true;
    void syncAjjasOdometerBaseline(syncedVehId, syncedAdminOdoKm).then((updated) => {
      if (active) setTripStats(updated);
    });
    return () => {
      active = false;
    };
  }, [syncedVehId, syncedAdminOdoKm]);

  useEffect(() => {
    let active = true;
    setAjjasPing(null);
    setMapError(null);

    if (!activeAjjasToken) {
      return () => {
        active = false;
      };
    }

    const unsub = subscribeAjjasLiveLocation(activeAjjasToken, {
      onPing: (ping) => {
        if (!active) return;
        setMapError(null);
        setAjjasPing(ping);
        void recordAjjasMovement(ping.lat, ping.lng, ping.ts).then((nextStats) => {
          if (active) setTripStats(nextStats);
        });
      },
      onError: (reason) => {
        if (active) setMapError(reason);
      },
    });

    return () => {
      active = false;
      unsub();
    };
  }, [activeAjjasToken]);

  const isDark = settings.themeMode !== 'light';
  const isLive = mode !== 'disconnected' && basicInfo !== null;
  const displayInfo = isLive ? basicInfo : lastBasicInfo;

  const activeRideMode = RIDE_MODES[rideModeIndex];
  const activeModeOrderLabel =
    rideModeIndex === 0
      ? '1st Mode'
      : rideModeIndex === 1
        ? '2nd Mode'
        : '3rd Mode';
  const cycleRideMode = () =>
    setRideModeIndex((prev) => (prev + 1) % RIDE_MODES.length);
  const soc = displayInfo ? displayInfo.socPercent : null;
  const estimatedRangeKm =
    soc !== null ? calculateModeRangeKm(soc, activeRideMode.key) : null;
  const hasFault = (displayInfo?.activeProtections.length ?? 0) > 0;

  const lastAgo = displayInfo
    ? formatTimeAgo(displayInfo.updatedAt, nowMs)
    : '';

  const vehicleStarted = isLive && Boolean(basicInfo?.dischargeMosEnabled);
  const adminBaseOdoKm = settings.syncedDriver?.assignedVehicle?.currentOdometerKm ?? 0;
  const totalOdoKm = adminBaseOdoKm + tripStats.gpsOdoKm;

  const handleStartVehicleToggle = () => {
    if (!isLive || !basicInfo) {
      onGoToConnect();
      return;
    }
    const nextDischarge = !basicInfo.dischargeMosEnabled;
    const title = nextDischarge ? 'Start Vehicle?' : 'Stop Vehicle Output?';
    const body = nextDischarge
      ? 'Turns ON the Discharge MOSFET (0xE1) to power the vehicle.'
      : 'Turns OFF the Discharge MOSFET (0xE1) to lock vehicle drive output.';

    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(`${title}\n\n${body}`)) {
        void setMosfetStates(basicInfo.chargeMosEnabled, nextDischarge);
      }
      return;
    }

    Alert.alert(title, body, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: nextDischarge ? 'Start' : 'Lock',
        style: nextDischarge ? 'default' : 'destructive',
        onPress: () =>
          void setMosfetStates(basicInfo.chargeMosEnabled, nextDischarge),
      },
    ]);
  };

  const isCharging = isLive && (basicInfo?.currentA ?? 0) > 0.25;
  const isChargingView = isCharging || previewCharging;

  useEffect(() => {
    if (!isChargingView) return;
    let phase = 0;
    const timer = setInterval(() => {
      phase += 0.16;
      setWavePhase(phase);
      setGlowPulse(0.55 + 0.45 * Math.sin(phase * 0.8));
    }, 40);
    return () => clearInterval(timer);
  }, [isChargingView]);

  // Dynamic charge ETA & expected completion time
  const chargeHoursRemaining = (() => {
    if (!displayInfo) return 4.5;
    if (isCharging && basicInfo) {
      const remAh = Math.max(
        0,
        basicInfo.nominalCapacityAh - basicInfo.residualCapacityAh
      );
      return Math.max(0.15, remAh / Math.max(0.5, basicInfo.currentA));
    }
    if (displayInfo.socPercent >= 99) return 0;
    return Number((((100 - displayInfo.socPercent) / 100) * 5).toFixed(2));
  })();

  const formatDurationLabel = (hours: number) => {
    if (hours <= 0) return '0 mins';
    const totalMins = Math.max(1, Math.round(hours * 60));
    const hrs = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    if (hrs > 0 && mins > 0) return `${hrs} hr${hrs > 1 ? 's' : ''} ${mins} mins`;
    if (hrs > 0) return `${hrs} hr${hrs > 1 ? 's' : ''}`;
    return `${mins} mins`;
  };

  const etaClockLabel = (() => {
    const finishMs = nowMs + chargeHoursRemaining * 3600 * 1000;
    const d = new Date(finishMs);
    let h = d.getHours();
    const m = d.getMinutes();
    const suffix = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return `${h}:${m < 10 ? `0${m}` : m} ${suffix}`;
  })();

  const targetHoursRemaining = (() => {
    const currentPct = soc ?? 50;
    if (currentPct >= reminderTargetPct) return 0;
    if (isCharging && basicInfo && basicInfo.nominalCapacityAh > 0) {
      const targetAh = (basicInfo.nominalCapacityAh * reminderTargetPct) / 100;
      const diffAh = Math.max(0, targetAh - basicInfo.residualCapacityAh);
      return diffAh / Math.max(0.5, basicInfo.currentA);
    }
    return ((reminderTargetPct - currentPct) / 100) * 5;
  })();

  const targetEtaClockLabel = (() => {
    const finishMs = nowMs + targetHoursRemaining * 3600 * 1000;
    const d = new Date(finishMs);
    let h = d.getHours();
    const m = d.getMinutes();
    const suffix = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return `${h}:${m < 10 ? `0${m}` : m} ${suffix}`;
  })();

  const durationText = formatDurationLabel(chargeHoursRemaining);
  const chargeHeadline =
    soc !== null && soc >= 99
      ? 'Battery 100% Full'
      : `~${durationText} to complete`;

  const chargeSubCopy =
    soc !== null && soc >= 99
      ? 'Full charge reached • Auto cut off active'
      : `Expected full by ${etaClockLabel} • Charger auto cut off`;

  useEffect(() => {
    if (!reminderSavedTime || !isLive || soc === null) return;
    if (soc >= reminderTargetPct) {
      setReminderSavedTime(null);
      const msg = `Charging Reminder: Your battery has reached ${soc}%!`;
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.alert(msg);
      } else {
        Alert.alert('Charging Target Reached', msg);
      }
    }
  }, [isLive, reminderSavedTime, reminderTargetPct, soc]);

  // Animated flowing & glowing wave path inside ZX while charging
  const fillFraction =
    soc !== null ? Math.max(0.08, Math.min(1, soc / 100)) : 0.48;
  const liquidTopY = 176 - (176 - 14) * fillFraction;
  const buildWavePath = (phaseOffset: number, yShift: number, amp: number) => {
    const pts: string[] = [];
    for (let x = 0; x <= 360; x += 20) {
      const y =
        liquidTopY + yShift + amp * Math.sin((x / 360) * Math.PI * 3.5 + phaseOffset);
      pts.push(x === 0 ? `M 0 ${y.toFixed(1)}` : `L ${x} ${y.toFixed(1)}`);
    }
    pts.push('L 360 190 L 0 190 Z');
    return pts.join(' ');
  };
  const liquidWavePath = buildWavePath(wavePhase, 0, 7);
  const liquidGlowWavePath = buildWavePath(wavePhase + 1.8, 3, 8);

  return (
    <View
      style={[
        styles.screen,
        { backgroundColor: isDark ? '#000000' : theme.bg },
      ]}
    >
      {/* Fixed Top Header: User Profile w/ image on left, Slick logo centered, Bluetooth on right; clean white/theme BG */}
      <View
        style={[
          styles.fixedTopHeader,
          {
            backgroundColor: isDark ? '#000000' : '#FFFFFF',
          },
        ]}
      >
        <View style={styles.headerLeftSlot}>
          <TouchableOpacity
            style={[
              styles.avatarCircle,
              {
                backgroundColor: isDark ? '#1A1C1E' : '#F1F5F9',
                borderColor: isDark ? '#2D3136' : '#CBD5E1',
              },
            ]}
            onPress={onGoToProfile}
            activeOpacity={0.8}
            accessibilityLabel="Open user profile"
          >
            <DriverAvatar
              uri={settings.ownerImageUri}
              style={styles.avatarPhoto}
            />
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={[
            styles.slickBrandRow,
            isDark && styles.slickBrandDarkPill,
          ]}
          onPress={onGoToProfile}
          activeOpacity={0.75}
        >
          <Image
            source={SLICK_BRAND_LOGO}
            style={styles.slickBrandLogo}
            resizeMode="contain"
          />
        </TouchableOpacity>

        <View style={styles.headerRightSlot}>
          <TouchableOpacity
            style={[
              styles.menuCircleBtn,
              {
                backgroundColor: isLive
                  ? isDark
                    ? '#16301A'
                    : '#ECFCCB'
                  : isDark
                    ? '#1A1C1E'
                    : '#F1F5F9',
              },
            ]}
            onPress={onGoToConnect}
            activeOpacity={0.8}
            accessibilityLabel="Connect battery via Bluetooth"
          >
            <Ionicons
              name="bluetooth"
              size={20}
              color={
                isLive
                  ? isDark
                    ? '#C8F23A'
                    : '#4D7C0F'
                  : theme.textPrimary
              }
            />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshingSync}
            onRefresh={() => {
              setRefreshingSync(true);
              void syncDriverFromAdmin().finally(() => {
                setRefreshingSync(false);
              });
            }}
          />
        }
      >

      {/* Dual KPIs Row: Battery Percentage + Estimated Kilometer Range */}
      <View style={styles.kpiRow}>
        <TouchableOpacity
          style={styles.kpiCol}
          activeOpacity={0.75}
          onPress={() => (isLive ? onGoToFleet('battery') : onGoToConnect())}
        >
          <Text
            style={[
              styles.kpiBigNum,
              {
                color:
                  soc !== null
                    ? soc < 20
                      ? '#EF4444'
                      : theme.textPrimary
                    : theme.textMuted,
                fontWeight: '700',
              },
            ]}
            numberOfLines={1}
          >
            {soc !== null ? `${soc}%` : '--%'}
          </Text>
          <Text
            style={[
              styles.batteryStatusHint,
              {
                color: isLive
                  ? isDark
                    ? '#4ADE80'
                    : '#16A34A'
                  : theme.textSecondary,
              },
            ]}
          >
            {isLive
              ? mode === 'ble'
                ? 'Battery connected · Live %'
                : 'Simulator connected · Live %'
              : soc !== null
                ? 'Last percentage · Connect battery to check actual value'
                : 'Not connected · Connect battery to check actual value'}
          </Text>
        </TouchableOpacity>

        <View style={styles.kpiColRight}>
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={!displayInfo ? onGoToConnect : cycleRideMode}
          >
            <Text
              style={[
                styles.kpiBigNum,
                {
                  color: estimatedRangeKm !== null ? '#65A30D' : theme.textMuted,
                  fontWeight: '700',
                  textAlign: 'right',
                },
              ]}
              numberOfLines={1}
            >
              {estimatedRangeKm !== null
                ? `${estimatedRangeKm.toFixed(0)} Km`
                : '-- Km'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.7}
            onPress={cycleRideMode}
            style={styles.modeTextTap}
          >
            <Text
              style={[
                styles.modeOrderText,
                { color: isDark ? '#C8F23A' : '#4D7C0F' },
              ]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {activeModeOrderLabel} · Switch Mode
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Lower Hero Backdrop with Green Mist Glow + S-Curve Wave */}
      <View
        style={styles.heroGlowStage}
        onLayout={(e) => {
          const w = Math.round(e.nativeEvent.layout.width);
          if (w > 0 && w !== stageMeasuredWidth) {
            setStageMeasuredWidth(w);
          }
        }}
      >
        {/* Green gradient mist floor rising cleanly across 100% width behind S-curve wave */}
        <Svg
          width={stageWidth}
          height={250}
          viewBox={`0 0 ${stageWidth} 250`}
          style={styles.greenMistBg}
        >
          <Defs>
            <LinearGradient id="heroLimeMist" x1="0" y1="0" x2="0" y2="1">
              <Stop
                offset="0%"
                stopColor={isDark ? '#000000' : '#FFFFFF'}
                stopOpacity="0"
              />
              <Stop
                offset="28%"
                stopColor={isDark ? '#84CC16' : '#A3E635'}
                stopOpacity={isDark ? '0.24' : '0.32'}
              />
              <Stop
                offset="66%"
                stopColor="#9CD311"
                stopOpacity={isDark ? '0.52' : '0.68'}
              />
              <Stop
                offset="100%"
                stopColor={isDark ? '#9CD311' : '#84CC16'}
                stopOpacity={isDark ? '0.82' : '0.94'}
              />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width={stageWidth} height="250" fill="url(#heroLimeMist)" />
        </Svg>

        {isChargingView ? (
          /* STATE A: Vehicle Charging — Flowing & Glowing Animated ZX View */
          <View style={styles.zxStageWrapper}>
            <Svg
              width="100%"
              height={188}
              viewBox="0 0 360 190"
              style={styles.zxSvg}
            >
              <Defs>
                <ClipPath id="zxLiquidClip">
                  <Path d="M 14 12 L 150 12 L 150 42 L 62 148 L 152 148 L 152 178 L 12 178 L 12 148 L 100 42 L 14 42 Z M 171 12 L 211 12 L 247 62 L 283 12 L 323 12 L 267 95 L 323 178 L 283 178 L 247 128 L 211 178 L 171 178 L 227 95 Z" />
                </ClipPath>
              </Defs>

              {/* Soft outer green aura behind ZX while charging */}
              <Path
                d="M 14 12 L 150 12 L 150 42 L 62 148 L 152 148 L 152 178 L 12 178 L 12 148 L 100 42 L 14 42 Z M 171 12 L 211 12 L 247 62 L 283 12 L 323 12 L 267 95 L 323 178 L 283 178 L 247 128 L 211 178 L 171 178 L 227 95 Z"
                fill="#C8F23A"
                fillOpacity={glowPulse * 0.14}
              />

              {/* Dark base letters */}
              <Path
                d="M 14 12 L 150 12 L 150 42 L 62 148 L 152 148 L 152 178 L 12 178 L 12 148 L 100 42 L 14 42 Z M 171 12 L 211 12 L 247 62 L 283 12 L 323 12 L 267 95 L 323 178 L 283 178 L 247 128 L 211 178 L 171 178 L 227 95 Z"
                fill={isDark ? '#2E3033' : '#E2E8F0'}
              />

              {/* Animated flowing & pulsing neon-lime liquid */}
              <G clipPath="url(#zxLiquidClip)">
                <Path
                  d={liquidWavePath}
                  fill={soc !== null && soc < 20 ? '#EF4444' : '#B7E81C'}
                />
                <Path
                  d={liquidGlowWavePath}
                  fill={soc !== null && soc < 20 ? '#F87171' : '#DCFF5A'}
                  fillOpacity={glowPulse}
                />
              </G>
            </Svg>

            {/* Bottom Left Charging ETA Copy + Set Reminder Trigger */}
            <View style={styles.chargeEtaBlock}>
              <Text style={[styles.chargeEtaTitle, { color: theme.textPrimary }]}>
                {chargeHeadline}
              </Text>
              <Text style={[styles.chargeEtaSub, { color: theme.textSecondary }]}>
                {chargeSubCopy}
              </Text>

              <TouchableOpacity
                style={[
                  styles.setReminderPill,
                  reminderSavedTime
                    ? { backgroundColor: '#C8F23A', borderColor: '#C8F23A' }
                    : {
                        backgroundColor: isDark
                          ? 'rgba(200,242,58,0.16)'
                          : 'rgba(200,242,58,0.28)',
                        borderColor: '#C8F23A',
                      },
                ]}
                activeOpacity={0.85}
                onPress={() => setReminderModalOpen(true)}
              >
                <Ionicons
                  name={reminderSavedTime ? 'notifications' : 'notifications-outline'}
                  size={13}
                  color={reminderSavedTime ? '#111827' : isDark ? '#C8F23A' : '#3F6212'}
                />
                <Text
                  style={[
                    styles.setReminderPillText,
                    {
                      color: reminderSavedTime
                        ? '#111827'
                        : isDark
                          ? '#C8F23A'
                          : '#3F6212',
                    },
                  ]}
                >
                  {reminderSavedTime
                    ? `Reminder: ${reminderTargetPct}% (${reminderSavedTime})`
                    : 'Set Reminder'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Front ZX Bike Overlapping Right Edge (always uses the clean studio cutout for all drivers) */}
            <Image
              source={CHARGING_SCOOTER_IMAGE}
              style={styles.zxOverlayScooter}
              resizeMode="contain"
            />
          </View>
        ) : (
          /* STATE B: Normal Idle/Ride — Full 360° Interactive Slick Bike Showcase */
          <View style={styles.normal360Stage} {...panResponder.panHandlers}>
            {/* Dark 3D elliptical turntable pedestal */}
            <Svg
              width="100%"
              height={90}
              viewBox="0 0 360 90"
              style={styles.turntableSvg}
            >
              <Ellipse
                cx="180"
                cy="48"
                rx="168"
                ry="34"
                fill={isDark ? '#050607' : '#FFFFFF'}
                stroke={isDark ? 'rgba(200,242,58,0.28)' : '#84CC16'}
                strokeWidth={isDark ? '1.2' : '2'}
              />
            </Svg>

            {/* 360°-rotatable Slick Bike using all 36 real 10° turntable frames (default for all drivers) */}
            <View
              style={{
                width: '100%',
                height: 284,
                marginBottom: 6,
                zIndex: 2,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {SCOOTER_360_ANGLES.map((angleSrc, idx) => (
                <Image
                  key={idx}
                  source={angleSrc}
                  style={[
                    styles.normalScooterImg,
                    {
                      position: 'absolute',
                      opacity: idx === activeAngleIdx ? 1 : 0,
                    },
                  ]}
                  resizeMode="contain"
                />
              ))}
            </View>

            {/* ↔ 360° Indicator Pill at Turntable Front Lip */}
            <TouchableOpacity
              style={styles.spinPillBtn}
              onPress={trigger360Spin}
              activeOpacity={0.8}
            >
              <Text style={styles.spinPillArrow}>↔</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Smooth S-Curve Pill Dock inside Bottom of Green Mist */}
        <View style={styles.ctaWaveWrap}>
          <Svg
            width={stageWidth}
            height={88}
            viewBox={`0 0 ${stageWidth} 88`}
            style={styles.ctaWaveSvg}
          >
            <Path
              d={ctaWavePath}
              fill={isDark ? '#141517' : '#F1F5F9'}
            />
          </Svg>

          <TouchableOpacity
            style={[
              styles.primaryLimeBtn,
              {
                backgroundColor: '#C8F23A',
              },
            ]}
            onPress={handleStartVehicleToggle}
            activeOpacity={0.85}
          >
            <Text style={styles.primaryLimeText}>
              {!isLive
                ? 'Connect Vehicle'
                : vehicleStarted
                  ? 'Vehicle Connected'
                  : 'Start Vehicle'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Lower Rounded Sheet */}
      <View style={styles.dockContainer}>
        <View
          style={[
            styles.lowerSheet,
            {
              backgroundColor: isDark ? '#141517' : '#F1F5F9',
            },
          ]}
        >
          {/* 1 → 2 → 3 Interactive Bento Cards (No dots, no progress bars, Admin DB ODO + Ajjas GPS) */}
          {(() => {
            const bat = settings.syncedDriver?.assignedBattery;
            const cardBg = isDark ? '#0B0C0E' : '#FFFFFF';
            const trackBg = isDark ? '#1F2937' : '#E2E8F0';
            const activeKm =
              tripView === 'today'
                ? tripStats.todayKm
                : tripView === 'tripA'
                  ? tripStats.tripAKm
                  : tripStats.tripBKm;
            const dailyScaleKm = Math.max(50, Math.ceil((activeKm || 1) / 25) * 25);
            const driveRatio = Math.max(0, Math.min(1, activeKm / dailyScaleKm));
            const donutSize = 90;
            const strokeW = 10;
            const r = (donutSize - strokeW) / 2;
            const circ = 2 * Math.PI * r;
            const dashOffset = circ * (1 - (activeKm > 0 ? Math.max(0.05, driveRatio) : 0));

            const avgTempC =
              displayInfo && displayInfo.temperaturesC.length > 0
                ? displayInfo.temperaturesC.reduce((sum, t) => sum + t, 0) /
                  displayInfo.temperaturesC.length
                : null;
            const tempLabel =
              avgTempC === null
                ? '--'
                : settings.temperatureUnit === 'F'
                  ? `${((avgTempC * 9) / 5 + 32).toFixed(1)} °F`
                  : `${avgTempC.toFixed(1)} °C`;

            const voltageV = displayInfo ? displayInfo.totalVoltageV : null;
            const currentA = displayInfo ? displayInfo.currentA : null;
            const currentLabel =
              currentA === null
                ? '-- A'
                : `${currentA >= 0 ? '+' : ''}${currentA.toFixed(1)} A`;
            const currentState =
              currentA === null
                ? 'Connect BLE'
                : currentA > 0.25
                  ? 'Charging'
                  : currentA < -0.05
                    ? 'Supplying'
                    : 'Standby';

            return (
              <>
                {isOutOfZone && (
                  <TouchableOpacity
                    activeOpacity={0.9}
                    onPress={() => setZoneModalOpen(true)}
                    style={styles.zoneOutBanner}
                  >
                    <View style={styles.zoneOutIconBox}>
                      <Ionicons name="alert-circle" size={20} color="#DC2626" />
                    </View>
                    <View style={styles.satRentCopy}>
                      <Text style={styles.zoneOutTitle}>
                        Alert: Out of Operating Zone!
                      </Text>
                      <Text style={styles.zoneOutSub}>
                        You are crossing outside your zone. Your vehicle will turn off and a penalty will apply.
                      </Text>
                      {zoneAlertTime ? (
                        <Text style={styles.zoneOutTime}>
                          Detected:{' '}
                          {new Date(zoneAlertTime).toLocaleString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </Text>
                      ) : null}
                    </View>
                    <View style={styles.zoneOutCta}>
                      <Text style={styles.zoneOutCtaText}>Zone Map</Text>
                    </View>
                  </TouchableOpacity>
                )}

                {rentBanner && (
                  <TouchableOpacity
                    activeOpacity={0.88}
                    onPress={onGoToWallet}
                    style={[
                      styles.satRentBanner,
                      rentBanner.kind === 'overdue'
                        ? {
                            backgroundColor: isDark ? '#2B1111' : '#FEE2E2',
                            borderColor: isDark ? '#DC2626' : '#EF4444',
                          }
                        : {
                            backgroundColor: isDark ? '#2B1F09' : '#FEF3C7',
                            borderColor: isDark ? '#B45309' : '#F59E0B',
                          },
                    ]}
                  >
                    <View
                      style={[
                        styles.satRentIconBox,
                        rentBanner.kind === 'overdue'
                          ? { backgroundColor: isDark ? '#450A0A' : '#FECACA' }
                          : { backgroundColor: isDark ? '#451A03' : '#FDE68A' },
                      ]}
                    >
                      <Ionicons
                        name={
                          rentBanner.kind === 'overdue'
                            ? 'alert-circle-outline'
                            : 'warning-outline'
                        }
                        size={18}
                        color={
                          rentBanner.kind === 'overdue'
                            ? isDark
                              ? '#FCA5A5'
                              : '#DC2626'
                            : isDark
                              ? '#FBBF24'
                              : '#B45309'
                        }
                      />
                    </View>
                    <View style={styles.satRentCopy}>
                      <Text
                        style={[
                          styles.satRentTitle,
                          {
                            color:
                              rentBanner.kind === 'overdue'
                                ? isDark
                                  ? '#FECACA'
                                  : '#991B1B'
                                : isDark
                                  ? '#FDE68A'
                                  : '#92400E',
                          },
                        ]}
                      >
                        {rentBanner.title}
                      </Text>
                      <Text
                        style={[
                          styles.satRentSub,
                          {
                            color:
                              rentBanner.kind === 'overdue'
                                ? isDark
                                  ? '#FCA5A5'
                                  : '#B91C1C'
                                : isDark
                                  ? '#FCD34D'
                                  : '#B45309',
                          },
                        ]}
                      >
                        {rentBanner.subtitle}
                      </Text>
                    </View>
                    <View style={styles.satRentCta}>
                      <Text style={styles.satRentCtaText}>Pay Now</Text>
                    </View>
                  </TouchableOpacity>
                )}

                {/* ROW 1 (1 Card): Actual Daily GPS Distance & Odometer Breakdown */}
                <View style={[styles.bentoHeroCard, { backgroundColor: cardBg }]}>
                  <View style={styles.bentoHeroHeader}>
                    <Text style={[styles.bentoHeroTitle, { color: theme.textPrimary }]}>
                      {tripView === 'today'
                        ? "Today's Drive"
                        : tripView === 'tripA'
                          ? 'Trip A Distance'
                          : 'Trip B Distance'}
                    </Text>

                    <View style={[styles.tripTabsWrap, { backgroundColor: trackBg }]}>
                      {(
                        [
                          { key: 'today', label: 'Today' },
                          { key: 'tripA', label: 'Trip A' },
                          { key: 'tripB', label: 'Trip B' },
                        ] as const
                      ).map((tab) => {
                        const active = tripView === tab.key;
                        return (
                          <TouchableOpacity
                            key={tab.key}
                            activeOpacity={0.85}
                            onPress={() => setTripView(tab.key)}
                            style={[
                              styles.tripTabPill,
                              active && { backgroundColor: '#C8F23A' },
                            ]}
                          >
                            <Text
                              style={[
                                styles.tripTabText,
                                { color: active ? '#111827' : theme.textSecondary },
                              ]}
                            >
                              {tab.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>

                  <View style={styles.donutBodyRow}>
                    <View style={styles.donutWrap}>
                      <Svg width={donutSize} height={donutSize}>
                        <Circle
                          cx={donutSize / 2}
                          cy={donutSize / 2}
                          r={r}
                          stroke={trackBg}
                          strokeWidth={strokeW}
                          fill="none"
                        />
                        <Circle
                          cx={donutSize / 2}
                          cy={donutSize / 2}
                          r={r}
                          stroke="#9CD311"
                          strokeWidth={strokeW}
                          strokeDasharray={`${circ} ${circ}`}
                          strokeDashoffset={dashOffset}
                          strokeLinecap="round"
                          transform={`rotate(-90 ${donutSize / 2} ${donutSize / 2})`}
                          fill="none"
                        />
                      </Svg>
                      <View style={styles.donutCenter}>
                        <Text style={[styles.donutVal, { color: theme.textPrimary }]}>
                          {activeKm.toFixed(1)}
                        </Text>
                        <Text style={[styles.donutUnit, { color: theme.textMuted }]}>
                          km
                        </Text>
                      </View>
                    </View>

                    <View style={styles.donutStatsCol}>
                      <Text style={[styles.legendText, { color: theme.textPrimary }]}>
                        {tripView === 'today' ? 'Today GPS: ' : 'Trip GPS: '}
                        +{activeKm.toFixed(1)} km
                      </Text>
                      <Text style={[styles.legendText, { color: theme.textSecondary }]}>
                        {assignedVehicle
                          ? `${assignedVehicle.registrationNumber} Base: ${adminBaseOdoKm.toLocaleString('en-IN')} km`
                          : 'No vehicle assigned'}
                      </Text>
                      {tripView !== 'today' ? (
                        <View style={styles.donutActionRow}>
                          <TouchableOpacity
                            activeOpacity={0.8}
                            onPress={() => {
                              void resetAjjasTrip(tripView).then((nextStats) => {
                                setTripStats(nextStats);
                              });
                            }}
                            style={[styles.resetMiniBtn, { backgroundColor: trackBg }]}
                          >
                            <Text style={[styles.resetMiniText, { color: theme.textPrimary }]}>
                              Reset
                            </Text>
                          </TouchableOpacity>
                        </View>
                      ) : null}
                    </View>
                  </View>
                </View>

                {/* ROW 2 (2 Cards): Pack Voltage | Odometer */}
                <View style={styles.statCardsRow}>
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => (isLive ? void refreshNow() : onGoToConnect())}
                    style={[styles.bentoTwoCard, { backgroundColor: cardBg }]}
                  >
                    <View style={styles.bentoHeaderLine}>
                      <Text style={[styles.bentoCardLabel, { color: theme.textMuted }]}>
                        Pack Voltage
                      </Text>
                      <Text style={[styles.bentoTag, { color: '#65A30D' }]}>
                        {displayInfo ? `${Math.abs(displayInfo.powerW).toFixed(0)} W` : 'Tap'}
                      </Text>
                    </View>
                    <Text style={[styles.bentoBigVal, { color: theme.textPrimary }]}>
                      {voltageV !== null
                        ? `${voltageV.toFixed(1)} V`
                        : bat?.voltage || '-- V'}
                    </Text>
                    <Text style={[styles.bentoSubText, { color: theme.textSecondary }]}>
                      {displayInfo
                        ? 'Live supply • Tap to refresh'
                        : 'Assigned pack voltage'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => {
                      if (assignedVehicle) {
                        setShowGpsOdoOnly((prev) => !prev);
                      } else {
                        onGoToFleet('vehicle');
                      }
                    }}
                    style={[styles.bentoTwoCard, { backgroundColor: cardBg }]}
                  >
                    <View style={styles.bentoHeaderLine}>
                      <Text style={[styles.bentoCardLabel, { color: theme.textMuted }]}>
                        {showGpsOdoOnly ? 'Kms Run' : 'Odometer'}
                      </Text>
                      <Text style={[styles.bentoTag, { color: '#65A30D' }]} numberOfLines={1}>
                        {assignedVehicle
                          ? assignedVehicle.registrationNumber
                          : 'Unassigned'}
                      </Text>
                    </View>
                    <Text style={[styles.bentoBigVal, { color: theme.textPrimary }]}>
                      {!assignedVehicle
                        ? '-- km'
                        : showGpsOdoOnly
                          ? `+${tripStats.gpsOdoKm.toFixed(1)} km`
                          : `${totalOdoKm.toFixed(1)} km`}
                    </Text>
                    <Text
                      style={[styles.bentoSubText, { color: theme.textSecondary }]}
                      numberOfLines={1}
                    >
                      {!assignedVehicle
                        ? 'Assign vehicle in Admin'
                        : showGpsOdoOnly
                          ? `Today: +${tripStats.todayKm.toFixed(1)} km`
                          : `Base ${adminBaseOdoKm.toLocaleString('en-IN')} km + ${tripStats.gpsOdoKm.toFixed(1)} km run`}
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* ROW 3 (3 Cards): Current Supply | Temp (°C/°F) | Ride Mode */}
                <View style={styles.threeCardsRow}>
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => (isLive ? void refreshNow() : onGoToConnect())}
                    style={[styles.bentoThreeCard, { backgroundColor: cardBg }]}
                  >
                    <Text style={[styles.bentoThreeLabel, { color: theme.textMuted }]}>
                      Current
                    </Text>
                    <Text
                      style={[styles.bentoThreeVal, { color: theme.textPrimary }]}
                      numberOfLines={1}
                    >
                      {currentLabel}
                    </Text>
                    <Text
                      style={[
                        styles.bentoThreeSub,
                        {
                          color:
                            currentA !== null && currentA > 0.25
                              ? '#65A30D'
                              : theme.textSecondary,
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {currentState}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() =>
                      void updateSettings({
                        temperatureUnit: settings.temperatureUnit === 'C' ? 'F' : 'C',
                      })
                    }
                    style={[styles.bentoThreeCard, { backgroundColor: cardBg }]}
                  >
                    <Text style={[styles.bentoThreeLabel, { color: theme.textMuted }]}>
                      Temp
                    </Text>
                    <Text
                      style={[styles.bentoThreeVal, { color: theme.textPrimary }]}
                      numberOfLines={1}
                    >
                      {tempLabel}
                    </Text>
                    <Text
                      style={[styles.bentoThreeSub, { color: theme.textSecondary }]}
                      numberOfLines={1}
                    >
                      Tap °C / °F
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={cycleRideMode}
                    style={[styles.bentoThreeCard, { backgroundColor: cardBg }]}
                  >
                    <Text style={[styles.bentoThreeLabel, { color: theme.textMuted }]}>
                      Mode
                    </Text>
                    <Text
                      style={[styles.bentoThreeVal, { color: '#65A30D' }]}
                      numberOfLines={1}
                    >
                      {activeRideMode.label}
                    </Text>
                    <Text
                      style={[styles.bentoThreeSub, { color: theme.textSecondary }]}
                      numberOfLines={1}
                    >
                      {activeRideMode.topSpeedKmh} km/h
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            );
          })()}

          {/* Assigned Operating Zone Card (Above Current Location) */}
          <TouchableOpacity
            style={[
              styles.zoneHomeCard,
              {
                backgroundColor: isOutOfZone
                  ? '#FEF2F2'
                  : isDark
                    ? '#141619'
                    : '#FFFFFF',
              },
            ]}
            onPress={() => {
              if (hasAssignedZones) {
                setZoneModalOpen(true);
              } else {
                onGoToProfile();
              }
            }}
            activeOpacity={0.85}
          >
            <View
              style={[
                styles.zoneHomeIcon,
                {
                  backgroundColor: hasAssignedZones
                    ? '#C8F23A'
                    : isDark
                      ? '#1E293B'
                      : '#F1F5F9',
                },
              ]}
            >
              <Ionicons
                name="map"
                size={17}
                color={hasAssignedZones ? '#111827' : theme.textSecondary}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text
                style={[styles.zoneHomeTitle, { color: theme.textPrimary }]}
                numberOfLines={1}
              >
                {hasAssignedZones
                  ? `${assignedZones.length > 1 ? 'Zones' : 'Zone'}: ${assignedZones.map((z) => z.name).join(', ')}`
                  : 'Operating Zone'}
              </Text>
              <Text
                style={[styles.zoneHomeSub, { color: theme.textSecondary }]}
                numberOfLines={1}
              >
                {hasAssignedZones
                  ? `PIN ${assignedZonePins.join(', ')}${assignedZoneCities.length > 0 ? ` • ${assignedZoneCities.join(', ')}` : ''}`
                  : 'No zone assigned yet'}
              </Text>
            </View>
            <View
              style={[
                styles.zoneHomePill,
                {
                  backgroundColor: isOutOfZone
                    ? '#FEE2E2'
                    : hasAssignedZones
                      ? isDark
                        ? '#1F2937'
                        : '#F1F5F9'
                      : 'transparent',
                },
              ]}
            >
              <Text
                style={[
                  styles.zoneHomeCta,
                  { color: isOutOfZone ? '#DC2626' : theme.textPrimary },
                ]}
              >
                {isOutOfZone ? 'OUT OF ZONE' : hasAssignedZones ? 'View Map' : 'Details'}
              </Text>
              <Ionicons
                name="chevron-forward"
                size={14}
                color={theme.textSecondary}
              />
            </View>
          </TouchableOpacity>

          {/* Clean Live Point Map Only — Kept Last at Bottom */}
          <View
            style={[
              styles.locationCardFull,
              {
                backgroundColor: isDark ? '#141619' : '#F1F5F9',
              },
            ]}
          >
            <LivePointMap
              lat={liveLat}
              lng={liveLng}
              isDark={isDark}
              hasLiveFeed={Boolean(activeAjjasToken || driverMapRaw)}
              statusMessage={mapError}
              height={240}
            />
          </View>
        </View>
      </View>

      {/* SOS Alarm Modal */}
      <Modal
        visible={sosOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setSosOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.card, borderColor: theme.border },
            ]}
          >
            <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>
              SOS &amp; Emergency Lock
            </Text>
            <Text style={[styles.modalBody, { color: theme.textSecondary }]}>
              Vehicle: {settings.vehicleName} ({settings.vehiclePlate})
              {'\n'}Battery: {soc !== null ? `${soc}%` : 'Not connected'}
              {'\n\n'}You can immediately lock the Discharge MOSFET from the
              Start/Lock button or inspect protection faults in Battery → Diag.
            </Text>
            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={[
                  styles.modalSecondaryBtn,
                  { backgroundColor: theme.cardElevated },
                ]}
                onPress={() => {
                  setSosOpen(false);
                  onGoToDiag();
                }}
              >
                <Text
                  style={[styles.modalSecondaryText, { color: theme.textPrimary }]}
                >
                  Open Diagnostics
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalCloseBtn, { backgroundColor: '#C8F23A' }]}
                onPress={() => setSosOpen(false)}
              >
                <Text style={[styles.modalCloseText, { color: '#111827' }]}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Assigned Zone Map Modal */}
      <Modal
        visible={zoneModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setZoneModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.card, borderColor: theme.border, borderWidth: 1 },
            ]}
          >
            <View style={styles.reminderHeaderRow}>
              <View style={styles.reminderIconCircle}>
                <Ionicons name="map" size={18} color="#111827" />
              </View>
              <View style={{ flex: 1 }}>
                <Text
                  style={[
                    styles.modalTitle,
                    { color: theme.textPrimary, marginBottom: 2 },
                  ]}
                  numberOfLines={1}
                >
                  {hasAssignedZones
                    ? assignedZones.map((z) => z.name).join(', ')
                    : 'Operating Zone'}
                </Text>
                <Text style={[styles.locationSub, { color: theme.textSecondary }]} numberOfLines={1}>
                  {hasAssignedZones
                    ? `PIN ${assignedZonePins.join(', ')}${assignedZoneCities.length > 0 ? ` • ${assignedZoneCities.join(', ')}` : ''}`
                    : 'Assigned area'}
                </Text>
              </View>
            </View>

            <View style={{ marginTop: 12 }}>
              <ZoneMapView
                zones={assignedZones}
                liveLat={liveLat}
                liveLng={liveLng}
                isDark={isDark}
                height={340}
              />
            </View>

            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={[styles.modalCloseBtn, { backgroundColor: '#C8F23A' }]}
                onPress={() => setZoneModalOpen(false)}
              >
                <Text style={[styles.modalCloseText, { color: '#111827' }]}>
                  Close
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Out-of-Zone Boundary Alert Modal */}
      <Modal
        visible={zoneAlertModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setZoneAlertModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: '#FFFFFF',
                borderColor: '#FCA5A5',
                borderWidth: 1.5,
              },
            ]}
          >
            <View style={styles.reminderHeaderRow}>
              <View style={styles.zoneOutModalIcon}>
                <Ionicons name="warning" size={22} color="#DC2626" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.modalTitle, { color: '#991B1B', marginBottom: 2 }]}>
                  Zone Crossing Alert!
                </Text>
                <Text style={[styles.locationSub, { color: '#B91C1C' }]}>
                  {zoneAlertTime
                    ? new Date(zoneAlertTime).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : 'Active Geofence Breach'}
                </Text>
              </View>
            </View>

            <View style={styles.zoneOutModalBox}>
              <Text style={styles.zoneOutModalWarnText}>
                You are crossing outside your allowed zone ({geofenceStatus.zoneNames.join(', ') || 'Assigned Zone'}).
              </Text>
              <Text style={styles.zoneOutModalPenaltyText}>
                Your vehicle will turn off and a penalty will apply. Return inside your assigned PIN code zone immediately.
              </Text>
            </View>

            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={[styles.modalSecondaryBtn, { backgroundColor: '#F1F5F9' }]}
                onPress={() => {
                  setZoneAlertModalOpen(false);
                  setZoneModalOpen(true);
                }}
              >
                <Text style={[styles.modalSecondaryText, { color: '#0F172A' }]}>
                  View Allowed Zone
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalCloseBtn, { backgroundColor: '#DC2626' }]}
                onPress={() => setZoneAlertModalOpen(false)}
              >
                <Text style={[styles.modalCloseText, { color: '#FFFFFF' }]}>
                  Acknowledge
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Charging Reminder Popup Modal */}
      <Modal
        visible={reminderModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setReminderModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: theme.card, borderColor: theme.border },
            ]}
          >
            <View style={styles.reminderHeaderRow}>
              <View style={styles.reminderIconCircle}>
                <Ionicons name="notifications" size={18} color="#111827" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.modalTitle, { color: theme.textPrimary, marginBottom: 2 }]}>
                  Charging Reminder
                </Text>
                <Text style={[styles.locationSub, { color: theme.textSecondary }]}>
                  Expected Completion &amp; Auto Cut-Off
                </Text>
              </View>
            </View>

            <View
              style={[
                styles.reminderMsgBox,
                {
                  backgroundColor: isDark ? '#141517' : '#F8FAFC',
                  borderColor: isDark ? '#26292E' : '#E2E8F0',
                },
              ]}
            >
              <Text style={[styles.reminderMsgText, { color: theme.textPrimary }]}>
                {soc !== null && soc >= reminderTargetPct
                  ? `Battery is already at ${soc}% (target ${reminderTargetPct}% reached).`
                  : `Battery is at ${soc ?? '--'}%. Estimated remaining time to reach ${reminderTargetPct}%: ~${formatDurationLabel(targetHoursRemaining)} (expected at ${targetEtaClockLabel}).`}
              </Text>
              <Text style={[styles.reminderSubNote, { color: theme.textSecondary }]}>
                Charger will automatically cut off power once full capacity is reached.
              </Text>
            </View>

            <Text style={[styles.reminderTargetLabel, { color: theme.textSecondary }]}>
              Alert me when battery reaches:
            </Text>
            <View style={styles.reminderChipsRow}>
              {([80, 90, 100] as const).map((pct) => {
                const active = reminderTargetPct === pct;
                return (
                  <TouchableOpacity
                    key={pct}
                    style={[
                      styles.reminderPctChip,
                      {
                        backgroundColor: active ? '#C8F23A' : theme.cardElevated,
                        borderColor: active ? '#C8F23A' : theme.border,
                      },
                    ]}
                    onPress={() => setReminderTargetPct(pct)}
                  >
                    <Text
                      style={[
                        styles.reminderPctText,
                        { color: active ? '#111827' : theme.textPrimary },
                      ]}
                    >
                      {pct === 100 ? '100% Full' : `${pct}%`}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                style={[
                  styles.modalSecondaryBtn,
                  { backgroundColor: theme.cardElevated },
                ]}
                onPress={() => {
                  setReminderSavedTime(null);
                  setReminderModalOpen(false);
                }}
              >
                <Text
                  style={[styles.modalSecondaryText, { color: theme.textPrimary }]}
                >
                  {reminderSavedTime ? 'Clear' : 'Cancel'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.modalCloseBtn, { backgroundColor: '#C8F23A' }]}
                onPress={() => {
                  setReminderSavedTime(targetEtaClockLabel);
                  setReminderModalOpen(false);
                }}
              >
                <Text style={[styles.modalCloseText, { color: '#111827' }]}>
                  Save Reminder
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  fixedTopHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 10,
  },
  content: {
    paddingTop: 4,
    paddingBottom: 16,
  },
  satRentBanner: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  satRentIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  satRentCopy: {
    flex: 1,
    gap: 2,
  },
  satRentTitle: {
    fontSize: 13,
    fontWeight: '800',
  },
  satRentSub: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  satRentCta: {
    backgroundColor: '#111827',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
  },
  satRentCtaText: {
    color: '#C8F23A',
    fontSize: 11.5,
    fontWeight: '800',
  },
  slickBrandRow: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  slickBrandDarkPill: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  slickBrandLogo: {
    width: 156,
    height: 44,
  },
  headerLeftSlot: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  headerRightSlot: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
  },
  heroIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarPhoto: {
    width: 38,
    height: 38,
    borderRadius: 19,
  },
  menuCircleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingHorizontal: 18,
    marginTop: 14,
    zIndex: 30,
  },
  kpiCol: {
    flex: 0.95,
    alignItems: 'flex-start',
    paddingRight: 6,
  },
  batteryStatusHint: {
    fontSize: 10.5,
    lineHeight: 14,
    fontWeight: '500',
    marginTop: 2,
  },
  kpiColRight: {
    flex: 1.05,
    alignItems: 'flex-end',
    paddingLeft: 8,
    position: 'relative',
    zIndex: 40,
  },
  modeTextTap: {
    marginTop: 4,
    paddingVertical: 2,
  },
  modeOrderText: {
    fontSize: 12.5,
    fontWeight: '700',
    textAlign: 'right',
  },
  kpiBigNum: {
    fontSize: 44,
    fontWeight: '400',
    letterSpacing: -1,
    lineHeight: 50,
  },
  heroGlowStage: {
    width: '100%',
    paddingTop: 10,
    position: 'relative',
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  greenMistBg: {
    position: 'absolute',
    left: 0,
    bottom: 0,
    height: 250,
  },
  normal360Stage: {
    minHeight: 300,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'flex-end',
    position: 'relative',
    paddingTop: 4,
    paddingBottom: 6,
  },
  turntableSvg: {
    position: 'absolute',
    bottom: 6,
    left: 0,
    right: 0,
    zIndex: 1,
  },
  normalScooterImg: {
    width: '100%',
    height: 284,
    backgroundColor: 'transparent',
  },
  spinPillBtn: {
    position: 'absolute',
    bottom: 2,
    zIndex: 5,
    backgroundColor: '#2B2E33',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  spinPillArrow: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  zxStageWrapper: {
    minHeight: 296,
    position: 'relative',
    justifyContent: 'space-between',
    paddingLeft: 20,
    paddingRight: 18,
    paddingBottom: 20,
    overflow: 'hidden',
  },
  zxSvg: {
    width: '66%',
    maxWidth: 320,
    height: 184,
    alignSelf: 'flex-start',
  },
  zxOverlayScooter: {
    position: 'absolute',
    right: -190,
    bottom: -18,
    width: 455,
    height: 308,
    backgroundColor: 'transparent',
    pointerEvents: 'none',
  },
  chargeEtaBlock: {
    alignItems: 'flex-start',
    marginTop: 10,
    maxWidth: '52%',
    gap: 4,
    zIndex: 10,
  },
  chargeEtaTitle: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  chargeEtaSub: {
    fontSize: 11.5,
    fontWeight: '400',
    lineHeight: 16,
  },
  setReminderPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 6,
    marginTop: 4,
  },
  setReminderPillText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  reminderHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  reminderIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#C8F23A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reminderMsgBox: {
    borderRadius: 14,
    padding: 12,
    gap: 6,
    marginBottom: 12,
  },
  reminderMsgText: {
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 19,
  },
  reminderSubNote: {
    fontSize: 12,
    lineHeight: 17,
  },
  reminderTargetLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 8,
  },
  reminderChipsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  reminderPctChip: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  reminderPctText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  dockContainer: {
    width: '100%',
    marginTop: 0,
    alignItems: 'center',
  },
  ctaWaveWrap: {
    width: '100%',
    height: 88,
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaWaveSvg: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
  },
  primaryLimeBtn: {
    minWidth: 184,
    height: 48,
    borderRadius: 24,
    paddingHorizontal: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -2,
  },
  primaryLimeText: {
    color: '#111827',
    fontSize: 15,
    fontWeight: '600',
  },
  lowerSheet: {
    width: '100%',
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 24,
    gap: 14,
  },
  statCardsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  statCard: {
    flex: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 14,
  },
  statValue: {
    fontSize: 18,
    fontWeight: '700',
  },
  statUnit: {
    fontSize: 12,
    fontWeight: '400',
  },
  statLabel: {
    fontSize: 12,
    marginTop: 5,
  },
  statLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  bentoHeroCard: {
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 12,
  },
  bentoHeroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  bentoHeroTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  tripTabsWrap: {
    flexDirection: 'row',
    borderRadius: 999,
    padding: 3,
    gap: 2,
  },
  tripTabPill: {
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  tripTabText: {
    fontSize: 11,
    fontWeight: '700',
  },
  donutBodyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  donutWrap: {
    width: 90,
    height: 90,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  donutCenter: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  donutVal: {
    fontSize: 16,
    fontWeight: '800',
    lineHeight: 19,
  },
  donutUnit: {
    fontSize: 10,
    fontWeight: '600',
  },
  donutStatsCol: {
    flex: 1,
    gap: 6,
  },
  legendText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  donutActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  donutHint: {
    fontSize: 11,
  },
  resetMiniBtn: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  resetMiniText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  bentoTwoCard: {
    flex: 1,
    borderRadius: 16,
    paddingHorizontal: 13,
    paddingVertical: 13,
    gap: 5,
  },
  bentoHeaderLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  bentoCardLabel: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  bentoTag: {
    fontSize: 11,
    fontWeight: '700',
  },
  bentoBigVal: {
    fontSize: 19,
    fontWeight: '700',
  },
  bentoSubText: {
    fontSize: 11,
    marginTop: 1,
  },
  threeCardsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  bentoThreeCard: {
    flex: 1,
    borderRadius: 16,
    paddingHorizontal: 11,
    paddingVertical: 12,
    gap: 3,
  },
  bentoThreeLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  bentoThreeVal: {
    fontSize: 15.5,
    fontWeight: '700',
    marginTop: 2,
  },
  bentoThreeSub: {
    fontSize: 10.5,
  },
  locationCardFull: {
    borderRadius: 18,
    overflow: 'hidden',
  },
  zoneHomeCard: {
    borderRadius: 16,
    paddingHorizontal: 13,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  zoneHomeIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoneHomeTitle: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  zoneHomeSub: {
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 1,
  },
  zoneHomePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
  },
  zoneHomeCta: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  locationSub: {
    fontSize: 12,
    lineHeight: 17,
  },
  recentCard: {
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  recentTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  recentSub: {
    fontSize: 12,
    marginTop: 2,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    borderRadius: 20,
    padding: 18,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 8,
  },
  modalBody: {
    fontSize: 13,
    lineHeight: 19,
  },
  modalBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  modalSecondaryBtn: {
    flex: 1,
    borderRadius: 999,
    paddingVertical: 11,
    alignItems: 'center',
  },
  modalSecondaryText: {
    fontWeight: '700',
    fontSize: 13,
  },
  modalCloseBtn: {
    flex: 1,
    borderRadius: 999,
    paddingVertical: 11,
    alignItems: 'center',
  },
  modalCloseText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  zoneOutBanner: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#FCA5A5',
    backgroundColor: '#FEF2F2',
    paddingHorizontal: 12,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  zoneOutIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoneOutTitle: {
    color: '#991B1B',
    fontSize: 13,
    fontWeight: '800',
  },
  zoneOutSub: {
    color: '#B91C1C',
    fontSize: 11.5,
    fontWeight: '600',
    lineHeight: 16,
  },
  zoneOutTime: {
    color: '#7F1D1D',
    fontSize: 10.5,
    fontWeight: '700',
    marginTop: 2,
  },
  zoneOutCta: {
    backgroundColor: '#DC2626',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  zoneOutCtaText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  zoneOutModalIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoneOutModalBox: {
    marginTop: 12,
    borderRadius: 14,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    padding: 12,
    gap: 6,
  },
  zoneOutModalWarnText: {
    color: '#991B1B',
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 18,
  },
  zoneOutModalPenaltyText: {
    color: '#B91C1C',
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 18,
  },
});
