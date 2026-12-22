import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { ChevronDown, ChevronRight, Lightbulb } from 'lucide-react-native';
import { colors } from '../theme';
import { Text } from '../Text';

interface ThinkingRowProps {
  text: string;
  done: boolean;
  expanded: boolean;
  onToggle: () => void;
}

/** A reasoning model's notes, folded away behind "Show thinking". */
export const ThinkingRow: React.FC<ThinkingRowProps> = ({ text, done, expanded, onToggle }) => (
  <View style={styles.wrap}>
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      accessibilityLabel={expanded ? 'Hide thinking' : 'Show thinking'}
      activeOpacity={0.75}
      style={styles.row}
      onPress={onToggle}>
      <Lightbulb size={14} color={done ? colors.textMuted : colors.accentBright} />
      <Text style={[styles.label, !done && styles.labelLive]}>
        {done ? (expanded ? 'Hide thinking' : 'Show thinking') : 'Thinking it through…'}
      </Text>
      {expanded ? (
        <ChevronDown size={14} color={colors.textMuted} />
      ) : (
        <ChevronRight size={14} color={colors.textMuted} />
      )}
    </TouchableOpacity>
    {expanded ? (
      <Text style={styles.body} selectable>
        {text}
      </Text>
    ) : null}
  </View>
);

const styles = StyleSheet.create({
  wrap: {
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    minHeight: 32,
    paddingHorizontal: 10,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  label: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textMuted,
  },
  labelLive: {
    color: colors.accentBright,
  },
  body: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.textMuted,
    borderLeftWidth: 2,
    borderLeftColor: colors.border,
    paddingLeft: 12,
  },
});
