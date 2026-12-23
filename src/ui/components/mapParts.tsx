import React from 'react';
import { Linking, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Car, Footprints } from 'lucide-react-native';
import { DeviceAgent } from '../../native/DeviceAgent';
import { sayKm, sayTime } from '../../web/distance';
import type { MapView, Way } from '../../web/route';
import { card as colors, radii, spacing } from '../theme';
import { Text } from '../Text';

/** In the Google Maps app, or in the browser when it isn't there. */
export async function openMaps(url: string): Promise<void> {
  if (!/^https:\/\/www\.google\.com\/maps/.test(url)) return;
  const opened = await DeviceAgent.openUrlInApp(url, 'com.google.android.apps.maps').catch(() => false);
  if (!opened) await Linking.openURL(url).catch(() => undefined);
}

/** The same way in Google Maps, by car or on foot. */
export const linkFor = (view: MapView, how: Way['how']): string => view.link.replace(/travelmode=\w+/, `travelmode=${how === 'foot' ? 'walking' : 'driving'}`);

/** Every point that has to be seen. */
export const pointsOf = (view: MapView): Array<{ lat: number; lng: number }> => {
  const out: Array<{ lat: number; lng: number }> = [view.to, ...(view.from ? [view.from] : [])];
  for (const w of view.ways) for (let i = 0; i < w.line.length; i += 2) out.push({ lat: w.line[i], lng: w.line[i + 1] });
  return out;
};

export const WayPills: React.FC<{ ways: Way[]; how: Way['how']; onPick: (how: Way['how']) => void }> = ({ ways, how, onPick }) => (
  <View style={styles.pills}>
    {ways.map(w => {
      const on = w.how === how;
      const Icon = w.how === 'car' ? Car : Footprints;
      return (
        <TouchableOpacity
          key={`${w.how}${on}`}
          accessibilityRole="button"
          accessibilityState={{ selected: on }}
          accessibilityLabel={`${w.how === 'car' ? 'By car' : 'On foot'}, ${sayTime(w.minutes)}${w.how === 'car' ? ' with no traffic' : ''}, ${sayKm(w.km)}`}
          activeOpacity={0.8}
          style={[styles.pill, on && styles.pillOn]}
          onPress={() => onPick(w.how)}>
          <Icon size={17} color={on ? colors.accentBright : colors.textMuted} />
          <View style={styles.pillWords}>
            <Text style={[styles.pillTime, on && styles.pillTimeOn]} numberOfLines={1}>{sayTime(w.minutes).replace(/ minutes?/, ' min').replace(/ hours?/, ' hr')}</Text>
            <Text style={styles.pillKm} numberOfLines={1}>{`${sayKm(w.km)}${w.how === 'car' ? ', no traffic' : ''}`}</Text>
          </View>
        </TouchableOpacity>
      );
    })}
  </View>
);

const styles = StyleSheet.create({
  pills: { flexDirection: 'row', gap: spacing.sm },
  pill: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 12, paddingVertical: 6, borderRadius: radii.md, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface },
  pillOn: { borderColor: colors.accent, backgroundColor: colors.accentSofter },
  pillWords: { flexShrink: 1 },
  pillTime: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  pillTimeOn: { color: colors.accentBright },
  pillKm: { color: colors.textMuted, fontSize: 12.5 },
});
