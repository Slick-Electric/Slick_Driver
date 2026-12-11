import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Polyline } from 'react-native-svg';
import { TelemetryHistoryPoint } from '../protocol/types';
import { useBms } from '../store/BmsContext';
import { ThemePalette } from '../theme/colors';

interface TelemetryChartProps {
  history: TelemetryHistoryPoint[];
  width?: number;
  height?: number;
}

function normalizePoints(
  values: number[],
  width: number,
  height: number,
  padding = 8
): string {
  if (values.length === 0) return '';
  if (values.length === 1) {
    const y = height / 2;
    return `${padding},${y} ${width - padding},${y}`;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const isFlat = max - min < 0.01;
  const span = isFlat ? 1 : max - min;
  const usableW = width - padding * 2;
  const usableH = height - padding * 2;

  return values
    .map((val, idx) => {
      const x = padding + (idx / (values.length - 1)) * usableW;
      const y = isFlat
        ? height / 2
        : padding + usableH - ((val - min) / span) * usableH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

export const TelemetryChart: React.FC<TelemetryChartProps> = ({
  history,
  width = 320,
  height = 110,
}) => {
  const { theme } = useBms();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const voltages = history.map((h) => h.voltageV);
  const currents = history.map((h) => h.currentA);

  const voltageLine = normalizePoints(voltages, width, height);
  const currentLine = normalizePoints(currents, width, height);

  const minV = voltages.length ? Math.min(...voltages).toFixed(2) : '--';
  const maxV = voltages.length ? Math.max(...voltages).toFixed(2) : '--';
  const minA = currents.length ? Math.min(...currents).toFixed(1) : '--';
  const maxA = currents.length ? Math.max(...currents).toFixed(1) : '--';

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>Live Telemetry Trend</Text>
        <Text style={styles.samples}>{history.length} samples</Text>
      </View>

      {history.length < 2 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>
            Collecting samples for live chart...
          </Text>
        </View>
      ) : (
        <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
          <Line
            x1="0"
            y1={height / 2}
            x2={width}
            y2={height / 2}
            stroke={theme.border}
            strokeDasharray="4 4"
            strokeWidth="1"
          />
          <Polyline
            fill="none"
            stroke={theme.green}
            strokeWidth="2.5"
            points={voltageLine}
          />
          <Polyline
            fill="none"
            stroke={theme.orange}
            strokeWidth="2"
            points={currentLine}
          />
        </Svg>
      )}

      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View style={[styles.dot, { backgroundColor: theme.green }]} />
          <Text style={styles.legendText}>
            Voltage: {minV}–{maxV} V
          </Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.dot, { backgroundColor: theme.orange }]} />
          <Text style={styles.legendText}>
            Current: {minA}–{maxA} A
          </Text>
        </View>
      </View>
    </View>
  );
};

const createStyles = (theme: ThemePalette) =>
  StyleSheet.create({
    card: {
      backgroundColor: theme.card,
      borderRadius: 18,
      padding: 16,
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 8,
    },
    title: {
      color: theme.textPrimary,
      fontSize: 15,
      fontWeight: '700',
    },
    samples: {
      color: theme.textMuted,
      fontSize: 12,
    },
    emptyBox: {
      height: 90,
      alignItems: 'center',
      justifyContent: 'center',
    },
    emptyText: {
      color: theme.textSecondary,
      fontSize: 13,
    },
    legendRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      marginTop: 8,
    },
    legendItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    dot: {
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    legendText: {
      color: theme.textSecondary,
      fontSize: 12,
    },
  });
