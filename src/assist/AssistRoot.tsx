/**
 * The compact panel shown over other apps: "hold home" / floating bubble
 * (assist mode) and the "Shared to Dex" sheet (share mode). Work
 * is handed to the full app so every conversation lands in chat history.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  ArrowUp,
  Bell,
  BookOpen,
  Eye,
  EyeOff,
  Languages,
  Link2,
  ListChecks,
  Lock,
  Maximize2,
  Mic,
  Send,
  Sparkles,
  Square,
  Star,
  FileText,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { DeviceAgent } from '../native/DeviceAgent';
import type { PickedFile } from '../native/Files';
import { AppLaunch } from '../native/NativeBridges';
import { PlansStore } from '../plans/PlansStore';
import { presetTime, whenLabel } from '../plans/timeParser';
import { loadPersistedState } from '../storage/localStore';
import type { VoiceSettings } from '../types/ui';
import {
  DEFAULT_VOICE_SETTINGS,
  startListening,
  type ListenSession,
} from '../voice/VoiceService';
import { BreathingMark } from '../ui/components/BreathingMark';
import { colors, tints, type TintName } from '../ui/theme';

interface AssistRootProps {
  mode?: 'assist' | 'share';
  sharedText?: string;
  sharedSubject?: string;
  sharedFile?: PickedFile;
}

function firstUrl(text: string): string | null {
  const m = text.match(/https?:\/\/[^\s<>"')]+/i);
  return m ? m[0] : null;
}

function domainOf(url: string): string {
  return url.replace(/^https?:\/\//i, '').split(/[/?#]/)[0].replace(/^www\./, '');
}

const AssistPanel: React.FC<AssistRootProps> = ({
  mode = 'assist',
  sharedText = '',
  sharedSubject = '',
  sharedFile,
}) => {
  const insets = useSafeAreaInsets();
  const [voice, setVoice] = useState<VoiceSettings>(DEFAULT_VOICE_SETTINGS);
  const [phase, setPhase] = useState<'idle' | 'starting' | 'listening' | 'transcribing'>('idle');
  const listening = phase === 'listening' || phase === 'starting';
  const [transcript, setTranscript] = useState('');
  const [typed, setTyped] = useState('');
  const [canSee, setCanSee] = useState(false);
  const [toast, setToast] = useState('');
  const [preview, setPreview] = useState<{ title: string; sub: string; isLink: boolean }>(() => {
    if (sharedFile?.path) {
      const kindWord = sharedFile.kind === 'image' ? 'photo' : sharedFile.kind === 'pdf' ? 'PDF' : 'document';
      return {
        title: sharedFile.name || `Shared ${kindWord}`,
        sub: `${kindWord} · shared to Dex`,
        isLink: false,
      };
    }
    const url = firstUrl(sharedText);
    return {
      title: sharedSubject || (url ? domainOf(url) : sharedText.slice(0, 90) || 'Shared text'),
      sub: url ? `${domainOf(url)} · link` : `${sharedText.length} characters · text`,
      isLink: !!url,
    };
  });
  const sessionRef = useRef<ListenSession | null>(null);
  const listenGenRef = useRef(0);
  const lift = useRef(new Animated.Value(40)).current;
  const fade = useRef(new Animated.Value(0)).current;
  const doneRef = useRef(false);
  const aliveRef = useRef(true);
  const finishAskedRef = useRef(false);

  const content = sharedText.trim();
  const url = firstUrl(content);

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: 180, useNativeDriver: true }),
      Animated.spring(lift, {
        toValue: 0,
        damping: 20,
        stiffness: 240,
        useNativeDriver: true,
      }),
    ]).start();
  }, [fade, lift]);

  const close = useCallback(() => {
    listenGenRef.current += 1;
    sessionRef.current?.cancel();
    sessionRef.current = null;
    AppLaunch.closeAssist().catch(() => {});
  }, []);

  const handOff = useCallback(
    (prompt: string, openSheet?: string) => {
      if (doneRef.current) return;
      doneRef.current = true;
      listenGenRef.current += 1;
      sessionRef.current?.cancel();
      sessionRef.current = null;
      if (sharedFile?.path && !openSheet) {
        AppLaunch.openMainAppWithFile(prompt, sharedFile).catch(() => {});
      } else {
        AppLaunch.openMainApp(prompt, openSheet).catch(() => {});
      }
    },
    [sharedFile],
  );

  const listen = useCallback(
    async (settings: VoiceSettings) => {
      listenGenRef.current += 1;
      const gen = listenGenRef.current;
      sessionRef.current?.cancel();
      sessionRef.current = null;
      finishAskedRef.current = false;
      setTranscript('');
      setPhase('starting');
      const live = () => aliveRef.current && !doneRef.current && gen === listenGenRef.current;
      const s = await startListening(settings, {
        onState: st => {
          if (!live()) return;
          setPhase(
            st === 'transcribing'
              ? 'transcribing'
              : st === 'starting'
                ? 'starting'
                : st === 'idle'
                  ? 'idle'
                  : 'listening',
          );
        },
        onPartial: t => {
          if (live()) setTranscript(t);
        },
        onFinal: t => {
          if (!live()) return;
          sessionRef.current = null;
          setPhase('idle');
          const text = t.trim();
          setTranscript(text);
          if (!text) {
            setToast('I didn’t catch that. Tap the mic to try again.');
            return;
          }
          if (settings.sendOnPause || finishAskedRef.current) {
            handOff(text);
          } else {
            setTyped(text);
          }
        },
        onError: msg => {
          if (!live()) return;
          sessionRef.current = null;
          setPhase('idle');
          setToast(msg);
        },
      });
      if (!live()) {
        s.cancel();
        return;
      }
      sessionRef.current = s;
    },
    [handOff],
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      const saved = await loadPersistedState().catch(() => null);
      const v = { ...DEFAULT_VOICE_SETTINGS, ...(saved?.voiceSettings ?? {}) };
      if (!alive) return;
      setVoice(v);
      const perms = await DeviceAgent.getPermissionStatus().catch(() => null);
      if (!alive) return;
      setCanSee(!!perms?.accessibility);
      if (mode === 'assist') listen(v);
    })();
    return () => {
      alive = false;
    };
  }, [listen, mode]);

  useEffect(
    () => () => {
      aliveRef.current = false;
      sessionRef.current?.cancel();
    },
    [],
  );

  // Fetch a nicer title for shared links.
  useEffect(() => {
    if (mode !== 'share' || !url || sharedSubject) return;
    DeviceAgent.fetchUrlText(url)
      .then(page => {
        if (page.title) {
          setPreview({ title: page.title, sub: `${domainOf(url)} · link`, isLink: true });
        }
      })
      .catch(() => {});
  }, [mode, sharedSubject, url]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 2800);
    return () => clearTimeout(t);
  }, [toast]);

  const remindLater = async (title: string) => {
    const due = presetTime('evening');
    await PlansStore.add({ title, dueAt: due, note: content.slice(0, 200) });
    setToast(`I’ll remind you ${whenLabel(due).replace(' · ', ' at ')}`);
    setTimeout(close, 1400);
  };

  const target = url ?? content;

  const assistChips: Array<{ label: string; icon: LucideIcon; tint: TintName; run: () => void }> = [
    {
      label: 'Key points',
      icon: Sparkles,
      tint: 'teal',
      run: () => handOff('Summarize what is on my screen as key points'),
    },
    {
      label: 'Explain simply',
      icon: BookOpen,
      tint: 'blue',
      run: () => handOff('Explain what is on my screen in simple words'),
    },
    {
      label: 'Remind me to read',
      icon: Bell,
      tint: 'amber',
      run: () => remindLater('Read what I was looking at'),
    },
    {
      label: 'Translate',
      icon: Languages,
      tint: 'violet',
      run: () => handOff('Translate what is on my screen into English'),
    },
  ];

  const shareActions: Array<{
    label: string;
    sub: string;
    icon: LucideIcon;
    tint: TintName;
    run: () => void;
    primary?: boolean;
  }> = [
    {
      label: 'Summarize',
      sub: 'The short version',
      icon: Sparkles,
      tint: 'teal',
      primary: true,
      run: () =>
        handOff(sharedFile?.path ? 'Summarize this clearly' : `Summarize this: ${target}`),
    },
    {
      label: 'Key points',
      sub: 'As a quick list',
      icon: ListChecks,
      tint: 'blue',
      run: () =>
        handOff(
          sharedFile?.path
            ? 'Extract the key points and important details'
            : `Give me the key points of this: ${target}`,
        ),
    },
    {
      label: 'Translate',
      sub: 'Into your language',
      icon: Languages,
      tint: 'violet',
      run: () =>
        handOff(
          sharedFile?.path
            ? 'Translate all text in this into English'
            : `Translate this into English: ${target}`,
        ),
    },
    {
      label: 'Send to someone',
      sub: 'With a short note',
      icon: Send,
      tint: 'green',
      run: () =>
        handOff(
          sharedFile?.path
            ? 'Read the text in this and draft a short message from it'
            : `Send a text saying ${target}`,
        ),
    },
    {
      label: 'Remind me later',
      sub: 'Read it tonight',
      icon: Bell,
      tint: 'amber',
      run: () => remindLater(`Read: ${preview.title}`.slice(0, 80)),
    },
    {
      label: 'Save to memory',
      sub: 'Find it again later',
      icon: Star,
      tint: 'pink',
      run: () =>
        handOff(
          `${sharedSubject ? `${sharedSubject} — ` : ''}${content || preview.title}`.slice(0, 400),
          'remember',
        ),
    },
  ];

  const submitTyped = () => {
    const q = typed.trim();
    if (!q) return;
    if (mode === 'share' && !sharedFile?.path) {
      handOff(`${q}\n\n${target}`);
    } else {
      handOff(q);
    }
  };

  const words = transcript.trim().split(/\s+/).filter(Boolean);
  const head = words.length > 1 ? words.slice(0, -1).join(' ') : words[0] ?? '';
  const tail = words.length > 1 ? words[words.length - 1] : '';

  return (
    <View style={styles.fill}>
      <StatusBar translucent backgroundColor="transparent" barStyle="light-content" />
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: mode === 'share' ? 'rgba(3, 6, 9, 0.72)' : 'rgba(3, 6, 9, 0.55)', opacity: fade },
        ]}>
        <Pressable accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={close} />
      </Animated.View>
      <KeyboardAvoidingView
        style={styles.kav}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        pointerEvents="box-none">
        <Animated.View
          style={[
            mode === 'share' ? styles.sheet : styles.panel,
            mode === 'share'
              ? { paddingBottom: Math.max(insets.bottom, 12) + 12 }
              : { marginBottom: Math.max(insets.bottom, 8) + 8 },
            { opacity: fade, transform: [{ translateY: lift }] },
          ]}>
          {mode === 'assist' ? (
            <>
              <View style={styles.headRow}>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={
                    phase === 'listening'
                      ? 'Finish listening'
                      : phase === 'idle'
                        ? 'Start listening'
                        : 'Listening status'
                  }
                  disabled={phase === 'transcribing' || phase === 'starting'}
                  style={styles.orbWrap}
                  onPress={() => {
                    if (phase === 'listening') {
                      finishAskedRef.current = true;
                      sessionRef.current?.finish();
                    } else if (phase === 'idle') {
                      listen(voice);
                    }
                  }}>
                  <BreathingMark
                    size={40}
                    state={listening ? 'listening' : phase === 'transcribing' ? 'thinking' : 'idle'}
                  />
                </TouchableOpacity>
                <View style={styles.headText}>
                  <Text style={styles.headTitle}>
                    {listening
                      ? 'Listening…'
                      : phase === 'transcribing'
                        ? 'Getting that down…'
                        : 'Ask Dex'}
                  </Text>
                  <View style={styles.seeRow}>
                    {canSee ? (
                      <Eye size={13} color={colors.textMuted} />
                    ) : (
                      <EyeOff size={13} color={colors.textMuted} />
                    )}
                    <Text style={styles.seeText}>
                      {canSee ? 'Can see this page' : 'Can’t see the screen yet'}
                    </Text>
                  </View>
                </View>
                <TouchableOpacity
                  accessibilityLabel="Open full app"
                  style={styles.roundBtn}
                  onPress={() => handOff('')}>
                  <Maximize2 size={17} color={colors.textPrimary} />
                </TouchableOpacity>
                <TouchableOpacity accessibilityLabel="Close" style={styles.roundBtn} onPress={close}>
                  <X size={18} color={colors.textPrimary} />
                </TouchableOpacity>
              </View>

              {words.length > 0 ? (
                <Text style={styles.transcript} numberOfLines={3}>
                  “{head}
                  {tail ? <Text style={styles.muted}> {tail}</Text> : null}”
                </Text>
              ) : (
                <Text style={styles.prompt}>
                  {toast || (listening ? 'Say something like “Summarize this page”' : 'Tap the mic or pick one:')}
                </Text>
              )}

              <View style={styles.chips}>
                {assistChips.map(c => {
                  const Icon = c.icon;
                  return (
                    <TouchableOpacity key={c.label} style={styles.chip} onPress={c.run}>
                      <Icon size={15} color={tints[c.tint].fg} />
                      <Text style={styles.chipText}>{c.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={styles.composer}>
                <TextInput
                  style={styles.input}
                  value={typed}
                  onChangeText={setTyped}
                  onFocus={() => {
                    listenGenRef.current += 1;
                    sessionRef.current?.cancel();
                    sessionRef.current = null;
                    setPhase('idle');
                  }}
                  placeholder="Or type a question…"
                  placeholderTextColor={colors.textMuted}
                  selectionColor={colors.accentBright}
                  cursorColor={colors.accentBright}
                  returnKeyType="send"
                  onSubmitEditing={submitTyped}
                />
                {typed.trim() ? (
                  <TouchableOpacity accessibilityLabel="Send" style={styles.sendBtn} onPress={submitTyped}>
                    <ArrowUp size={19} color={colors.onAccent} strokeWidth={2.5} />
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    accessibilityLabel={listening ? 'Stop listening' : 'Talk'}
                    disabled={phase === 'transcribing' || phase === 'starting'}
                    style={[
                      styles.sendBtn,
                      (phase === 'transcribing' || phase === 'starting') && styles.sendOff,
                    ]}
                    onPress={() => {
                      if (phase === 'listening') {
                        finishAskedRef.current = true;
                        sessionRef.current?.finish();
                      } else if (phase === 'idle') {
                        listen(voice);
                      }
                    }}>
                    {listening ? (
                      <Square size={14} color={colors.onAccent} fill={colors.onAccent} />
                    ) : (
                      <Mic size={19} color={colors.onAccent} strokeWidth={2.3} />
                    )}
                  </TouchableOpacity>
                )}
              </View>
            </>
          ) : (
            <>
              <View style={styles.handleRow}>
                <View style={styles.handle} />
              </View>
              <View style={styles.sheetHead}>
                <View style={styles.headText}>
                  <Text style={styles.sheetTitle}>Shared to Dex</Text>
                  <Text style={styles.sheetSub}>{toast || 'What should I do with it?'}</Text>
                </View>
                <TouchableOpacity accessibilityLabel="Close" style={styles.roundBtn} onPress={close}>
                  <X size={18} color={colors.textPrimary} />
                </TouchableOpacity>
              </View>
              <View style={styles.previewCard}>
                <View style={styles.previewIcon}>
                  {preview.isLink ? (
                    <Link2 size={22} color={colors.accentBright} />
                  ) : (
                    <FileText size={22} color={colors.accentBright} />
                  )}
                </View>
                <View style={styles.headText}>
                  <Text style={styles.previewTitle} numberOfLines={2}>
                    {preview.title}
                  </Text>
                  <Text style={styles.previewSub} numberOfLines={1}>
                    {preview.sub}
                  </Text>
                </View>
              </View>
              <View style={styles.grid}>
                {shareActions.map(a => {
                  const Icon = a.icon;
                  return (
                    <TouchableOpacity
                      key={a.label}
                      accessibilityRole="button"
                      style={[styles.tile, a.primary && styles.tilePrimary]}
                      onPress={a.run}>
                      <View style={[styles.tileIcon, { backgroundColor: tints[a.tint].bg }]}>
                        <Icon size={18} color={tints[a.tint].fg} />
                      </View>
                      <View>
                        <Text style={styles.tileTitle}>{a.label}</Text>
                        <Text style={styles.tileSub}>{a.sub}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <View style={styles.composer}>
                <TextInput
                  style={styles.input}
                  value={typed}
                  onChangeText={setTyped}
                  placeholder="Or ask anything about it…"
                  placeholderTextColor={colors.textMuted}
                  selectionColor={colors.accentBright}
                  cursorColor={colors.accentBright}
                  returnKeyType="send"
                  onSubmitEditing={submitTyped}
                />
                <TouchableOpacity
                  accessibilityLabel="Send"
                  style={[styles.sendBtn, !typed.trim() && styles.sendOff]}
                  disabled={!typed.trim()}
                  onPress={submitTyped}>
                  <ArrowUp size={19} color={colors.onAccent} strokeWidth={2.5} />
                </TouchableOpacity>
              </View>
              <View style={styles.privacy}>
                <Lock size={12} color={colors.textMuted} />
                <Text style={styles.privacyText}>The AI reads it right here on your phone</Text>
              </View>
            </>
          )}
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  );
};

export const AssistRoot: React.FC<AssistRootProps> = props => (
  <SafeAreaProvider>
    <AssistPanel {...props} />
  </SafeAreaProvider>
);

const styles = StyleSheet.create({
  fill: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  kav: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  panel: {
    marginHorizontal: 8,
    gap: 14,
    padding: 14,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.18)',
    backgroundColor: colors.bgElevated,
    boxShadow: '0px -10px 40px rgba(0, 0, 0, 0.5)',
  },
  sheet: {
    gap: 16,
    paddingTop: 8,
    paddingHorizontal: 16,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgElevated,
    boxShadow: '0px -16px 40px rgba(0, 0, 0, 0.45)',
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  orbWrap: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  headTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.accentBright,
  },
  seeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  seeText: {
    fontSize: 12,
    color: colors.textMuted,
  },
  roundBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  transcript: {
    paddingHorizontal: 2,
    fontSize: 21,
    lineHeight: 28,
    fontWeight: '600',
    letterSpacing: -0.3,
    color: colors.textPrimary,
  },
  prompt: {
    paddingHorizontal: 2,
    fontSize: 15,
    lineHeight: 21,
    color: colors.textSecondary,
  },
  muted: {
    color: colors.textMuted,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipText: {
    fontSize: 13,
    color: colors.textPrimary,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 6,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  input: {
    flex: 1,
    minHeight: 40,
    paddingHorizontal: 10,
    fontSize: 15,
    color: colors.textPrimary,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  sendOff: {
    opacity: 0.45,
  },
  handleRow: {
    height: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.handle,
  },
  sheetHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 44,
  },
  sheetTitle: {
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: colors.textPrimary,
  },
  sheetSub: {
    fontSize: 13,
    color: colors.textMuted,
  },
  previewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  previewIcon: {
    width: 56,
    height: 56,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accentSoft,
  },
  previewTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  previewSub: {
    fontSize: 12,
    color: colors.textMuted,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  tile: {
    width: '48.6%',
    flexGrow: 1,
    gap: 10,
    padding: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  tilePrimary: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentSofter,
  },
  tileIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  tileSub: {
    fontSize: 12,
    color: colors.textMuted,
  },
  privacy: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  privacyText: {
    fontSize: 12,
    color: colors.textMuted,
  },
});
