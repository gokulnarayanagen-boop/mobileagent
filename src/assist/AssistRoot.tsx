/**
 * The compact panel shown over other apps: "hold home" / floating bubble
 * (assist mode) and the "Shared to Dex" sheet (share mode). Work
 * is handed to the full app so every conversation lands in chat history.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Keyboard,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { langOf } from '../language/script';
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
import {
  runAgentTurn,
  type AgentCancelToken,
  type AgentContext,
} from '../agent/AgentOrchestrator';
import { readAttachment } from '../attachments/Attachments';
import { aboutText, keepsIt, remindsOfIt, sendsIt, listsIt, withText } from '../attachments/Given';
import { DeviceAgent } from '../native/DeviceAgent';
import { Files, type PickedFile, type SharedAudio } from '../native/Files';
import { AppLaunch, type ScreenSnapshot } from '../native/NativeBridges';
import { PlansStore } from '../plans/PlansStore';
import { DEFAULT_AGENT_CTX } from '../plans/scheduledTaskEntry';
import { parseWhen, presetTime, whenLabel } from '../plans/timeParser';
import { loadPersistedState } from '../storage/localStore';
import type { Attachment, ChatMessage, VoiceSettings } from '../types/ui';
import {
  DEFAULT_VOICE_SETTINGS,
  startListening,
  type ListenSession,
} from '../voice/VoiceService';
import { BreathingMark } from '../ui/components/BreathingMark';
import { KeyboardPad, useKeyboardUp } from '../ui/components/KeyboardPad';
import { MarkdownText } from '../ui/components/MarkdownText';
import { colors, tints, type TintName } from '../ui/theme';
import { buildScreenPrompt } from './screenPrompt';
import { SharedVoiceNote } from './SharedVoiceNote';
import { Text, TextInput } from '../ui/Text';

interface AssistRootProps {
  mode?: 'assist' | 'share';
  sharedText?: string;
  sharedSubject?: string;
  sharedFile?: PickedFile | SharedAudio;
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
  sharedFile: shared,
}) => {
  const sharedAudio = shared?.kind === 'audio' ? shared : undefined;
  const sharedFile = shared?.kind === 'audio' ? undefined : shared;
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const typing = useKeyboardUp();
  const [voice, setVoice] = useState<VoiceSettings>(DEFAULT_VOICE_SETTINGS);
  const [phase, setPhase] = useState<
    'idle' | 'starting' | 'listening' | 'transcribing' | 'thinking' | 'done'
  >('idle');
  const listening = phase === 'listening' || phase === 'starting';
  const [transcript, setTranscript] = useState('');
  const [typed, setTyped] = useState('');
  const [canSee, setCanSee] = useState(false);
  const [snap, setSnap] = useState<ScreenSnapshot | null>(null);
  const [activeQuestion, setActiveQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [followUps, setFollowUps] = useState<string[]>([]);
  const [hasCards, setHasCards] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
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
  const tokenRef = useRef<AgentCancelToken>({ cancelled: false });
  const historyRef = useRef<ChatMessage[]>([]);
  const pageGivenRef = useRef(false);
  const lastHandoffRef = useRef<{ prompt: string; file: PickedFile | null }>({
    prompt: '',
    file: null,
  });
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
    tokenRef.current.cancelled = true;
    AppLaunch.closeAssist().catch(() => {});
  }, []);

  const handOff = useCallback(
    (prompt: string, openSheet?: string, overrideFile?: PickedFile | null) => {
      if (doneRef.current) return;
      doneRef.current = true;
      // Otherwise it stays up over the chat.
      Keyboard.dismiss();
      listenGenRef.current += 1;
      sessionRef.current?.cancel();
      sessionRef.current = null;
      tokenRef.current.cancelled = true;
      const file = overrideFile !== undefined ? overrideFile : sharedFile;
      if (file?.path && !openSheet) {
        AppLaunch.openMainAppWithFile(prompt, file).catch(() => {});
      } else {
        AppLaunch.openMainApp(prompt, openSheet).catch(() => {});
      }
    },
    [sharedFile],
  );

  const openInChat = useCallback(() => {
    const { prompt, file } = lastHandoffRef.current;
    handOff(prompt, undefined, file);
  }, [handOff]);

  const askHere = useCallback(
    async (rawQuestion: string) => {
      const cleanQuestion = rawQuestion.trim();
      if (!cleanQuestion || doneRef.current || !aliveRef.current) return;

      listenGenRef.current += 1;
      sessionRef.current?.cancel();
      sessionRef.current = null;
      tokenRef.current.cancelled = true;
      const token: AgentCancelToken = { cancelled: false };
      tokenRef.current = token;

      setTyped('');
      setTranscript('');
      setActiveQuestion(cleanQuestion);
      setAnswer('');
      setFollowUps([]);
      setHasCards(false);
      setErrorMsg('');
      setPhase('thinking');

      const priorHistory = historyRef.current;
      const hasText = Boolean(snap?.text?.trim());
      // The page goes along once, with the first question about it. "Set a
      // timer for 5 minutes" is not about the page.
      const withPage = !pageGivenRef.current && aboutText(cleanQuestion, snap?.text ?? '');
      if (withPage) pageGivenRef.current = true;
      const prompt =
        withPage && hasText
          ? buildScreenPrompt(cleanQuestion, snap)
          : cleanQuestion;

      const screenshotFile: PickedFile | null =
        withPage && !hasText && snap?.screenshotPath
          ? {
              kind: 'image',
              path: snap.screenshotPath,
              name: snap.appName ? `${snap.appName} screenshot` : 'Screen snapshot',
              width: snap.screenshotWidth || undefined,
              height: snap.screenshotHeight || undefined,
            }
          : null;

      lastHandoffRef.current = {
        prompt,
        file: screenshotFile,
      };

      let attachments: Attachment[] | undefined;
      if (screenshotFile) {
        const att = await readAttachment(screenshotFile, Files);
        if (token.cancelled || !aliveRef.current) return;
        attachments = [att];
      }

      const saved = await loadPersistedState().catch(() => null);
      if (token.cancelled || !aliveRef.current) return;
      const ctx: AgentContext = {
        preferences: {
          ...DEFAULT_AGENT_CTX.preferences,
          ...(saved?.preferences ?? {}),
        },
        runtimeConfig: saved?.runtimeConfig ?? DEFAULT_AGENT_CTX.runtimeConfig,
        toolPolicies: saved?.toolPolicies ?? DEFAULT_AGENT_CTX.toolPolicies,
        ...(attachments ? { attachments } : {}),
      };

      let latestText = '';
      let english: { asked: string; reply: string } | null = null as { asked: string; reply: string } | null;
      try {
        await runAgentTurn(prompt, priorHistory, ctx, token, {
          onToolTraceUpsert: () => {},
          onTextDelta: fullText => {
            if (token.cancelled || !aliveRef.current) return;
            latestText = fullText;
            setAnswer(fullText);
          },
          onA2UIMessages: msgs => {
            if (token.cancelled || !aliveRef.current) return;
            if (msgs.length > 0) setHasCards(true);
          },
          onFollowUps: chips => {
            if (token.cancelled || !aliveRef.current) return;
            setFollowUps(chips.slice(0, 4));
          },
          onEnglish: (askedIn, replied) => {
            english = { asked: askedIn, reply: replied };
          },
          onNeedsLanguage: lang => {
            if (token.cancelled || !aliveRef.current || latestText) return;
            latestText = `Dex can answer in ${langOf(lang)?.name ?? 'your language'} after one download. Open Dex, then You › Language.`;
            setAnswer(latestText);
          },
          onComplete: () => {
            if (token.cancelled || !aliveRef.current) return;
            setPhase('done');
          },
        });
        if (token.cancelled || !aliveRef.current) return;
        setPhase('done');
        const now = Date.now();
        const userMsg: ChatMessage = {
          id: `assist_u_${now}`,
          role: 'user',
          text: prompt,
          timestamp: now,
          ...(english?.asked ? { english: english.asked } : {}),
          ...(attachments ? { attachments } : {}),
        };
        const assistantMsg: ChatMessage = {
          id: `assist_a_${now + 1}`,
          role: 'assistant',
          text: latestText,
          timestamp: now + 1,
          ...(english?.reply ? { english: english.reply } : {}),
        };
        historyRef.current = [...priorHistory, userMsg, assistantMsg];
      } catch (err) {
        if (token.cancelled || !aliveRef.current) return;
        setErrorMsg(err instanceof Error ? err.message : 'Something went wrong.');
        setPhase('done');
      }
    },
    [snap],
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
            askHereRef.current(text);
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
    [],
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      const saved = await loadPersistedState().catch(() => null);
      const v = { ...DEFAULT_VOICE_SETTINGS, ...(saved?.voiceSettings ?? {}) };
      if (!alive) return;
      setVoice(v);
      const [perms, capturedSnap] = await Promise.all([
        DeviceAgent.getPermissionStatus().catch(() => null),
        mode === 'assist'
          ? AppLaunch.consumeScreenSnapshot().catch(() => null)
          : Promise.resolve(null),
      ]);
      if (!alive) return;
      setCanSee(!!perms?.accessibility);
      if (capturedSnap) setSnap(capturedSnap);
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
      tokenRef.current.cancelled = true;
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

  const answerAtOnce = (text: string) => {
    if (mode === 'share') return setToast(text);
    setErrorMsg('');
    setAnswer(text);
    setPhase('done');
  };
  const remindLater = async (title: string, due = presetTime('evening')) => {
    await PlansStore.add({ title: title.slice(0, 80), dueAt: due, note: content.slice(0, 200) });
    answerAtOnce(`I’ll remind you ${whenLabel(due).replace(' · ', ' at ').replace(/^Today|^Tomorrow/, w => w.toLowerCase())}`);
    setTimeout(close, 1400);
  };
  /** "Remind me to pay this on Friday": this evening when they gave no time. */
  const remindOfIt = (ask: string, what: string): boolean => {
    const lead = remindsOfIt(ask);
    if (lead === null) return false;
    const { dueAt, rest } = parseWhen(ask);
    const timed = rest.length < ask.replace(/\s+/g, ' ').trim().length;
    setActiveQuestion(ask);
    remindLater(lead ? `${lead}: ${what}` : what, timed ? dueAt : undefined);
    return true;
  };
  const keepIt = () => handOff(`${sharedSubject ? `${sharedSubject} — ` : ''}${content || preview.title}`.slice(0, 400), 'remember');

  /** What they said or typed over a page. */
  const askOfPage = (q: string) => {
    if (keepsIt(q)) {
      setActiveQuestion(q);
      answerAtOnce('I can’t keep a whole page. Tell me the part to remember, like “remember that the meeting is on Sunday”.');
    } else if (!remindOfIt(q, `What I was looking at${snap?.appName ? ` in ${snap.appName}` : ''}`)) askHere(q);
  };
  const askHereRef = useRef(askOfPage);
  askHereRef.current = askOfPage;

  const target = url ?? content;
  // A link is read by Dex first; a text goes along as it is, never as part of the request.
  const about = (ask: string) => (url ? `${ask}: ${url}` : withText(ask, content));

  const assistChips: Array<{ label: string; icon: LucideIcon; tint: TintName; run: () => void }> = [
    {
      label: 'Key points',
      icon: Sparkles,
      tint: 'teal',
      run: () => askHere('Summarize the key points'),
    },
    {
      label: 'Explain simply',
      icon: BookOpen,
      tint: 'blue',
      run: () => askHere('Explain this in simple words'),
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
      run: () => askHere('Translate this into English'),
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
        handOff(sharedFile?.path ? 'Summarize this clearly' : about('Summarize this')),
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
            : about('Give me the key points of this'),
        ),
    },
    {
      label: 'Translate',
      sub: 'Into English',
      icon: Languages,
      tint: 'violet',
      run: () =>
        handOff(
          sharedFile?.path
            ? 'Translate all text in this into English'
            : about('Translate this into English'),
        ),
    },
    {
      label: 'Send to someone',
      sub: 'As a message',
      icon: Send,
      tint: 'green',
      run: () =>
        handOff(
          sharedFile?.path
            ? 'Read the text in this and draft a short message from it'
            : withText('Send this', target),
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
      run: keepIt,
    },
  ];

  const submitTyped = () => {
    const q = typed.trim();
    if (!q) return;
    if (mode === 'share') {
      if (remindOfIt(q, preview.title)) return;
      if (sharedFile?.path) handOff(q);
      else if (keepsIt(q)) keepIt();
      else if (sendsIt(q) || listsIt(q)) handOff(withText(q, target));
      // "Set a timer for 5 minutes" is not about what was shared.
      else handOff(aboutText(q, content, true) ? about(q) : q);
      return;
    }
    setTyped('');
    askOfPage(q);
  };

  const hasAsked =
    phase === 'thinking' || phase === 'done' || Boolean(activeQuestion);
  const canSeePage = Boolean(snap?.text?.trim() || snap?.screenshotPath || canSee);
  const seeLabel = snap?.text?.trim()
    ? `Reading ${snap.appName || snap.packageName || 'this app'}`
    : snap?.screenshotPath
      ? 'Screenshot ready'
      : canSee
        ? 'Can see this page'
        : 'Can’t see the screen yet';
  const answerMaxHeight = Math.round(windowHeight * 0.55);

  const words = transcript.trim().split(/\s+/).filter(Boolean);
  const head = words.length > 1 ? words.slice(0, -1).join(' ') : words[0] ?? '';
  const tail = words.length > 1 ? words[words.length - 1] : '';

  return (
    <View style={styles.fill}>
      <StatusBar translucent backgroundColor="transparent" barStyle="light-content" />
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: mode === 'share' ? 'rgba(2, 20, 18, 0.72)' : 'rgba(2, 20, 18, 0.55)', opacity: fade },
        ]}>
        <Pressable accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={close} />
      </Animated.View>
      <KeyboardPad style={styles.kav} pointerEvents="box-none">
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
                      : phase === 'idle' || phase === 'done'
                        ? 'Start listening'
                        : 'Listening status'
                  }
                  disabled={
                    phase === 'transcribing' ||
                    phase === 'starting' ||
                    phase === 'thinking'
                  }
                  style={styles.orbWrap}
                  onPress={() => {
                    if (phase === 'listening') {
                      finishAskedRef.current = true;
                      sessionRef.current?.finish();
                    } else if (phase === 'idle' || phase === 'done') {
                      listen(voice);
                    }
                  }}>
                  <BreathingMark
                    size={40}
                    state={
                      listening
                        ? 'listening'
                        : phase === 'transcribing' || phase === 'thinking'
                          ? 'thinking'
                          : 'idle'
                    }
                  />
                </TouchableOpacity>
                <View style={styles.headText}>
                  <Text style={styles.headTitle}>
                    {listening
                      ? 'Listening…'
                      : phase === 'transcribing'
                        ? 'Getting that down…'
                        : phase === 'thinking'
                          ? 'Thinking…'
                          : hasAsked
                            ? 'Dex'
                            : 'Ask Dex'}
                  </Text>
                  <View style={styles.seeRow}>
                    {canSeePage ? (
                      <Eye size={13} color={colors.textMuted} />
                    ) : (
                      <EyeOff size={13} color={colors.textMuted} />
                    )}
                    <Text style={styles.seeText} numberOfLines={1}>
                      {seeLabel}
                    </Text>
                  </View>
                </View>
                <TouchableOpacity
                  accessibilityLabel="Open in chat"
                  style={styles.roundBtn}
                  onPress={openInChat}>
                  <Maximize2 size={17} color={colors.textPrimary} />
                </TouchableOpacity>
                <TouchableOpacity accessibilityLabel="Close" style={styles.roundBtn} onPress={close}>
                  <X size={18} color={colors.textPrimary} />
                </TouchableOpacity>
              </View>

              {hasAsked ? (
                <ScrollView
                  style={[styles.answerScroll, { maxHeight: answerMaxHeight }]}
                  contentContainerStyle={styles.answerBody}
                  showsVerticalScrollIndicator>
                  {activeQuestion ? (
                    <Text style={styles.questionLine} numberOfLines={2}>
                      {activeQuestion}
                    </Text>
                  ) : null}
                  {phase === 'thinking' && !answer ? (
                    <View style={styles.thinkingRow}>
                      <BreathingMark size={24} state="thinking" />
                      <Text style={styles.prompt}>Thinking…</Text>
                    </View>
                  ) : null}
                  {answer ? (
                    <MarkdownText text={answer} streaming={phase === 'thinking'} />
                  ) : null}
                  {errorMsg ? (
                    <View style={styles.errorBox}>
                      <Text style={styles.errorText}>{errorMsg}</Text>
                      <TouchableOpacity style={styles.inlineBtn} onPress={openInChat}>
                        <Text style={styles.inlineBtnText}>Open in chat</Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}
                  {hasCards ? (
                    <TouchableOpacity style={styles.cardsHint} onPress={openInChat}>
                      <Text style={styles.cardsHintText}>Open in chat to see cards</Text>
                    </TouchableOpacity>
                  ) : null}
                  {phase === 'done' && followUps.length > 0 ? (
                    <View style={styles.chips}>
                      {followUps.map(chip => (
                        <TouchableOpacity
                          key={chip}
                          style={styles.chip}
                          onPress={() => askHere(chip)}>
                          <Text style={styles.chipText}>{chip}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  ) : null}
                </ScrollView>
              ) : (
                <>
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
                </>
              )}

              <View style={styles.composer}>
                <TextInput
                  style={styles.input}
                  value={typed}
                  onChangeText={setTyped}
                  onFocus={() => {
                    listenGenRef.current += 1;
                    sessionRef.current?.cancel();
                    sessionRef.current = null;
                    setPhase(prev => (prev === 'thinking' || prev === 'done' ? prev : 'idle'));
                  }}
                  placeholder={hasAsked ? 'Ask a follow-up…' : 'Or type a question…'}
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
                    disabled={
                      phase === 'transcribing' ||
                      phase === 'starting' ||
                      phase === 'thinking'
                    }
                    style={[
                      styles.sendBtn,
                      (phase === 'transcribing' ||
                        phase === 'starting' ||
                        phase === 'thinking') &&
                        styles.sendOff,
                    ]}
                    onPress={() => {
                      if (phase === 'listening') {
                        finishAskedRef.current = true;
                        sessionRef.current?.finish();
                      } else if (phase === 'idle' || phase === 'done') {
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
          ) : sharedAudio ? (
            <SharedVoiceNote path={sharedAudio.path} onClose={close} />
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
              {/* With the keyboard up there is room for the box alone. */}
              <View style={[styles.grid, typing && styles.none]}>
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
      </KeyboardPad>
    </View>
  );
};

export const AssistRoot: React.FC<AssistRootProps> = props => (
  <SafeAreaProvider>
    <AssistPanel {...props} />
  </SafeAreaProvider>
);

const styles = StyleSheet.create({
  none: { display: 'none' },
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
    borderColor: 'rgba(166, 217, 209, 0.18)',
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
  answerScroll: {
    flexGrow: 0,
  },
  answerBody: {
    gap: 12,
    paddingHorizontal: 2,
    paddingBottom: 4,
  },
  questionLine: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
  },
  thinkingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 4,
  },
  errorBox: {
    gap: 8,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  errorText: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  inlineBtn: {
    alignSelf: 'flex-start',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 16,
    backgroundColor: colors.accent,
  },
  inlineBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.onAccent,
  },
  cardsHint: {
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentSofter,
  },
  cardsHintText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.accentBright,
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
