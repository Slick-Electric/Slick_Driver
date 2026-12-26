import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { DriverAvatar } from './src/components/DriverAvatar';
import { OdoLeaveBlockerModal } from './src/components/OdoLeaveBlockerModal';
import { CellsScreen } from './src/screens/CellsScreen';
import { ConnectScreen } from './src/screens/ConnectScreen';
import { DashboardScreen } from './src/screens/DashboardScreen';
import { DiagnosticsScreen } from './src/screens/DiagnosticsScreen';
import { FleetAssetsScreen, FleetTabKey } from './src/screens/FleetAssetsScreen';
import { OnboardingAuthFlow } from './src/screens/OnboardingAuthFlow';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { TermsAcceptanceScreen } from './src/screens/TermsAcceptanceScreen';
import { VehicleScreen } from './src/screens/VehicleScreen';
import { WalletScreen } from './src/screens/WalletScreen';
import { getTermsAcceptanceStorageKey } from './src/services/driverSyncService';
import {
  type AppUpdateCheckResult,
  checkForAppUpdate,
  installAppUpdate,
} from './src/services/appUpdateService';
import { BmsProvider, useBms } from './src/store/BmsContext';

const AUTH_STORAGE_KEY = 'jbd_bms_auth_v1';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const SIDEBAR_SCOOTER_IMAGE = require('./assets/scooter-slick-360.png');

type BottomTabKey = 'home' | 'fleet' | 'wallet' | 'profile' | 'battery';
type BatterySubTabKey = 'pack' | 'cells' | 'connect' | 'diag' | 'iot';

// Battery menu is hidden from the sidebar; Vehicle menu opens the 3-tab Vehicle | Charger | Battery view.
const SIDEBAR_ITEMS: {
  key: Exclude<BottomTabKey, 'battery'>;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  activeIcon: React.ComponentProps<typeof Ionicons>['name'];
}[] = [
  {
    key: 'home',
    label: 'Dashboard',
    icon: 'speedometer-outline',
    activeIcon: 'speedometer',
  },
  {
    key: 'fleet',
    label: 'Vehicle',
    icon: 'bicycle-outline',
    activeIcon: 'bicycle',
  },
  {
    key: 'wallet',
    label: 'Wallet',
    icon: 'wallet-outline',
    activeIcon: 'wallet',
  },
  {
    key: 'profile',
    label: 'Profile',
    icon: 'person-outline',
    activeIcon: 'person',
  },
];

const BATTERY_SUBTABS: { key: BatterySubTabKey; label: string }[] = [
  { key: 'pack', label: 'Pack' },
  { key: 'cells', label: 'Cells' },
  { key: 'connect', label: 'Connect' },
  { key: 'diag', label: 'Diag' },
  { key: 'iot', label: 'IoT' },
];

