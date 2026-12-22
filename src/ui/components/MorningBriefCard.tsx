import React, { useEffect, useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { Sunrise } from 'lucide-react-native';
import type { BriefSettings } from '../../types/ui';
import { DEFAULT_BRIEF_TIME } from '../../brief/MorningBrief';
import { ToggleSwitch } from './ToggleSwitch';
import { colors } from '../theme';
import { Text, TextInput } from '../Text';

const TIMES = ['06:30', '07:00', '07:30', '08:00', '09:00'];

function timeLabel(t: string): string {
  const [h, m] = t.split(':').map(Number);
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Morning brief: on/off, when, and the city for weather. */
export const MorningBriefCard: React.FC<{
  settings: BriefSettings;
  onChange: (next: Partial<BriefSettings>) => void;
}> = ({ settings, onChange }) => {
  const time = settings.time ?? DEFAULT_BRIEF_TIME;
  const [city, setCity] = useState(settings.city ?? '');
  useEffect(() => setCity(settings.city ?? ''), [settings.city]);
  const saveCity = () => {
    const next = city.trim();
    if (next !== (settings.city ?? '')) onChange({ city: next || undefined });
  };

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Sunrise size={18} color={colors.accentBright} />
        <View style={styles.flex}>
          <Text style={styles.title}>Morning brief</Text>
          <Text style={styles.sub}>
            Weather, gold rate, top news, today's plans and who messaged, as a notification.
          </Text>
        </View>
        <ToggleSwitch
          accessibilityLabel="Morning brief"
          value={!!settings.enabled}
          onValueChange={enabled => onChange({ enabled })}
        />
      </View>
      {settings.enabled ? (
        <>
          <View style={styles.times}>
            {TIMES.map(t => (
              <TouchableOpacity
                key={t}
                accessibilityRole="button"
                accessibilityState={{ selected: t === time }}
                style={[styles.chip, t === time && styles.chipOn]}
                onPress={() => onChange({ time: t })}>
                <Text style={[styles.chipText, t === time && styles.chipTextOn]}>{timeLabel(t)}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <TextInput
            style={styles.input}
            value={city}
            onChangeText={setCity}
            onBlur={saveCity}
            onSubmitEditing={saveCity}
            placeholder="Your city, for weather (e.g. Nellore)"
            placeholderTextColor={colors.textDim}
            returnKeyType="done"
            selectionColor={colors.accentBright}
            cursorColor={colors.accentBright}
          />
          <Text style={styles.sub}>Ask “brief me” any time to see it now.</Text>
        </>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  flex: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  sub: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.textMuted,
  },
  times: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipOn: {
    borderColor: colors.accentBorder,
    backgroundColor: 'rgba(45, 212, 191, 0.14)',
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  chipTextOn: {
    color: colors.accentBright,
  },
  input: {
    height: 44,
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.textPrimary,
    fontSize: 15,
  },
});
