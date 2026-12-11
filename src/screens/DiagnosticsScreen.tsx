import React, { useMemo } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { PROTECTION_LABELS } from '../protocol/jbdProtocol';
import { useBms } from '../store/BmsContext';
import { ThemePalette } from '../theme/colors';

export const DiagnosticsScreen: React.FC = () => {
  const {
    mode,
    basicInfo,
    errorCounts,
    packetLogs,
    simulatedFaultMask,
    theme,
    toggleSimulatedFault,
    clearPacketLogs,
  } = useBms();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const protectionMask = basicInfo?.protectionMask ?? 0;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Protection Flags (Register 0x03)</Text>
        <View style={styles.flagGrid}>
          {PROTECTION_LABELS.map((label, bit) => {
            const active = (protectionMask & (1 << bit)) !== 0;
            return (
              <View
                key={label}
                style={[
                  styles.flagChip,
                  active ? styles.flagChipFault : styles.flagChipOk,
                ]}
              >
                <View
                  style={[
                    styles.flagDot,
                    { backgroundColor: active ? theme.red : theme.green },
                  ]}
                />
                <Text
                  style={[
                    styles.flagText,
                    { color: active ? theme.redText : theme.textSecondary },
                  ]}
                >
                  {label}
                </Text>
              </View>
            );
          })}
        </View>

        {mode === 'simulator' ? (
          <TouchableOpacity
            style={styles.simFaultBtn}
            onPress={() => toggleSimulatedFault(1 << 0)}
          >
            <Text style={styles.simFaultText}>
              {simulatedFaultMask !== 0
                ? 'Clear Simulated Cell Overvoltage Fault'
                : 'Simulate Cell Overvoltage Fault (Test Alert)'}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>
          Historical Fault Counters (Register 0xAA)
        </Text>
        {!errorCounts ? (
          <Text style={styles.helper}>
            Connect to a BMS to read lifetime protection trigger counters.
          </Text>
        ) : (
          <View style={styles.countGrid}>
            <CountRow
              label="Short Circuit"
              count={errorCounts.shortCircuit}
              theme={theme}
            />
            <CountRow
              label="Charge Overcurrent"
              count={errorCounts.chargeOvercurrent}
              theme={theme}
            />
            <CountRow
              label="Discharge Overcurrent"
              count={errorCounts.dischargeOvercurrent}
              theme={theme}
            />
            <CountRow
              label="Cell Overvoltage"
              count={errorCounts.cellOvervoltage}
              theme={theme}
            />
            <CountRow
              label="Cell Undervoltage"
              count={errorCounts.cellUndervoltage}
              theme={theme}
            />
            <CountRow
              label="Pack Overvoltage"
              count={errorCounts.packOvervoltage}
              theme={theme}
            />
            <CountRow
              label="Pack Undervoltage"
              count={errorCounts.packUndervoltage}
              theme={theme}
            />
            <CountRow
              label="Charge Overtemp"
              count={errorCounts.chargeOvertemp}
              theme={theme}
            />
            <CountRow
              label="Discharge Overtemp"
              count={errorCounts.dischargeOvertemp}
              theme={theme}
            />
          </View>
        )}
      </View>

      <View style={styles.card}>
        <View style={styles.logHeader}>
          <Text style={styles.sectionTitle}>Raw BLE Hex Frame Log</Text>
          <TouchableOpacity onPress={clearPacketLogs} style={styles.clearBtn}>
            <Text style={styles.clearText}>Clear</Text>
          </TouchableOpacity>
        </View>
        {packetLogs.length === 0 ? (
          <Text style={styles.helper}>No packets exchanged yet.</Text>
        ) : (
          packetLogs.slice(0, 25).map((entry) => (
            <View key={entry.id} style={styles.logItem}>
              <View style={styles.logTop}>
                <Text
                  style={[
                    styles.logDir,
                    {
                      color:
                        entry.direction === 'TX'
                          ? theme.orange
                          : entry.direction === 'RX'
                            ? theme.green
                            : entry.direction === 'ERR'
                              ? theme.red
                              : theme.amber,
                    },
                  ]}
                >
                  {entry.direction}
                </Text>
                <Text style={styles.logLabel}>{entry.label}</Text>
              </View>
              {entry.hex ? <Text style={styles.logHex}>{entry.hex}</Text> : null}
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
};

const CountRow: React.FC<{
  label: string;
  count: number;
  theme: ThemePalette;
}> = ({ label, count, theme }) => (
  <View
    style={{
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingVertical: 4,
      borderBottomWidth: 1,
      borderBottomColor: theme.border,
    }}
  >
    <Text style={{ color: theme.textSecondary, fontSize: 13 }}>{label}</Text>
    <Text
      style={{
        fontSize: 13,
        fontWeight: '700',
        color: count > 0 ? theme.amber : theme.textPrimary,
      }}
    >
      {count}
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
    helper: {
      color: theme.textSecondary,
      fontSize: 12,
    },
    flagGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    flagChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderRadius: 12,
      width: '48%',
    },
    flagChipOk: {
      backgroundColor: theme.cardElevated,
    },
    flagChipFault: {
      backgroundColor: theme.redSoft,
    },
    flagDot: {
      width: 7,
      height: 7,
      borderRadius: 4,
    },
    flagText: {
      fontSize: 11,
      fontWeight: '600',
      flex: 1,
    },
    simFaultBtn: {
      marginTop: 12,
      backgroundColor: theme.orangeSoft,
      borderRadius: 20,
      paddingVertical: 11,
      alignItems: 'center',
    },
    simFaultText: {
      color: theme.cyanText,
      fontSize: 13,
      fontWeight: '700',
    },
    countGrid: {
      gap: 6,
    },
    logHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 8,
    },
    clearBtn: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 8,
      backgroundColor: theme.cardElevated,
    },
    clearText: {
      color: theme.cyanText,
      fontSize: 12,
      fontWeight: '600',
    },
    logItem: {
      paddingVertical: 7,
    },
    logTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    logDir: {
      fontSize: 11,
      fontWeight: '800',
      width: 32,
    },
    logLabel: {
      color: theme.textPrimary,
      fontSize: 12,
      fontWeight: '600',
      flex: 1,
    },
    logHex: {
      color: theme.textMuted,
      fontSize: 11,
      fontFamily: 'Courier',
      marginTop: 2,
    },
  });
