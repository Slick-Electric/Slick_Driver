import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useBms } from '../store/BmsContext';
import { ThemePalette } from '../theme/colors';

export const CellsScreen: React.FC = () => {
  const { basicInfo, cellInfo, theme } = useBms();
  const styles = useMemo(() => createStyles(theme), [theme]);

  if (!cellInfo) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyTitle}>No Cell Voltage Data</Text>
        <Text style={styles.emptySub}>
          Connect to your JBD BMS or start Simulator Mode to read individual
          cell voltages (Command 0x04).
        </Text>
      </View>
    );
  }

  const balancingSet = new Set(basicInfo?.balancingCells ?? []);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.summaryCard}>
        <SummaryItem
          label="Min Cell"
          value={`${cellInfo.minCellV.toFixed(3)} V`}
          sub={`Cell #${cellInfo.minCellIndex}`}
          color={theme.amber}
          theme={theme}
        />
        <SummaryItem
          label="Max Cell"
          value={`${cellInfo.maxCellV.toFixed(3)} V`}
          sub={`Cell #${cellInfo.maxCellIndex}`}
          color={theme.green}
          theme={theme}
        />
        <SummaryItem
          label="Delta"
          value={`${cellInfo.deltaMv} mV`}
          sub={`Avg ${cellInfo.avgCellV.toFixed(3)}V`}
          color={cellInfo.deltaMv > 50 ? theme.red : theme.orange}
          theme={theme}
        />
      </View>

      <View style={styles.card}>
        <View style={styles.headerRow}>
          <Text style={styles.title}>
            Series Cells ({cellInfo.cellsV.length}S)
          </Text>
          <Text style={styles.balBadge}>
            Balancing:{' '}
            {balancingSet.size > 0
              ? `Cell ${Array.from(balancingSet).join(', ')}`
              : 'Idle'}
          </Text>
        </View>

        {cellInfo.cellsV.map((v, idx) => {
          const cellNum = idx + 1;
          const isMin = cellNum === cellInfo.minCellIndex;
          const isMax = cellNum === cellInfo.maxCellIndex;
          const isBal = balancingSet.has(cellNum);

          const pct = Math.max(
            5,
            Math.min(100, ((v - 2.8) / (4.2 - 2.8)) * 100)
          );
          const barColor = isMax
            ? theme.green
            : isMin
              ? theme.amber
              : theme.orange;

          return (
            <View key={cellNum} style={styles.cellRow}>
              <View style={styles.cellLabelWrap}>
                <Text style={styles.cellNum}>C{cellNum}</Text>
                {isBal ? <Text style={styles.balTag}>BAL</Text> : null}
              </View>
              <View style={styles.barBg}>
                <View
                  style={[
                    styles.barFill,
                    { width: `${pct}%`, backgroundColor: barColor },
                  ]}
                />
              </View>
              <Text style={[styles.cellVolts, { color: barColor }]}>
                {v.toFixed(3)} V
              </Text>
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
};

const SummaryItem: React.FC<{
  label: string;
  value: string;
  sub: string;
  color: string;
  theme: ThemePalette;
}> = ({ label, value, sub, color, theme }) => (
  <View style={{ flex: 1, alignItems: 'center' }}>
    <Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: '600' }}>
      {label}
    </Text>
    <Text style={{ color, fontSize: 16, fontWeight: '800', marginTop: 4 }}>
      {value}
    </Text>
    <Text
      style={{ color: theme.textSecondary, fontSize: 11, marginTop: 2 }}
    >
      {sub}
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
    empty: {
      flex: 1,
      backgroundColor: theme.bg,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 28,
    },
    emptyTitle: {
      color: theme.textPrimary,
      fontSize: 18,
      fontWeight: '800',
      marginBottom: 8,
    },
    emptySub: {
      color: theme.textSecondary,
      textAlign: 'center',
      fontSize: 14,
      lineHeight: 20,
    },
    summaryCard: {
      backgroundColor: theme.card,
      borderRadius: 18,
      padding: 16,
      flexDirection: 'row',
      justifyContent: 'space-between',
    },
    card: {
      backgroundColor: theme.card,
      borderRadius: 18,
      padding: 16,
      gap: 10,
    },
    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 4,
    },
    title: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '700',
    },
    balBadge: {
      color: theme.purple,
      fontSize: 12,
      fontWeight: '700',
    },
    cellRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    cellLabelWrap: {
      width: 58,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    cellNum: {
      color: theme.textSecondary,
      fontSize: 13,
      fontWeight: '700',
    },
    balTag: {
      backgroundColor: theme.purpleSoft,
      color: theme.purple,
      fontSize: 9,
      fontWeight: '800',
      paddingHorizontal: 4,
      paddingVertical: 1,
      borderRadius: 4,
    },
    barBg: {
      flex: 1,
      height: 10,
      borderRadius: 5,
      backgroundColor: theme.cardElevated,
      overflow: 'hidden',
    },
    barFill: {
      height: '100%',
      borderRadius: 5,
    },
    cellVolts: {
      width: 68,
      textAlign: 'right',
      fontSize: 13,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
  });
