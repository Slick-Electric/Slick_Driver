import React, { useEffect, useMemo, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { QrScannerModal } from '../components/QrScannerModal';
import { useBms } from '../store/BmsContext';
import { ThemePalette } from '../theme/colors';

interface ConnectScreenProps {
  onConnected: () => void;
}

export const ConnectScreen: React.FC<ConnectScreenProps> = ({
  onConnected,
}) => {
  const {
    mode,
    status,
    statusMessage,
    bleNativeAvailable,
    bleNativeReason,
    webBleSupported,
    webBleReason,
    discoveredDevices,
    isScanning,
    settings,
    theme,
    startScan,
    stopScan,
    connectToBleDevice,
    connectViaWebBluetooth,
    disconnect,
    updateSettings,
  } = useBms();

  const styles = useMemo(() => createStyles(theme), [theme]);

  const [macInput, setMacInput] = useState(settings.targetMacAddress);
  const [qrOpen, setQrOpen] = useState(false);

  useEffect(() => {
    setMacInput(settings.targetMacAddress);
  }, [settings.targetMacAddress]);

  const handleConnectMac = async (mac: string, name?: string) => {
    const normalized = mac.trim().toUpperCase();
    await updateSettings({ targetMacAddress: normalized });
    const ok = await connectToBleDevice(normalized, name ?? `JBD BMS (${normalized})`);
    if (ok) onConnected();
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View
        style={[
          styles.card,
          status === 'error' ? styles.errorCard : undefined,
        ]}
      >
        <Text style={styles.label}>CONNECTION STATUS</Text>
        <Text
          style={[
            styles.statusHeadline,
            status === 'error' ? { color: theme.red } : undefined,
          ]}
        >
          {status.toUpperCase()}
        </Text>
        <Text
          style={[
            styles.statusSub,
            status === 'error'
              ? { color: theme.redText, fontWeight: '700' }
              : undefined,
          ]}
        >
          {statusMessage}
        </Text>
        {mode !== 'disconnected' ? (
          <TouchableOpacity
            style={styles.dangerBtn}
            onPress={() => void disconnect()}
          >
            <Text style={styles.dangerBtnText}>Disconnect Active Session</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {Platform.OS === 'web' ? (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>
            Chrome Web Bluetooth (macOS / Desktop)
          </Text>
          {webBleSupported ? (
            <>
              <Text style={styles.helper}>
                Connect directly from Chrome on your Mac to your JBD BMS over
                Bluetooth LE (0xFF00 / 0xFFE0). Make sure the phone app is
                disconnected from the battery first.
              </Text>
              <View style={styles.rowBtns}>
                <TouchableOpacity
                  style={[styles.btn, styles.btnPrimary]}
                  onPress={() => {
                    void connectViaWebBluetooth(false).then((ok) => {
                      if (ok) onConnected();
                    });
                  }}
                >
                  <Text style={styles.btnPrimaryText}>
                    Pick JBD BMS (Chrome BLE)
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.btn, styles.btnOutline]}
                  onPress={() => {
                    void connectViaWebBluetooth(true).then((ok) => {
                      if (ok) onConnected();
                    });
                  }}
                >
                  <Text style={styles.btnOutlineText}>
                    Show All BLE Devices
                  </Text>
                </TouchableOpacity>
              </View>
            </>
          ) : (
            <Text style={styles.warnText}>
              {webBleReason ??
                'Web Bluetooth unavailable. Open http://localhost:8081 in Google Chrome.'}
            </Text>
          )}
        </View>
      ) : null}

      {Platform.OS !== 'web' && !bleNativeAvailable ? (
        <View style={styles.warnCard}>
          <Text style={styles.warnTitle}>
            Native BLE Unavailable in This Runtime
          </Text>
          <Text style={styles.warnText}>
            {bleNativeReason ?? 'Native BLE module is not linked.'}
            {'\n\n'}To talk to your real battery over Bluetooth, build a Dev
            Build (`npx expo prebuild` + `npx expo run:android` / `run:ios`).
          </Text>
        </View>
      ) : null}

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>
          Target JBD Battery (From Sticker)
        </Text>
        <Text style={styles.helper}>
          {Platform.OS === 'web'
            ? 'Pre-filled with MAC from your battery sticker (used for BLE password handshake & IoT device ID).'
            : 'Pre-filled with MAC from your battery sticker. On iOS, scan below since CoreBluetooth hides raw MAC addresses.'}
        </Text>
        <TextInput
          style={styles.input}
          value={macInput}
          onChangeText={(txt) => {
            setMacInput(txt);
            void updateSettings({ targetMacAddress: txt.trim().toUpperCase() });
          }}
          placeholder="A5:C2:3A:54:48:02"
          placeholderTextColor={theme.textMuted}
          autoCapitalize="characters"
        />

        <View style={styles.rowBtns}>
          <TouchableOpacity
            style={[styles.btn, styles.btnOutline]}
            onPress={() => setQrOpen(true)}
          >
            <Text style={styles.btnOutlineText}>Scan QR Sticker</Text>
          </TouchableOpacity>

          {Platform.OS === 'web' ? (
            <TouchableOpacity
              style={[
                styles.btn,
                styles.btnPrimary,
                !webBleSupported && styles.btnDisabled,
              ]}
              disabled={!webBleSupported}
              onPress={() => {
                void updateSettings({
                  targetMacAddress: macInput.trim().toUpperCase(),
                });
                void connectViaWebBluetooth(true).then((ok) => {
                  if (ok) onConnected();
                });
              }}
            >
              <Text style={styles.btnPrimaryText}>
                Connect via Chrome BLE
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[
                styles.btn,
                styles.btnPrimary,
                (!bleNativeAvailable || Platform.OS === 'ios') &&
                  styles.btnDisabled,
              ]}
              disabled={!bleNativeAvailable || Platform.OS === 'ios'}
              onPress={() => void handleConnectMac(macInput)}
            >
              <Text style={styles.btnPrimaryText}>
                {Platform.OS === 'ios' ? 'Use Scan Below (iOS)' : 'Connect MAC'}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        <Text style={styles.fieldLabel}>
          Optional BLE Password (leave blank if unlocked)
        </Text>
        <TextInput
          style={styles.input}
          value={settings.blePassword}
          onChangeText={(txt) => void updateSettings({ blePassword: txt })}
          placeholder="e.g. 000000 or 123456"
          placeholderTextColor={theme.textMuted}
          secureTextEntry
        />
      </View>

      {Platform.OS !== 'web' ? (
        <View style={styles.card}>
          <View style={styles.scanHeader}>
            <Text style={styles.sectionTitle}>Nearby Bluetooth LE Devices</Text>
            <TouchableOpacity
              style={[
                styles.scanBtn,
                isScanning ? styles.scanBtnActive : undefined,
                !bleNativeAvailable && styles.btnDisabled,
              ]}
              disabled={!bleNativeAvailable}
              onPress={() => {
                if (isScanning) {
                  stopScan();
                } else {
                  void startScan();
                }
              }}
            >
              <Text style={styles.scanBtnText}>
                {isScanning ? 'Stop Scan' : 'Scan BLE'}
              </Text>
            </TouchableOpacity>
          </View>

          {discoveredDevices.length === 0 ? (
            <Text style={styles.helper}>
              {isScanning
                ? 'Scanning... ensure the official JBD app is closed (only 1 BLE connection allowed at a time).'
                : 'Tap "Scan BLE" to discover nearby JBD BMS peripherals advertising 0xFF00.'}
            </Text>
          ) : (
            discoveredDevices.map((dev) => (
              <TouchableOpacity
                key={dev.id}
                style={[
                  styles.deviceRow,
                  dev.isJbdCandidate && styles.deviceRowHighlight,
                ]}
                onPress={() => void handleConnectMac(dev.id, dev.name)}
              >
                <View style={{ flex: 1 }}>
                  <View style={styles.deviceTop}>
                    <Text style={styles.deviceName}>{dev.name}</Text>
                    {dev.isJbdCandidate ? (
                      <Text style={styles.jbdBadge}>JBD BMS</Text>
                    ) : null}
                  </View>
                  <Text style={styles.deviceId}>{dev.id}</Text>
                </View>
                <Text style={styles.rssi}>
                  {dev.rssi !== null ? `${dev.rssi} dBm` : '--'}
                </Text>
              </TouchableOpacity>
            ))
          )}
        </View>
      ) : null}

      <QrScannerModal
        visible={qrOpen}
        onClose={() => setQrOpen(false)}
        onMacScanned={(mac) => {
          setMacInput(mac);
          void updateSettings({ targetMacAddress: mac });
        }}
      />
    </ScrollView>
  );
};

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
    card: {
      backgroundColor: theme.card,
      borderRadius: 18,
      padding: 16,
    },
    warnCard: {
      backgroundColor: theme.amberSoft,
      borderRadius: 18,
      padding: 16,
    },
    warnTitle: {
      color: theme.amberText,
      fontSize: 14,
      fontWeight: '800',
      marginBottom: 6,
    },
    warnText: {
      color: theme.amberText,
      fontSize: 12,
      lineHeight: 18,
    },
    label: {
      color: theme.textMuted,
      fontSize: 11,
      fontWeight: '700',
      letterSpacing: 0.8,
    },
    statusHeadline: {
      color: theme.cyanText,
      fontSize: 18,
      fontWeight: '800',
      marginTop: 4,
    },
    statusSub: {
      color: theme.textSecondary,
      fontSize: 13,
      marginTop: 4,
    },
    sectionTitle: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '700',
      marginBottom: 6,
    },
    helper: {
      color: theme.textSecondary,
      fontSize: 12,
      lineHeight: 17,
      marginBottom: 10,
    },
    fieldLabel: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '600',
      marginTop: 12,
      marginBottom: 6,
    },
    input: {
      backgroundColor: theme.cardElevated,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 11,
      color: theme.textPrimary,
      fontSize: 14,
      fontWeight: '600',
    },
    rowBtns: {
      flexDirection: 'row',
      gap: 10,
      marginTop: 10,
    },
    btn: {
      flex: 1,
      paddingVertical: 12,
      borderRadius: 22,
      alignItems: 'center',
    },
    btnPrimary: {
      backgroundColor: '#C8F23A',
    },
    btnPrimaryText: {
      color: '#111827',
      fontWeight: '700',
      fontSize: 13,
    },
    btnOutline: {
      backgroundColor: theme.cardElevated,
    },
    btnOutlineText: {
      color: theme.cyanText,
      fontWeight: '700',
      fontSize: 13,
    },
    btnDisabled: {
      opacity: 0.45,
    },
    dangerBtn: {
      marginTop: 12,
      backgroundColor: theme.redSoft,
      borderRadius: 20,
      paddingVertical: 11,
      alignItems: 'center',
    },
    dangerBtnText: {
      color: theme.redText,
      fontWeight: '700',
      fontSize: 13,
    },
    scanHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 8,
    },
    scanBtn: {
      backgroundColor: '#C8F23A',
      paddingHorizontal: 15,
      paddingVertical: 8,
      borderRadius: 18,
    },
    scanBtnActive: {
      backgroundColor: '#84CC16',
    },
    scanBtnText: {
      color: '#111827',
      fontWeight: '700',
      fontSize: 12,
    },
    deviceRow: {
      backgroundColor: theme.cardElevated,
      borderRadius: 14,
      padding: 13,
      marginTop: 8,
      flexDirection: 'row',
      alignItems: 'center',
    },
    deviceRowHighlight: {
      backgroundColor: theme.orangeSoft,
    },
    deviceTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    deviceName: {
      color: theme.textPrimary,
      fontSize: 14,
      fontWeight: '700',
    },
    jbdBadge: {
      backgroundColor: '#C8F23A',
      color: '#111827',
      fontSize: 10,
      fontWeight: '800',
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: 6,
    },
    deviceId: {
      color: theme.textMuted,
      fontSize: 12,
      marginTop: 2,
    },
    rssi: {
      color: theme.textSecondary,
      fontSize: 12,
      fontWeight: '600',
    },
    errorCard: {
      backgroundColor: theme.redSoft,
    },
  });
