/** Under a message in Telugu, say, when Telugu isn't on the phone yet: one tap gets it. */
import React from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import { langOf } from '../../language/script';
import { DOWNLOAD_MB, Languages, useLanguages } from '../../language/translate';
import { Text } from '../Text';
import { colors } from '../theme';

interface Props {
  lang: string;
  /** Nothing was understood without it, so the message is asked again afterwards. */
  again: boolean;
  onReady: () => void;
}

export const LanguageCard: React.FC<Props> = ({ lang, again, onReady }) => {
  const { ready, busy, error } = useLanguages();
  const l = langOf(lang);
  if (!l || (ready.includes(l.id) && !again)) return null;
  const has = ready.includes(l.id);
  return (
    <View style={styles.card}>
      <Text style={styles.text}>
        {has
          ? `${l.name} is ready.`
          : again
            ? `To understand this, Dex needs ${l.name} (${l.own}). It is one download of about ${DOWNLOAD_MB} MB, and then works on this phone without internet.`
            : `To answer everything in ${l.name} (${l.own}), Dex needs one download of about ${DOWNLOAD_MB} MB.`}
      </Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <TouchableOpacity
        accessibilityRole="button"
        activeOpacity={0.8}
        disabled={!!busy}
        style={[styles.btn, !!busy && styles.dim]}
        onPress={async () => {
          if ((has || (await Languages.download(l.id))) && again) onReady();
        }}>
        {busy === l.id ? <ActivityIndicator size="small" color={colors.onAccent} /> : null}
        <Text style={styles.btnText}>{busy === l.id ? `Downloading ${l.name}` : has ? 'Ask again' : `Download ${l.name}`}</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  card: { gap: 12, padding: 16, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  text: { fontSize: 16, lineHeight: 23, color: colors.textPrimary },
  error: { fontSize: 15, lineHeight: 21, color: colors.textMuted },
  btn: { alignSelf: 'flex-start', minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, borderRadius: 23, backgroundColor: colors.accent },
  dim: { opacity: 0.75 },
  btnText: { fontSize: 16, fontWeight: '600', color: colors.onAccent },
});
