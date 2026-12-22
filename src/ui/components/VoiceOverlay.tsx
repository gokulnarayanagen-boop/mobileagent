import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  Animated,
  AppState,
  Easing,
  Modal,
  PermissionsAndroid,
  ScrollView,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  ChevronDown,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  Pause,
  Settings2,
  X,
} from 'lucide-react-native';
import Svg, { Circle, Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { VoiceSettings } from '../../types/ui';
import {
  createStreamingSpeaker,
  speakableText,
  startListening,
  type ListenErrorKind,
  type ListenSession,
  type StreamingSpeaker,
} from '../../voice/VoiceService';
import { colors, palette } from '../theme';
import { DeviceAgent } from '../../native/DeviceAgent';
import { Text } from '../Text';

interface VoiceOverlayProps {
  visible: boolean;
  voiceSettings: VoiceSettings;
  onClose: () => void;
  onSubmitPrompt: (prompt: string) => boolean | void;
  onOpenVoiceSettings: () => void;
  onStopAgent?: () => void;
  lastReply: { id: string; text: string; done: boolean; hasCard: boolean } | null;
  agentBusy: boolean;
  /** "Qwen2.5-3B-Instruct", or null in Basic mode. */
  modelName?: string | null;
  /** What Dex is doing right now ("Got the live price"), while thinking. */
  activity?: string | null;
  /** The reply's card (price, weather…), shown under the captions. */
  card?: React.ReactNode;
}

type Phase =
  | 'starting'
  | 'listening'
  | 'transcribing'
  | 'review'
  | 'thinking'
  | 'speaking'
  | 'replied'
  | 'paused'
  | 'error';

const BARS = [0.35, 0.6, 0.9, 0.72, 1, 0.66, 0.84, 0.55, 0.32];

export const VoiceOverlay: React.FC<VoiceOverlayProps> = ({
  visible,
  voiceSettings,
  onClose,
  onSubmitPrompt,
  onOpenVoiceSettings,
  onStopAgent,
  lastReply,
  agentBusy,
  modelName,
  activity,
  card,
}) => {
  const insets = useSafeAreaInsets();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [phase, setPhase] = useState<Phase>('starting');
  const [transcript, setTranscript] = useState('');
  const [youSaid, setYouSaid] = useState('');
  const [errorText, setErrorText] = useState('');
  const [errorKind, setErrorKind] = useState<ListenErrorKind>('unknown');
  const [spoken, setSpoken] = useState('');
  const [spokenEnd, setSpokenEnd] = useState(0);
  const [muted, setMuted] = useState(false);
  const [volumeOff, setVolumeOff] = useState(false);
  const [showReplyCard, setShowReplyCard] = useState(false);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const captionRef = useRef<ScrollView | null>(null);
  const captionHeight = useRef(0);

  const sessionRef = useRef<ListenSession | null>(null);
  /** Set below: makes any running listen stale. */
  const listenGenBump = useRef<() => void>(() => {});
  const streamSpeakerRef = useRef<StreamingSpeaker | null>(null);
  const streamingTurnIdRef = useRef<string | null>(null);
  const streamPreviewRef = useRef('');
  const awaitingReplyRef = useRef<string | null>(null);
  const visibleRef = useRef(visible);
  const level = useRef(new Animated.Value(0)).current;
  const wave = useRef(new Animated.Value(0)).current;
  const settingsRef = useRef(voiceSettings);
  settingsRef.current = voiceSettings;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const agentBusyRef = useRef(agentBusy);
  agentBusyRef.current = agentBusy;

  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoListenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const thinkingWatchRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimers = useCallback(() => {
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (autoListenTimerRef.current) {
      clearTimeout(autoListenTimerRef.current);
      autoListenTimerRef.current = null;
    }
    if (thinkingWatchRef.current) {
      clearTimeout(thinkingWatchRef.current);
      thinkingWatchRef.current = null;
    }
  }, []);

  const stopAll = useCallback(() => {
    clearTimers();
    listenGenBump.current();
    sessionRef.current?.cancel();
    sessionRef.current = null;
    streamSpeakerRef.current?.stop();
    streamSpeakerRef.current = null;
    streamingTurnIdRef.current = null;
  }, [clearTimers]);

  // The chat screen passes a new function on every redraw; keep one stable
  // submit so listening isn't restarted while the model writes.
  const onSubmitRef = useRef(onSubmitPrompt);
  onSubmitRef.current = onSubmitPrompt;
  // The reply on screen when a question is asked is the OLD answer; for a
  // moment it still looks like the latest one, so never speak that one again.
  const lastReplyRef = useRef(lastReply);
  lastReplyRef.current = lastReply;
  const staleReplyIdRef = useRef<string | null>(null);

  const submit = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      stopAll();
      setShowReplyCard(false);
      setYouSaid(clean);
      setTranscript('');
      setSpoken('');
      setSpokenEnd(0);
      streamPreviewRef.current = '';
      staleReplyIdRef.current = lastReplyRef.current?.id ?? null;
      awaitingReplyRef.current = 'pending';
      setPhase('thinking');
      const accepted = onSubmitRef.current(clean);
      if (accepted === false) {
        awaitingReplyRef.current = null;
        setPhase('paused');
      }
    },
    [stopAll],
  );

  // Each listen gets a number; anything from an older one is ignored, so two
  // sessions can never run (or send) at the same time.
  const listenGen = useRef(0);
  // Android's offline recognizer stops if nobody speaks within ~5 s. In a
  // conversation people pause longer than that, so quietly start again,
  // for about 30 s, before pausing.
  const silentRestarts = useRef(0);
  const MAX_SILENT_RESTARTS = 6;
  listenGenBump.current = () => {
    listenGen.current += 1;
  };

  const listen = useCallback(
    async (byUser = false, keepCard = false) => {
      // While Dex is working on an answer the mic stays off, unless the user
      // taps the orb or mic themselves.
      if (!byUser && (awaitingReplyRef.current === 'pending' || agentBusyRef.current)) {
        return;
      }
      stopAll();
      if (!keepCard) {
        setShowReplyCard(false);
      }
      const gen = ++listenGen.current;
      const live = () => visibleRef.current && gen === listenGen.current;
      setErrorText('');
      setErrorKind('unknown');
      setTranscript('');
      setSpoken('');
      setSpokenEnd(0);
      setPhase('starting');
      const session = await startListening(settingsRef.current, {
        onState: s => {
          if (!live()) return;
          if (s === 'listening') setPhase('listening');
          else if (s === 'transcribing') setPhase('transcribing');
        },
        onLevel: lv => {
          if (!live()) return;
          Animated.timing(level, {
            toValue: lv,
            duration: 90,
            useNativeDriver: true,
          }).start();
        },
        onPartial: t => {
          if (!live()) return;
          silentRestarts.current = 0;
          setTranscript(t);
        },
        onFinal: t => {
          if (!live()) return;
          silentRestarts.current = 0;
          setTranscript(t);
          if (settingsRef.current.sendOnPause) {
            submit(t);
          } else {
            setPhase('review');
          }
        },
        onError: (msg, kind = 'unknown') => {
          if (!live()) return;
          if (kind === 'no_speech') {
            if (silentRestarts.current < MAX_SILENT_RESTARTS) {
              silentRestarts.current += 1;
              restartTimerRef.current = setTimeout(() => {
                restartTimerRef.current = null;
                if (live() && AppState.currentState === 'active') {
                  listenRef.current(false, keepCard);
                }
              }, 250);
            } else {
              silentRestarts.current = 0;
              setPhase('paused');
            }
            return;
          }
          silentRestarts.current = 0;
          setErrorKind(kind);
          setErrorText(msg);
          setPhase('error');
        },
      });
      if (!live()) {
        session.cancel();
        return;
      }
      sessionRef.current = session;
    },
    [level, stopAll, submit],
  );

  // Open / close: only when visibility changes, never on a redraw.
  const listenRef = useRef(listen);
  listenRef.current = listen;
  useEffect(() => {
    visibleRef.current = visible;
    if (visible) {
      setYouSaid('');
      setMuted(false);
      setShowReplyCard(false);
      silentRestarts.current = 0;
      staleReplyIdRef.current = lastReplyRef.current?.id ?? null;
      awaitingReplyRef.current = null;
      listenRef.current(false, false);
      // Dex speaks at media volume: say so if it's at zero.
      DeviceAgent.getDeviceStatus()
        .then(st => setVolumeOff(typeof st.mediaVolumePct === 'number' && st.mediaVolumePct === 0))
        .catch(() => setVolumeOff(false));
    } else {
      stopAll();
      awaitingReplyRef.current = null;
      setShowReplyCard(false);
    }
  }, [stopAll, visible]);

  useEffect(() => () => stopAll(), [stopAll]);

  // Android's own question about the microphone also takes the app away for a
  // moment. Once it is answered, listen at once instead of waiting on "Paused".
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const askedAt = useRef(0);
  const afterQuestion = useCallback(async () => {
    const allowed = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO).catch(() => false);
    if (!visibleRef.current) return;
    if (allowed) {
      listenRef.current(true, false);
      return;
    }
    setErrorKind('permission');
    setErrorText('Allow the microphone to talk to Dex.');
    setPhase('error');
  }, []);

  // Pause mic/TTS if the user leaves the app (e.g. a voice command opened Phone/Maps/Settings).
  useEffect(() => {
    if (!visible) return;
    setAppActive(AppState.currentState === 'active');
    const sub = AppState.addEventListener('change', nextState => {
      setAppActive(nextState === 'active');
      if (nextState === 'active') {
        if (Date.now() - askedAt.current < 60000) afterQuestion();
        askedAt.current = 0;
      } else {
        if (phaseRef.current === 'starting') askedAt.current = Date.now();
        stopAll();
        setPhase(p => {
          if (p === 'listening' || p === 'starting' || p === 'transcribing') return 'paused';
          if (p === 'speaking') return 'replied';
          return p;
        });
      }
    });
    return () => sub.remove();
  }, [afterQuestion, stopAll, visible]);

  // Keep VoiceOverlay synced when a card tap or external trigger starts an agent turn.
  useEffect(() => {
    if (!visible || !agentBusy) return;
    if (awaitingReplyRef.current !== 'pending') {
      staleReplyIdRef.current = awaitingReplyRef.current ?? lastReplyRef.current?.id ?? null;
      awaitingReplyRef.current = 'pending';
      stopAll();
      setShowReplyCard(false);
      setPhase('thinking');
    }
  }, [agentBusy, stopAll, visible]);

  // Recover gracefully if 'thinking' finishes without producing a new reply (e.g. local action).
  useEffect(() => {
    if (!visible || phase !== 'thinking' || agentBusy || awaitingReplyRef.current !== 'pending') {
      if (thinkingWatchRef.current) {
        clearTimeout(thinkingWatchRef.current);
        thinkingWatchRef.current = null;
      }
      return;
    }
    thinkingWatchRef.current = setTimeout(() => {
      thinkingWatchRef.current = null;
      if (visibleRef.current && awaitingReplyRef.current === 'pending' && !agentBusyRef.current) {
        awaitingReplyRef.current = null;
        setPhase('paused');
      }
    }, 1500);
    return () => {
      if (thinkingWatchRef.current) {
        clearTimeout(thinkingWatchRef.current);
        thinkingWatchRef.current = null;
      }
    };
  }, [agentBusy, lastReply, phase, visible]);

  // Stream captions live and speak sentence-by-sentence as the reply arrives.
  useEffect(() => {
    if (!visible || !awaitingReplyRef.current || !lastReply) return;
    if (awaitingReplyRef.current === lastReply.id) return;
    if (lastReply.id === staleReplyIdRef.current) return;

    const replyId = lastReply.id;
    const raw = lastReply.text;
    const cleanPreview = speakableText(raw);
    const isFinished = lastReply.done && !agentBusy;
    streamPreviewRef.current = cleanPreview;

    if (cleanPreview.length > 0) {
      setSpoken(cleanPreview);
    }

    const shouldSpeak = voiceSettings.readRepliesAloud && !mutedRef.current;
    if (!shouldSpeak) {
      if (isFinished) {
        awaitingReplyRef.current = replyId;
        setShowReplyCard(lastReply.hasCard);
        const fallback = raw.trim() || 'Done. Take a look in the chat.';
        setSpoken(fallback);
        setSpokenEnd(fallback.length);
        setPhase('replied');
      }
      return;
    }

    if (!appActive) {
      return;
    }

    if (isFinished && !cleanPreview) {
      awaitingReplyRef.current = replyId;
      setShowReplyCard(lastReply.hasCard);
      const fallback = 'Done. Take a look in the chat.';
      setSpoken(fallback);
      setSpokenEnd(fallback.length);
      setPhase('replied');
      return;
    }

    if (!cleanPreview) {
      return;
    }

    if (streamingTurnIdRef.current !== replyId) {
      // Never let TTS speak while the mic is active or scheduled to restart.
      if (restartTimerRef.current) {
        clearTimeout(restartTimerRef.current);
        restartTimerRef.current = null;
      }
      listenGenBump.current();
      sessionRef.current?.cancel();
      sessionRef.current = null;
      streamSpeakerRef.current?.stop();
      streamSpeakerRef.current = null;

      setSpokenEnd(0);
      streamingTurnIdRef.current = replyId;
      streamSpeakerRef.current = createStreamingSpeaker(voiceSettings, {
        onStart: () => {
          if (visibleRef.current) {
            setPhase('speaking');
          }
        },
        onUpdate: (spokenText, end) => {
          if (!visibleRef.current) return;
          const preview = streamPreviewRef.current;
          setSpoken(preview.length >= spokenText.length ? preview : spokenText);
          setSpokenEnd(end);
        },
        onDone: interrupted => {
          streamSpeakerRef.current = null;
          streamingTurnIdRef.current = null;
          if (!visibleRef.current) return;
          setSpokenEnd(Number.MAX_SAFE_INTEGER);
          // Keep the conversation going: listen again after a reply.
          if (!interrupted) {
            autoListenTimerRef.current = setTimeout(() => {
              autoListenTimerRef.current = null;
              if (
                visibleRef.current &&
                AppState.currentState === 'active' &&
                awaitingReplyRef.current === replyId
              ) {
                listenRef.current(false, true);
              }
            }, 280);
          } else {
            // Stopped by a tap: if that tap already started listening, stay there.
            setPhase(p => (p === 'speaking' ? 'replied' : p));
          }
        },
      });
    }

    if (isFinished) {
      awaitingReplyRef.current = replyId;
      setShowReplyCard(lastReply.hasCard);
      setPhase('speaking');
      streamSpeakerRef.current?.finish(raw);
    } else {
      streamSpeakerRef.current?.push(raw);
    }
  }, [agentBusy, appActive, lastReply, visible, voiceSettings]);

  // Gentle equalizer while listening/speaking
  useEffect(() => {
    if (phase !== 'listening' && phase !== 'speaking') return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(wave, {
          toValue: 1,
          duration: phase === 'speaking' ? 300 : 420,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(wave, {
          toValue: 0,
          duration: phase === 'speaking' ? 300 : 420,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [phase, wave]);

  // A slow turning arc while thinking.
  const spin = useRef(new Animated.Value(0)).current;
  const busy = phase === 'thinking' || phase === 'transcribing';
  useEffect(() => {
    if (!busy) return;
    spin.setValue(0);
    const loop = Animated.loop(
      Animated.timing(spin, { toValue: 1, duration: 1400, easing: Easing.linear, useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [busy, spin]);

  // Keep the words being spoken in view on long answers.
  useEffect(() => {
    if (!spoken || !captionRef.current) return;
    const share = Math.min(1, spokenEnd / Math.max(1, spoken.length));
    const y = Math.max(0, share * captionHeight.current - 140);
    captionRef.current.scrollTo({ y, animated: true });
  }, [spoken, spokenEnd]);

  /** Close overlay without cancelling an already-running answer (e.g. Switch to typing). */
  const dismiss = () => {
    stopAll();
    onClose();
  };

  /** Red End button: stops voice and also halts any in-flight turn. */
  const endSession = () => {
    stopAll();
    if (agentBusy) onStopAgent?.();
    onClose();
  };

  /** The orb: send now while listening, interrupt while speaking, else talk. */
  const orbAction = () => {
    silentRestarts.current = 0;
    switch (phase) {
      case 'listening':
        sessionRef.current?.finish();
        break;
      case 'starting':
      case 'thinking':
      case 'transcribing':
        break;
      case 'speaking':
        awaitingReplyRef.current = lastReplyRef.current?.id ?? null;
        streamSpeakerRef.current?.stop();
        streamSpeakerRef.current = null;
        streamingTurnIdRef.current = null;
        if (agentBusyRef.current) onStopAgent?.();
        listen(true, showReplyCard);
        break;
      case 'review':
        submit(transcript);
        break;
      default:
        listen(true, showReplyCard);
    }
  };

  /** Left button: pause the answer while speaking; otherwise mic off / on. */
  const micAction = () => {
    if (phase === 'thinking') return;
    silentRestarts.current = 0;
    if (phase === 'speaking') {
      awaitingReplyRef.current = lastReplyRef.current?.id ?? null;
      streamSpeakerRef.current?.stop();
      streamSpeakerRef.current = null;
      streamingTurnIdRef.current = null;
      if (agentBusyRef.current) onStopAgent?.();
      setPhase('replied');
      return;
    }
    if (phase === 'listening' || phase === 'starting' || phase === 'transcribing') {
      stopAll();
      setPhase('paused');
      return;
    }
    listen(true, showReplyCard);
  };

  const listening = phase === 'listening' || phase === 'starting';
  const speaking = phase === 'speaking';
  const micOff =
    phase === 'paused' ||
    phase === 'replied' ||
    phase === 'error' ||
    phase === 'review' ||
    phase === 'thinking';

  const statusLabel = listening
    ? 'Listening…'
    : phase === 'transcribing'
      ? // One step to the user: turning speech into text is part of thinking.
        voiceSettings.sendOnPause
        ? 'Thinking…'
        : 'One moment…'
      : phase === 'thinking'
        ? 'Thinking…'
        : phase === 'review'
          ? 'Ready to send'
          : speaking
            ? 'Speaking'
            : phase === 'replied'
              ? 'Done'
              : phase === 'error'
                ? 'Didn’t catch that'
                : 'Paused';

  const hint =
    phase === 'listening'
      ? voiceSettings.sendOnPause
        ? 'Pause to send · tap the orb to send now'
        : 'Tap the orb to send'
      : phase === 'starting'
        ? 'Opening microphone…'
        : busy
          ? 'Tap End to stop'
          : speaking
            ? 'Tap the orb to interrupt'
            : phase === 'review'
              ? 'Tap the orb to send, or the mic to try again'
              : 'Tap the orb to talk';

  const words = transcript.trim().split(/\s+/).filter(Boolean);
  const lastWord = words.length > 1 ? words[words.length - 1] : '';
  const firstWords = words.length > 1 ? words.slice(0, -1).join(' ') : words[0] ?? '';

  const spokenDone = spoken.slice(0, Math.min(spokenEnd, spoken.length));
  const spokenRest = spoken.slice(Math.min(spokenEnd, spoken.length));

  const compactCardMode =
    Boolean(card && showReplyCard) &&
    (phase === 'listening' ||
      phase === 'starting' ||
      phase === 'paused' ||
      phase === 'review' ||
      phase === 'transcribing');

  const ringScale = level.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] });
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const orbSize = compactCardMode ? 112 : busy ? 124 : speaking ? 140 : 150;
  const ringOuterSize = compactCardMode ? 156 : 240;
  const ringInnerSize = compactCardMode ? 132 : 196;

  return (
    <Modal
      visible={visible}
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={dismiss}>
      <StatusBar barStyle="light-content" />
      <View style={[styles.root, { paddingTop: insets.top + 14, paddingBottom: insets.bottom + 24 }]}>
        <Svg style={styles.glow} width="100%" height="100%" pointerEvents="none">
          <Defs>
            <RadialGradient id={`glow${uid}`} cx="50%" cy="40%" r="60%">
              <Stop offset="0" stopColor={palette.teal300} stopOpacity={speaking ? 0.16 : 0.1} />
              <Stop offset="1" stopColor={palette.teal300} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill={`url(#glow${uid})`} />
        </Svg>

        <View style={styles.topRow}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close voice mode" style={styles.roundBtn} onPress={dismiss}>
            <ChevronDown size={20} color={colors.textPrimary} />
          </TouchableOpacity>
          <View style={styles.titleCol}>
            <Text style={styles.title}>Voice mode</Text>
            <View style={styles.privateRow}>
              <Lock size={12} color={colors.statusLive} strokeWidth={2.4} />
              <Text style={styles.privateText} numberOfLines={1}>
                On your phone · {modelName ?? 'Basic mode'}
              </Text>
            </View>
          </View>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Voice settings"
            style={styles.roundBtn}
            onPress={() => {
              stopAll();
              onOpenVoiceSettings();
            }}>
            <Settings2 size={19} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>

        {volumeOff ? (
          <Text style={styles.volumeNote}>Media volume is off. Turn it up to hear Dex.</Text>
        ) : null}

        <View style={[styles.center, compactCardMode && styles.centerCompact]}>
          <View style={[styles.orbBox, compactCardMode && styles.orbBoxCompact]}>
            {busy ? (
              <Animated.View
                style={[
                  styles.arc,
                  {
                    width: ringInnerSize,
                    height: ringInnerSize,
                    borderRadius: ringInnerSize / 2,
                    transform: [{ rotate }],
                  },
                ]}
              />
            ) : (
              <>
                <Animated.View
                  style={[
                    styles.ring,
                    styles.ringOuter,
                    {
                      width: ringOuterSize,
                      height: ringOuterSize,
                    },
                    listening && { transform: [{ scale: ringScale }] },
                  ]}
                />
                <View
                  style={[
                    styles.ring,
                    styles.ringInner,
                    {
                      width: ringInnerSize,
                      height: ringInnerSize,
                    },
                  ]}
                />
              </>
            )}
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={
                phase === 'listening'
                  ? 'Send now'
                  : speaking
                    ? 'Interrupt'
                    : busy || phase === 'starting'
                      ? 'Working'
                      : phase === 'review'
                        ? 'Send'
                        : 'Talk'
              }
              disabled={busy || phase === 'starting'}
              activeOpacity={0.85}
              onPress={orbAction}
              style={[
                styles.orb,
                { width: orbSize, height: orbSize, borderRadius: orbSize / 2 },
                busy && styles.orbBusy,
                speaking && styles.orbSpeaking,
              ]}>
              <Svg width={orbSize} height={orbSize} style={StyleSheet.absoluteFill}>
                <Defs>
                  <RadialGradient id={`vo${uid}`} cx="36%" cy="30%" r="75%" fx="36%" fy="30%">
                    <Stop offset="0" stopColor={palette.mint50} />
                    <Stop offset="0.32" stopColor={palette.teal300} />
                    <Stop offset="0.68" stopColor={palette.teal600} />
                    <Stop offset="1" stopColor={palette.teal900} />
                  </RadialGradient>
                </Defs>
                <Circle cx={orbSize / 2} cy={orbSize / 2} r={orbSize / 2} fill={`url(#vo${uid})`} />
              </Svg>
            </TouchableOpacity>
          </View>

          <View style={styles.textBlock}>
            <View style={styles.statusRow}>
              {listening ? <View style={styles.statusDot} /> : null}
              <Text style={[styles.status, phase === 'error' && styles.statusWarn]}>{statusLabel}</Text>
            </View>

            {speaking || phase === 'replied' ? (
              <ScrollView
                ref={captionRef}
                style={styles.captionScroll}
                contentContainerStyle={styles.captionInner}
                onContentSizeChange={(_w, h) => {
                  captionHeight.current = h;
                }}>
                <Text style={styles.caption}>
                  {spokenDone}
                  <Text style={styles.dim}>{spokenRest}</Text>
                </Text>
                {card ? <View style={styles.cardBox}>{card}</View> : null}
              </ScrollView>
            ) : busy ? (
              <>
                {youSaid ? <Text style={styles.youSaid}>“{youSaid}”</Text> : null}
                {activity ? (
                  <View style={styles.activityChip}>
                    <Text style={styles.activityText} numberOfLines={1}>
                      {activity}
                    </Text>
                  </View>
                ) : null}
                {phase === 'thinking' && spoken ? (
                  <ScrollView
                    ref={captionRef}
                    style={styles.captionScroll}
                    contentContainerStyle={styles.captionInner}
                    onContentSizeChange={(_w, h) => {
                      captionHeight.current = h;
                    }}>
                    <Text style={styles.caption}>
                      <Text style={styles.dim}>{spoken}</Text>
                    </Text>
                  </ScrollView>
                ) : compactCardMode ? (
                  <ScrollView style={styles.confirmCardScroll} contentContainerStyle={styles.captionInner}>
                    <View style={styles.cardBox}>{card}</View>
                  </ScrollView>
                ) : null}
              </>
            ) : phase === 'error' ? (
              <View style={styles.errorWrap}>
                <Text style={styles.youSaid}>{errorText}</Text>
                {errorKind === 'unavailable' || errorKind === 'transcribe' ? (
                  <TouchableOpacity
                    accessibilityRole="button"
                    style={styles.settingsPill}
                    onPress={() => {
                      stopAll();
                      onOpenVoiceSettings();
                    }}>
                    <Text style={styles.settingsPillText}>Open Voice settings</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : compactCardMode ? (
              <ScrollView style={styles.confirmCardScroll} contentContainerStyle={styles.captionInner}>
                {words.length > 0 ? (
                  <Text style={styles.transcript} numberOfLines={3}>
                    {firstWords}
                    {lastWord ? <Text style={styles.dim}> {lastWord}</Text> : null}
                  </Text>
                ) : (
                  <Text style={styles.youSaid}>Say “Yes” or “No”, or tap below:</Text>
                )}
                <View style={styles.cardBox}>{card}</View>
              </ScrollView>
            ) : words.length > 0 ? (
              <Text style={styles.transcript} numberOfLines={4}>
                {firstWords}
                {lastWord ? <Text style={styles.dim}> {lastWord}</Text> : null}
              </Text>
            ) : listening ? (
              <Text style={styles.youSaid}>Ask anything: “What’s the Sensex doing?”, “Call Amma”…</Text>
            ) : null}
          </View>
        </View>

        <View style={styles.bottom}>
          <View style={styles.bars} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {BARS.map((m, i) => (
              <Animated.View
                key={i}
                style={[
                  styles.bar,
                  { height: 32 * m },
                  !(listening || speaking) && styles.barIdle,
                  (listening || speaking) && {
                    transform: [
                      {
                        scaleY: (listening ? level : wave).interpolate({
                          inputRange: [0, 1],
                          outputRange: i % 2 ? [0.35, 1] : [1, 0.45],
                        }),
                      },
                    ],
                  },
                ]}
              />
            ))}
          </View>
          <Text style={styles.hint}>{hint}</Text>
          <View style={styles.controls}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={speaking ? 'Pause the answer' : micOff ? 'Turn the microphone on' : 'Mute the microphone'}
              disabled={phase === 'thinking'}
              style={[styles.sideBtn, phase === 'thinking' && styles.sideBtnDisabled]}
              onPress={micAction}>
              {speaking ? (
                <Pause size={22} color={colors.textPrimary} fill={colors.textPrimary} />
              ) : micOff ? (
                <MicOff size={22} color={phase === 'thinking' ? colors.textMuted : colors.textPrimary} />
              ) : (
                <Mic size={22} color={colors.textPrimary} />
              )}
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="End voice mode" style={styles.endBtn} onPress={endSession}>
              <X size={30} color="#1A0B0B" strokeWidth={2.6} />
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Switch to typing" style={styles.sideBtn} onPress={dismiss}>
              <MessageSquare size={22} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
    paddingHorizontal: 20,
  },
  glow: {
    ...StyleSheet.absoluteFillObject,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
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
  titleCol: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  title: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  privateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
  },
  privateText: {
    flexShrink: 1,
    fontSize: 12,
    color: colors.textSecondary,
  },
  volumeNote: {
    marginTop: 12,
    textAlign: 'center',
    fontSize: 13,
    color: colors.statusWarn,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 28,
  },
  centerCompact: {
    gap: 16,
  },
  orbBox: {
    width: 240,
    height: 240,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbBoxCompact: {
    width: 156,
    height: 156,
  },
  ring: {
    position: 'absolute',
    borderRadius: 999,
    borderWidth: 2,
  },
  ringOuter: {
    width: 240,
    height: 240,
    borderColor: 'rgba(45, 212, 191, 0.16)',
  },
  ringInner: {
    width: 196,
    height: 196,
    borderColor: 'rgba(45, 212, 191, 0.30)',
  },
  arc: {
    position: 'absolute',
    width: 196,
    height: 196,
    borderRadius: 98,
    borderWidth: 3,
    borderColor: 'rgba(45, 212, 191, 0.12)',
    borderTopColor: colors.accentBright,
    borderRightColor: 'rgba(94, 234, 212, 0.5)',
  },
  orb: {
    overflow: 'hidden',
    shadowColor: '#2DD4BF',
    shadowOpacity: 0.6,
    shadowRadius: 30,
    elevation: 18,
  },
  orbBusy: {
    opacity: 0.85,
  },
  orbSpeaking: {
    elevation: 26,
  },
  textBlock: {
    alignItems: 'center',
    gap: 14,
    maxWidth: 340,
    width: '100%',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.accentBright,
  },
  status: {
    fontSize: 14,
    fontWeight: '600',
    letterSpacing: 0.3,
    color: colors.accentBright,
  },
  statusWarn: {
    color: colors.statusWarn,
  },
  transcript: {
    fontSize: 25,
    lineHeight: 34,
    fontWeight: '500',
    textAlign: 'center',
    color: colors.textPrimary,
  },
  youSaid: {
    fontSize: 18,
    lineHeight: 26,
    textAlign: 'center',
    color: colors.textSecondary,
  },
  errorWrap: {
    alignItems: 'center',
    gap: 12,
  },
  settingsPill: {
    height: 36,
    paddingHorizontal: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentSofter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsPillText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: colors.accentBright,
  },
  activityChip: {
    maxWidth: '100%',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  activityText: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  captionScroll: {
    maxHeight: 330,
    width: '100%',
  },
  confirmCardScroll: {
    maxHeight: 260,
    width: '100%',
  },
  captionInner: {
    alignItems: 'center',
    gap: 18,
  },
  caption: {
    fontSize: 23,
    lineHeight: 33,
    fontWeight: '500',
    textAlign: 'center',
    color: colors.textPrimary,
  },
  dim: {
    color: colors.textDim,
  },
  cardBox: {
    width: '100%',
  },
  bottom: {
    alignItems: 'center',
    gap: 16,
  },
  bars: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 32,
  },
  bar: {
    width: 4,
    borderRadius: 2,
    backgroundColor: colors.accent,
  },
  barIdle: {
    opacity: 0.25,
  },
  hint: {
    fontSize: 13,
    color: colors.textMuted,
    textAlign: 'center',
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 28,
  },
  sideBtn: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  sideBtnDisabled: {
    opacity: 0.45,
  },
  endBtn: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F87171',
  },
});
