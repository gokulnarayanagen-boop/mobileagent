import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { cardTints, tints, type TintName } from '../theme';

interface IconChipProps {
  icon: LucideIcon;
  tint?: TintName;
  size?: number;
  iconSize?: number;
  style?: StyleProp<ViewStyle>;
  /** On a white card in the chat. */
  onCard?: boolean;
}

/** A soft, color-tinted rounded square holding an icon. */
export const IconChip: React.FC<IconChipProps> = ({
  icon: Icon,
  tint = 'violet',
  size = 34,
  iconSize,
  style,
  onCard,
}) => {
  const t = (onCard ? cardTints : tints)[tint];
  return (
    <View
      style={[
        styles.chip,
        {
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.32),
          backgroundColor: t.bg,
        },
        style,
      ]}>
      <Icon
        size={iconSize ?? Math.round(size * 0.48)}
        color={t.fg}
        strokeWidth={2}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  chip: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
