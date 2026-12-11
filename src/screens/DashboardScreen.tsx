import React, { useMemo } from 'react';
import {
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SocGauge } from '../components/SocGauge';
import { TelemetryChart } from '../components/TelemetryChart';
import { calculateEstimatedRangeKm } from '../protocol/jbdProtocol';
import { useBms } from '../store/BmsContext';
import { ThemePalette } from '../theme/colors';

interface DashboardScreenProps {
  onNavigateToConnect: () => void;
}

export const DashboardScreen: React.FC<DashboardScreenProps> = ({
  onNavigateToConnect,
}) => {
  const {
    mode,
    status,
    statusMessage,
    connectedDeviceId,
    connectedDeviceName,
    verifiedDeviceId,
    hardwareModel,
    basicInfo,
    cellInfo,
    history,
    settings,
    theme,
    iotStats,
    refreshNow,
    disconnect,
    setMosfetStates,
  } = useBms();

  const styles = useMemo(() => createStyles(theme), [theme]);

  const formatTemp = (tempC: number): string => {
    if (settings.temperatureUnit === 'F') {
      return `${((tempC * 9) / 5 + 32).toFixed(1)} °F`;
    }
    return `${tempC.toFixed(1)} °C`;
  };

  const confirmMosToggle = (
    target: 'charge' | 'discharge',
    nextValue: boolean
  ) => {
    if (!basicInfo) return;
    const label = target === 'charge' ? 'Charging MOSFET' : 'Discharging MOSFET';
    const applyToggle = () => {
      const nextCharge =
        target === 'charge' ? nextValue : basicInfo.chargeMosEnabled;
      const nextDischarge =
        target === 'discharge' ? nextValue : basicInfo.dischargeMosEnabled;
      void setMosfetStates(nextCharge, nextDischarge);
    };

    const title = `${nextValue ? 'Enable' : 'Disable'} ${label}?`;
    const body = `This sends JBD write command 0xE1 to turn ${nextValue ? 'ON' : 'OFF'} the ${label.toLowerCase()}.`;

    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(`${title}\n\n${body}`)) {
        applyToggle();
      }
      return;
    }

    Alert.alert(title, body, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: nextValue ? 'Turn ON' : 'Turn OFF',
        style: nextValue ? 'default' : 'destructive',
        onPress: applyToggle,
      },
    ]);
  };

  if (mode === 'disconnected' || !basicInfo) {
    return (
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.emptyContent}
      >
        <View style={styles.heroCard}>
          <Text style={styles.heroBadge}>JBD / JIABAIDA SMART BMS</Text>
          <Text style={styles.heroTitle}>No Battery Connected</Text>
          <Text style={styles.heroDesc}>
            Target MAC on sticker: {settings.targetMacAddress}
            {'\n'}Status: {statusMessage}
          </Text>

          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={onNavigateToConnect}
          >
            <Text style={styles.primaryBtnText}>
              Scan &amp; Connect via Bluetooth
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    );
  }

  const hasFaults = basicInfo.activeProtections.length > 0;
  const displayBatteryId =
    verifiedDeviceId ?? connectedDeviceName ?? connectedDeviceId ?? 'Verified';

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.statusCard}>
        <View style={styles.statusLeft}>
          <View
            style={[
              styles.statusDot,
              {
                backgroundColor:
                  status === 'connected' ? theme.green : theme.amber,
              },
            ]}
          />
          <View style={styles.statusTextWrap}>
            <Text style={styles.deviceTitle}>
              {hardwareModel || 'JBD Smart BMS'}
            </Text>
            <Text style={styles.deviceSub}>
              {mode === 'simulator' ? 'SIMULATOR' : 'LIVE BLE'} •{' '}
              {displayBatteryId}
            </Text>
          </View>
        </View>
        <View style={styles.statusActions}>
          <TouchableOpacity
            style={styles.smallBtn}
            onPress={() => void refreshNow()}
          >
            <Text style={styles.smallBtnText}>Poll</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.smallBtn, styles.disconnectBtn]}
            onPress={() => void disconnect()}
          >
            <Text style={styles.disconnectText}>Stop</Text>
          </TouchableOpacity>
        </View>
      </View>

      {hasFaults ? (
        <View style={styles.faultBanner}>
          <Text style={styles.faultTitle}>ACTIVE BMS PROTECTION</Text>
          <Text style={styles.faultList}>
            {basicInfo.activeProtections.join(' • ')}
          </Text>
        </View>
      ) : null}

      <View style={styles.gaugeCard}>
        <SocGauge
          socPercent={basicInfo.socPercent}
          voltageV={basicInfo.totalVoltageV}
          currentA={basicInfo.currentA}
        />
        <View style={styles.coreMetricsCol}>
          <MetricRow
            label="Est. Range"
            value={`${calculateEstimatedRangeKm(basicInfo.socPercent, settings.fullRangeKm).toFixed(1)} km`}
            color={theme.orange}
            theme={theme}
          />
          <MetricRow
            label="Current"
            value={`${basicInfo.currentA > 0 ? '+' : ''}${basicInfo.currentA.toFixed(2)} A`}
            color={
              basicInfo.currentA > 0.05
                ? theme.green
                : basicInfo.currentA < -0.05
                  ? theme.orange
                  : theme.textPrimary
            }
            theme={theme}
          />
          <MetricRow
            label="Power"
            value={`${Math.abs(basicInfo.powerW).toFixed(1)} W`}
            theme={theme}
          />
          <MetricRow
            label="Remaining"
            value={`${basicInfo.residualCapacityAh.toFixed(1)} / ${basicInfo.nominalCapacityAh.toFixed(1)} Ah`}
            theme={theme}
          />
          <MetricRow
            label="Cycles"
            value={String(basicInfo.cycles)}
            theme={theme}
          />
          <MetricRow
            label="Cell Delta"
            value={cellInfo ? `${cellInfo.deltaMv} mV` : '--'}
            color={cellInfo && cellInfo.deltaMv > 50 ? theme.amber : theme.green}
            theme={theme}
          />
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>MOSFET Controls (Reg 0xE1)</Text>
        <View style={styles.switchRow}>
          <View>
            <Text style={styles.switchLabel}>Charge MOSFET</Text>
            <Text style={styles.switchSub}>
              {basicInfo.chargeMosEnabled
                ? 'Charging path enabled'
                : 'Charging blocked by BMS/App'}
            </Text>
          </View>
          <Switch
            value={basicInfo.chargeMosEnabled}
            onValueChange={(val) => confirmMosToggle('charge', val)}
            trackColor={{ false: theme.border, true: theme.greenSoft }}
            thumbColor={
              basicInfo.chargeMosEnabled ? theme.green : theme.textMuted
            }
          />
        </View>
        <View style={[styles.switchRow, styles.switchRowLast]}>
          <View>
            <Text style={styles.switchLabel}>Discharge MOSFET</Text>
            <Text style={styles.switchSub}>
              {basicInfo.dischargeMosEnabled
                ? 'Load output enabled'
                : 'Load output disabled'}
            </Text>
          </View>
          <Switch
            value={basicInfo.dischargeMosEnabled}
            onValueChange={(val) => confirmMosToggle('discharge', val)}
            trackColor={{ false: theme.border, true: theme.orangeSoft }}
            thumbColor={
              basicInfo.dischargeMosEnabled ? theme.orange : theme.textMuted
            }
          />
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>
          Temperatures ({basicInfo.temperaturesC.length} NTC Sensors)
        </Text>
        <View style={styles.tempGrid}>
          {basicInfo.temperaturesC.map((t, idx) => (
            <View key={idx} style={styles.tempChip}>
              <Text style={styles.tempLabel}>NTC {idx + 1}</Text>
              <Text
                style={[
                  styles.tempValue,
                  { color: t >= 45 ? theme.red : theme.textPrimary },
                ]}
              >
                {formatTemp(t)}
              </Text>
            </View>
          ))}
        </View>
      </View>

      <TelemetryChart history={history} />

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Pack &amp; IoT Status</Text>
        <View style={styles.metaGrid}>
          <MetaItem
            label="Series Cells"
            value={`${basicInfo.cellCount}S`}
            theme={theme}
          />
          <MetaItem
            label="Firmware"
            value={`v${basicInfo.softwareVersion}`}
            theme={theme}
          />
          <MetaItem
            label="Mfg Date"
            value={basicInfo.productionDate}
            theme={theme}
          />
          <MetaItem
            label="IoT Sync"
            value={
              settings.iot.enabled
                ? `${iotStats.sentCount} sent / ${iotStats.queuedCount} q`
                : 'Disabled'
            }
            theme={theme}
          />
        </View>
      </View>
    </ScrollView>
  );
};

