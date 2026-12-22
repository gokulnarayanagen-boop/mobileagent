import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Check, TriangleAlert } from 'lucide-react-native';
import { colors, shadows } from '../theme';
import { Text } from '../Text';

interface ModelLoadingCardProps {
  /** The model being loaded now, 0–1. */
  loading: { name: string; progress: number } | null;
  loadedModelName: string | null;
  onOpenModels: () => void;
}

const READY_MS = 1800;
const FAILED_MS = 8000;

/** Small card above the message box: loading, then "ready" (or what went wrong), then gone. */
export const ModelLoadingCard: React.FC<ModelLoadingCardProps> = ({
  loading,
  loadedModelName,
  onOpenModels,
}) => {
  const [ended, setEnded] = useState<{ ok: boolean; name: string } | null>(null);
  const lastName = useRef<string | null>(null);
  const loadingName = loading?.name ?? null;

  useEffect(() => {
    if (loadingName) {
      lastName.current = loadingName;
      setEnded(null);
      return;
    }
    if (!lastName.current) return;
    setEnded({ ok: !!loadedModelName, name: loadedModelName ?? lastName.current });
    lastName.current = null;
  }, [loadingName, loadedModelName]);

  useEffect(() => {
    if (!ended) return;
    const timer = setTimeout(() => setEnded(null), ended.ok ? READY_MS : FAILED_MS);
    return () => clearTimeout(timer);
  }, [ended]);

  if (!loading && !ended) return null;
  const pct = loading ? Math.min(99, Math.round(loading.progress * 100)) : 100;
  const failed = !loading && ended?.ok === false;
  const title = loading
    ? `Loading ${loading.name}`
    : failed
      ? `Couldn't load ${ended?.name}`
      : `${ended?.name} is ready`;
  const sub = loading
    ? 'You can type now. Dex answers when it’s ready.'
    : failed
      ? 'Tap to try again or pick another model'
      : null;

  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`${title}${loading && pct ? `, ${pct}%` : ''}. Open AI models`}
      accessibilityLiveRegion={loading ? 'none' : 'polite'}
      activeOpacity={0.85}
      style={styles.card}
      onPress={onOpenModels}>
      <View style={styles.row}>
        {loading ? (
          <ActivityIndicator size="small" color={colors.accentBright} />
        ) : failed ? (
          <TriangleAlert size={18} color={colors.statusWarn} />
        ) : (
          <Check size={18} color={colors.statusLive} strokeWidth={2.6} />
        )}
        <View style={styles.body}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          {sub ? (
            <Text style={styles.sub} numberOfLines={1}>
              {sub}
            </Text>
          ) : null}
        </View>
        {loading && pct > 0 ? <Text style={styles.pct}>{pct}%</Text> : null}
      </View>
      {loading ? (
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${pct}%` }]} />
        </View>
      ) : null}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceRaised,
    ...shadows.float,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  body: { flex: 1, minWidth: 0 },
  title: { fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  sub: { marginTop: 2, fontSize: 12, color: colors.textMuted },
  pct: { fontSize: 13, fontWeight: '700', color: colors.accentBright },
  track: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: colors.accentSoft,
  },
  fill: { height: 4, borderRadius: 2, backgroundColor: colors.accentBright },
});
