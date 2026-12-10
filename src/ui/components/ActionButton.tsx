import React from 'react';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { accentFill, colors, radii, shadows, spacing, typography } from '../theme';

interface ActionButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  disabled?: boolean;
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  compact?: boolean;
  /** Put the icon after the label (e.g. an arrow). */
  iconAfter?: boolean;
  accessibilityLabel?: string;
}

export const ActionButton: React.FC<ActionButtonProps> = ({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  icon,
  style,
  compact = false,
  iconAfter = false,
  accessibilityLabel,
}) => {
  const isPrimary = variant === 'primary';
  const isDanger = variant === 'danger';
  const isGhost = variant === 'ghost';

  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      activeOpacity={0.82}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.base,
        compact && styles.compact,
        isPrimary && styles.primary,
        isPrimary && !disabled && shadows.glow,
        variant === 'secondary' && styles.secondary,
        isDanger && styles.danger,
        isGhost && styles.ghost,
        disabled && styles.disabled,
        style,
      ]}>
      <View style={styles.content}>
        {iconAfter ? null : icon}
        <Text
          style={[
            styles.text,
            isPrimary && styles.textPrimary,
            isDanger && styles.textDanger,
            isGhost && styles.textGhost,
          ]}>
          {label}
        </Text>
        {iconAfter ? icon : null}
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  base: {
    borderRadius: radii.pill,
    paddingHorizontal: spacing.lg,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  compact: {
    paddingHorizontal: spacing.lg,
    minHeight: 38,
  },
  primary: {
    ...accentFill,
    borderColor: colors.accent,
  },
  secondary: {
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.borderStrong,
  },
  danger: {
    backgroundColor: colors.statusDangerSoft,
    borderColor: colors.statusDangerBorder,
  },
  ghost: {
    backgroundColor: 'transparent',
    borderColor: 'transparent',
  },
  disabled: {
    opacity: 0.45,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  text: {
    ...typography.title,
    fontSize: 14,
    color: colors.textPrimary,
    textAlign: 'center',
  },
  textPrimary: {
    color: colors.onAccent,
    fontWeight: '700',
  },
  textDanger: {
    color: colors.statusDanger,
  },
  textGhost: {
    color: colors.accentBright,
  },
});
