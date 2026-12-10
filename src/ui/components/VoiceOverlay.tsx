import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  ArrowUp,
  Keyboard as KeyboardIcon,
  Mic,
  Pause,
  Settings2,
  Volume2,
  VolumeX,
  WifiOff,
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

const SUGGESTIONS = [
  'Check my battery',
  "What's on my screen?",
  "What's on tomorrow?",
  'Turn on the torch',
];

const EQ = [0.4, 0.72, 1, 0.62, 0.84, 0.46];

export const VoiceOverlay: React.FC<VoiceOverlayProps> = ({
  visible,
  voiceSettings,
  onClose,
  onSubmitPrompt,
  onOpenVoiceSettings,
  lastReply,
  agentBusy,
}) => {
  const insets = useSafeAreaInsets();
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [phase, setPhase] = useState<Phase>('starting');
  const [transcript, setTranscript] = useState('');
  const [youSaid, setYouSaid] = useState('');
  const [errorText, setErrorText] = useState('');
  const [engineText, setEngineText] = useState('Private · on-device');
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
      onEngine: label => setEngineText(label),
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

  const close = () => {
    stopAll();
    onClose();
  };

  const centerAction = () => {
    switch (phase) {
      case 'listening':
      case 'starting':
        stopAll();
        setPhase('paused');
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

  const rightAction = () => {
    if (phase === 'speaking') {
      setMuted(true);
      speakRef.current?.stop();
      speakRef.current = null;
      setPhase('replied');
      return;
    }
    if (phase === 'listening') {
      sessionRef.current?.finish();
      return;
    }
    if (phase === 'review' && transcript) {
      submit(transcript);
    }
  };

  const statusLabel =
    phase === 'speaking'
      ? 'Speaking'
      : phase === 'thinking'
      ? 'Thinking'
      : phase === 'transcribing'
      ? 'Writing it down'
      : phase === 'paused' || phase === 'replied' || phase === 'review'
      ? 'Paused'
      : phase === 'error'
      ? 'Not heard'
      : 'Listening';

  const ringScale = level.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.14],
  });
  const ringOpacity = level.interpolate({
    inputRange: [0, 1],
    outputRange: [0.75, 1],
  });

  const words = transcript.trim().split(/\s+/).filter(Boolean);
  const lastWord = words.length > 1 ? words[words.length - 1] : '';
  const firstWords = words.length > 1 ? words.slice(0, -1).join(' ') : words[0] ?? '';

  const spokenDone = spoken.slice(0, Math.min(spokenEnd, spoken.length));
  const spokenRest = spoken.slice(Math.min(spokenEnd, spoken.length));

  const centerIcon =
    phase === 'listening' || phase === 'starting' ? (
      <Pause size={30} color={colors.onAccent} fill={colors.onAccent} />
    ) : phase === 'review' ? (
      <ArrowUp size={30} color={colors.onAccent} strokeWidth={2.6} />
    ) : (
      <Mic size={30} color={colors.onAccent} strokeWidth={2.3} />
    );
  const centerLabel =
    phase === 'listening' || phase === 'starting'
      ? 'Pause'
      : phase === 'speaking'
      ? 'Stop & talk'
      : phase === 'review'
      ? 'Send'
      : phase === 'thinking' || phase === 'transcribing'
      ? 'Wait'
      : 'Talk';

  const showAudioCore = phase === 'listening' || phase === 'speaking';
  const busy = phase === 'thinking' || phase === 'transcribing';

  return (
    <Modal
      visible={visible}
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={close}>
      <StatusBar barStyle="light-content" />
      <View
        style={[
          styles.root,
          { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 24 },
        ]}>
        <View style={styles.topRow}>
          <View style={styles.statusPill}>
            {phase === 'speaking' ? (
              <Volume2 size={14} color={colors.accentBright} />
            ) : (
              <View style={styles.statusDot} />
            )}
            <Text style={styles.statusText}>{statusLabel}</Text>
          </View>
          <TouchableOpacity
            accessibilityLabel="Voice settings"
            style={styles.engineBtn}
            onPress={() => {
              stopAll();
              onOpenVoiceSettings();
            }}>
            {engineText.startsWith('Offline') ? (
              <WifiOff size={13} color={colors.textMuted} />
            ) : (
              <Settings2 size={13} color={colors.textMuted} />
            )}
            <Text style={styles.engineText}>{engineText}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityLabel="Close voice mode"
            style={styles.closeBtn}
            onPress={close}>
            <X size={18} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>

        <View style={styles.center}>
          {youSaid && (phase === 'speaking' || phase === 'thinking' || phase === 'replied') ? (
            <View style={styles.youSaid}>
              <Text style={styles.youSaidLabel}>YOU SAID</Text>
              <Text style={styles.youSaidText} numberOfLines={2}>
                “{youSaid}”
              </Text>
            </View>
          ) : null}

          <View style={styles.orbBox}>
            <Animated.View
              style={[
                styles.ring,
                styles.ringOuter,
                { opacity: ringOpacity, transform: [{ scale: ringScale }] },
              ]}
            />
            <View style={[styles.ring, styles.ringMid]} />
            <Animated.View
              style={[
                styles.ring,
                styles.ringInner,
                {
                  transform: [
                    {
                      scale: level.interpolate({
                        inputRange: [0, 1],
                        outputRange: [1, 1.06],
                      }),
                    },
                  ],
                },
              ]}
            />
            <View style={styles.core}>
              <Svg width={108} height={108} style={StyleSheet.absoluteFill}>
                <Defs>
                  <RadialGradient id={`vo${uid}`} cx="35%" cy="30%" r="75%" fx="35%" fy="30%">
                    <Stop offset="0" stopColor={palette.mint50} />
                    <Stop offset="0.32" stopColor={palette.teal300} />
                    <Stop offset="0.72" stopColor={palette.teal600} />
                    <Stop offset="1" stopColor={palette.teal900} />
                  </RadialGradient>
                </Defs>
                <Circle cx={54} cy={54} r={54} fill={`url(#vo${uid})`} />
              </Svg>
              {showAudioCore ? (
                <View style={styles.eqRow}>
                  {EQ.map((m, i) => (
                    <Animated.View
                      key={i}
                      style={[
                        styles.eqBar,
                        {
                          transform: [
                            {
                              scaleY: wave.interpolate({
                                inputRange: [0, 1],
                                outputRange: i % 2 ? [m, 0.35] : [0.35, m],
                              }),
                            },
                          ],
                        },
                      ]}
                    />
                  ))}
                </View>
              ) : busy ? (
                <View style={styles.eqRow}>
                  {[0, 1, 2].map(i => (
                    <View key={i} style={[styles.busyDot, { opacity: 0.4 + i * 0.25 }]} />
                  ))}
                </View>
              ) : null}
            </View>
          </View>

          <View style={styles.captionBlock}>
            {phase === 'speaking' || phase === 'replied' ? (
              <Text style={styles.replyCaption} numberOfLines={6}>
                {spokenDone}
                <Text style={styles.captionMuted}>{spokenRest}</Text>
              </Text>
            ) : phase === 'error' ? (
              <>
                <Text style={styles.hint}>{errorText}</Text>
              </>
            ) : (
              <>
                <Text style={styles.hint}>
                  {phase === 'transcribing'
                    ? 'Turning your words into text…'
                    : phase === 'thinking'
                    ? 'Working on it…'
                    : phase === 'review'
                    ? 'Tap Send, or Talk to try again'
                    : phase === 'paused'
                    ? 'Paused. Tap Talk when you’re ready'
                    : voiceSettings.sendOnPause
                    ? 'Speak naturally — I’ll act when you pause'
                    : 'Speak, then tap Send'}
                </Text>
                {words.length > 0 ? (
                  <Text style={styles.transcript} numberOfLines={4}>
                    “{firstWords}
                    {lastWord ? <Text style={styles.captionMuted}> {lastWord}</Text> : null}”
                  </Text>
                ) : null}
              </>
            )}
          </View>

          {words.length === 0 &&
          (phase === 'listening' || phase === 'starting' || phase === 'paused' || phase === 'error') ? (
            <View style={styles.suggestBlock}>
              <Text style={styles.suggestLabel}>OR TRY SAYING</Text>
              <View style={styles.suggestRow}>
                {SUGGESTIONS.map(sug => (
                  <TouchableOpacity
                    key={sug}
                    style={styles.suggestChip}
                    onPress={() => {
                      stopAll();
                      submit(sug);
                    }}>
                    <Text style={styles.suggestText}>{sug}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ) : null}
        </View>

        <View style={styles.controls}>
          <View style={styles.controlCol}>
            <TouchableOpacity
              accessibilityLabel="Type instead"
              style={styles.sideBtn}
              onPress={close}>
              <KeyboardIcon size={22} color={colors.textPrimary} />
            </TouchableOpacity>
            <Text style={styles.controlLabel}>Type</Text>
          </View>
          <View style={[styles.controlCol, styles.controlColMain]}>
            <TouchableOpacity
              accessibilityLabel={centerLabel}
              disabled={busy}
              style={[styles.mainBtn, busy && styles.mainBtnBusy]}
              onPress={centerAction}>
              {centerIcon}
            </TouchableOpacity>
            <Text style={styles.controlLabel}>{centerLabel}</Text>
          </View>
          <View style={styles.controlCol}>
            {phase === 'speaking' ? (
              <TouchableOpacity
                accessibilityLabel="Mute spoken replies"
                style={styles.sideBtn}
                onPress={rightAction}>
                <VolumeX size={22} color={colors.textPrimary} />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                accessibilityLabel="Send now"
                disabled={!(phase === 'listening' || phase === 'review')}
                style={[
                  styles.sideBtn,
                  styles.sendBtn,
                  !(phase === 'listening' || phase === 'review') && styles.sideBtnOff,
                ]}
                onPress={rightAction}>
                <ArrowUp size={22} color={colors.accentBright} strokeWidth={2.4} />
              </TouchableOpacity>
            )}
            <Text style={styles.controlLabel}>
              {phase === 'speaking' ? 'Mute' : 'Send'}
            </Text>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#080C10',
    paddingHorizontal: 20,
  },
  topRow: {
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  statusPill: {
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(45, 212, 191, 0.30)',
    backgroundColor: 'rgba(45, 212, 191, 0.12)',
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.accent,
    boxShadow: '0px 0px 0px 4px rgba(45, 212, 191, 0.20)',
  },
  statusText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.accentBright,
  },
  engineBtn: {
    flexShrink: 1,
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
  },
  engineText: {
    fontSize: 12,
    color: colors.textMuted,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 26,
  },
  youSaid: {
    alignItems: 'center',
    gap: 4,
    maxWidth: 330,
  },
  youSaidLabel: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    color: colors.textMuted,
  },
  youSaidText: {
    fontSize: 15,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  orbBox: {
    width: 232,
    height: 232,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
    borderColor: colors.accent,
  },
  ringOuter: {
    width: 232,
    height: 232,
    borderRadius: 116,
    borderWidth: 1,
    borderColor: 'rgba(45, 212, 191, 0.10)',
  },
  ringMid: {
    width: 188,
    height: 188,
    borderRadius: 94,
    borderWidth: 1,
    borderColor: 'rgba(45, 212, 191, 0.18)',
  },
  ringInner: {
    width: 146,
    height: 146,
    borderRadius: 73,
    borderWidth: 2,
    borderColor: 'rgba(45, 212, 191, 0.32)',
  },
  core: {
    width: 108,
    height: 108,
    borderRadius: 54,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0px 12px 40px rgba(45, 212, 191, 0.28)',
  },
  eqRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  eqBar: {
    width: 4,
    height: 36,
    borderRadius: 2,
    backgroundColor: 'rgba(4, 47, 43, 0.72)',
  },
  busyDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(4, 47, 43, 0.72)',
  },
  captionBlock: {
    alignItems: 'center',
    gap: 12,
    maxWidth: 340,
    minHeight: 64,
  },
  hint: {
    fontSize: 13,
    color: colors.textMuted,
    textAlign: 'center',
  },
  transcript: {
    fontSize: 24,
    lineHeight: 32,
    fontWeight: '600',
    letterSpacing: -0.4,
    color: colors.textPrimary,
    textAlign: 'center',
  },
  replyCaption: {
    fontSize: 22,
    lineHeight: 30,
    fontWeight: '600',
    letterSpacing: -0.3,
    color: colors.textPrimary,
    textAlign: 'center',
  },
  captionMuted: {
    color: colors.textMuted,
  },
  suggestBlock: {
    alignItems: 'center',
    gap: 10,
  },
  suggestLabel: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    color: colors.textMuted,
  },
  suggestRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    maxWidth: 350,
  },
  suggestChip: {
    height: 36,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  suggestText: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  controls: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'flex-start',
    gap: 36,
  },
  controlCol: {
    width: 64,
    alignItems: 'center',
    gap: 8,
  },
  controlColMain: {
    width: 84,
  },
  sideBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  sendBtn: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentDeep,
  },
  sideBtnOff: {
    opacity: 0.45,
  },
  mainBtn: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
    boxShadow: '0px 0px 0px 8px rgba(45, 212, 191, 0.14)',
  },
  mainBtnBusy: {
    opacity: 0.6,
  },
  controlLabel: {
    fontSize: 12,
    color: colors.textSecondary,
  },
});
