import React from 'react';
import { Linking, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Globe } from 'lucide-react-native';
import { colors } from '../theme';
import type { SourceLink } from '../../types/ui';
import { Text } from '../Text';

/** Numbered chips for the web pages a reply used; tap to open in the browser. */
export const SourcesRow: React.FC<{ sources: SourceLink[] }> = ({ sources }) => (
  <View style={styles.wrap}>
    <Text style={styles.heading}>SOURCES</Text>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
      {sources.map((s, i) => (
        <TouchableOpacity
          key={`${s.url}_${i}`}
          accessibilityRole="link"
          accessibilityLabel={`Source ${i + 1}: ${s.title}, ${s.site}`}
          activeOpacity={0.75}
          style={styles.chip}
          onPress={() => Linking.openURL(s.url).catch(() => {})}>
          <View style={styles.num}>
            <Text style={styles.numText}>{i + 1}</Text>
          </View>
          <View style={styles.textCol}>
            <Text style={styles.site} numberOfLines={1}>
              {s.site}
            </Text>
            <Text style={styles.title} numberOfLines={1}>
              {s.title}
            </Text>
          </View>
          <Globe size={13} color={colors.textMuted} />
        </TouchableOpacity>
      ))}
    </ScrollView>
  </View>
);

const styles = StyleSheet.create({
  wrap: {
    gap: 6,
  },
  heading: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    color: colors.textMuted,
  },
  row: {
    gap: 8,
    paddingRight: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    width: 196,
    minHeight: 48,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  num: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accentSoft,
  },
  numText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.accentBright,
  },
  textCol: {
    flex: 1,
  },
  site: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  title: {
    fontSize: 12,
    color: colors.textMuted,
  },
});
