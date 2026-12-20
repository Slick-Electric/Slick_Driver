import React, { useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useBms } from '../store/BmsContext';
import { ThemePalette } from '../theme/colors';

export const SettingsScreen: React.FC = () => {
  const {
    settings,
    theme,
    iotStats,
    updateSettings,
    testIoTEndpoint,
    flushIoTQueueNow,
    getLatestTelemetryPreview,
  } = useBms();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [testResult, setTestResult] = useState<string | null>(null);
  const preview = getLatestTelemetryPreview();

  const handleTest = async () => {
    setTestResult('Testing...');
    const res = await testIoTEndpoint();
    setTestResult(res.ok ? `OK: ${res.message}` : `Failed: ${res.message}`);
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.sectionTitle}>IoT Cloud Telemetry Sync</Text>
            <Text style={styles.helper}>
              Automatically pushes battery telemetry JSON to your IoT backend
              with offline AsyncStorage buffering.
            </Text>
          </View>
          <Switch
            value={settings.iot.enabled}
            onValueChange={(enabled) =>
              void updateSettings({
                iot: { ...settings.iot, enabled },
              })
            }
            trackColor={{ false: theme.border, true: theme.orangeSoft }}
            thumbColor={settings.iot.enabled ? theme.orange : theme.textMuted}
          />
        </View>

        <Text style={styles.fieldLabel}>IoT HTTP Endpoint URL</Text>
        <TextInput
          style={styles.input}
          value={settings.iot.endpointUrl}
          onChangeText={(endpointUrl) =>
            void updateSettings({ iot: { ...settings.iot, endpointUrl } })
          }
          placeholder="https://your-iot-server.example.com/api/telemetry"
          placeholderTextColor={theme.textMuted}
          autoCapitalize="none"
          keyboardType="url"
        />

        <Text style={styles.fieldLabel}>API Key / Bearer Token (Optional)</Text>
        <TextInput
          style={styles.input}
          value={settings.iot.apiKey}
          onChangeText={(apiKey) =>
            void updateSettings({ iot: { ...settings.iot, apiKey } })
          }
          placeholder="Optional secret token"
          placeholderTextColor={theme.textMuted}
          autoCapitalize="none"
          secureTextEntry
        />

        <Text style={styles.fieldLabel}>Upload Interval (seconds)</Text>
        <View style={styles.pillRow}>
          {[5, 10, 30, 60].map((sec) => {
            const active = settings.iot.uploadIntervalSec === sec;
            return (
              <TouchableOpacity
                key={sec}
                style={[styles.pill, active && styles.pillActive]}
                onPress={() =>
                  void updateSettings({
                    iot: { ...settings.iot, uploadIntervalSec: sec },
                  })
                }
              >
                <Text style={[styles.pillText, active && styles.pillTextActive]}>
                  {sec}s
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.btnRow}>
          <TouchableOpacity
            style={[styles.btn, styles.btnOutline]}
            onPress={() => void handleTest()}
          >
            <Text style={styles.btnOutlineText}>Test Endpoint</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.btn, styles.btnPrimary]}
            onPress={() => void flushIoTQueueNow()}
          >
            <Text style={styles.btnPrimaryText}>
              {iotStats.isSyncing ? 'Syncing...' : 'Flush Queue Now'}
            </Text>
          </TouchableOpacity>
        </View>

        {testResult ? <Text style={styles.testResult}>{testResult}</Text> : null}

        <View style={styles.statsBox}>
          <Text style={styles.statsText}>
            Sent: {iotStats.sentCount} • Queued: {iotStats.queuedCount} • Status:{' '}
            {iotStats.lastStatusText}
          </Text>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>BMS Polling &amp; Display</Text>

        <Text style={styles.fieldLabel}>BLE Polling Interval</Text>
        <View style={styles.pillRow}>
          {[1000, 2000, 5000].map((ms) => {
            const active = settings.pollIntervalMs === ms;
            return (
              <TouchableOpacity
                key={ms}
                style={[styles.pill, active && styles.pillActive]}
                onPress={() => void updateSettings({ pollIntervalMs: ms })}
              >
                <Text style={[styles.pillText, active && styles.pillTextActive]}>
                  {ms / 1000}s
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={styles.fieldLabel}>Temperature Unit</Text>
        <View style={styles.pillRow}>
          {(['C', 'F'] as const).map((unit) => {
            const active = settings.temperatureUnit === unit;
            return (
              <TouchableOpacity
                key={unit}
                style={[styles.pill, active && styles.pillActive]}
                onPress={() => void updateSettings({ temperatureUnit: unit })}
              >
                <Text style={[styles.pillText, active && styles.pillTextActive]}>
                  °{unit}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>IoT JSON Payload Preview</Text>
        <Text style={styles.jsonBox}>
          {preview
            ? JSON.stringify(preview, null, 2)
            : 'Connect to BMS or Simulator to inspect the live JSON payload sent to your IoT server.'}
        </Text>
      </View>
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
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    sectionTitle: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '700',
      marginBottom: 4,
    },
    helper: {
      color: theme.textSecondary,
      fontSize: 12,
      lineHeight: 17,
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
      fontSize: 13,
    },
    pillRow: {
      flexDirection: 'row',
      gap: 8,
    },
    pill: {
      paddingHorizontal: 16,
      paddingVertical: 9,
      borderRadius: 20,
      backgroundColor: theme.cardElevated,
    },
    pillActive: {
      backgroundColor: '#C8F23A',
    },
    pillText: {
      color: theme.textSecondary,
      fontSize: 13,
      fontWeight: '700',
    },
    pillTextActive: {
      color: '#111827',
    },
    btnRow: {
      flexDirection: 'row',
      gap: 10,
      marginTop: 14,
    },
    btn: {
      flex: 1,
      paddingVertical: 12,
      borderRadius: 22,
      alignItems: 'center',
    },
    btnOutline: {
      backgroundColor: theme.cardElevated,
    },
    btnOutlineText: {
      color: theme.cyanText,
      fontWeight: '700',
      fontSize: 13,
    },
    btnPrimary: {
      backgroundColor: '#C8F23A',
    },
    btnPrimaryText: {
      color: '#111827',
      fontWeight: '700',
      fontSize: 13,
    },
    testResult: {
      color: theme.cyanText,
      fontSize: 12,
      marginTop: 10,
      fontWeight: '600',
    },
    statsBox: {
      marginTop: 10,
      backgroundColor: theme.cardElevated,
      borderRadius: 12,
      padding: 12,
    },
    statsText: {
      color: theme.textSecondary,
      fontSize: 12,
    },
    jsonBox: {
      backgroundColor: theme.codeBg,
      borderRadius: 12,
      padding: 12,
      color: theme.codeText,
      fontFamily: 'Courier',
      fontSize: 11,
      lineHeight: 16,
      marginTop: 6,
    },
  });
