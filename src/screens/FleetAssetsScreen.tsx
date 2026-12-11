import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { AssetMediaGallery } from '../components/AssetMediaGallery';
import { SocGauge } from '../components/SocGauge';
import { calculateEstimatedRangeKm } from '../protocol/jbdProtocol';
import { useBms } from '../store/BmsContext';
import { ThemePalette } from '../theme/colors';

export type FleetTabKey = 'vehicle' | 'charger' | 'battery';

interface FleetAssetsScreenProps {
  initialTab?: FleetTabKey;
}

interface SpecRow {
  label: string;
  value?: string | number | boolean | null;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  fullWidth?: boolean;
}

export const FleetAssetsScreen: React.FC<FleetAssetsScreenProps> = ({
  initialTab = 'vehicle',
}) => {
  const {
    settings,
    theme,
    mode,
    status,
    statusMessage,
    isScanning,
    basicInfo,
    syncDriverFromAdmin,
    autoConnectAssignedBattery,
    disconnect,
  } = useBms();
  const [activeTab, setActiveTab] = useState<FleetTabKey>(initialTab);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const isDark = settings.themeMode !== 'light';
  const styles = useMemo(() => createStyles(theme, isDark), [theme, isDark]);
  const synced = settings.syncedDriver;
  const veh = synced?.assignedVehicle;
  const chg = synced?.assignedCharger;
  const bat = synced?.assignedBattery;

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await syncDriverFromAdmin();
    } finally {
      setIsRefreshing(false);
    }
  }, [syncDriverFromAdmin]);

  useEffect(() => {
    void syncDriverFromAdmin();
  }, [syncDriverFromAdmin]);

  const renderSpecTile = ({ label, value, icon, fullWidth }: SpecRow) => {
    const display =
      value === undefined || value === null || value === ''
        ? '—'
        : typeof value === 'boolean'
          ? value
            ? 'Yes'
            : 'No'
          : String(value);
    const isBoolYes = value === true;

    return (
      <View
        style={[styles.specTile, fullWidth && styles.specTileFull]}
        key={label}
      >
        <View style={styles.specTileTop}>
          {icon ? (
            <Ionicons
              name={icon}
              size={13}
              color={theme.textMuted}
              style={styles.specTileIcon}
            />
          ) : null}
          <Text style={styles.specTileLabel} numberOfLines={1}>
            {label}
          </Text>
        </View>
        {typeof value === 'boolean' ? (
          <View
            style={[
              styles.boolPill,
              isBoolYes ? styles.boolPillYes : styles.boolPillNo,
            ]}
          >
            <View
              style={[
                styles.boolDot,
                { backgroundColor: isBoolYes ? theme.green : theme.textMuted },
              ]}
            />
            <Text
              style={[
                styles.boolText,
                { color: isBoolYes ? theme.greenText : theme.textSecondary },
              ]}
            >
              {display}
            </Text>
          </View>
        ) : (
          <Text style={styles.specTileValue} numberOfLines={fullWidth ? 2 : 1}>
            {display}
          </Text>
        )}
      </View>
    );
  };

  const renderSpecCard = (
    title: string,
    icon: React.ComponentProps<typeof Ionicons>['name'],
    rows: SpecRow[]
  ) => (
    <View style={styles.card}>
      <View style={styles.sectionHeader}>
        <View style={styles.sectionIconBadge}>
          <Ionicons name={icon} size={15} color={theme.textPrimary} />
        </View>
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      <View style={styles.specGrid}>
        {rows.map((row) => renderSpecTile(row))}
      </View>
    </View>
  );

  const renderBatteryIdentityCard = (
    battery: NonNullable<typeof bat>,
    assignedBle: string,
    showRefresh: boolean
  ) => (
    <View style={styles.heroCard}>
      <View style={styles.badgeRow}>
        <View style={styles.badgeGroup}>
          <Text style={styles.codeBadge}>{battery.slickBatteryId}</Text>
          <View style={styles.statusPill}>
            <View style={[styles.statusDot, { backgroundColor: theme.green }]} />
            <Text style={styles.statusPillText}>{battery.status || 'Assigned'}</Text>
          </View>
        </View>
        {showRefresh ? (
          <TouchableOpacity
            style={styles.syncBtn}
            onPress={() => void handleRefresh()}
            disabled={isRefreshing}
            activeOpacity={0.75}
            accessibilityLabel="Refresh battery details"
          >
            {isRefreshing ? (
              <ActivityIndicator size="small" color={theme.textPrimary} />
            ) : (
              <Ionicons
                name="refresh-outline"
                size={16}
                color={theme.textPrimary}
              />
            )}
          </TouchableOpacity>
        ) : null}
      </View>
      <Text style={styles.heroTitle}>
        {battery.brand || 'Slick'} {battery.model || 'Battery'}
      </Text>
      <View style={styles.plateRow}>
        <View style={styles.plateBadge}>
          <Text style={styles.plateText}>SN: {battery.serialNumber}</Text>
        </View>
        {assignedBle ? (
          <View style={styles.metaChip}>
            <Text style={styles.metaChipText}>BLE: {assignedBle}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );

  return (
    <View style={styles.root}>
      {/* Top 3 Segmented Tabs: Vehicle | Charger | Battery */}
      <View style={styles.tabBarWrap}>
        <View style={styles.tabBar}>
          {(
            [
              { key: 'vehicle', label: 'Vehicle', icon: 'bicycle' },
              { key: 'charger', label: 'Charger', icon: 'flash' },
              { key: 'battery', label: 'Battery', icon: 'battery-charging' },
            ] as const
          ).map((t) => {
            const active = activeTab === t.key;
            return (
              <TouchableOpacity
                key={t.key}
                style={[styles.tabPill, active && styles.tabPillActive]}
                onPress={() => setActiveTab(t.key)}
                activeOpacity={0.85}
              >
                <Ionicons
                  name={t.icon}
                  size={15}
                  color={active ? '#111827' : theme.textSecondary}
                />
                <Text style={[styles.tabText, active && styles.tabTextActive]}>
                  {t.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* TAB 1: VEHICLE (Assigned from Slick Admin) */}
      {activeTab === 'vehicle' && (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
          {veh ? (
            <>
              {/* Vehicle Hero Card */}
              <View style={styles.heroCard}>
                <View style={styles.badgeRow}>
                  <View style={styles.badgeGroup}>
                    <Text style={styles.codeBadge}>{veh.slickVehicleId}</Text>
                    <View style={styles.statusPill}>
                      <View
                        style={[
                          styles.statusDot,
                          {
                            backgroundColor:
                              veh.status === 'Assigned'
                                ? theme.green
                                : theme.amber,
                          },
                        ]}
                      />
                      <Text style={styles.statusPillText}>{veh.status}</Text>
                    </View>
                  </View>

                  <TouchableOpacity
                    style={styles.syncBtn}
                    onPress={() => void handleRefresh()}
                    disabled={isRefreshing}
                    activeOpacity={0.75}
                    accessibilityLabel="Refresh vehicle details"
                  >
                    {isRefreshing ? (
                      <ActivityIndicator size="small" color={theme.textPrimary} />
                    ) : (
                      <Ionicons
                        name="refresh-outline"
                        size={16}
                        color={theme.textPrimary}
                      />
                    )}
                  </TouchableOpacity>
                </View>

                <Text style={styles.heroTitle}>
                  {[veh.brand, veh.model, veh.variant].filter(Boolean).join(' ')}
                </Text>

                <View style={styles.plateRow}>
                  <View style={styles.plateBadge}>
                    <Ionicons
                      name="card-outline"
                      size={13}
                      color={theme.textSecondary}
                    />
                    <Text style={styles.plateText}>
                      {veh.registrationNumber}
                    </Text>
                  </View>
                  {veh.colour ? (
                    <View style={styles.metaChip}>
                      <Text style={styles.metaChipText}>{veh.colour}</Text>
                    </View>
                  ) : null}
                  {veh.manufacturingYear ? (
                    <View style={styles.metaChip}>
                      <Text style={styles.metaChipText}>
                        {veh.manufacturingYear}
                      </Text>
                    </View>
                  ) : null}
                </View>

                {/* 3 Quick Highlight Tiles */}
                <View style={styles.highlightsRow}>
                  <View style={styles.highlightTile}>
                    <Ionicons
                      name="speedometer-outline"
                      size={16}
                      color={theme.textSecondary}
                    />
                    <Text style={styles.highlightValue}>
                      {veh.currentOdometerKm !== undefined
                        ? `${veh.currentOdometerKm.toLocaleString('en-IN')} km`
                        : '—'}
                    </Text>
                    <Text style={styles.highlightLabel}>Odometer</Text>
                  </View>

                  <View style={styles.highlightTile}>
                    <Ionicons
                      name="navigate-outline"
                      size={16}
                      color={veh.isGpsInstalled ? theme.green : theme.textMuted}
                    />
                    <Text
                      style={[
                        styles.highlightValue,
                        {
                          color: veh.isGpsInstalled
                            ? theme.greenText
                            : theme.textSecondary,
                        },
                      ]}
                    >
                      {veh.isGpsInstalled ? 'Active' : 'No GPS'}
                    </Text>
                    <Text style={styles.highlightLabel}>GPS Tracker</Text>
                  </View>

                  <View style={styles.highlightTile}>
                    <Ionicons
                      name="shield-checkmark-outline"
                      size={16}
                      color={veh.hasInsurance ? theme.green : theme.textMuted}
                    />
                    <Text
                      style={[
                        styles.highlightValue,
                        {
                          color: veh.hasInsurance
                            ? theme.greenText
                            : theme.textSecondary,
                        },
                      ]}
                    >
                      {veh.hasInsurance ? 'Insured' : 'Inactive'}
                    </Text>
                    <Text style={styles.highlightLabel}>Insurance</Text>
                  </View>
                </View>
              </View>

              {/* Grouped Specifications (Content First) */}
              {renderSpecCard('Vehicle Identity', 'bicycle-outline', [
                {
                  label: 'Registration Number',
                  value: veh.registrationNumber,
                  icon: 'card-outline',
                },
                {
                  label: 'Slick Vehicle ID',
                  value: veh.slickVehicleId,
                  icon: 'qr-code-outline',
                },
                {
                  label: 'Brand & Model',
                  value: `${veh.brand} ${veh.model}`.trim(),
                  icon: 'pricetag-outline',
                },
                {
                  label: 'Variant',
                  value: veh.variant,
                  icon: 'options-outline',
                },
                {
                  label: 'Manufacturing Year',
                  value: veh.manufacturingYear,
                  icon: 'calendar-outline',
                },
                {
                  label: 'Colour',
                  value: veh.colour,
                  icon: 'color-palette-outline',
                },
              ])}

              {renderSpecCard('Technical & Compliance', 'construct-outline', [
                {
                  label: 'Fuel / Power Type',
                  value: veh.fuelType || 'Electric',
                  icon: 'flash-outline',
                },
                {
                  label: 'Engine Capacity',
                  value:
                    veh.engineCapacityCc && veh.engineCapacityCc > 0
                      ? `${veh.engineCapacityCc} CC`
                      : undefined,
                  icon: 'cog-outline',
                },
                {
                  label: 'Chassis Number',
                  value: veh.chassisNumber,
                  icon: 'barcode-outline',
                  fullWidth: true,
                },
                {
                  label: 'Motor / Engine No.',
                  value: veh.engineNumber,
                  icon: 'hardware-chip-outline',
                  fullWidth: true,
                },
                {
                  label: 'Odometer Reading',
                  value:
                    veh.currentOdometerKm !== undefined
                      ? `${veh.currentOdometerKm.toLocaleString('en-IN')} km`
                      : undefined,
                  icon: 'speedometer-outline',
                },
                {
                  label: 'GPS Installed',
                  value: Boolean(veh.isGpsInstalled),
                  icon: 'navigate-outline',
                },
                {
                  label: 'Insurance Active',
                  value: Boolean(veh.hasInsurance),
                  icon: 'shield-checkmark-outline',
                },
              ])}

              {/* Vehicle Photos & Videos at the Bottom */}
              <AssetMediaGallery
                media={veh.media}
                fallbackPhotoUrl={veh.photoUrl}
                theme={theme}
                isDark={isDark}
                onRefresh={() => void handleRefresh()}
                isRefreshing={isRefreshing}
                emptyLabel="No vehicle photos or videos uploaded in Slick Admin yet."
              />
            </>
          ) : (
            <View style={styles.emptyCard}>
              <Ionicons
                name="bicycle-outline"
                size={36}
                color={theme.textMuted}
              />
              <Text style={styles.emptyTitle}>No Vehicle Assigned</Text>
              <Text style={styles.emptyBody}>
                No vehicle is currently assigned to your driver account in Slick
                Admin. Once your hub admin assigns a bike, it will appear here.
              </Text>
            </View>
          )}
        </ScrollView>
      )}

      {/* TAB 2: CHARGER (Assigned from Slick Admin) */}
      {activeTab === 'charger' && (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
          {chg ? (
            <>
              <View style={styles.heroCard}>
                <View style={styles.badgeRow}>
                  <View style={styles.badgeGroup}>
                    <Text style={styles.codeBadge}>{chg.slickChargerId}</Text>
                    <View style={styles.statusPill}>
                      <View
                        style={[
                          styles.statusDot,
                          { backgroundColor: theme.green },
                        ]}
                      />
                      <Text style={styles.statusPillText}>
                        {chg.status || 'Assigned'}
                      </Text>
                    </View>
                  </View>
                  <TouchableOpacity
                    style={styles.syncBtn}
                    onPress={() => void handleRefresh()}
                    disabled={isRefreshing}
                    activeOpacity={0.75}
                  >
                    {isRefreshing ? (
                      <ActivityIndicator size="small" color={theme.textPrimary} />
                    ) : (
                      <Ionicons
                        name="refresh-outline"
                        size={16}
                        color={theme.textPrimary}
                      />
                    )}
                  </TouchableOpacity>
                </View>
                <Text style={styles.heroTitle}>
                  {chg.brand || 'Slick'} {chg.model || 'Charger'}
                </Text>
                <View style={styles.plateRow}>
                  <View style={styles.plateBadge}>
                    <Ionicons
                      name="barcode-outline"
                      size={13}
                      color={theme.textSecondary}
                    />
                    <Text style={styles.plateText}>SN: {chg.serialNumber}</Text>
                  </View>
                </View>

                <View style={styles.highlightsRow}>
                  <View style={styles.highlightTile}>
                    <Ionicons name="flash-outline" size={16} color={theme.textSecondary} />
                    <Text style={styles.highlightValue}>{chg.outputVoltage || '—'}</Text>
                    <Text style={styles.highlightLabel}>Voltage</Text>
                  </View>
                  <View style={styles.highlightTile}>
                    <Ionicons name="pulse-outline" size={16} color={theme.textSecondary} />
                    <Text style={styles.highlightValue}>{chg.outputCurrent || '—'}</Text>
                    <Text style={styles.highlightLabel}>Current</Text>
                  </View>
                  <View style={styles.highlightTile}>
                    <Ionicons name="speedometer-outline" size={16} color={theme.textSecondary} />
                    <Text style={styles.highlightValue}>{chg.wattage || '—'}</Text>
                    <Text style={styles.highlightLabel}>Wattage</Text>
                  </View>
                </View>
              </View>

              {/* Charger Specifications (Content First) */}
              {renderSpecCard('Charger Specifications', 'flash-outline', [
                { label: 'Slick Charger ID', value: chg.slickChargerId, icon: 'qr-code-outline' },
                { label: 'Status', value: chg.status || 'Assigned', icon: 'checkmark-circle-outline' },
                { label: 'Brand', value: chg.brand, icon: 'pricetag-outline' },
                { label: 'Model', value: chg.model, icon: 'options-outline' },
                { label: 'Serial Number', value: chg.serialNumber, icon: 'barcode-outline', fullWidth: true },
                { label: 'Identification No.', value: chg.identificationNumber, icon: 'finger-print-outline', fullWidth: true },
                { label: 'Output Voltage', value: chg.outputVoltage, icon: 'flash-outline' },
                { label: 'Output Current', value: chg.outputCurrent, icon: 'pulse-outline' },
                { label: 'Wattage', value: chg.wattage, icon: 'speedometer-outline' },
                { label: 'Warranty Expiry', value: chg.warrantyExpiryDate, icon: 'calendar-outline' },
              ])}

              {/* Charger Photos & Videos at the Bottom */}
              <AssetMediaGallery
                media={chg.media}
                fallbackPhotoUrl={chg.photoUrl}
                theme={theme}
                isDark={isDark}
                onRefresh={() => void handleRefresh()}
                isRefreshing={isRefreshing}
                emptyLabel="No charger photos or videos uploaded in Slick Admin yet."
              />
            </>
          ) : (
            <View style={styles.emptyCard}>
              <Ionicons name="flash-outline" size={36} color={theme.textMuted} />
              <Text style={styles.emptyTitle}>No Charger Assigned</Text>
              <Text style={styles.emptyBody}>
                No charger is currently assigned to your vehicle or driver profile
                in Slick Admin.
              </Text>
            </View>
          )}
        </ScrollView>
      )}

      {/* TAB 3: BATTERY (Single Page — Auto-Connect Admin BLE + Live % & Voltage) */}
      {activeTab === 'battery' && (() => {
        const assignedBle = (bat?.bmsMacAddress || '').trim();
        const isConnecting =
          isScanning || status === 'scanning' || status === 'connecting' || status === 'authenticating';
        const isConnected = mode !== 'disconnected' && basicInfo !== null;
        const avgTempC =
          basicInfo && basicInfo.temperaturesC.length > 0
            ? basicInfo.temperaturesC.reduce((sum, t) => sum + t, 0) /
              basicInfo.temperaturesC.length
            : null;
        const tempDisplay =
          avgTempC === null
            ? '—'
            : settings.temperatureUnit === 'F'
              ? `${((avgTempC * 9) / 5 + 32).toFixed(1)} °F`
              : `${avgTempC.toFixed(1)} °C`;
        const estRangeKm = basicInfo
          ? calculateEstimatedRangeKm(basicInfo.socPercent, settings.fullRangeKm)
          : 0;

        return (
          <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
            {isConnected && basicInfo ? (
              <>
                <View style={styles.card}>
                  <View style={styles.connectedTopRow}>
                    <View style={styles.connectedBadgeRow}>
                      <View style={styles.connectedDot} />
                      <View>
                        <Text style={styles.connectedTitle}>Battery Connected</Text>
                        <Text style={styles.connectedSub}>
                          {assignedBle || settings.targetMacAddress || 'Live BLE'}
                        </Text>
                      </View>
                    </View>
                    <TouchableOpacity
                      style={styles.disconnectBtn}
                      onPress={() => void disconnect()}
                    >
                      <Text style={styles.disconnectBtnText}>Disconnect</Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.gaugeWrap}>
                    <SocGauge
                      socPercent={basicInfo.socPercent}
                      voltageV={basicInfo.totalVoltageV}
                      currentA={basicInfo.currentA}
                      size={160}
                    />
                  </View>

                  <View style={styles.metricsGrid}>
                    <View style={styles.metricTile}>
                      <Text style={styles.metricLabel}>Voltage</Text>
                      <Text style={styles.metricValue}>
                        {basicInfo.totalVoltageV.toFixed(2)} V
                      </Text>
                    </View>
                    <View style={styles.metricTile}>
                      <Text style={styles.metricLabel}>Current</Text>
                      <Text style={styles.metricValue}>
                        {basicInfo.currentA.toFixed(1)} A
                      </Text>
                    </View>
                    <View style={styles.metricTile}>
                      <Text style={styles.metricLabel}>Power</Text>
                      <Text style={styles.metricValue}>
                        {Math.abs(basicInfo.powerW).toFixed(0)} W
                      </Text>
                    </View>
                    <View style={styles.metricTile}>
                      <Text style={styles.metricLabel}>Remaining</Text>
                      <Text style={styles.metricValue}>
                        {basicInfo.residualCapacityAh.toFixed(1)} / {basicInfo.nominalCapacityAh.toFixed(1)} Ah
                      </Text>
                    </View>
                    <View style={styles.metricTile}>
                      <Text style={styles.metricLabel}>Temperature</Text>
                      <Text style={styles.metricValue}>{tempDisplay}</Text>
                    </View>
                    <View style={styles.metricTile}>
                      <Text style={styles.metricLabel}>Est. Range</Text>
                      <Text style={styles.metricValue}>~{estRangeKm} km</Text>
                    </View>
                  </View>
                </View>

                {basicInfo.activeProtections.length > 0 ? (
                  <View style={styles.faultCard}>
                    <Text style={styles.faultTitle}>Protection Active</Text>
                    <Text style={styles.faultText}>
                      {basicInfo.activeProtections.join(' • ')}
                    </Text>
                  </View>
                ) : null}

                {bat ? renderBatteryIdentityCard(bat, assignedBle, false) : null}
              </>
            ) : bat ? (
              <>
                {renderBatteryIdentityCard(bat, assignedBle, true)}

                <View style={styles.connectBox}>
                  <View style={styles.connectIconWrap}>
                    <Ionicons name="bluetooth" size={26} color="#3F6212" />
                  </View>
                  <Text style={styles.connectHeading}>Connect Your Battery</Text>
                  <Text style={styles.connectGuide}>
                    {assignedBle
                      ? 'Please go nearby your battery and click Connect.'
                      : 'No BLE number assigned yet. Please ask your Slick Admin to enter the battery BLE number.'}
                  </Text>

                  {status === 'error' && statusMessage ? (
                    <View style={styles.errorBox}>
                      <Text style={styles.errorText}>{statusMessage}</Text>
                    </View>
                  ) : null}

                  {assignedBle ? (
                    <TouchableOpacity
                      style={[
                        styles.connectCta,
                        isConnecting && styles.connectCtaDisabled,
                      ]}
                      disabled={isConnecting}
                      onPress={() => void autoConnectAssignedBattery(assignedBle)}
                      activeOpacity={0.85}
                    >
                      {isConnecting ? (
                        <View style={styles.connectingRow}>
                          <ActivityIndicator size="small" color="#111827" />
                          <Text style={styles.connectCtaText}>
                            Connecting to Battery...
                          </Text>
                        </View>
                      ) : (
                        <Text style={styles.connectCtaText}>Connect</Text>
                      )}
                    </TouchableOpacity>
                  ) : null}
                </View>
              </>
            ) : (
              <View style={styles.emptyCard}>
                <Ionicons
                  name="battery-dead-outline"
                  size={36}
                  color={theme.textMuted}
                />
                <Text style={styles.emptyTitle}>No Battery Assigned</Text>
                <Text style={styles.emptyBody}>
                  No battery is currently assigned to your profile or vehicle in
                  Slick Admin.
                </Text>
              </View>
            )}
          </ScrollView>
        );
      })()}
    </View>
  );
};

const createStyles = (theme: ThemePalette, isDark: boolean) => {
  const cardBg = isDark ? theme.card : '#FFFFFF';
  const bodyBg = isDark ? theme.bg : '#F1F5F9';
  const tileBg = isDark ? theme.cardElevated : '#F1F5F9';

  return StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: bodyBg,
    },
    tabBarWrap: {
      backgroundColor: isDark ? '#0B0C0E' : '#FFFFFF',
      paddingHorizontal: 14,
      paddingTop: 10,
      paddingBottom: 10,
    },
    tabBar: {
      flexDirection: 'row',
      gap: 8,
    },
    tabPill: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 10,
      borderRadius: 12,
      backgroundColor: isDark ? '#141517' : '#FFFFFF',
    },
    tabPillActive: {
      backgroundColor: '#C8F23A',
    },
    tabText: {
      color: theme.textSecondary,
      fontSize: 13,
      fontWeight: '700',
    },
    tabTextActive: {
      color: '#111827',
    },
    scroll: {
      flex: 1,
      backgroundColor: bodyBg,
    },
    content: {
      padding: 14,
      gap: 12,
      paddingBottom: 32,
    },
    heroCard: {
      backgroundColor: cardBg,
      borderRadius: 20,
      padding: 16,
      gap: 10,
    },
    card: {
      backgroundColor: cardBg,
      borderRadius: 20,
      padding: 16,
    },
    badgeRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    badgeGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    codeBadge: {
      color: '#3F6212',
      backgroundColor: '#ECFCCB',
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
      fontSize: 11,
      fontWeight: '800',
      overflow: 'hidden',
    },
    statusPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: tileBg,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 999,
    },
    statusDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
    },
    statusPillText: {
      color: theme.textPrimary,
      fontSize: 11,
      fontWeight: '700',
    },
    syncBtn: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: tileBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    heroTitle: {
      color: theme.textPrimary,
      fontSize: 20,
      fontWeight: '800',
      letterSpacing: -0.3,
    },
    plateRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 8,
    },
    plateBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: tileBg,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 10,
    },
    plateText: {
      color: theme.textPrimary,
      fontSize: 12.5,
      fontWeight: '800',
      letterSpacing: 0.4,
    },
    metaChip: {
      backgroundColor: tileBg,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 10,
    },
    metaChipText: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '700',
    },
    highlightsRow: {
      flexDirection: 'row',
      gap: 8,
      marginTop: 2,
    },
    highlightTile: {
      flex: 1,
      backgroundColor: tileBg,
      borderRadius: 14,
      paddingVertical: 10,
      paddingHorizontal: 8,
      alignItems: 'center',
      gap: 3,
    },
    highlightValue: {
      color: theme.textPrimary,
      fontSize: 13,
      fontWeight: '800',
    },
    highlightLabel: {
      color: theme.textMuted,
      fontSize: 10.5,
      fontWeight: '600',
    },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginBottom: 8,
    },
    sectionIconBadge: {
      width: 28,
      height: 28,
      borderRadius: 9,
      backgroundColor: tileBg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    sectionTitle: {
      color: theme.textPrimary,
      fontSize: 14.5,
      fontWeight: '800',
    },
    specGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    specTile: {
      flexGrow: 1,
      flexBasis: '46%',
      backgroundColor: tileBg,
      borderRadius: 14,
      paddingHorizontal: 12,
      paddingVertical: 11,
      gap: 6,
    },
    specTileFull: {
      flexBasis: '100%',
    },
    specTileTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    specTileIcon: {
      flexShrink: 0,
    },
    specTileLabel: {
      color: theme.textMuted,
      fontSize: 11,
      fontWeight: '600',
      flexShrink: 1,
    },
    specTileValue: {
      color: theme.textPrimary,
      fontSize: 14,
      fontWeight: '800',
    },
    boolPill: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 5,
      paddingHorizontal: 9,
      paddingVertical: 3,
      borderRadius: 999,
    },
    boolPillYes: {
      backgroundColor: theme.greenSoft,
    },
    boolPillNo: {
      backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#F1F5F9',
    },
    boolDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    boolText: {
      fontSize: 11.5,
      fontWeight: '700',
    },
    connectCta: {
      backgroundColor: '#C8F23A',
      borderRadius: 16,
      paddingVertical: 14,
      paddingHorizontal: 28,
      alignItems: 'center',
      justifyContent: 'center',
      width: '100%',
      marginTop: 6,
    },
    connectCtaDisabled: {
      opacity: 0.7,
    },
    connectingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    connectCtaText: {
      color: '#111827',
      fontSize: 14,
      fontWeight: '800',
    },
    connectBox: {
      backgroundColor: cardBg,
      borderRadius: 20,
      padding: 22,
      alignItems: 'center',
      gap: 10,
    },
    connectIconWrap: {
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: '#ECFCCB',
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 2,
    },
    connectHeading: {
      color: theme.textPrimary,
      fontSize: 17,
      fontWeight: '800',
      textAlign: 'center',
    },
    connectGuide: {
      color: theme.textSecondary,
      fontSize: 13.5,
      textAlign: 'center',
      lineHeight: 20,
    },
    errorBox: {
      width: '100%',
      backgroundColor: 'rgba(239, 68, 68, 0.1)',
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    errorText: {
      color: theme.red,
      fontSize: 12.5,
      fontWeight: '600',
      textAlign: 'center',
      lineHeight: 18,
    },
    connectedTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 8,
    },
    connectedBadgeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    connectedDot: {
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: theme.green,
    },
    connectedTitle: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '800',
    },
    connectedSub: {
      color: theme.textSecondary,
      fontSize: 12,
      marginTop: 1,
    },
    disconnectBtn: {
      backgroundColor: tileBg,
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 7,
    },
    disconnectBtnText: {
      color: theme.red,
      fontSize: 12,
      fontWeight: '700',
    },
    gaugeWrap: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 14,
    },
    metricsGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
      marginTop: 6,
    },
    metricTile: {
      flexGrow: 1,
      flexBasis: '46%',
      backgroundColor: tileBg,
      borderRadius: 14,
      paddingHorizontal: 12,
      paddingVertical: 11,
    },
    metricLabel: {
      color: theme.textSecondary,
      fontSize: 11.5,
      fontWeight: '600',
    },
    metricValue: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '800',
      marginTop: 3,
    },
    faultCard: {
      backgroundColor: 'rgba(239, 68, 68, 0.12)',
      borderRadius: 16,
      padding: 14,
      gap: 4,
    },
    faultTitle: {
      color: theme.red,
      fontSize: 13,
      fontWeight: '800',
    },
    faultText: {
      color: theme.textPrimary,
      fontSize: 12.5,
      lineHeight: 18,
    },
    emptyCard: {
      backgroundColor: cardBg,
      borderRadius: 20,
      padding: 28,
      alignItems: 'center',
      gap: 8,
    },
    emptyTitle: {
      color: theme.textPrimary,
      fontSize: 16,
      fontWeight: '800',
      marginTop: 4,
    },
    emptyBody: {
      color: theme.textSecondary,
      fontSize: 13,
      textAlign: 'center',
      lineHeight: 19,
    },
  });
};
