import React, { useState } from 'react';
import { Linking, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Check, Globe, KeyRound, ShieldCheck } from 'lucide-react-native';
import type { WebSearchProvider, WebSearchSettings as Settings } from '../../types/ui';
import { colors, tints } from '../theme';
import { SegmentedControl } from './Sheet';
import { ToggleSwitch } from './ToggleSwitch';
import { Text, TextInput } from '../Text';

interface Props {
  settings: Settings;
  onChange: (next: Partial<Settings>) => void;
  /** Stores the key in the Android Keystore; '' removes it. */
  onSaveBraveKey: (key: string) => Promise<void>;
}

const ABOUT: Record<WebSearchProvider, string> = {
  basic:
    'News and prices from Google News headlines, weather from Open-Meteo, facts from Wikipedia and DuckDuckGo. Free, no key, no account.',
  brave:
    'Brave Search with your own free key. Brave doesn’t track or profile searches. Covers news, prices and scores.',
  searxng: 'Your own SearXNG server. No account anywhere; results come from the engines it uses.',
};

/** Web search on/off, which service to use, and its key or address. */
export const WebSearchSettings: React.FC<Props> = ({ settings, onChange, onSaveBraveKey }) => {
  const [keyDraft, setKeyDraft] = useState('');
  const [urlDraft, setUrlDraft] = useState(settings.searxngUrl ?? '');
  const [busy, setBusy] = useState(false);

  return (
    <View style={styles.group}>
      <View style={styles.row}>
        <View style={[styles.icon, { backgroundColor: tints.blue.bg }]}>
          <Globe size={19} color={tints.blue.fg} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.title}>Search the web when needed</Text>
          <Text style={styles.sub}>
            Facts are looked up first, so the answer isn’t a guess. Also news, prices and scores, or when you tap 🌐 in the + menu. Your messages, files, money and contacts are never sent.
          </Text>
        </View>
        <ToggleSwitch
          value={settings.enabled}
          accessibilityLabel="Search the web when needed"
          onValueChange={enabled => onChange({ enabled })}
        />
      </View>

      {settings.enabled ? (
        <View style={styles.body}>
          <SegmentedControl
            height={38}
            options={[
              { id: 'basic', label: 'Built-in' },
              { id: 'brave', label: 'Brave' },
              { id: 'searxng', label: 'SearXNG' },
            ]}
            value={settings.provider}
            onChange={provider => onChange({ provider })}
          />
          <Text style={styles.about}>{ABOUT[settings.provider]}</Text>

          {settings.provider === 'brave' ? (
            settings.braveKeySaved ? (
              <View style={styles.savedRow}>
                <KeyRound size={15} color={tints.green.fg} />
                <Text style={styles.savedText}>Key saved in the phone’s keystore</Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={async () => {
                    await onSaveBraveKey('');
                    onChange({ braveKeySaved: false });
                  }}>
                  <Text style={styles.link}>Remove</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.keyBlock}>
                <View style={styles.inputRow}>
                  <TextInput
                    style={styles.input}
                    value={keyDraft}
                    onChangeText={setKeyDraft}
                    placeholder="Paste your Brave Search API key"
                    placeholderTextColor={colors.textDim}
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                    selectionColor={colors.accentBright}
                    accessibilityLabel="Brave Search API key"
                  />
                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={!keyDraft.trim() || busy}
                    style={[styles.saveBtn, (!keyDraft.trim() || busy) && styles.dim]}
                    onPress={async () => {
                      setBusy(true);
                      try {
                        await onSaveBraveKey(keyDraft.trim());
                        onChange({ braveKeySaved: true });
                        setKeyDraft('');
                      } finally {
                        setBusy(false);
                      }
                    }}>
                    <Text style={styles.saveText}>Save</Text>
                  </TouchableOpacity>
                </View>
                <TouchableOpacity
                  accessibilityRole="link"
                  onPress={() => Linking.openURL('https://brave.com/search/api/').catch(() => {})}>
                  <Text style={styles.link}>Get a free key at brave.com/search/api</Text>
                </TouchableOpacity>
              </View>
            )
          ) : null}

          {settings.provider === 'searxng' ? (
            <View style={styles.inputRow}>
              <TextInput
                style={styles.input}
                value={urlDraft}
                onChangeText={setUrlDraft}
                placeholder="https://search.example.com"
                placeholderTextColor={colors.textDim}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                selectionColor={colors.accentBright}
                accessibilityLabel="SearXNG address"
              />
              <TouchableOpacity
                accessibilityRole="button"
                disabled={!/^https?:\/\/\S+$/i.test(urlDraft.trim())}
                style={[styles.saveBtn, !/^https?:\/\/\S+$/i.test(urlDraft.trim()) && styles.dim]}
                onPress={() => onChange({ searxngUrl: urlDraft.trim() })}>
                {settings.searxngUrl === urlDraft.trim() && urlDraft.trim() ? (
                  <Check size={16} color={colors.onAccent} />
                ) : (
                  <Text style={styles.saveText}>Save</Text>
                )}
              </TouchableOpacity>
            </View>
          ) : null}

          <View style={styles.privacy}>
            <ShieldCheck size={15} color={colors.accentBright} />
            <Text style={styles.privacyText}>
              Only the search words leave your phone. Phone numbers, emails and names from your
              contacts and memories are taken out first, there are no cookies or account, and
              every search shows the exact words sent.
            </Text>
          </View>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  group: {
    paddingVertical: 4,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  sub: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.textMuted,
  },
  body: {
    gap: 12,
    paddingHorizontal: 14,
    paddingBottom: 14,
  },
  about: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  keyBlock: {
    gap: 8,
  },
  inputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  input: {
    flex: 1,
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRecessed,
    color: colors.textPrimary,
    fontSize: 14,
  },
  saveBtn: {
    height: 44,
    minWidth: 68,
    paddingHorizontal: 14,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  saveText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.onAccent,
  },
  dim: {
    opacity: 0.45,
  },
  link: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.accentBright,
  },
  savedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  savedText: {
    flex: 1,
    fontSize: 13,
    color: colors.textSecondary,
  },
  privacy: {
    flexDirection: 'row',
    gap: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.accentSofter,
  },
  privacyText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: colors.textSecondary,
  },
});
