import React from 'react';
import {
  StyleSheet,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { accentFill, card, colors, radii, shadows, spacing, typography } from '../theme';
import { Text } from '../Text';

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
  /** On a white card in the chat. */
  onCard?: boolean;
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
  onCard = false,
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
        onCard && (isPrimary ? styles.cardPrimary : isDanger ? styles.cardDanger : isGhost ? null : styles.cardSecondary),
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
            onCard && { color: isPrimary ? '#FFFFFF' : isDanger ? card.statusDanger : isGhost ? card.accentBright : card.textPrimary },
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
  cardPrimary: {
    minHeight: 48,
    backgroundColor: '#CF3A1B',
    borderColor: '#CF3A1B',
  },
  cardSecondary: {
    minHeight: 48,
    borderWidth: 2,
    backgroundColor: '#FFFFFF',
    borderColor: card.borderStrong,
  },
  cardDanger: {
    minHeight: 48,
    backgroundColor: card.statusDangerSoft,
    borderColor: card.statusDangerSoft,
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
    fontSize: 16,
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
