import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useBms } from '../store/BmsContext';
import { ThemePalette } from '../theme/colors';

interface SocGaugeProps {
  socPercent: number;
  voltageV: number;
  currentA: number;
  size?: number;
}

export const SocGauge: React.FC<SocGaugeProps> = ({
  socPercent,
  voltageV,
  currentA,
  size = 152,
}) => {
  const { theme } = useBms();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const clamped = Math.max(0, Math.min(100, socPercent));
  const strokeWidth = 12;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);

  const ringColor =
    clamped >= 40 ? theme.green : clamped >= 20 ? theme.amber : theme.red;

  const stateLabel =
    currentA > 0.05 ? 'CHARGING' : currentA < -0.05 ? 'DISCHARGING' : 'STANDBY';

  return (
    <View style={[styles.container, { width: size, height: size }]}>
      <Svg width={size} height={size}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={theme.border}
          strokeWidth={strokeWidth}
          fill="none"
        />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={ringColor}
          strokeWidth={strokeWidth}
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          fill="none"
        />
      </Svg>
      <View style={styles.center}>
        <Text style={styles.socValue}>{clamped}%</Text>
        <Text style={styles.voltageText}>{voltageV.toFixed(2)} V</Text>
        <Text
          style={[
            styles.stateText,
            {
              color:
                currentA > 0.05
                  ? theme.green
                  : currentA < -0.05
                    ? theme.orange
                    : theme.textSecondary,
            },
          ]}
        >
          {stateLabel}
        </Text>
      </View>
    </View>
  );
};

const createStyles = (theme: ThemePalette) =>
  StyleSheet.create({
    container: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    center: {
      position: 'absolute',
      alignItems: 'center',
      justifyContent: 'center',
    },
    socValue: {
      color: theme.textPrimary,
      fontSize: 30,
      fontWeight: '800',
    },
    voltageText: {
      color: theme.textSecondary,
      fontSize: 13,
      fontWeight: '600',
      marginTop: 2,
    },
    stateText: {
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 0.8,
      marginTop: 4,
    },
  });