const AppShell: React.FC = () => {
  const [authLoaded, setAuthLoaded] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [authedPhone, setAuthedPhone] = useState('');
  const [activeTab, setActiveTab] = useState<BottomTabKey>('home');
  const [fleetTab, setFleetTab] = useState<FleetTabKey>('vehicle');
  const [batteryTab, setBatteryTab] = useState<BatterySubTabKey>('pack');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [hideChrome, setHideChrome] = useState(false);
  const [updateCheck, setUpdateCheck] = useState<AppUpdateCheckResult | null>(null);
  const [updateDownloading, setUpdateDownloading] = useState(false);
  const [updateProgress, setUpdateProgress] = useState(0);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [optionalUpdateDismissed, setOptionalUpdateDismissed] = useState(false);

  useEffect(() => {
    setHideChrome(false);
  }, [activeTab]);
  const {
    mode,
    basicInfo,
    verifiedDeviceId,
    connectedDeviceName,
    connectedDeviceId,
    settings,
    theme,
    updateSettings,
    syncDriverFromAdmin,
  } = useBms();
  const isDark = settings.themeMode !== 'light';
  const hasFault = (basicInfo?.activeProtections.length ?? 0) > 0;
  const displayBatteryId =
    verifiedDeviceId ?? connectedDeviceName ?? connectedDeviceId ?? '';

  const runUpdateCheck = useCallback(async () => {
    try {
      const res = await checkForAppUpdate(settings.adminSyncUrl);
      setUpdateCheck(res);
      if (res.hasUpdate) {
        setOptionalUpdateDismissed(false);
      }
    } catch {
      // Ignore offline update check error
    }
  }, [settings.adminSyncUrl]);

  useEffect(() => {
    void runUpdateCheck();
    const timer = setInterval(() => {
      void runUpdateCheck();
    }, 60000);
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void runUpdateCheck();
      }
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [runUpdateCheck]);

  const handleStartAppUpdate = async () => {
    if (!updateCheck?.release?.apkUrl) return;
    setUpdateDownloading(true);
    setUpdateProgress(0);
    setUpdateError(null);
    const res = await installAppUpdate(updateCheck.release.apkUrl, (pct) => {
      setUpdateProgress(pct);
    });
    setUpdateDownloading(false);
    if (!res.started && res.error) {
      setUpdateError(res.error);
    }
  };

  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(AUTH_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as { verified?: boolean; phone?: string };
          if (parsed?.verified) {
            const phone = parsed.phone || settings.ownerPhone || '';
            setAuthedPhone(phone);
            const tRaw = await AsyncStorage.getItem(
              getTermsAcceptanceStorageKey(phone)
            );
            if (tRaw) {
              const tParsed = JSON.parse(tRaw) as { accepted?: boolean };
              setTermsAccepted(Boolean(tParsed?.accepted));
            } else {
              setTermsAccepted(false);
            }
            setIsAuthenticated(true);
          }
        }
      } catch {
        // Ignore
      }
      setAuthLoaded(true);
    })();
  }, []);

  const handleAuthenticated = async (fullPhone: string) => {
    const prevDigits = settings.ownerPhone.replace(/\D/g, '').slice(-10);
    const nextDigits = fullPhone.replace(/\D/g, '').slice(-10);
    const switchedAccount = Boolean(nextDigits && prevDigits !== nextDigits);

    setAuthedPhone(fullPhone);
    setActiveTab('home');
    await updateSettings(
      switchedAccount
        ? {
            ownerPhone: fullPhone,
            ownerImageUri: '',
            syncedDriver: null,
          }
        : { ownerPhone: fullPhone }
    );
    void syncDriverFromAdmin(fullPhone);
    void AsyncStorage.setItem(
      AUTH_STORAGE_KEY,
      JSON.stringify({ verified: true, phone: fullPhone })
    ).catch(() => undefined);

    try {
      const tRaw = await AsyncStorage.getItem(
        getTermsAcceptanceStorageKey(fullPhone)
      );
      const tParsed = tRaw ? (JSON.parse(tRaw) as { accepted?: boolean }) : null;
      setTermsAccepted(Boolean(tParsed?.accepted));
    } catch {
      setTermsAccepted(false);
    }
    setIsAuthenticated(true);
  };

  const handleAcceptTerms = () => {
    const phone = authedPhone || settings.ownerPhone;
    const payload = {
      accepted: true,
      acceptedAt: new Date().toISOString(),
    };
    setTermsAccepted(true);
    void AsyncStorage.setItem(
      getTermsAcceptanceStorageKey(phone),
      JSON.stringify(payload)
    ).catch(() => undefined);
  };

  const handleLogout = () => {
    setIsAuthenticated(false);
    setTermsAccepted(false);
    void updateSettings({
      ownerImageUri: '',
      syncedDriver: null,
    });
    void AsyncStorage.removeItem(AUTH_STORAGE_KEY).catch(() => undefined);
  };

  if (!authLoaded) {
    return (
      <SafeAreaView
        style={[
          styles.safe,
          {
            backgroundColor: '#FFFFFF',
            alignItems: 'center',
            justifyContent: 'center',
          },
        ]}
        edges={['top', 'bottom']}
      >
        <Image
          source={require('./assets/splash-icon.png')}
          style={{ width: 220, height: 73 }}
          resizeMode="contain"
        />
      </SafeAreaView>
    );
  }

  // Mandatory Full-Screen White Blocker when Admin publishes a newer version blocking older APKs
  if (
    updateCheck?.hasUpdate &&
    updateCheck.release &&
    updateCheck.release.mandatory !== false
  ) {
    const rel = updateCheck.release;
    return (
      <SafeAreaView
        style={styles.updateBlockerSafe}
        edges={['top', 'bottom']}
      >
        <StatusBar style="dark" />
        <View style={styles.updateBlockerBody}>
          <Image
            source={require('./assets/splash-icon.png')}
            style={styles.updateBlockerLogo}
            resizeMode="contain"
          />

          <View style={styles.updateVersionBadge}>
            <Ionicons name="cloud-download-outline" size={14} color="#3F6212" />
            <Text style={styles.updateVersionBadgeText}>
              New Version Available • v{rel.versionName}
            </Text>
          </View>

          <Text style={styles.updateBlockerTitle}>Update Required</Text>
          <Text style={styles.updateBlockerMsg}>
            Your new version is available. Please download and install it to continue using Slick Driver.
          </Text>

          {rel.releaseNotes ? (
            <View style={styles.updateNotesBox}>
              <Text style={styles.updateNotesLabel}>What&apos;s New</Text>
              <Text style={styles.updateNotesText}>{rel.releaseNotes}</Text>
            </View>
          ) : null}

          <Text style={styles.updateInstalledLabel}>
            Current Installed: v{updateCheck.installed.versionName} (Build{' '}
            {updateCheck.installed.versionCode}) → New: v{rel.versionName} (Build{' '}
            {rel.versionCode})
          </Text>

          {updateDownloading ? (
            <View style={styles.updateProgressWrap}>
              <View style={styles.updateProgressTrack}>
                <View
                  style={[
                    styles.updateProgressFill,
                    { width: `${Math.max(4, updateProgress)}%` },
                  ]}
                />
              </View>
              <Text style={styles.updateProgressText}>
                Downloading update... {updateProgress}%
              </Text>
            </View>
          ) : null}

          {updateError ? (
            <View style={styles.updateErrorBox}>
              <Text style={styles.updateErrorText}>{updateError}</Text>
            </View>
          ) : null}

          <TouchableOpacity
            style={[
              styles.updateDownloadBtn,
              updateDownloading && { opacity: 0.7 },
            ]}
            disabled={updateDownloading}
            onPress={() => void handleStartAppUpdate()}
            activeOpacity={0.85}
          >
            {updateDownloading ? (
              <ActivityIndicator size="small" color="#111827" />
            ) : (
              <Ionicons name="download-outline" size={19} color="#111827" />
            )}
            <Text style={styles.updateDownloadBtnText}>
              {updateDownloading ? 'Downloading...' : 'Download & Update Now'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.updateRecheckBtn}
            onPress={() => void runUpdateCheck()}
            activeOpacity={0.75}
          >
            <Text style={styles.updateRecheckText}>Recheck Update Status</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (!isAuthenticated) {
    return (
      <SafeAreaView
        style={[styles.safe, { backgroundColor: '#FFFFFF' }]}
        edges={['top', 'bottom']}
      >
        <StatusBar style="dark" />
        <OnboardingAuthFlow
          initialPhone={settings.ownerPhone}
          onAuthenticated={(fullPhone) => void handleAuthenticated(fullPhone)}
        />
      </SafeAreaView>
    );
  }

  if (!termsAccepted) {
    return (
      <SafeAreaView
        style={[styles.safe, { backgroundColor: '#FFFFFF' }]}
        edges={['top', 'bottom']}
      >
        <StatusBar style="dark" />
        <TermsAcceptanceScreen onAccept={handleAcceptTerms} />
      </SafeAreaView>
    );
  }

  const openBatterySubTab = (sub: BatterySubTabKey) => {
    setBatteryTab(sub);
    setActiveTab('battery');
  };

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: theme.bg }]}
      edges={['top', 'bottom']}
    >
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <OdoLeaveBlockerModal
        phone={authedPhone || settings.ownerPhone}
        adminSyncUrl={settings.adminSyncUrl}
      />
      {activeTab !== 'home' && activeTab !== 'fleet' && activeTab !== 'profile' && !hideChrome ? (
        <View
          style={[
            styles.topBar,
            { backgroundColor: theme.bg },
          ]}
        >
          <Text style={[styles.pageHeading, { color: theme.textPrimary }]}>
            {activeTab === 'wallet'
              ? 'Wallet'
              : 'Battery'}
          </Text>
        </View>
      ) : null}

      {/* Top Sub-Tabs inside the Battery Tab */}
      {activeTab === 'battery' ? (
        <View
          style={[
            styles.subTabWrap,
            { backgroundColor: theme.bg },
          ]}
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.subTabBar}
          >
            {BATTERY_SUBTABS.map((sub) => {
              const active = batteryTab === sub.key;
              const showAlert = sub.key === 'diag' && hasFault;
              return (
                <TouchableOpacity
                  key={sub.key}
                  style={[
                    styles.subTabPill,
                    {
                      backgroundColor: active ? '#C8F23A' : theme.card,
                    },
                  ]}
                  onPress={() => setBatteryTab(sub.key)}
                >
                  <Text
                    style={[
                      styles.subTabText,
                      {
                        color: active ? '#111827' : theme.textSecondary,
                      },
                    ]}
                  >
                    {sub.label}
                  </Text>
                  {showAlert ? (
                    <View
                      style={[
                        styles.subAlertDot,
                        { backgroundColor: theme.red },
                      ]}
                    />
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      <View style={styles.body}>
        {activeTab === 'home' && (
          <VehicleScreen
            onGoToConnect={() => {
              setFleetTab('battery');
              setActiveTab('fleet');
            }}
            onGoToFleet={(tab = 'vehicle') => {
              setFleetTab(tab);
              setActiveTab('fleet');
            }}
            onGoToDiag={() => {
              setFleetTab('battery');
              setActiveTab('fleet');
            }}
            onGoToProfile={() => setActiveTab('profile')}
            onGoToWallet={() => setActiveTab('wallet')}
            onOpenMenu={() => setSidebarOpen(true)}
          />
        )}

        {activeTab === 'fleet' && (
          <FleetAssetsScreen key={fleetTab} initialTab={fleetTab} />
        )}

        {activeTab === 'battery' && (
          <>
            {batteryTab === 'pack' && (
              <DashboardScreen
                onNavigateToConnect={() => setBatteryTab('connect')}
              />
            )}
            {batteryTab === 'cells' && <CellsScreen />}
            {batteryTab === 'connect' && (
              <ConnectScreen onConnected={() => setBatteryTab('pack')} />
            )}
            {batteryTab === 'diag' && <DiagnosticsScreen />}
            {batteryTab === 'iot' && <SettingsScreen />}
          </>
        )}

        {activeTab === 'wallet' && (
          <WalletScreen onSubPageChange={setHideChrome} />
        )}
        {activeTab === 'profile' && (
          <ProfileScreen
            onGoToIoT={() => openBatterySubTab('iot')}
            onLogout={handleLogout}
            onSubPageChange={setHideChrome}
          />
        )}
      </View>

      {/* Bottom Navigation Menu (only on Dashboard, Vehicle, Wallet, Profile main views) */}
      {!hideChrome && activeTab !== 'battery' ? (
        <View
          style={[
            styles.bottomBar,
            {
              backgroundColor: isDark ? '#0B0C0E' : '#FFFFFF',
              borderTopColor: isDark ? '#1F2937' : '#E2E8F0',
            },
          ]}
        >
          {SIDEBAR_ITEMS.map((item) => {
            const active = activeTab === item.key;
            const showDot = item.key === 'fleet' && hasFault;
            return (
              <TouchableOpacity
                key={item.key}
                style={styles.bottomTabItem}
                onPress={() => setActiveTab(item.key)}
                activeOpacity={0.75}
                accessibilityLabel={item.label}
              >
                {active ? (
                  <View
                    style={[
                      styles.bottomActiveTopBorder,
                      { backgroundColor: theme.textPrimary },
                    ]}
                  />
                ) : null}
                <View style={styles.bottomIconPill}>
                  <Ionicons
                    name={active ? item.activeIcon : item.icon}
                    size={20}
                    color={active ? theme.textPrimary : theme.textSecondary}
                  />
                  {showDot ? (
                    <View
                      style={[
                        styles.bottomAlertDot,
                        { backgroundColor: theme.red },
                      ]}
                    />
                  ) : null}
                </View>
                <Text
                  style={[
                    styles.bottomTabLabel,
                    {
                      color: active ? theme.textPrimary : theme.textSecondary,
                      fontWeight: active ? '700' : '500',
                    },
                  ]}
                  numberOfLines={1}
                >
                  {item.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}

      {/* Right Sidebar Drawer: User & Project Details + Pic, Menu with Text, Theme Switcher */}
      <Modal
        visible={sidebarOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setSidebarOpen(false)}
      >
        <View style={styles.sidebarOverlay}>
          <Pressable
            style={styles.sidebarBackdrop}
            onPress={() => setSidebarOpen(false)}
          />
          <View
            style={[
              styles.sidebarRail,
              {
                backgroundColor: isDark ? '#0B0C0E' : '#FFFFFF',
                borderLeftColor: isDark ? '#1F2937' : '#E2E8F0',
              },
            ]}
          >
            {/* User & Project Details + Pic Card */}
            <TouchableOpacity
              style={[
                styles.sidebarProfileCard,
                {
                  backgroundColor: isDark ? '#141517' : '#F8FAFC',
                  borderColor: isDark ? '#1F2937' : '#E2E8F0',
                },
              ]}
              activeOpacity={0.85}
              onPress={() => {
                setActiveTab('profile');
                setSidebarOpen(false);
              }}
            >
              <View style={styles.sidebarUserRow}>
                <View style={styles.sidebarAvatarCircle}>
                  <DriverAvatar
                    uri={settings.ownerImageUri}
                    style={styles.sidebarAvatarPhoto}
                  />
                </View>
                <View style={styles.sidebarUserMeta}>
                  <Text
                    style={[
                      styles.sidebarUserName,
                      { color: theme.textPrimary },
                    ]}
                    numberOfLines={1}
                  >
                    {settings.ownerName || 'Karthik'}
                  </Text>
                  <Text
                    style={[
                      styles.sidebarUserSub,
                      { color: theme.textSecondary },
                    ]}
                    numberOfLines={1}
                  >
                    {settings.ownerPhone || 'Slick Driver'}
                  </Text>
                </View>
              </View>

              <View
                style={[
                  styles.sidebarProjectRow,
                  {
                    backgroundColor: isDark ? '#0B0C0E' : '#FFFFFF',
                    borderColor: isDark ? '#1F2937' : '#E2E8F0',
                  },
                ]}
              >
                <Image
                  source={
                    settings.vehicleImageUri
                      ? { uri: settings.vehicleImageUri }
                      : SIDEBAR_SCOOTER_IMAGE
                  }
                  style={styles.sidebarProjectPic}
                  resizeMode="contain"
                />
                <View style={styles.sidebarProjectMeta}>
                  <Text
                    style={[
                      styles.sidebarProjectTitle,
                      { color: theme.textPrimary },
                    ]}
                    numberOfLines={1}
                  >
                    {settings.vehicleName || 'EV Smart Scooter'}
                  </Text>
                  <Text
                    style={[
                      styles.sidebarProjectPlate,
                      { color: theme.textSecondary },
                    ]}
                    numberOfLines={1}
                  >
                    {settings.vehiclePlate || 'KA-01-EV-2026'}
                  </Text>
                  <View style={styles.sidebarStatusRow}>
                    <View
                      style={[
                        styles.sidebarStatusDot,
                        {
                          backgroundColor:
                            mode === 'ble'
                              ? '#22C55E'
                              : mode === 'simulator'
                                ? '#84CC16'
                                : theme.textMuted,
                        },
                      ]}
                    />
                    <Text
                      style={[
                        styles.sidebarStatusText,
                        { color: theme.textMuted },
                      ]}
                      numberOfLines={1}
                    >
                      {mode === 'ble'
                        ? `BLE Live${displayBatteryId ? ` • ${displayBatteryId}` : ''}`
                        : mode === 'simulator'
                          ? 'Simulator Active'
                          : 'BMS Disconnected'}
                    </Text>
                  </View>
                </View>
              </View>
            </TouchableOpacity>

            {/* Menu List with Icon + Text */}
            <View style={styles.sidebarNavGroup}>
              {SIDEBAR_ITEMS.map((item) => {
                const active = activeTab === item.key;
                const showDot = item.key === 'fleet' && hasFault;
                return (
                  <TouchableOpacity
                    key={item.key}
                    style={[
                      styles.sidebarNavItem,
                      {
                        backgroundColor: active
                          ? '#C8F23A'
                          : isDark
                            ? '#141517'
                            : '#F8FAFC',
                      },
                    ]}
                    onPress={() => {
                      setActiveTab(item.key);
                      setSidebarOpen(false);
                    }}
                    activeOpacity={0.8}
                    accessibilityLabel={item.label}
                  >
                    <Ionicons
                      name={active ? item.activeIcon : item.icon}
                      size={20}
                      color={active ? '#111827' : theme.textSecondary}
                    />
                    <Text
                      style={[
                        styles.sidebarNavLabel,
                        {
                          color: active ? '#111827' : theme.textPrimary,
                          fontWeight: active ? '800' : '600',
                        },
                      ]}
                    >
                      {item.label}
                    </Text>
                    {showDot ? (
                      <View
                        style={[
                          styles.sidebarAlertDot,
                          { backgroundColor: theme.red },
                        ]}
                      />
                    ) : null}
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Bottom Theme Switcher with Text */}
          </View>
        </View>
      </Modal>

      {/* Optional In-App Update Modal (when Admin publishes with mandatory = false) */}
      <Modal
        visible={Boolean(
          updateCheck?.hasUpdate &&
            updateCheck.release &&
            updateCheck.release.mandatory === false &&
            !optionalUpdateDismissed
        )}
        transparent
        animationType="fade"
        onRequestClose={() => setOptionalUpdateDismissed(true)}
      >
        <View style={styles.modalBackdropOverlay}>
          <View style={styles.optionalUpdateCard}>
            <View style={styles.updateVersionBadge}>
              <Ionicons name="sparkles-outline" size={14} color="#3F6212" />
              <Text style={styles.updateVersionBadgeText}>
                Update Available • v{updateCheck?.release?.versionName}
              </Text>
            </View>
            <Text style={styles.optionalUpdateTitle}>
              New Slick Driver Update Ready
            </Text>
            <Text style={styles.optionalUpdateBody}>
              {updateCheck?.release?.releaseNotes ||
                'A newer version of Slick Driver is available. Update directly without uninstalling.'}
            </Text>

            {updateDownloading ? (
              <View style={styles.updateProgressWrap}>
                <View style={styles.updateProgressTrack}>
                  <View
                    style={[
                      styles.updateProgressFill,
                      { width: `${Math.max(4, updateProgress)}%` },
                    ]}
                  />
                </View>
                <Text style={styles.updateProgressText}>
                  Downloading update... {updateProgress}%
                </Text>
              </View>
            ) : null}

            {updateError ? (
              <View style={styles.updateErrorBox}>
                <Text style={styles.updateErrorText}>{updateError}</Text>
              </View>
            ) : null}

            <View style={styles.optionalUpdateBtns}>
              <TouchableOpacity
                style={styles.optionalLaterBtn}
                onPress={() => setOptionalUpdateDismissed(true)}
                disabled={updateDownloading}
              >
                <Text style={styles.optionalLaterText}>Later</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.optionalNowBtn}
                onPress={() => void handleStartAppUpdate()}
                disabled={updateDownloading}
              >
                <Text style={styles.optionalNowText}>
                  {updateDownloading ? `${updateProgress}%` : 'Update Now'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

export default function App() {
  return (
    <SafeAreaProvider>
      <BmsProvider>
        <AppShell />
      </BmsProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  topBar: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 8,
  },
  pageHeading: {
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  subTabWrap: {
    paddingVertical: 8,
  },
  subTabBar: {
    paddingHorizontal: 16,
    gap: 8,
    flexGrow: 1,
  },
  subTabPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 15,
    paddingVertical: 8,
    borderRadius: 999,
  },
  subTabText: {
    fontSize: 12,
    fontWeight: '700',
  },
  subAlertDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  body: {
    flex: 1,
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    borderTopWidth: 1,
    paddingHorizontal: 8,
  },
  bottomTabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 6,
    position: 'relative',
  },
  bottomActiveTopBorder: {
    position: 'absolute',
    top: 0,
    width: 28,
    height: 3,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
  },
  bottomIconPill: {
    paddingHorizontal: 16,
    paddingVertical: 5,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bottomAlertDot: {
    position: 'absolute',
    top: 3,
    right: 10,
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  bottomTabLabel: {
    fontSize: 11,
  },
  sidebarOverlay: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  sidebarBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
  },
  sidebarRail: {
    width: 280,
    maxWidth: '84%',
    height: '100%',
    borderLeftWidth: 1,
    paddingTop: 24,
    paddingBottom: 24,
    paddingHorizontal: 16,
    justifyContent: 'space-between',
    shadowColor: '#000',
    shadowOffset: { width: -4, height: 0 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
    elevation: 18,
  },
  sidebarProfileCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  sidebarUserRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sidebarAvatarCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#C8F23A',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  sidebarAvatarPhoto: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  sidebarUserMeta: {
    flex: 1,
  },
  sidebarUserName: {
    fontSize: 15,
    fontWeight: '700',
  },
  sidebarUserSub: {
    fontSize: 12,
    marginTop: 1,
  },
  sidebarProjectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 12,
    borderWidth: 1,
    padding: 8,
  },
  sidebarProjectPic: {
    width: 58,
    height: 44,
    borderRadius: 8,
  },
  sidebarProjectMeta: {
    flex: 1,
    gap: 2,
  },
  sidebarProjectTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  sidebarProjectPlate: {
    fontSize: 11,
    fontWeight: '600',
  },
  sidebarStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  sidebarStatusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  sidebarStatusText: {
    fontSize: 11,
    flex: 1,
  },
  sidebarNavGroup: {
    flex: 1,
    marginTop: 18,
    gap: 10,
  },
  sidebarNavItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 14,
    position: 'relative',
  },
  sidebarNavLabel: {
    fontSize: 14,
    flex: 1,
  },
  sidebarAlertDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  sidebarFooter: {
    gap: 12,
    width: '100%',
  },
  sidebarDivider: {
    width: '100%',
    height: 1,
  },
  sidebarThemeSwitch: {
    flexDirection: 'row',
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  sidebarThemeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
  },
  sidebarThemeBtnActive: {
    backgroundColor: '#C8F23A',
  },
  sidebarThemeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  updateBlockerSafe: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  updateBlockerBody: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    gap: 14,
  },
  updateBlockerLogo: {
    width: 190,
    height: 64,
    marginBottom: 8,
  },
  updateVersionBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#ECFCCB',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  updateVersionBadgeText: {
    color: '#3F6212',
    fontSize: 12,
    fontWeight: '800',
  },
  updateBlockerTitle: {
    color: '#0F172A',
    fontSize: 24,
    fontWeight: '800',
    textAlign: 'center',
  },
  updateBlockerMsg: {
    color: '#475569',
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
    maxWidth: 320,
  },
  updateNotesBox: {
    width: '100%',
    borderRadius: 16,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 4,
  },
  updateNotesLabel: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  updateNotesText: {
    color: '#1E293B',
    fontSize: 13,
    lineHeight: 19,
  },
  updateInstalledLabel: {
    color: '#64748B',
    fontSize: 11.5,
    fontWeight: '600',
    textAlign: 'center',
  },
  updateProgressWrap: {
    width: '100%',
    gap: 6,
  },
  updateProgressTrack: {
    width: '100%',
    height: 8,
    borderRadius: 999,
    backgroundColor: '#E2E8F0',
    overflow: 'hidden',
  },
  updateProgressFill: {
    height: '100%',
    backgroundColor: '#84CC16',
    borderRadius: 999,
  },
  updateProgressText: {
    color: '#3F6212',
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  updateErrorBox: {
    width: '100%',
    borderRadius: 12,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    padding: 10,
  },
  updateErrorText: {
    color: '#B91C1C',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: 17,
  },
  updateDownloadBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#C8F23A',
    paddingVertical: 15,
    borderRadius: 16,
    marginTop: 4,
  },
  updateDownloadBtnText: {
    color: '#111827',
    fontSize: 15,
    fontWeight: '800',
  },
  updateRecheckBtn: {
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  updateRecheckText: {
    color: '#64748B',
    fontSize: 12.5,
    fontWeight: '700',
  },
  modalBackdropOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    padding: 22,
  },
  optionalUpdateCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    padding: 20,
    gap: 12,
    alignItems: 'flex-start',
  },
  optionalUpdateTitle: {
    color: '#0F172A',
    fontSize: 18,
    fontWeight: '800',
  },
  optionalUpdateBody: {
    color: '#475569',
    fontSize: 13.5,
    lineHeight: 20,
  },
  optionalUpdateBtns: {
    width: '100%',
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  optionalLaterBtn: {
    flex: 1,
    borderRadius: 14,
    backgroundColor: '#F1F5F9',
    paddingVertical: 12,
    alignItems: 'center',
  },
  optionalLaterText: {
    color: '#334155',
    fontSize: 13.5,
    fontWeight: '700',
  },
  optionalNowBtn: {
    flex: 1.4,
    borderRadius: 14,
    backgroundColor: '#C8F23A',
    paddingVertical: 12,
    alignItems: 'center',
  },
  optionalNowText: {
    color: '#111827',
    fontSize: 13.5,
    fontWeight: '800',
  },
});