const MetricRow: React.FC<{
  label: string;
  value: string;
  color?: string;
  theme: ThemePalette;
}> = ({ label, value, color, theme }) => (
  <View
    style={{
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    }}
  >
    <Text style={{ color: theme.textSecondary, fontSize: 12 }}>{label}</Text>
    <Text
      style={{
        fontSize: 14,
        fontWeight: '700',
        color: color ?? theme.textPrimary,
      }}
    >
      {value}
    </Text>
  </View>
);

const MetaItem: React.FC<{
  label: string;
  value: string;
  theme: ThemePalette;
}> = ({ label, value, theme }) => (
  <View
    style={{
      width: '47%',
      backgroundColor: theme.cardElevated,
      borderRadius: 10,
      padding: 10,
    }}
  >
    <Text style={{ color: theme.textMuted, fontSize: 11 }}>{label}</Text>
    <Text
      style={{
        color: theme.textPrimary,
        fontSize: 13,
        fontWeight: '700',
        marginTop: 2,
      }}
    >
      {value}
    </Text>
  </View>
);

const createStyles = (theme: ThemePalette) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: theme.bg,
    },
    content: {
      padding: 14,
      gap: 12,
      paddingBottom: 32,
    },
    emptyContent: {
      flexGrow: 1,
      justifyContent: 'center',
      padding: 18,
    },
    heroCard: {
      backgroundColor: theme.card,
      borderRadius: 20,
      padding: 22,
    },
    heroBadge: {
      color: theme.cyanText,
      fontSize: 11,
      fontWeight: '800',
      letterSpacing: 1.2,
      marginBottom: 8,
    },
    heroTitle: {
      color: theme.textPrimary,
      fontSize: 22,
      fontWeight: '800',
      marginBottom: 8,
    },
    heroDesc: {
      color: theme.textSecondary,
      fontSize: 14,
      lineHeight: 20,
      marginBottom: 20,
    },
    primaryBtn: {
      backgroundColor: '#C8F23A',
      borderRadius: 24,
      paddingVertical: 14,
      alignItems: 'center',
      marginBottom: 10,
    },
    primaryBtnText: {
      color: '#111827',
      fontSize: 15,
      fontWeight: '700',
    },
    statusCard: {
      backgroundColor: theme.card,
      borderRadius: 18,
      padding: 14,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    statusLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      flex: 1,
      gap: 10,
    },
    statusDot: {
      width: 10,
      height: 10,
      borderRadius: 5,
    },
    statusTextWrap: {
      flex: 1,
    },
    deviceTitle: {
      color: theme.textPrimary,
      fontSize: 14,
      fontWeight: '700',
    },
    deviceSub: {
      color: theme.textSecondary,
      fontSize: 11,
      marginTop: 2,
    },
    statusActions: {
      flexDirection: 'row',
      gap: 8,
    },
    smallBtn: {
      backgroundColor: theme.cardElevated,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 12,
    },
    smallBtnText: {
      color: theme.cyanText,
      fontSize: 12,
      fontWeight: '700',
    },
    disconnectBtn: {
      backgroundColor: theme.redSoft,
    },
    disconnectText: {
      color: theme.redText,
      fontSize: 12,
      fontWeight: '700',
    },
    faultBanner: {
      backgroundColor: theme.redSoft,
      borderRadius: 16,
      padding: 14,
    },
    faultTitle: {
      color: theme.redText,
      fontSize: 12,
      fontWeight: '800',
      letterSpacing: 0.8,
    },
    faultList: {
      color: theme.textPrimary,
      fontSize: 13,
      marginTop: 4,
      fontWeight: '600',
    },
    gaugeCard: {
      backgroundColor: theme.card,
      borderRadius: 18,
      padding: 16,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
    },
    coreMetricsCol: {
      flex: 1,
      gap: 8,
    },
    card: {
      backgroundColor: theme.card,
      borderRadius: 18,
      padding: 16,
    },
    sectionTitle: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '700',
      marginBottom: 10,
    },
    switchRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingVertical: 10,
    },
    switchRowLast: {
      paddingBottom: 2,
    },
    switchLabel: {
      color: theme.textPrimary,
      fontSize: 14,
      fontWeight: '600',
    },
    switchSub: {
      color: theme.textMuted,
      fontSize: 12,
      marginTop: 2,
    },
    tempGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    tempChip: {
      backgroundColor: theme.cardElevated,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      minWidth: '30%',
      flexGrow: 1,
    },
    tempLabel: {
      color: theme.textMuted,
      fontSize: 11,
      fontWeight: '600',
    },
    tempValue: {
      fontSize: 16,
      fontWeight: '700',
      marginTop: 3,
    },
    metaGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
  });
