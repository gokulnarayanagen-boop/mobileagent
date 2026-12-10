import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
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
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { VoiceSettings } from '../../types/ui';
import {
  speak,
  startListening,
  type ListenSession,
} from '../../voice/VoiceService';
import { colors, palette } from '../theme';

interface VoiceOverlayProps {
  visible: boolean;
  voiceSettings: VoiceSettings;
  onClose: () => void;
  onSubmitPrompt: (prompt: string) => void;
  onOpenVoiceSettings: () => void;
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
  const [spoken, setSpoken] = useState('');
  const [spokenEnd, setSpokenEnd] = useState(0);
  const [muted, setMuted] = useState(false);

  const sessionRef = useRef<ListenSession | null>(null);
  const speakRef = useRef<{ stop: () => void } | null>(null);
  const awaitingReplyRef = useRef<string | null>(null);
  const visibleRef = useRef(visible);
  const level = useRef(new Animated.Value(0)).current;
  const wave = useRef(new Animated.Value(0)).current;
  const settingsRef = useRef(voiceSettings);
  settingsRef.current = voiceSettings;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const stopAll = useCallback(() => {
    sessionRef.current?.cancel();
    sessionRef.current = null;
    speakRef.current?.stop();
    speakRef.current = null;
  }, []);

  const submit = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      sessionRef.current = null;
      setYouSaid(clean);
      setTranscript('');
      setPhase('thinking');
      awaitingReplyRef.current = 'pending';
      onSubmitPrompt(clean);
    },
    [onSubmitPrompt],
  );

  const listen = useCallback(async () => {
    stopAll();
    setErrorText('');
    setTranscript('');
    setSpoken('');
    setSpokenEnd(0);
    setPhase('starting');
    const session = await startListening(settingsRef.current, {
      onState: s => {
        if (!visibleRef.current) return;
        if (s === 'listening') setPhase('listening');
        else if (s === 'transcribing') setPhase('transcribing');
      },
      onLevel: lv => {
        Animated.timing(level, {
          toValue: lv,
          duration: 90,
          useNativeDriver: true,
        }).start();
      },
      onPartial: t => visibleRef.current && setTranscript(t),
      onFinal: t => {
        if (!visibleRef.current) return;
        setTranscript(t);
        if (settingsRef.current.sendOnPause) {
          submit(t);
        } else {
          setPhase('review');
        }
      },
      onError: msg => {
        if (!visibleRef.current) return;
        setErrorText(msg);
        setPhase('error');
      },
    });
    if (!visibleRef.current) {
      session.cancel();
      return;
    }
    sessionRef.current = session;
  }, [level, stopAll, submit]);

  // Open / close
  useEffect(() => {
    visibleRef.current = visible;
    if (visible) {
      setYouSaid('');
      setMuted(false);
      awaitingReplyRef.current = null;
      listen();
    } else {
      stopAll();
      awaitingReplyRef.current = null;
    }
    return () => {
      if (!visible) stopAll();
    };
  }, [listen, stopAll, visible]);

  useEffect(() => () => stopAll(), [stopAll]);

  // Speak the reply once the agent finishes.
  useEffect(() => {
    if (!visible || !awaitingReplyRef.current || !lastReply) return;
    if (!lastReply.done || agentBusy) return;
    if (awaitingReplyRef.current === lastReply.id) return;
    awaitingReplyRef.current = lastReply.id;
    const text = lastReply.text.trim();
    const shouldSpeak =
      voiceSettings.readRepliesAloud && !mutedRef.current && text.length > 0;
    if (!shouldSpeak) {
      setSpoken(text || 'Done. Take a look in the chat.');
      setSpokenEnd(text.length);
      setPhase('replied');
      return;
    }
    const handle = speak(text, voiceSettings, {
      onRange: (_start, end) => setSpokenEnd(end),
      onDone: interrupted => {
        speakRef.current = null;
        if (!visibleRef.current) return;
        setSpokenEnd(Number.MAX_SAFE_INTEGER);
        // Keep the conversation going: listen again after a reply.
        if (!interrupted) {
          setTimeout(() => {
            if (visibleRef.current && awaitingReplyRef.current) listen();
          }, 450);
        } else {
          setPhase('replied');
        }
      },
    });
    speakRef.current = handle;
    setSpoken(handle.spoken);
    setSpokenEnd(0);
    setPhase('speaking');
  }, [agentBusy, lastReply, listen, visible, voiceSettings]);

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


  const close = () => {
    stopAll();
    onClose();
  };

  /** The orb: send now while listening, interrupt while speaking, else talk. */
  const orbAction = () => {
    switch (phase) {
      case 'listening':
      case 'starting':
        sessionRef.current?.finish();
        break;
      case 'speaking':
        speakRef.current?.stop();
        speakRef.current = null;
        listen();
        break;
      case 'review':
        submit(transcript);
        break;
      case 'thinking':
      case 'transcribing':
        break;
      default:
        listen();
    }
  };

  /** Left button: pause the answer while speaking; otherwise mic off / on. */
  const micAction = () => {
    if (phase === 'speaking') {
      speakRef.current?.stop();
      speakRef.current = null;
      setPhase('replied');
      return;
    }
    if (phase === 'listening' || phase === 'starting' || phase === 'transcribing') {
      sessionRef.current?.cancel();
      sessionRef.current = null;
      setPhase('paused');
      return;
    }
    listen();
  };

  const listening = phase === 'listening' || phase === 'starting';
  const speaking = phase === 'speaking';
  const micOff = phase === 'paused' || phase === 'replied' || phase === 'error' || phase === 'review';

  const statusLabel = listening
    ? 'Listening…'
    : phase === 'transcribing'
      ? 'Writing it down…'
      : phase === 'thinking'
        ? 'Thinking…'
        : speaking
          ? 'Speaking'
          : phase === 'replied'
            ? 'Done'
            : phase === 'error'
              ? 'Didn’t catch that'
              : 'Paused';

  const hint = listening
    ? voiceSettings.sendOnPause
      ? 'Pause to send · tap the orb to send now'
      : 'Tap the orb to send'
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

  const ringScale = level.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] });
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const orbSize = busy ? 124 : speaking ? 140 : 150;

  return (
    <Modal
      visible={visible}
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={close}>
      <StatusBar barStyle="light-content" />
      <View style={[styles.root, { paddingTop: insets.top + 14, paddingBottom: insets.bottom + 24 }]}>
        <View style={[styles.glow, speaking && styles.glowSpeaking]} pointerEvents="none" />

        <View style={styles.topRow}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close voice mode" style={styles.roundBtn} onPress={close}>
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

        <View style={styles.center}>
          <View style={styles.orbBox}>
            {busy ? (
              <Animated.View style={[styles.arc, { transform: [{ rotate }] }]} />
            ) : (
              <>
                <Animated.View
                  style={[styles.ring, styles.ringOuter, listening && { transform: [{ scale: ringScale }] }]}
                />
                <View style={[styles.ring, styles.ringInner]} />
              </>
            )}
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={
                listening ? 'Send now' : speaking ? 'Interrupt' : busy ? 'Working' : phase === 'review' ? 'Send' : 'Talk'
              }
              disabled={busy}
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
              <ScrollView style={styles.captionScroll} contentContainerStyle={styles.captionInner}>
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
              </>
            ) : phase === 'error' ? (
              <Text style={styles.youSaid}>{errorText}</Text>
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
              style={styles.sideBtn}
              onPress={micAction}>
              {speaking ? (
                <Pause size={22} color={colors.textPrimary} fill={colors.textPrimary} />
              ) : micOff ? (
                <MicOff size={22} color={colors.textPrimary} />
              ) : (
                <Mic size={22} color={colors.textPrimary} />
              )}
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="End voice mode" style={styles.endBtn} onPress={close}>
              <X size={30} color="#1A0B0B" strokeWidth={2.6} />
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Switch to typing" style={styles.sideBtn} onPress={close}>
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
    position: 'absolute',
    top: '18%',
    left: '-20%',
    right: '-20%',
    height: 420,
    borderRadius: 210,
    backgroundColor: 'rgba(45, 212, 191, 0.06)',
  },
  glowSpeaking: {
    backgroundColor: 'rgba(45, 212, 191, 0.11)',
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
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 28,
  },
  orbBox: {
    width: 240,
    height: 240,
    alignItems: 'center',
    justifyContent: 'center',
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
  endBtn: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F87171',
  },
});
