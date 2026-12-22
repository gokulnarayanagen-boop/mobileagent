import React, { useState } from 'react';
import { Linking, StyleSheet, TouchableOpacity, View } from 'react-native';
import { KeyRound, ShieldCheck, Sparkles } from 'lucide-react-native';
import { CLOUD_KEY_URL, CLOUD_MODELS } from '../../cloud/CloudEngine';
import type { CloudSettings } from '../../types/ui';
import { colors, tints } from '../theme';
import { SegmentedControl } from './Sheet';
import { ToggleSwitch } from './ToggleSwitch';
import { Text, TextInput } from '../Text';

interface Props {
  settings: CloudSettings;
  onChange: (next: Partial<CloudSettings>) => void;
  /** Stores the key in the Android keystore; '' removes it. */
  onSaveKey: (key: string) => Promise<void>;
}

const MODE_ABOUT: Record<CloudSettings['mode'], string> = {
  off: 'Everything is answered on your phone.',
  ask: 'Only when you turn on ✦ Smart answer in the + menu for a message.',
  auto: 'When you turn on ✦, and also for questions that look hard (explain, write, plan, compare…). Phone tasks always stay on the phone.',
};

/** Smart mode: when to ask Claude in the cloud, which model, and the key. */
export const CloudSettingsCard: React.FC<Props> = ({ settings, onChange, onSaveKey }) => {
  const [keyDraft, setKeyDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const keyOk = /^sk-ant-\S{10,}$/.test(keyDraft.trim());

  return (
    <View style={styles.group}>
      <View style={styles.row}>
        <View style={[styles.icon, { backgroundColor: tints.violet.bg }]}>
          <Sparkles size={19} color={tints.violet.fg} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.title}>Smart answers from Claude</Text>
          <Text style={styles.sub}>For hard questions, with your own Anthropic API key</Text>
        </View>
      </View>

      <View style={styles.body}>
        <SegmentedControl
          height={38}
          options={[
            { id: 'off', label: 'Off' },
            { id: 'ask', label: 'When I ask' },
            { id: 'auto', label: 'Also hard ones' },
          ]}
          value={settings.mode}
          onChange={mode => onChange({ mode })}
        />
        <Text style={styles.about}>{MODE_ABOUT[settings.mode]}</Text>

        {settings.mode !== 'off' ? (
          <>
            <View style={styles.models}>
              {CLOUD_MODELS.map(m => {
                const selected = settings.model === m.id;
                return (
                  <TouchableOpacity
                    key={m.id}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    activeOpacity={0.8}
                    style={[styles.option, selected && styles.optionOn]}
                    onPress={() => onChange({ model: m.id })}>
                    <View style={styles.flex}>
                      <Text style={styles.optTitle}>{m.label}</Text>
                      <Text style={styles.optDesc}>{m.note}</Text>
                    </View>
                    <View style={[styles.radio, selected && styles.radioOn]}>
                      {selected ? <View style={styles.radioDot} /> : null}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>

            {settings.keyHint ? (
              <View style={styles.savedRow}>
                <KeyRound size={15} color={tints.green.fg} />
                <Text style={styles.savedText}>
                  Key ending {settings.keyHint} saved in the phone’s keystore
                </Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Remove the API key"
                  onPress={async () => {
                    await onSaveKey('');
                    onChange({ keyHint: undefined });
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
                    placeholder="Paste your key (sk-ant-…)"
                    placeholderTextColor={colors.textDim}
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                    selectionColor={colors.accentBright}
                    accessibilityLabel="Anthropic API key"
                  />
                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={!keyOk || busy}
                    style={[styles.saveBtn, (!keyOk || busy) && styles.dim]}
                    onPress={async () => {
                      const key = keyDraft.trim();
                      setBusy(true);
                      try {
                        await onSaveKey(key);
                        onChange({ keyHint: key.slice(-4) });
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
                  onPress={() => Linking.openURL(CLOUD_KEY_URL).catch(() => {})}>
                  <Text style={styles.link}>Get a key at console.anthropic.com</Text>
                </TouchableOpacity>
              </View>
            )}

            <View style={styles.shareRow}>
              <View style={styles.flex}>
                <Text style={styles.optTitle}>Share my name, instructions and memories</Text>
                <Text style={styles.optDesc}>
                  Lets Claude answer more personally. Off: it only sees the question.
                </Text>
              </View>
              <ToggleSwitch
                value={settings.shareMemories}
                accessibilityLabel="Share my name, instructions and memories with Claude"
                onValueChange={shareMemories => onChange({ shareMemories })}
              />
            </View>

            <View style={styles.privacy}>
              <ShieldCheck size={15} color={colors.accentBright} />
              <Text style={styles.privacyText}>
                A smart answer sends your question, the last few messages of that chat and the
                words found in anything you attached to Anthropic. Nothing else from your phone is
                sent, Claude can’t use your phone, and usage is billed to your key. Replies arrive
                all at once rather than word by word.
              </Text>
            </View>
          </>
        ) : null}
      </View>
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
  models: {
    gap: 8,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRecessed,
  },
  optionOn: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentSofter,
  },
  optTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  optDesc: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.textMuted,
  },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: {
    borderColor: colors.accentBright,
  },
  radioDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: colors.accentBright,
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
  shareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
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
