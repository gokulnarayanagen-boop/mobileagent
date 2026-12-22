import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Easing,
  Keyboard,
  KeyboardAvoidingView,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  ArrowDown,
  ArrowUp,
  AudioLines,
  BatteryCharging,
  Bell,
  Brain,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  CornerDownRight,
  type LucideIcon,
  Ghost,
  Globe,
  ListTodo,
  Menu,
  MessageSquareText,
  Pencil,
  Mic,
  Plus,
  RotateCcw,
  ScanEye,
  SlidersHorizontal,
  Sparkles,
  Square,
  SquarePen,
  Volume2,
  X,
} from 'lucide-react-native';
import { A2UISurfaceView } from '../../a2ui/A2UIRenderer';
import { applyA2UIMessages, setByPointer } from '../../a2ui/engine';
import type { A2UISurface, A2UIUserAction } from '../../a2ui/types';
import {
  type AgentCancelToken,
  chatWarmUp,
  handleAgentA2UIAction,
  nextAgentId,
  runAgentTurn,
} from '../../agent/AgentOrchestrator';
import { llamaEngine } from '../../llm/LlamaEngine';
import { MemoryBank } from '../../memory/MemoryBank';
import { buildDraftRecipientUpdate } from '../../agent/RealSurfaceBuilder';
import { parseYesNo, voiceCardAction } from '../../voice/VoiceConfirm';
import { readableReply } from '../chatPreview';
import { MarkdownText } from '../components/MarkdownText';
import { ModelLoadingCard } from '../components/ModelLoadingCard';
import { SourcesRow } from '../components/SourcesRow';
import { ThinkingRow } from '../components/ThinkingRow';
import { markdownToPlain, splitThinking } from '../markdown/parse';
import { DeviceAgent } from '../../native/DeviceAgent';
import type {
  ActiveSheet,
  Attachment,
  ChatMessage,
  ChatSession,
  PersonalizeTab,
  ProactiveSummary,
  ResponseStyleId,
  RuntimeConfig,
  SourceLink,
  ToolCallTrace,
  ToolPolicyItem,
  UserPreferences,
  VoiceSettings,
} from '../../types/ui';
import { PlansStore, requestCalendarAccess } from '../../plans/PlansStore';
import {
  buildReminderSurface,
  repeatFromLabel,
} from '../../plans/planSurfaces';
import { presetTime } from '../../plans/timeParser';
import {
  type ListenSession,
  speak,
  startListening,
} from '../../voice/VoiceService';
import {
  BreathingMark,
  type BreathingMarkState,
} from '../components/BreathingMark';
import { ComposerPlusSheet } from '../components/ComposerPlusSheet';
import {
  AttachmentChip,
  ReadingChip,
  SentAttachments,
} from '../components/AttachmentViews';
import {
  defaultAttachmentPrompt,
  readAttachment,
} from '../../attachments/Attachments';
import { Files, isCancel, type PickedFile } from '../../native/Files';
import { cloudModelLabel, DEFAULT_CLOUD } from '../../cloud/CloudEngine';
import { StepTimelinePill, stepLabel } from '../components/StepTimelinePill';
import { VoiceOverlay } from '../components/VoiceOverlay';
import {
  accentFill,
  colors,
  shadows,
  spacing,
  tints,
  type TintName,
  typography,
} from '../theme';

const PROACTIVE_LOOK: Record<
  NonNullable<ProactiveSummary['kind']>,
  { icon: LucideIcon; tint: TintName; dot: string }
> = {
  ready: { icon: Sparkles, tint: 'teal', dot: colors.accent },
  messages: { icon: Bell, tint: 'pink', dot: colors.statusLive },
  device: { icon: BatteryCharging, tint: 'green', dot: colors.statusLive },
  plans: { icon: CalendarClock, tint: 'amber', dot: colors.statusWarn },
};

/** One light row of suggestions above the composer on the home screen. */
const SUGGESTIONS: Array<{
  label: string;
  prompt?: string;
  sheet?: ActiveSheet;
  icon: LucideIcon;
  tint: TintName;
}> = [
  { label: 'Catch me up', prompt: 'Summarize my unread messages', icon: MessageSquareText, tint: 'green' },
  { label: 'Read my screen', prompt: 'Summarize what is on my screen', icon: ScanEye, tint: 'blue' },
  { label: 'Remind me', sheet: 'plans', icon: Bell, tint: 'amber' },
  { label: 'Phone controls', prompt: 'Check battery and device controls', icon: SlidersHorizontal, tint: 'violet' },
  { label: '15-min timer', prompt: 'Set a 15 minute timer', icon: Clock, tint: 'pink' },
];

interface AgentScreenProps {
  session: ChatSession;
  preferences: UserPreferences;
  runtimeConfig: RuntimeConfig;
  toolPolicies: ToolPolicyItem[];
  proactiveSummary: ProactiveSummary;
  loadedModelName: string | null;
  /** The model being loaded now, 0–1. */
  modelLoading?: { name: string; progress: number } | null;
  /** To-dos and reminders still open today. */
  plansLeftToday?: number;
  bottomInset: number;
  isTablet?: boolean;
  onUpdateSession: (
    sessionId: string,
    updater: (prev: ChatSession) => ChatSession,
  ) => void;
  onOpenDrawer: () => void;
  onNewChat: () => void;
  onOpenModels: () => void;
  onOpenPersonalize: (tab?: PersonalizeTab) => void;
  onOpenGallery: () => void;
  onSelectStyle: (style: ResponseStyleId) => void;
  onSelectRoutine: (routineId: string) => void;
  onOpenSheet?: (sheet: ActiveSheet, opts?: { add?: boolean }) => void;
  /** Start a temporary chat (not saved, no memory). */
  onNewTemporaryChat?: () => void;
  voiceSettings: VoiceSettings;
  /** A prompt handed over from the assist panel, a notification, etc. */
  pendingPrompt?: { id: string; text: string; sharedFile?: PickedFile } | null;
  onPendingPromptConsumed?: () => void;
}

function getDateEyebrow(): string {
  const now = new Date();
  const days = [
    'SUNDAY',
    'MONDAY',
    'TUESDAY',
    'WEDNESDAY',
    'THURSDAY',
    'FRIDAY',
    'SATURDAY',
  ];
  const months = [
    'JANUARY',
    'FEBRUARY',
    'MARCH',
    'APRIL',
    'MAY',
    'JUNE',
    'JULY',
    'AUGUST',
    'SEPTEMBER',
    'OCTOBER',
    'NOVEMBER',
    'DECEMBER',
  ];
  return `${days[now.getDay()]}, ${now.getDate()} ${months[now.getMonth()]}`;
}

function getTimeGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  return 'Good evening';
}

/** A tool switched on for the next message, shown above the composer. */
const TrayPill: React.FC<{
  icon: LucideIcon;
  label: string;
  hint?: string;
  onRemove: () => void;
}> = ({ icon: Icon, label, hint, onRemove }) => (
  <View style={styles.trayPill} accessibilityLabel={hint ? `${label}. ${hint}` : label}>
    <Icon size={14} color={colors.accentBright} />
    <Text style={styles.trayPillText}>{label}</Text>
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`Turn off ${label}`}
      hitSlop={{ top: 10, bottom: 10, left: 8, right: 10 }}
      onPress={onRemove}>
      <X size={14} color={colors.textSecondary} />
    </TouchableOpacity>
  </View>
);

/** A reply: folded thinking notes (if any), then the formatted answer. */
const AssistantBody: React.FC<{
  text: string;
  streaming: boolean;
  sources?: SourceLink[];
  thinkingOpen: boolean;
  onToggleThinking: () => void;
}> = ({ text, streaming, sources, thinkingOpen, onToggleThinking }) => {
  const parts = splitThinking(text);
  const thinkingDone = parts.thinkingDone || !streaming;
  return (
    <>
      {parts.thinking ? (
        <ThinkingRow
          text={parts.thinking}
          done={thinkingDone}
          expanded={thinkingOpen}
          onToggle={onToggleThinking}
        />
      ) : null}
      {parts.answer ? (
        <MarkdownText
          text={streaming ? parts.answer : readableReply(parts.answer)}
          streaming={streaming && thinkingDone}
          sources={sources}
        />
      ) : null}
    </>
  );
};

function deriveChatTitle(prompt: string): string {
  const cleaned = prompt.trim().replace(/\s+/g, ' ');
  return cleaned.length > 34 ? `${cleaned.slice(0, 34)}…` : cleaned;
}

