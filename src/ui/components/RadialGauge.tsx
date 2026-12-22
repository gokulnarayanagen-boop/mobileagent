import React, { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';
import { colors, palette, typography } from '../theme';
import { Text } from '../Text';

interface RadialGaugeProps {
  value: number; // 0..100
  size?: number;
  strokeWidth?: number;
  centerLabel: string;
  title: string;
  subtitle?: string;
}

export const RadialGauge: React.FC<RadialGaugeProps> = ({
  value,
  size = 78,
  strokeWidth = 7,
  centerLabel,
  title,
  subtitle,
}) => {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const clamped = Math.max(0, Math.min(100, value));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);

  return (
    <View style={styles.container}>
      <View style={[styles.ringWrap, { width: size, height: size }]}>
        <Svg width={size} height={size}>
          <Defs>
            <LinearGradient id={`g${uid}`} x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={palette.teal300} />
              <Stop offset="0.6" stopColor={palette.teal400} />
              <Stop offset="1" stopColor={palette.teal500} />
            </LinearGradient>
          </Defs>
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke="rgba(166, 217, 209, 0.12)"
            strokeWidth={strokeWidth}
            fill="none"
          />
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke={`url(#g${uid})`}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={`${circumference} ${circumference}`}
            strokeDashoffset={dashOffset}
            rotation="-90"
            origin={`${size / 2}, ${size / 2}`}
            fill="none"
          />
        </Svg>
        <View style={styles.centerTextWrap}>
          <Text style={styles.centerLabel}>{centerLabel}</Text>
        </View>
      </View>
      <Text style={styles.title}>{title}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    flex: 1,
    gap: 5,
  },
  ringWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerTextWrap: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerLabel: {
    ...typography.title,
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  title: {
    ...typography.caption,
    color: colors.textPrimary,
    fontWeight: '600',
    marginTop: 2,
  },
  subtitle: {
    ...typography.caption,
    fontSize: 11,
    color: colors.textMuted,
    textAlign: 'center',
  },
});