export const AgentScreen: React.FC<AgentScreenProps> = ({
  session,
  preferences,
  runtimeConfig,
  toolPolicies,
  proactiveSummary,
  loadedModelName,
  modelLoading = null,
  plansLeftToday = 0,
  bottomInset,
  isTablet = false,
  onUpdateSession,
  onOpenDrawer,
  onNewChat,
  onOpenModels,
  onOpenPersonalize,
  onOpenGallery,
  onSelectStyle,
  onSelectRoutine,
  onOpenSheet,
  onNewTemporaryChat,
  voiceSettings,
  pendingPrompt,
  onPendingPromptConsumed,
}) => {
  const [inputText, setInputText] = useState('');
  const inputRef = useRef<TextInput>(null);
  /** User message showing its Copy / Edit strip after a long-press. */
  const [bubbleMenuId, setBubbleMenuId] = useState<string | null>(null);
  /** The sent message being edited in the composer. */
  const [editing, setEditing] = useState<{ msgId: string; index: number } | null>(null);
  /** 🌐 switched on for the next message (from the + sheet). */
  const [webNext, setWebNext] = useState(false);
  /** ✦ Smart answer (Claude in the cloud) for the next message. */
  const [smartNext, setSmartNext] = useState(false);
  const cloud = { ...DEFAULT_CLOUD, ...(preferences.cloud ?? {}) };
  const smartReady = cloud.mode !== 'off' && !!cloud.keyHint;
  const smartLabel = smartReady ? cloudModelLabel(cloud.model) : null;
  /** Photos / documents waiting to go with the next message. */
  const [pendingAtts, setPendingAtts] = useState<Attachment[]>([]);
  /** "Reading the photo…" while ML Kit looks for words. */
  const [readingLabel, setReadingLabel] = useState<string | null>(null);
  useEffect(() => {
    // Switching chats drops a half-done edit.
    setEditing(null);
    setBubbleMenuId(null);
  }, [session.id]);
  const [isBusy, setIsBusy] = useState(false);
  const modelLoadingRef = useRef(!!modelLoading);
  modelLoadingRef.current = !!modelLoading;
  const [markState, setMarkState] = useState<BreathingMarkState>('idle');

  const [voiceOpen, setVoiceOpen] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [openThinkingId, setOpenThinkingId] = useState<string | null>(null);
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);

  const [voiceTurnId, setVoiceTurnId] = useState<string | null>(null);
  const speakStopRef = useRef<(() => void) | null>(null);

  const [isDictating, setIsDictating] = useState(false);
  const [dictatedText, setDictatedText] = useState('');
  const [dictateSeconds, setDictateSeconds] = useState(0);
  const [dictStatus, setDictStatus] = useState<
    'listening' | 'transcribing' | 'ready' | 'error'
  >('listening');
  const [dictError, setDictError] = useState('');
  const [dictRetryNonce, setDictRetryNonce] = useState(0);

  const activeCancelRef = useRef<AgentCancelToken | null>(null);
  const scrollRef = useRef<ScrollView | null>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deltaTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const waveAnim = useRef(new Animated.Value(0)).current;
  const voiceSettingsRef = useRef(voiceSettings);
  voiceSettingsRef.current = voiceSettings;
  const dictatedTextRef = useRef(dictatedText);
  dictatedTextRef.current = dictatedText;
  const dictStatusRef = useRef(dictStatus);
  dictStatusRef.current = dictStatus;

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', () =>
      setKeyboardVisible(true),
    );
    const hideSub = Keyboard.addListener('keyboardDidHide', () =>
      setKeyboardVisible(false),
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const dictSessionRef = useRef<ListenSession | null>(null);
  const dictFinalRef = useRef<string | null>(null);
  const dictAfterRef = useRef<'insert' | 'send' | null>(null);
  const dictDeliverRef = useRef<(text: string, mode: 'insert' | 'send') => void>(
    () => {},
  );

  useEffect(() => {
    if (!isDictating) {
      setDictateSeconds(0);
      setDictError('');
      setDictStatus('listening');
      dictSessionRef.current?.cancel();
      dictSessionRef.current = null;
      return;
    }

    let active = true;
    speakStopRef.current?.();
    speakStopRef.current = null;
    setSpeakingMsgId(null);
    setDictatedText('');
    setDictError('');
    setDictateSeconds(0);
    setDictStatus('listening');
    dictFinalRef.current = null;
    dictAfterRef.current = null;

    startListening(
      { ...voiceSettingsRef.current, sendOnPause: false },
      {
        onState: s => {
          if (!active) return;
          if (s === 'transcribing') setDictStatus('transcribing');
          else if (s === 'listening') setDictStatus('listening');
        },
        onPartial: t => {
          if (active) setDictatedText(t);
        },
        onFinal: t => {
          if (!active) return;
          dictSessionRef.current = null;
          dictFinalRef.current = t;
          setDictatedText(t);
          setDictStatus('ready');
          const after = dictAfterRef.current;
          if (after) {
            dictDeliverRef.current(t, after);
          }
        },
        onError: msg => {
          if (!active) return;
          dictSessionRef.current = null;
          const after = dictAfterRef.current;
          dictAfterRef.current = null;
          const partial = dictatedTextRef.current.trim();
          if (after && partial) {
            dictDeliverRef.current(partial, after);
            return;
          }
          setDictError(msg);
          setDictStatus('error');
        },
      },
    ).then(session => {
      if (active) {
        dictSessionRef.current = session;
      } else {
        session.cancel();
      }
    });

    return () => {
      active = false;
      dictSessionRef.current?.cancel();
      dictSessionRef.current = null;
    };
  }, [dictRetryNonce, isDictating]);

  useEffect(() => {
    if (!isDictating || dictStatus !== 'listening') {
      waveAnim.setValue(0);
      return;
    }
    const secTimer = setInterval(() => {
      setDictateSeconds(s => s + 1);
    }, 1000);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(waveAnim, {
          toValue: 1,
          duration: 380,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: false,
        }),
        Animated.timing(waveAnim, {
          toValue: 0,
          duration: 380,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: false,
        }),
      ]),
    );
    loop.start();
    return () => {
      clearInterval(secTimer);
      loop.stop();
    };
  }, [dictStatus, isDictating, waveAnim]);

  const scrollToEnd = useCallback(() => {
    if (scrollTimerRef.current) {
      clearTimeout(scrollTimerRef.current);
    }
    scrollTimerRef.current = setTimeout(() => {
      scrollTimerRef.current = null;
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 60);
  }, []);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
      if (deltaTimerRef.current) {
        clearTimeout(deltaTimerRef.current);
        deltaTimerRef.current = null;
      }
    };
  }, []);

  const stopGeneration = useCallback(() => {
    if (activeCancelRef.current) {
      activeCancelRef.current.cancelled = true;
    }
    if (deltaTimerRef.current) {
      clearTimeout(deltaTimerRef.current);
      deltaTimerRef.current = null;
    }
    llamaEngine.stop().catch(() => {});
    setIsBusy(false);
    setMarkState('idle');
    onUpdateSession(session.id, prev =>
      prev.messages.some(m => m.isStreaming)
        ? {
            ...prev,
            messages: prev.messages.map(m =>
              m.isStreaming ? { ...m, isStreaming: false } : m,
            ),
          }
        : prev,
    );
  }, [onUpdateSession, session.id]);

  /** A chat opens at its newest message, however long its cards take to draw. */
  const landAtEndRef = useRef(false);
  const hasMessagesRef = useRef(false);
  hasMessagesRef.current = session.messages.length > 0;
  const keepAtEnd = useCallback(() => {
    if (landAtEndRef.current) scrollRef.current?.scrollToEnd({ animated: false });
  }, []);

  useEffect(() => {
    stopGeneration();
    setShowScrollBottom(false);
    landAtEndRef.current = hasMessagesRef.current;
    keepAtEnd();
    const settled = setTimeout(() => {
      landAtEndRef.current = false;
    }, 900);
    return () => clearTimeout(settled);
  }, [keepAtEnd, session.id, stopGeneration]);

  const executePrompt = useCallback(
    async (
      rawPrompt: string,
      opts?: {
        fromVoice?: boolean;
        /** Editing: replace the user message at this index and all after it. */
        replaceFrom?: number;
        /** Attachments to send instead of the ones waiting in the composer. */
        attachments?: Attachment[];
      },
    ) => {
      const prompt = rawPrompt.trim();
      const atts = opts?.attachments ?? pendingAtts;
      if ((!prompt && atts.length === 0) || isBusy || readingLabel) {
        return;
      }
      Keyboard.dismiss();
      speakStopRef.current?.();
      speakStopRef.current = null;
      setBubbleMenuId(null);
      setEditing(null);
      setWebNext(false);
      setSmartNext(false);
      let replyText = '';

      const targetSessionId = session.id;
      const replaceFrom =
        typeof opts?.replaceFrom === 'number' &&
        opts.replaceFrom >= 0 &&
        opts.replaceFrom < session.messages.length
          ? opts.replaceFrom
          : null;
      const historySnapshot =
        replaceFrom === null ? session.messages : session.messages.slice(0, replaceFrom);
      const userMsg: ChatMessage = {
        id: nextAgentId('msg_u'),
        role: 'user',
        text: prompt,
        timestamp: Date.now(),
        ...(replaceFrom !== null ? { edited: true } : null),
        ...(atts.length ? { attachments: atts } : null),
      };
      const assistantId = nextAgentId('msg_a');
      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        text: '',
        timestamp: Date.now(),
        isStreaming: true,
        toolCalls: [],
        surfaceIds: [],
      };
      setVoiceTurnId(opts?.fromVoice ? assistantId : null);

      onUpdateSession(targetSessionId, prev => {
        const kept =
          replaceFrom === null ? prev.messages : prev.messages.slice(0, replaceFrom);
        return {
          ...prev,
          title:
            kept.length === 0
              ? deriveChatTitle(prompt || atts[0]?.name || defaultAttachmentPrompt(atts))
              : prev.title,
          updatedAt: Date.now(),
          messages: [...kept, userMsg, assistantMsg],
        };
      });

      setInputText('');
      if (!opts?.attachments) setPendingAtts([]);
      setIsBusy(true);
      setMarkState('thinking');
      scrollToEnd();

      const token: AgentCancelToken = { cancelled: false };
      activeCancelRef.current = token;

      let pendingDelta: string | null = null;
      let flushedFirst = false;

      const clearDeltaTimer = () => {
        if (deltaTimerRef.current) {
          clearTimeout(deltaTimerRef.current);
          deltaTimerRef.current = null;
        }
      };

      const flushDelta = () => {
        clearDeltaTimer();
        if (pendingDelta === null || token.cancelled) return;
        const textToCommit = pendingDelta;
        pendingDelta = null;
        onUpdateSession(targetSessionId, prev => ({
          ...prev,
          messages: prev.messages.map(m =>
            m.id === assistantId ? { ...m, text: textToCommit } : m,
          ),
        }));
        scrollToEnd();
      };

      await runAgentTurn(
        prompt,
        historySnapshot,
        {
          // A temporary chat neither reads nor writes memories.
          preferences: session.temporary
            ? { ...preferences, memoryEnabled: false }
            : preferences,
          runtimeConfig,
          toolPolicies,
          chatSummary: session.contextSummary ?? null,
          temporary: !!session.temporary,
          forceWebSearch: webNext,
          attachments: atts.length ? atts : undefined,
          smart: smartNext && smartReady,
          fromVoice: !!opts?.fromVoice,
          isModelLoading: () => modelLoadingRef.current,
        },
        token,
        {
          onToolTraceUpsert: (trace: ToolCallTrace) => {
            setMarkState('acting');
            onUpdateSession(targetSessionId, prev => ({
              ...prev,
              messages: prev.messages.map(m => {
                if (m.id !== assistantId) return m;
                const existing = m.toolCalls ?? [];
                const idx = existing.findIndex(t => t.id === trace.id);
                const nextCalls =
                  idx >= 0
                    ? existing.map(t => (t.id === trace.id ? trace : t))
                    : [...existing, trace];
                return { ...m, toolCalls: nextCalls };
              }),
            }));
            scrollToEnd();
          },
          onTextDelta: fullText => {
            replyText = fullText;
            setMarkState('thinking');
            pendingDelta = fullText;
            if (!flushedFirst && fullText.length > 0) {
              flushedFirst = true;
              flushDelta();
            } else if (!deltaTimerRef.current) {
              deltaTimerRef.current = setTimeout(flushDelta, 50);
            }
          },
          onA2UIMessages: (a2uiMsgs, attachSurfaceId) => {
            flushDelta();
            onUpdateSession(targetSessionId, prev => {
              const nextSurfaces = applyA2UIMessages(prev.surfaces, a2uiMsgs);
              const nextMessages = attachSurfaceId
                ? prev.messages.map(m => {
                    if (m.id !== assistantId) return m;
                    const currentIds = m.surfaceIds ?? [];
                    if (currentIds.includes(attachSurfaceId)) return m;
                    return {
                      ...m,
                      surfaceIds: [...currentIds, attachSurfaceId],
                    };
                  })
                : prev.messages;
              return {
                ...prev,
                surfaces: nextSurfaces,
                messages: nextMessages,
              };
            });
            scrollToEnd();
          },
          onFollowUps: chips => {
            onUpdateSession(targetSessionId, prev => ({
              ...prev,
              messages: prev.messages.map(m =>
                m.id === assistantId ? { ...m, followUps: chips } : m,
              ),
            }));
            scrollToEnd();
          },
          onMemoryNote: note => {
            onUpdateSession(targetSessionId, prev => ({
              ...prev,
              messages: prev.messages.map(m =>
                m.id === assistantId
                  ? { ...m, memoryNotes: [...(m.memoryNotes ?? []), note] }
                  : m,
              ),
            }));
          },
          onContextSummary: summary => {
            onUpdateSession(targetSessionId, prev => ({
              ...prev,
              contextSummary: summary,
            }));
          },
          onSources: sources => {
            onUpdateSession(targetSessionId, prev => ({
              ...prev,
              messages: prev.messages.map(m =>
                m.id === assistantId ? { ...m, sources } : m,
              ),
            }));
          },
          onCloudModel: label => {
            onUpdateSession(targetSessionId, prev => ({
              ...prev,
              messages: prev.messages.map(m =>
                m.id === assistantId ? { ...m, cloudModel: label } : m,
              ),
            }));
          },
          onComplete: () => {
            clearDeltaTimer();
            const committedText = pendingDelta;
            pendingDelta = null;
            onUpdateSession(targetSessionId, prev => ({
              ...prev,
              updatedAt: Date.now(),
              messages: prev.messages.map(m =>
                m.id === assistantId
                  ? {
                      ...m,
                      ...(committedText !== null && !token.cancelled
                        ? { text: committedText }
                        : null),
                      isStreaming: false,
                      durationMs: Date.now() - m.timestamp,
                    }
                  : m,
              ),
            }));
            setIsBusy(false);
            setMarkState('idle');
            activeCancelRef.current = null;
            scrollToEnd();
            // "Always" read replies aloud; voice mode does its own speaking.
            if (
              !opts?.fromVoice &&
              !token.cancelled &&
              voiceSettings.readRepliesAloud &&
              voiceSettings.speakWhen === 'always' &&
              replyText
            ) {
              const handle = speak(replyText, voiceSettings, {
                onDone: () => setSpeakingMsgId(null),
              });
              speakStopRef.current = handle.stop;
              setSpeakingMsgId(assistantId);
            }
          },
        },
      );
    },
    [
      isBusy,
      onUpdateSession,
      pendingAtts,
      preferences,
      readingLabel,
      runtimeConfig,
      smartNext,
      smartReady,
      scrollToEnd,
      session.contextSummary,
      session.id,
      session.messages,
      session.temporary,
      toolPolicies,
      voiceSettings,
      webNext,
    ],
  );

  /** Undo for "Saved to memory" / "Forgot …" under a reply. */
  const handleUndoMemoryNote = useCallback(
    (msgId: string, noteIdx: number) => {
      const msg = session.messages.find(m => m.id === msgId);
      const note = msg?.memoryNotes?.[noteIdx];
      if (!note || note.undone) return;
      if (note.kind === 'saved') {
        MemoryBank.remove(note.item.id);
      } else {
        MemoryBank.restore(note.item);
      }
      onUpdateSession(session.id, prev => ({
        ...prev,
        messages: prev.messages.map(m =>
          m.id === msgId && m.memoryNotes
            ? {
                ...m,
                memoryNotes: m.memoryNotes.map((n, i) =>
                  i === noteIdx ? { ...n, undone: true } : n,
                ),
              }
            : m,
        ),
      }));
    },
    [onUpdateSession, session.id, session.messages],
  );

  // Run a prompt handed over by the assist panel / share sheet. The timer
  // lives in a ref so clearing the pending prompt does not cancel it.
  const pendingRunRef = useRef<string | null>(null);
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const executePromptRef = useRef(executePrompt);
  executePromptRef.current = executePrompt;
  const consumedRef = useRef(onPendingPromptConsumed);
  consumedRef.current = onPendingPromptConsumed;
  useEffect(() => {
    if (!pendingPrompt || isBusy) return;
    if (pendingRunRef.current === pendingPrompt.id) return;
    pendingRunRef.current = pendingPrompt.id;
    const text = pendingPrompt.text;
    const sharedFile = pendingPrompt.sharedFile;
    pendingTimerRef.current = setTimeout(async () => {
      pendingTimerRef.current = null;
      consumedRef.current?.();
      if (sharedFile?.path) {
        const att = await readAttachment(sharedFile, Files);
        executePromptRef.current(
          text || defaultAttachmentPrompt([att]),
          { attachments: [att] },
        );
      } else {
        executePromptRef.current(text);
      }
    }, 250);
  }, [isBusy, pendingPrompt]);
  useEffect(
    () => () => {
      if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
    },
    [],
  );

  const applySurfaceInPlace = useCallback(
    (messages: ReturnType<typeof buildReminderSurface>) => {
      onUpdateSession(session.id, prev => ({
        ...prev,
        surfaces: applyA2UIMessages(prev.surfaces, messages),
      }));
    },
    [onUpdateSession, session.id],
  );

  /** Card buttons that change the card itself rather than start a turn. */
  const handleLocalAction = useCallback(
    async (userAction: A2UIUserAction): Promise<boolean> => {
      const { name, context, surfaceId } = userAction.action;
      const id = String(context.id ?? '');
      switch (name) {
        case 'open_sheet': {
          const sheet = String(context.sheet ?? 'plans') as ActiveSheet;
          onOpenSheet?.(sheet, { add: Boolean(context.add) });
          return true;
        }
        case 'connect_calendar': {
          await requestCalendarAccess();
          onOpenSheet?.('plans');
          return true;
        }
        // Message card: fill To and the number from the phone's contacts.
        case 'pick_contact': {
          try {
            const picked = await DeviceAgent.pickContact();
            if (picked) applySurfaceInPlace(buildDraftRecipientUpdate(surfaceId, picked));
          } catch {
            // Closed or not available: the card stays as it was.
          }
          return true;
        }
        case 'choose_contact_match': {
          const chosen = String(context.value ?? '');
          const numbers = (context.matchNumbers ?? {}) as Record<string, string>;
          const phoneNumber = numbers[chosen];
          if (chosen && phoneNumber) {
            applySurfaceInPlace(buildDraftRecipientUpdate(surfaceId, { name: chosen, phoneNumber }));
          }
          return true;
        }
        case 'reminder_set_repeat': {
          const next = await PlansStore.update(id, {
            repeat: repeatFromLabel(String(context.value ?? 'Once')),
          });
          if (next) applySurfaceInPlace(buildReminderSurface(surfaceId, next));
          return true;
        }
        case 'reminder_change_time': {
          const item = PlansStore.find(id);
          if (item) {
            applySurfaceInPlace(
              buildReminderSurface(surfaceId, item, { mode: 'pick_time' }),
            );
          }
          return true;
        }
        case 'reminder_set_time': {
          const preset = String(context.preset ?? 'keep');
          const item = PlansStore.find(id);
          if (!item) return true;
          const next =
            preset === 'keep'
              ? item
              : await PlansStore.update(id, {
                  dueAt: presetTime(
                    preset as Parameters<typeof presetTime>[0],
                  ),
                  done: false,
                });
          if (next) applySurfaceInPlace(buildReminderSurface(surfaceId, next));
          return true;
        }
        case 'reminder_undo': {
          const item = PlansStore.find(id);
          await PlansStore.remove(id);
          if (item) {
            applySurfaceInPlace(
              buildReminderSurface(surfaceId, item, { mode: 'removed' }),
            );
          }
          return true;
        }
        default:
          return false;
      }
    },
    [applySurfaceInPlace, onOpenSheet],
  );

  const handleSurfaceAction = useCallback(
    async (userAction: A2UIUserAction, opts?: { fromVoice?: boolean }) => {
      if (await handleLocalAction(userAction)) {
        return;
      }
      if (isBusy) {
        return;
      }

      const targetSessionId = session.id;
      const assistantId = nextAgentId('msg_a');
      // Answered by voice ("yes, call"): voice mode speaks how it went.
      setVoiceTurnId(opts?.fromVoice ? assistantId : null);
      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        text: '',
        timestamp: Date.now(),
        isStreaming: true,
        toolCalls: [],
        surfaceIds: [],
      };

      onUpdateSession(targetSessionId, prev => ({
        ...prev,
        updatedAt: Date.now(),
        messages: [...prev.messages, assistantMsg],
      }));

      setIsBusy(true);
      setMarkState('acting');
      scrollToEnd();

      const token: AgentCancelToken = { cancelled: false };
      activeCancelRef.current = token;

      await handleAgentA2UIAction(
        userAction,
        { preferences, runtimeConfig, toolPolicies },
        token,
        {
          onToolTraceUpsert: trace => {
            onUpdateSession(targetSessionId, prev => ({
              ...prev,
              messages: prev.messages.map(m => {
                if (m.id !== assistantId) return m;
                const existing = m.toolCalls ?? [];
                const idx = existing.findIndex(t => t.id === trace.id);
                const nextCalls =
                  idx >= 0
                    ? existing.map(t => (t.id === trace.id ? trace : t))
                    : [...existing, trace];
                return { ...m, toolCalls: nextCalls };
              }),
            }));
            scrollToEnd();
          },
          onTextDelta: fullText => {
            onUpdateSession(targetSessionId, prev => ({
              ...prev,
              messages: prev.messages.map(m =>
                m.id === assistantId ? { ...m, text: fullText } : m,
              ),
            }));
            scrollToEnd();
          },
          onA2UIMessages: (a2uiMsgs, attachSurfaceId) => {
            onUpdateSession(targetSessionId, prev => {
              const nextSurfaces = applyA2UIMessages(prev.surfaces, a2uiMsgs);
              const nextMessages = attachSurfaceId
                ? prev.messages.map(m => {
                    if (m.id !== assistantId) return m;
                    const currentIds = m.surfaceIds ?? [];
                    if (currentIds.includes(attachSurfaceId)) return m;
                    return {
                      ...m,
                      surfaceIds: [...currentIds, attachSurfaceId],
                    };
                  })
                : prev.messages;
              return {
                ...prev,
                surfaces: nextSurfaces,
                messages: nextMessages,
              };
            });
            scrollToEnd();
          },
          onFollowUps: chips => {
            onUpdateSession(targetSessionId, prev => ({
              ...prev,
              messages: prev.messages.map(m =>
                m.id === assistantId ? { ...m, followUps: chips } : m,
              ),
            }));
            scrollToEnd();
          },
          onComplete: () => {
            onUpdateSession(targetSessionId, prev => ({
              ...prev,
              updatedAt: Date.now(),
              messages: prev.messages.map(m =>
                m.id === assistantId
                  ? {
                      ...m,
                      isStreaming: false,
                      durationMs: Date.now() - m.timestamp,
                    }
                  : m,
              ),
            }));
            setIsBusy(false);
            setMarkState('idle');
            activeCancelRef.current = null;
            scrollToEnd();
          },
        },
      );
    },
    [
      handleLocalAction,
      isBusy,
      onUpdateSession,
      preferences,
      runtimeConfig,
      scrollToEnd,
      session.id,
      toolPolicies,
    ],
  );

  const handleSurfaceDataChange = useCallback(
    (surfaceId: string, path: string, value: unknown) => {
      onUpdateSession(session.id, prev => {
        const target = prev.surfaces[surfaceId];
        if (!target) return prev;
        return {
          ...prev,
          surfaces: {
            ...prev.surfaces,
            [surfaceId]: {
              ...target,
              dataModel: setByPointer(target.dataModel, path, value),
              lastUpdated: Date.now(),
            },
          },
        };
      });
    },
    [onUpdateSession, session.id],
  );

  const handleCopyMessage = (msgId: string, text: string) => {
    DeviceAgent.setClipboard(text).catch(() => {});
    setCopiedMsgId(msgId);
    setTimeout(() => {
      setCopiedMsgId(curr => (curr === msgId ? null : curr));
    }, 1800);
  };

  const handleSpeakMessage = (msgId: string, text: string) => {
    speakStopRef.current?.();
    speakStopRef.current = null;
    if (speakingMsgId === msgId) {
      setSpeakingMsgId(null);
      return;
    }
    const handle = speak(text, voiceSettings, {
      onDone: () => setSpeakingMsgId(curr => (curr === msgId ? null : curr)),
    });
    speakStopRef.current = handle.stop;
    setSpeakingMsgId(msgId);
  };

  const startEditing = (
    msgId: string,
    index: number,
    text: string,
    atts?: Attachment[],
  ) => {
    if (isBusy) return;
    setBubbleMenuId(null);
    setEditing({ msgId, index });
    setInputText(text);
    // The edited message keeps what it had attached (remove a chip to drop it).
    setPendingAtts(atts ?? []);
    setTimeout(() => inputRef.current?.focus(), 60);
  };

  const handleAttach = async (kind: 'camera' | 'photo' | 'file') => {
    if (!Files.isAvailable() || readingLabel) return;
    if (pendingAtts.length >= 4) {
      Alert.alert('Up to 4 at a time', 'Send these first, then add more.');
      return;
    }
    let picked: PickedFile;
    try {
      picked =
        kind === 'camera'
          ? await Files.takePhoto()
          : kind === 'photo'
          ? await Files.pickImage()
          : await Files.pickDocument();
    } catch (e) {
      if (!isCancel(e)) {
        Alert.alert('Couldn’t attach it', (e as Error)?.message ?? 'Try again.');
      }
      return;
    }
    setReadingLabel(
      picked.kind === 'image'
        ? 'Reading the photo…'
        : picked.kind === 'pdf'
        ? 'Reading the PDF…'
        : 'Reading the file…',
    );
    const att = await readAttachment(picked, Files);
    setReadingLabel(null);
    setPendingAtts(prev => [...prev, att]);
  };

  const removePending = (id: string) => {
    setPendingAtts(prev => prev.filter(a => a.id !== id));
  };

  const handleRetryMessage = (assistantIdx: number) => {
    if (isBusy) return;
    for (let i = assistantIdx - 1; i >= 0; i -= 1) {
      if (session.messages[i].role === 'user') {
        executePrompt(session.messages[i].text, {
          attachments: session.messages[i].attachments ?? [],
        });
        return;
      }
    }
  };

  const handleScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    const distanceFromBottom =
      contentSize.height - (contentOffset.y + layoutMeasurement.height);
    setShowScrollBottom(distanceFromBottom > 140);
  };

  dictDeliverRef.current = (text: string, mode: 'insert' | 'send') => {
    setIsDictating(false);
    const clean = text.trim();
    if (!clean) return;
    if (mode === 'send') {
      executePrompt(clean);
    } else {
      setInputText(prev => (prev ? `${prev} ${clean}` : clean));
    }
  };

  const finishDictation = (mode: 'insert' | 'send') => {
    if (dictStatusRef.current === 'transcribing') return;
    if (dictFinalRef.current !== null) {
      dictDeliverRef.current(dictFinalRef.current, mode);
      return;
    }
    if (dictStatusRef.current === 'error') {
      const partial = dictatedTextRef.current.trim();
      if (partial) dictDeliverRef.current(partial, mode);
      return;
    }
    // Still listening: stop now and use the text once it is ready.
    if (dictSessionRef.current && dictStatusRef.current === 'listening') {
      dictAfterRef.current = mode;
      setDictStatus('transcribing');
      dictSessionRef.current.finish();
    } else if (dictatedTextRef.current.trim()) {
      dictDeliverRef.current(dictatedTextRef.current, mode);
    }
  };

  const acceptDictationIntoBox = () => finishDictation('insert');
  const sendDictationNow = () => finishDictation('send');

  const hasSendText = inputText.trim().length > 0;
  const isEmpty = session.messages.length === 0;
  const displayName = preferences.displayName.trim() || 'there';
  const loadingPct =
    modelLoading && modelLoading.progress > 0
      ? ` ${Math.min(99, Math.round(modelLoading.progress * 100))}%`
      : '…';
  const modelName = modelLoading?.name ?? loadedModelName ?? 'Basic mode';
  const modelLabel = modelLoading
    ? `Loading ${modelLoading.name}${loadingPct}`
    : loadedModelName
    ? `${loadedModelName} · on-device`
    : 'Basic mode · no AI model';
  const proactiveLook = PROACTIVE_LOOK[proactiveSummary.kind ?? 'ready'];
  const lastAssistantIdx = session.messages.reduce(
    (acc, m, i) => (m.role === 'assistant' ? i : acc),
    -1,
  );
  const formattedDictTime = `0:${String(dictateSeconds).padStart(2, '0')}`;

  const voiceMsg = voiceTurnId
    ? session.messages.find(m => m.id === voiceTurnId)
    : undefined;
  const lastVoiceReply = voiceMsg
    ? {
        id: voiceMsg.id,
        text: voiceMsg.text,
        done: !voiceMsg.isStreaming,
        hasCard: (voiceMsg.surfaceIds?.length ?? 0) > 0,
      }
    : null;

  /** The user is about to ask: let the model read this chat meanwhile. */
  const readChatEarly = () => {
    if (isBusy || isEmpty || !llamaEngine.isLoaded()) return;
    const start = chatWarmUp(
      session.temporary ? { ...preferences, memoryEnabled: false } : preferences,
      !!session.temporary,
      session.messages,
      session.contextSummary,
      runtimeConfig.contextLength,
    );
    if (start) llamaEngine.warmUp?.(start);
  };

  /** Voice mode: "yes" / "no" answers the last card; anything else is a question. */
  const handleVoicePrompt = (prompt: string): boolean => {
    if (isBusy || readingLabel) return false;
    const answer = parseYesNo(prompt);
    if (answer && voiceMsg?.surfaceIds?.length) {
      for (const sid of voiceMsg.surfaceIds) {
        const act = voiceCardAction(session.surfaces?.[sid], answer);
        if (act) {
          handleSurfaceAction(act, { fromVoice: true });
          return true;
        }
      }
    }
    executePrompt(prompt, { fromVoice: true });
    return true;
  };

  // Voice mode: what Dex is doing now, and the reply's card.
  const voiceTraces = voiceMsg?.toolCalls ?? [];
  const voiceActivity = voiceTraces.length ? stepLabel(voiceTraces[voiceTraces.length - 1]) : null;
  const voiceCard =
    voiceMsg && !voiceMsg.isStreaming && voiceMsg.surfaceIds?.length
      ? voiceMsg.surfaceIds.map(sid => {
          const surface = session.surfaces?.[sid];
          return surface ? (
            <A2UISurfaceView
              key={sid}
              surface={surface}
              showInspectorToggle={false}
              onAction={a => handleSurfaceAction(a, { fromVoice: true })}
              onDataChange={handleSurfaceDataChange}
            />
          ) : null;
        })
      : null;

  const GlanceIcon = proactiveLook.icon;
  const runGlance = () => {
    if (proactiveSummary.kind === 'plans' && onOpenSheet) {
      onOpenSheet('plans');
    } else {
      executePrompt(proactiveSummary.actionPrompt);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      {/* Top bar */}
      <View style={styles.topBar}>
        {!isTablet ? (
          <TouchableOpacity
            accessibilityLabel="Open chat history and menu"
            activeOpacity={0.78}
            style={styles.iconBtn}
            onPress={onOpenDrawer}>
            <Menu size={20} color={colors.textPrimary} />
          </TouchableOpacity>
        ) : null}

        {isEmpty ? (
          <View style={styles.topCenter}>
            <TouchableOpacity
              accessibilityLabel={`AI model: ${modelLabel}. ${
                loadedModelName || modelLoading ? 'Change model' : 'Load an AI model'
              }`}
              activeOpacity={0.78}
              style={styles.modelPill}
              onPress={onOpenModels}>
              <View
                style={[
                  styles.liveDot,
                  !loadedModelName && styles.nativeDot,
                  !!modelLoading && styles.loadingDot,
                ]}
              />
              <Text style={styles.modelPillText} numberOfLines={1}>
                {modelName}
              </Text>
              <View style={styles.modelPillDivider} />
              <Text style={styles.modelPillHint} numberOfLines={1}>
                {modelLoading ? `Loading${loadingPct}` : loadedModelName ? 'On-device' : 'Load AI'}
              </Text>
              <ChevronDown size={14} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity
            accessibilityLabel={`${session.title}. ${modelLabel}. Change model`}
            activeOpacity={0.78}
            style={styles.threadHeaderCenter}
            onPress={onOpenModels}>
            <Text style={styles.threadHeaderTitle} numberOfLines={1}>
              {session.title}
            </Text>
            <View style={styles.threadHeaderSubRow}>
              <View
                style={[
                  styles.liveDot,
                  !loadedModelName && styles.nativeDot,
                  !!modelLoading && styles.loadingDot,
                ]}
              />
              <Text style={styles.threadHeaderSub} numberOfLines={1}>
                {modelLabel}
              </Text>
              <ChevronDown size={12} color={colors.textMuted} />
            </View>
          </TouchableOpacity>
        )}

        {onOpenSheet ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={
              plansLeftToday ? `Plans, ${plansLeftToday} left today` : 'Plans and to-dos'
            }
            activeOpacity={0.78}
            style={styles.iconBtn}
            onPress={() => onOpenSheet('plans')}>
            <ListTodo size={19} color={colors.textPrimary} />
            {plansLeftToday ? (
              <View style={styles.plansBadge}>
                <Text style={styles.plansBadgeText}>
                  {plansLeftToday > 9 ? '9+' : plansLeftToday}
                </Text>
              </View>
            ) : null}
          </TouchableOpacity>
        ) : null}

        {isBusy ? (
          <TouchableOpacity
            accessibilityLabel="Stop response"
            activeOpacity={0.8}
            style={styles.stopPill}
            onPress={stopGeneration}>
            <Square
              size={10}
              color={colors.statusDanger}
              fill={colors.statusDanger}
            />
            <Text style={styles.stopText}>Stop</Text>
          </TouchableOpacity>
        ) : isEmpty && !session.temporary && onOpenSheet ? null : ( // already a new chat
          <TouchableOpacity
            accessibilityLabel="New chat"
            activeOpacity={0.78}
            style={styles.iconBtn}
            onPress={() => {
              stopGeneration();
              onNewChat();
            }}>
            <SquarePen size={18} color={colors.textPrimary} />
          </TouchableOpacity>
        )}
      </View>

      {/* Main canvas */}
      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          isTablet && styles.tabletColumn,
          isEmpty && styles.scrollContentEmpty,
        ]}
        keyboardShouldPersistTaps="handled"
        onScroll={handleScroll}
        onContentSizeChange={keepAtEnd}
        onScrollBeginDrag={() => {
          landAtEndRef.current = false;
        }}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}>
        {isEmpty ? (
          <View style={styles.heroWrap}>
            <BreathingMark state={markState} size={104} />
            <View style={styles.greetingBlock}>
              <Text style={styles.dateEyebrow}>{getDateEyebrow()}</Text>
              <Text style={styles.greetingText}>
                {getTimeGreeting()},{' '}
                <Text style={styles.greetingName}>{displayName}</Text>
              </Text>
            </View>
            {session.temporary ? (
              <View style={styles.tempCard} accessibilityRole="summary">
                <Ghost size={18} color={tints.pink.fg} />
                <Text style={styles.tempCardText}>
                  <Text style={styles.tempCardTitle}>Temporary chat</Text>
                  {'\n'}Not saved, doesn’t use or add memories, and won’t show in your history.
                </Text>
              </View>
            ) : (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`${proactiveSummary.title}. ${proactiveSummary.actionLabel}`}
              activeOpacity={0.8}
              style={styles.glancePill}
              onPress={runGlance}>
              <View
                style={[
                  styles.glanceIcon,
                  { backgroundColor: tints[proactiveLook.tint].bg },
                ]}>
                <GlanceIcon size={15} color={tints[proactiveLook.tint].fg} />
              </View>
              <Text style={styles.glanceText} numberOfLines={1}>
                {proactiveSummary.title}
              </Text>
              <ChevronRight size={16} color={colors.textMuted} />
            </TouchableOpacity>
            )}
          </View>
        ) : (
          <View style={styles.chatList}>
            {session.temporary ? (
              <View style={styles.tempBanner}>
                <Ghost size={14} color={tints.pink.fg} />
                <Text style={styles.tempBannerText}>
                  Temporary chat · not saved, no memory
                </Text>
              </View>
            ) : null}
            {session.messages.map((msg, idx) => {
              if (msg.role === 'user') {
                const menuOpen = bubbleMenuId === msg.id;
                const beingEdited = editing?.msgId === msg.id;
                return (
                  <View key={msg.id} style={styles.userBubbleWrap}>
                    {msg.attachments?.length ? (
                      <SentAttachments attachments={msg.attachments} />
                    ) : null}
                    {msg.text ? (
                    <Pressable
                      accessibilityRole="text"
                      accessibilityHint="Long-press to copy or edit"
                      accessibilityActions={[
                        { name: 'copy', label: 'Copy message' },
                        { name: 'edit', label: 'Edit message' },
                      ]}
                      onAccessibilityAction={e => {
                        if (e.nativeEvent.actionName === 'copy') {
                          handleCopyMessage(msg.id, msg.text);
                        } else if (e.nativeEvent.actionName === 'edit') {
                          startEditing(msg.id, idx, msg.text, msg.attachments);
                        }
                      }}
                      delayLongPress={320}
                      onLongPress={() => setBubbleMenuId(curr => (curr === msg.id ? null : msg.id))}
                      style={({ pressed }) => [
                        styles.userBubble,
                        (pressed || menuOpen || beingEdited) && styles.userBubbleActive,
                      ]}>
                      <Text style={styles.userBubbleText}>{msg.text}</Text>
                    </Pressable>
                    ) : null}
                    {msg.edited && !menuOpen ? (
                      <Text style={styles.editedTag}>Edited</Text>
                    ) : null}
                    {menuOpen ? (
                      <View style={styles.bubbleMenu}>
                        <TouchableOpacity
                          accessibilityRole="button"
                          activeOpacity={0.75}
                          style={styles.msgActionBtn}
                          onPress={() => {
                            handleCopyMessage(msg.id, msg.text);
                            setBubbleMenuId(null);
                          }}>
                          <Copy size={14} color={colors.textMuted} />
                          <Text style={styles.msgActionText}>Copy</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          accessibilityRole="button"
                          disabled={isBusy}
                          activeOpacity={0.75}
                          style={[styles.msgActionBtn, isBusy && styles.dimmed]}
                          onPress={() => startEditing(msg.id, idx, msg.text, msg.attachments)}>
                          <Pencil size={14} color={colors.textMuted} />
                          <Text style={styles.msgActionText}>Edit</Text>
                        </TouchableOpacity>
                      </View>
                    ) : null}
                  </View>
                );
              }

              const isCopied = copiedMsgId === msg.id;
              const isSpeaking = speakingMsgId === msg.id;
              const showFollowUps =
                idx === lastAssistantIdx &&
                !msg.isStreaming &&
                Array.isArray(msg.followUps) &&
                msg.followUps.length > 0;
              const metaLabel = msg.isStreaming
                ? (msg.toolCalls ?? []).some(t => t.status === 'running')
                  ? 'working…'
                  : 'thinking…'
                : typeof msg.durationMs === 'number'
                ? `${(msg.durationMs / 1000).toFixed(1)} s`
                : '';

              return (
                <View key={msg.id} style={styles.assistantTurn}>
                  <View style={styles.agentHeader}>
                    <BreathingMark
                      size={22}
                      animated={!!msg.isStreaming}
                      state={msg.isStreaming ? 'thinking' : 'idle'}
                    />
                    <Text style={styles.agentName}>Dex</Text>
                    {msg.cloudModel ? (
                      <View
                        style={styles.cloudTag}
                        accessibilityLabel={`Answered by ${msg.cloudModel} in the cloud`}>
                        <Sparkles size={11} color={colors.accentBright} />
                        <Text style={styles.cloudTagText}>{msg.cloudModel}</Text>
                      </View>
                    ) : null}
                    {metaLabel ? (
                      <Text style={styles.agentMeta}>· {metaLabel}</Text>
                    ) : null}
                  </View>

                  {msg.toolCalls && msg.toolCalls.length > 0 ? (
                    <StepTimelinePill traces={msg.toolCalls} />
                  ) : null}

                  {msg.text ? (
                    <AssistantBody
                      text={msg.text}
                      streaming={!!msg.isStreaming}
                      sources={msg.sources}
                      thinkingOpen={openThinkingId === msg.id}
                      onToggleThinking={() =>
                        setOpenThinkingId(curr => (curr === msg.id ? null : msg.id))
                      }
                    />
                  ) : msg.isStreaming &&
                    (!msg.toolCalls || msg.toolCalls.length === 0) ? (
                    <View style={styles.thinkingRow}>
                      <View style={styles.thinkingDots}>
                        <View style={styles.thinkingDot} />
                        <View style={[styles.thinkingDot, styles.dotMid]} />
                        <View style={[styles.thinkingDot, styles.dotEnd]} />
                      </View>
                      <Text style={styles.thinkingText}>
                        {modelLoading ? `Loading your AI model${loadingPct}` : 'Thinking…'}
                      </Text>
                    </View>
                  ) : null}

                  {msg.surfaceIds?.map(sid => {
                    const surface: A2UISurface | undefined =
                      session.surfaces[sid];
                    if (!surface) return null;
                    return (
                      <A2UISurfaceView
                        key={sid}
                        surface={surface}
                        showInspectorToggle={false}
                        onAction={handleSurfaceAction}
                        onDataChange={handleSurfaceDataChange}
                      />
                    );
                  })}

                  {msg.memoryNotes?.map((note, noteIdx) => {
                    const verb =
                      note.kind === 'saved'
                        ? note.undone
                          ? 'Not saved'
                          : 'Saved to memory'
                        : note.undone
                        ? 'Kept in memory'
                        : 'Forgot';
                    return (
                      <View
                        key={`${note.item.id}_${noteIdx}`}
                        style={[
                          styles.memoryNote,
                          note.undone && styles.memoryNoteUndone,
                        ]}>
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityLabel={`${verb}: ${note.item.text}. Open memories`}
                          activeOpacity={0.75}
                          style={styles.memoryNoteMain}
                          onPress={() => onOpenPersonalize('memory')}>
                          <Brain
                            size={15}
                            color={
                              note.undone ? colors.textMuted : colors.accentBright
                            }
                          />
                          <Text style={styles.memoryNoteText} numberOfLines={2}>
                            <Text
                              style={[
                                styles.memoryNoteVerb,
                                note.undone && styles.memoryNoteVerbUndone,
                              ]}>
                              {verb}
                            </Text>
                            {`  ${note.item.text}`}
                          </Text>
                        </TouchableOpacity>
                        {!note.undone ? (
                          <TouchableOpacity
                            accessibilityRole="button"
                            accessibilityLabel={
                              note.kind === 'saved'
                                ? 'Undo, don’t remember this'
                                : 'Undo, keep this memory'
                            }
                            activeOpacity={0.75}
                            hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                            style={styles.memoryUndo}
                            onPress={() => handleUndoMemoryNote(msg.id, noteIdx)}>
                            <Text style={styles.memoryUndoText}>Undo</Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    );
                  })}

                  {!msg.isStreaming && msg.sources && msg.sources.length > 0 ? (
                    <SourcesRow sources={msg.sources} />
                  ) : null}

                  {!msg.isStreaming && msg.text ? (
                    <View style={styles.msgActionsRow}>
                      <TouchableOpacity
                        accessibilityLabel="Copy reply"
                        activeOpacity={0.75}
                        style={[
                          styles.msgActionBtn,
                          isCopied && styles.msgActionBtnActive,
                        ]}
                        onPress={() => handleCopyMessage(msg.id, markdownToPlain(msg.text))}>
                        {isCopied ? (
                          <Check size={14} color={colors.statusLive} />
                        ) : (
                          <Copy size={14} color={colors.textMuted} />
                        )}
                        <Text
                          style={[
                            styles.msgActionText,
                            isCopied && styles.msgActionTextActive,
                          ]}>
                          {isCopied ? 'Copied' : 'Copy'}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        accessibilityLabel="Retry this reply"
                        activeOpacity={0.75}
                        style={styles.msgActionBtn}
                        onPress={() => handleRetryMessage(idx)}>
                        <RotateCcw size={14} color={colors.textMuted} />
                        <Text style={styles.msgActionText}>Retry</Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        accessibilityLabel={
                          isSpeaking ? 'Stop reading aloud' : 'Read reply aloud'
                        }
                        activeOpacity={0.75}
                        style={[
                          styles.msgActionBtn,
                          isSpeaking && styles.msgActionBtnActive,
                        ]}
                        onPress={() => handleSpeakMessage(msg.id, msg.text)}>
                        <Volume2
                          size={14}
                          color={
                            isSpeaking ? colors.accentBright : colors.textMuted
                          }
                        />
                        <Text
                          style={[
                            styles.msgActionText,
                            isSpeaking && styles.msgActionTextActive,
                          ]}>
                          {isSpeaking ? 'Speaking…' : 'Speak'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}

                  {showFollowUps ? (
                    <View style={styles.followUpWrap}>
                      {msg.followUps!.map(chip => (
                        <TouchableOpacity
                          key={chip}
                          activeOpacity={0.8}
                          style={styles.followUpChip}
                          onPress={() => executePrompt(chip)}>
                          <CornerDownRight
                            size={13}
                            color={colors.accentBright}
                          />
                          <Text style={styles.followUpText}>{chip}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Floating scroll-to-bottom button */}
      {!isEmpty && showScrollBottom ? (
        <View pointerEvents="box-none" style={styles.scrollBottomWrap}>
          <TouchableOpacity
            accessibilityLabel="Scroll to bottom"
            style={styles.scrollBottomBtn}
            onPress={scrollToEnd}>
            <ArrowDown size={17} color={colors.textPrimary} />
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Thumb-zone quick actions + composer */}
      <View
        style={[
          styles.bottomZone,
          isTablet && styles.tabletColumn,
          {
            paddingBottom: keyboardVisible
              ? spacing.sm
              : Math.max(bottomInset, spacing.sm) + 4,
          },
        ]}>
        {!isDictating ? (
          <ModelLoadingCard
            loading={modelLoading}
            loadedModelName={loadedModelName}
            onOpenModels={onOpenModels}
          />
        ) : null}
        {isEmpty && !isDictating && !keyboardVisible ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={styles.suggestScroll}
            contentContainerStyle={styles.suggestRow}>
            {SUGGESTIONS.map(sug => {
              const SugIcon = sug.icon;
              return (
                <TouchableOpacity
                  key={sug.label}
                  accessibilityRole="button"
                  activeOpacity={0.8}
                  style={styles.suggestChip}
                  onPress={() =>
                    sug.sheet && onOpenSheet
                      ? onOpenSheet(sug.sheet, { add: true })
                      : sug.prompt
                        ? executePrompt(sug.prompt)
                        : undefined
                  }>
                  <SugIcon size={15} color={tints[sug.tint].fg} />
                  <Text style={styles.suggestText}>{sug.label}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        ) : null}

        {editing || webNext || smartNext || pendingAtts.length > 0 || readingLabel ? (
          <View style={styles.trayRow}>
            {smartNext && smartLabel ? (
              <TrayPill
                icon={Sparkles}
                label={smartLabel}
                hint="This message goes to Claude in the cloud"
                onRemove={() => setSmartNext(false)}
              />
            ) : null}
            {pendingAtts.map(a => (
              <AttachmentChip
                key={a.id}
                attachment={a}
                onRemove={() => removePending(a.id)}
              />
            ))}
            {readingLabel ? <ReadingChip label={readingLabel} /> : null}
            {webNext ? (
              <TrayPill
                icon={Globe}
                label="Web search"
                hint="Only the search words leave your phone"
                onRemove={() => setWebNext(false)}
              />
            ) : null}
            {editing ? (
            <View style={styles.editBanner}>
              <Pencil size={14} color={colors.accentBright} />
              <Text style={styles.editBannerText}>
                Editing your message. Sending replaces the reply after it.
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Cancel editing"
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                onPress={() => {
                  setEditing(null);
                  setInputText('');
                  setPendingAtts([]);
                }}>
                <X size={16} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            ) : null}
          </View>
        ) : null}

        {isDictating ? (
          <View style={[styles.composerBar, styles.composerBarFocused]}>
            <TouchableOpacity
              accessibilityLabel="Cancel dictation"
              style={styles.roundBtn}
              onPress={() => setIsDictating(false)}>
              <X size={18} color={colors.textSecondary} />
            </TouchableOpacity>

            <Pressable
              style={styles.dictCenter}
              onPress={() => {
                if (dictStatus === 'error') {
                  setDictRetryNonce(n => n + 1);
                }
              }}>
              <View style={styles.dictWaveRow}>
                {[0.4, 0.85, 0.6, 1, 0.7, 0.9, 0.5, 0.75].map((m, i) => {
                  const h = waveAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [4 + (i % 3) * 2, 7 + m * 14],
                  });
                  return (
                    <Animated.View
                      key={i}
                      style={[
                        styles.dictWaveBar,
                        { height: dictStatus === 'listening' ? h : 4 },
                        dictStatus !== 'listening' && styles.dimmed,
                      ]}
                    />
                  );
                })}
                <Text style={styles.dictTimer}>{formattedDictTime}</Text>
              </View>
              <Text
                style={[
                  styles.dictPreview,
                  dictStatus === 'error' && styles.dictErrorText,
                ]}
                numberOfLines={1}>
                {dictStatus === 'transcribing'
                  ? 'Transcribing…'
                  : dictStatus === 'error'
                    ? `${dictError} Tap to retry`
                    : dictatedText || 'Listening…'}
              </Text>
            </Pressable>

            {dictStatus === 'error' ? (
              <TouchableOpacity
                accessibilityLabel="Retry dictation"
                style={styles.roundBtn}
                onPress={() => setDictRetryNonce(n => n + 1)}>
                <Mic size={18} color={colors.accentBright} />
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              accessibilityLabel="Insert dictated text"
              disabled={
                dictStatus === 'transcribing' ||
                (dictStatus === 'error' && !dictatedText.trim())
              }
              style={[
                styles.roundBtn,
                (dictStatus === 'transcribing' ||
                  (dictStatus === 'error' && !dictatedText.trim())) &&
                  styles.dimmed,
              ]}
              onPress={acceptDictationIntoBox}>
              <Check size={18} color={colors.textPrimary} />
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityLabel="Send dictated command"
              disabled={
                dictStatus === 'transcribing' ||
                (dictStatus === 'error' && !dictatedText.trim())
              }
              style={[
                styles.sendBtn,
                dictStatus === 'transcribing' ||
                (dictStatus === 'error' && !dictatedText.trim())
                  ? styles.sendBtnDisabled
                  : styles.sendBtnActive,
              ]}
              onPress={sendDictationNow}>
              <ArrowUp
                size={19}
                color={
                  dictStatus === 'transcribing' ||
                  (dictStatus === 'error' && !dictatedText.trim())
                    ? colors.textMuted
                    : colors.onAccent
                }
                strokeWidth={2.5}
              />
            </TouchableOpacity>
          </View>
        ) : (
          <View
            style={[
              styles.composerBar,
              inputFocused && styles.composerBarFocused,
            ]}>
            <TouchableOpacity
              accessibilityLabel="Quick actions"
              activeOpacity={0.78}
              style={styles.roundBtn}
              onPress={() => setPlusOpen(true)}>
              <Plus size={20} color={colors.textPrimary} />
            </TouchableOpacity>

            <TextInput
              ref={inputRef}
              style={styles.input}
              value={inputText}
              onChangeText={setInputText}
              onFocus={() => {
                setInputFocused(true);
                readChatEarly();
              }}
              onBlur={() => setInputFocused(false)}
              placeholder={
                isEmpty ? 'Ask Dex anything…' : 'Reply or ask a follow-up…'
              }
              placeholderTextColor={colors.textMuted}
              selectionColor={colors.accentBright}
              cursorColor={colors.accentBright}
              multiline
              maxLength={1000}
            />

            <TouchableOpacity
              accessibilityLabel="Dictate"
              activeOpacity={0.78}
              style={styles.micBtn}
              onPress={() => setIsDictating(true)}>
              <Mic size={19} color={colors.textSecondary} />
            </TouchableOpacity>

            {hasSendText || pendingAtts.length > 0 ? (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Send message"
                disabled={isBusy || !!readingLabel}
                activeOpacity={0.82}
                style={[
                  styles.sendBtn,
                  !isBusy && !readingLabel ? styles.sendBtnActive : styles.sendBtnDisabled,
                ]}
                onPress={() =>
                  executePrompt(inputText, editing ? { replaceFrom: editing.index } : undefined)
                }>
                <ArrowUp
                  size={19}
                  color={!isBusy && !readingLabel ? colors.onAccent : colors.textMuted}
                  strokeWidth={2.5}
                />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Voice mode"
                disabled={isBusy}
                activeOpacity={0.82}
                style={[
                  styles.sendBtn,
                  !isBusy ? styles.sendBtnActive : styles.sendBtnDisabled,
                ]}
                onPress={() => {
                  speakStopRef.current?.();
                  speakStopRef.current = null;
                  setSpeakingMsgId(null);
                  setIsDictating(false);
                  setVoiceTurnId(null);
                  setVoiceOpen(true);
                  readChatEarly();
                }}>
                <AudioLines
                  size={19}
                  color={!isBusy ? colors.onAccent : colors.textMuted}
                  strokeWidth={2.3}
                />
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>

      <VoiceOverlay
        visible={voiceOpen}
        voiceSettings={voiceSettings}
        onClose={() => setVoiceOpen(false)}
        onSubmitPrompt={handleVoicePrompt}
        onStopAgent={stopGeneration}
        onOpenVoiceSettings={() => {
          setVoiceOpen(false);
          onOpenSheet?.('voice');
        }}
        lastReply={lastVoiceReply}
        agentBusy={isBusy}
        modelName={modelLoading ? modelLabel : loadedModelName}
        activity={voiceActivity}
        card={voiceCard}
      />

      <ComposerPlusSheet
        visible={plusOpen}
        responseStyle={preferences.responseStyle}
        onSelectStyle={onSelectStyle}
        onClose={() => setPlusOpen(false)}
        onRunPrompt={prompt => executePrompt(prompt)}
        onOpenGallery={onOpenGallery}
        routines={preferences.routines}
        activeRoutineId={preferences.activeRoutineId}
        onPickRoutine={routine => {
          onSelectRoutine(routine.id);
          if (routine.samplePrompt && routine.id !== 'assistant') {
            executePrompt(routine.samplePrompt);
          }
        }}
        onNewRoutine={() => onOpenPersonalize('routines')}
        onOpenPlans={onOpenSheet ? () => onOpenSheet('plans') : undefined}
        onAddReminder={
          onOpenSheet ? () => onOpenSheet('plans', { add: true }) : undefined
        }
        onTemporaryChat={onNewTemporaryChat}
        temporaryActive={!!session.temporary}
        webSearchOn={webNext}
        onToggleWebSearch={() => setWebNext(v => !v)}
        onAttach={Files.isAvailable() ? handleAttach : undefined}
        smartOn={smartNext}
        smartLabel={smartLabel}
        onToggleSmart={smartReady ? () => setSmartNext(v => !v) : undefined}
        onSetupSmart={onOpenSheet ? () => onOpenSheet('models') : undefined}
      />
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  flexOne: {
    flex: 1,
    minWidth: 0,
  },

  // Top bar
  topBar: {
    height: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: spacing.lg,
  },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plansBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FBBF24',
  },
  plansBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#271A02',
  },
  topCenter: {
    flex: 1,
    alignItems: 'center',
  },
  modelPill: {
    height: 38,
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.statusLive,
  },
  loadingDot: {
    backgroundColor: colors.statusWarn,
  },
  nativeDot: {
    backgroundColor: colors.textMuted,
  },
  modelPillText: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  modelPillDivider: {
    width: 1,
    height: 14,
    backgroundColor: colors.borderStrong,
  },
  modelPillHint: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.accentBright,
  },
  threadHeaderCenter: {
    flex: 1,
    minWidth: 0,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  threadHeaderTitle: {
    maxWidth: '100%',
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  threadHeaderSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
  },
  threadHeaderSub: {
    flexShrink: 1,
    fontSize: 12,
    color: colors.textMuted,
  },
  stopPill: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.statusDangerBorder,
    backgroundColor: colors.statusDangerSoft,
  },
  stopText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.statusDanger,
  },

  // Scroll
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg,
  },
  tabletColumn: {
    width: '100%',
    maxWidth: 780,
    alignSelf: 'center',
  },
  scrollContentEmpty: {
    flexGrow: 1,
    justifyContent: 'center',
  },

  // Hero
  heroWrap: {
    alignItems: 'center',
    gap: 18,
    paddingVertical: spacing.md,
  },
  glancePill: {
    maxWidth: '100%',
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 6,
    paddingRight: 14,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  glanceIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glanceText: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  suggestScroll: {
    flexGrow: 0,
    marginHorizontal: -spacing.lg,
  },
  suggestRow: {
    gap: 8,
    paddingHorizontal: spacing.lg,
  },
  suggestChip: {
    height: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  suggestText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  greetingBlock: {
    alignItems: 'center',
    gap: 6,
  },
  dateEyebrow: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 1,
    color: colors.textMuted,
  },
  greetingText: {
    ...typography.display,
    color: colors.textPrimary,
    textAlign: 'center',
  },
  greetingName: {
    color: colors.accentBright,
  },
  greetingSub: {
    fontSize: 15,
    lineHeight: 22,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  routineScroll: {
    alignSelf: 'stretch',
    marginHorizontal: -spacing.lg,
    flexGrow: 0,
  },
  routineRow: {
    gap: 8,
    paddingHorizontal: spacing.lg,
  },
  routinePill: {
    height: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  routinePillActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  routineText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  routineTextActive: {
    fontWeight: '700',
    color: colors.onAccent,
  },
  routineAddPill: {
    height: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 19,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderDashed,
  },
  routineAddText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  proactiveCard: {
    alignSelf: 'stretch',
    gap: 12,
    padding: spacing.lg,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  proactiveTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  eyebrowDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.statusLive,
  },
  eyebrowText: {
    flexShrink: 1,
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 0.7,
    color: colors.textMuted,
  },
  proactiveTitle: {
    marginTop: 2,
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  previewLines: {
    gap: 4,
  },
  previewLine: {
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  proactiveActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },

  // Chat
  chatList: {
    gap: 18,
    paddingTop: spacing.sm,
  },
  userBubbleWrap: {
    alignItems: 'flex-end',
  },
  userBubble: {
    maxWidth: '82%',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 6,
    borderWidth: 1,
    borderColor: colors.accentDeepBorder,
    backgroundColor: colors.accentDeep,
  },
  userBubbleText: {
    fontSize: 15,
    lineHeight: 21,
    color: colors.textPrimary,
  },
  userBubbleActive: {
    borderColor: colors.accentBorder,
  },
  tempCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    maxWidth: 340,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  tempCardText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  tempCardTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  tempBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 6,
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 15,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  tempBannerText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textMuted,
  },
  editedTag: {
    marginTop: 4,
    marginRight: 4,
    fontSize: 11,
    color: colors.textMuted,
  },
  bubbleMenu: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 6,
  },
  dimmed: {
    opacity: 0.45,
  },
  trayPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingLeft: 10,
    paddingRight: 10,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentSofter,
  },
  trayPillText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  cloudTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 20,
    paddingHorizontal: 7,
    borderRadius: 10,
    backgroundColor: colors.accentSofter,
  },
  cloudTagText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.accentBright,
  },
  trayRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  editBanner: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentSofter,
  },
  editBannerText: {
    flex: 1,
    fontSize: 13,
    color: colors.textSecondary,
  },
  assistantTurn: {
    gap: 8,
  },
  agentHeader: {
    height: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  agentName: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  agentMeta: {
    fontSize: 12,
    color: colors.textMuted,
  },
  editorialText: {
    ...typography.body,
    color: colors.textPrimary,
  },
  streamCursor: {
    color: colors.accentBright,
    fontSize: 11,
  },
  thinkingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 28,
  },
  thinkingDots: {
    flexDirection: 'row',
    gap: 4,
  },
  thinkingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.accentBright,
  },
  dotMid: {
    opacity: 0.66,
  },
  dotEnd: {
    opacity: 0.33,
  },
  thinkingText: {
    fontSize: 14,
    color: colors.textSecondary,
  },
  msgActionsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  msgActionBtn: {
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 16,
  },
  msgActionBtnActive: {
    backgroundColor: colors.surface,
  },
  msgActionText: {
    fontSize: 12.5,
    fontWeight: '500',
    color: colors.textMuted,
  },
  msgActionTextActive: {
    color: colors.textPrimary,
  },
  followUpWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  memoryNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    paddingLeft: 12,
    paddingRight: 6,
    minHeight: 40,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentSofter,
  },
  memoryNoteUndone: {
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  memoryNoteMain: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  memoryNoteText: {
    flexShrink: 1,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  memoryNoteVerb: {
    fontWeight: '600',
    color: colors.accentBright,
  },
  memoryNoteVerbUndone: {
    color: colors.textMuted,
  },
  memoryUndo: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: colors.surfaceRaised,
  },
  memoryUndoText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  followUpChip: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  followUpText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  scrollBottomWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 96,
    alignItems: 'center',
  },
  scrollBottomBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surfaceRaised,
    ...shadows.float,
  },

  // Bottom zone
  bottomZone: {
    gap: 12,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
  },
  intentGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  intentTile: {
    width: '48.8%',
    flexGrow: 1,
    gap: 10,
    padding: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  intentTextCol: {
    gap: 1,
  },
  intentText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  intentSub: {
    fontSize: 12,
    color: colors.textMuted,
  },
  composerBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
    padding: 7,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
    ...shadows.float,
  },
  composerBarFocused: {
    borderColor: colors.accentBorder,
  },
  roundBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceRaised,
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 132,
    paddingHorizontal: 4,
    paddingTop: 9,
    paddingBottom: 9,
    fontSize: 15.5,
    lineHeight: 21,
    color: colors.textPrimary,
  },
  micBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnActive: {
    ...accentFill,
  },
  sendBtnDisabled: {
    backgroundColor: colors.surfaceRaised,
  },
  dictCenter: {
    flex: 1,
    minWidth: 0,
    height: 40,
    justifyContent: 'center',
    gap: 2,
  },
  dictWaveRow: {
    height: 22,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  dictWaveBar: {
    width: 3,
    borderRadius: 2,
    backgroundColor: colors.accentBright,
  },
  dictTimer: {
    marginLeft: 6,
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  dictPreview: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  dictErrorText: {
    color: colors.statusWarn,
  },
});
