import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Easing,
  Keyboard,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  ArrowDown,
  ArrowUp,
  AudioLines,
  Brain,
  Check,
  Copy,
  CornerDownRight,
  type LucideIcon,
  Ghost,
  Globe,
  History,
  Pencil,
  Mic,
  Plus,
  RotateCcw,
  Search,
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
import { loadJson, saveJson } from '../../day/keep';
import { isPersonalTool } from '../../cloud/CloudEngine';
import { llamaEngine } from '../../llm/LlamaEngine';
import { googleWords } from '../../web/facts';
import { MemoryBank } from '../../memory/MemoryBank';
import { buildDraftRecipientUpdate } from '../../agent/RealSurfaceBuilder';
import { parseYesNo, voiceCardAction } from '../../voice/VoiceConfirm';
import { readableReply } from '../chatPreview';
import { MarkdownText } from '../components/MarkdownText';
import { ModelLoadingCard } from '../components/ModelLoadingCard';
import { MapScreen } from '../components/MapScreen';
import { PhotoViewer } from '../components/PhotoViewer';
import { openMaps } from '../components/mapParts';
import { LanguageCard } from '../components/LanguageCard';
import { SourcesRow } from '../components/SourcesRow';
import { ThinkingRow } from '../components/ThinkingRow';
import { markdownToPlain, splitThinking } from '../markdown/parse';
import { PlacesNative } from '../../native/Places';
import { DeviceAgent } from '../../native/DeviceAgent';
import type {
  ActiveSheet,
  Attachment,
  ChatMessage,
  ChatSession,
  PersonalizeTab,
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
import { KeyboardPad, useKeyboardUp } from '../components/KeyboardPad';
import {
  AttachmentChip,
  ReadingChip,
  SentAttachments,
} from '../components/AttachmentViews';
import {
  defaultAttachmentPrompt,
  readAttachment,
} from '../../attachments/Attachments';
import { asAttachment, takeGiven } from '../../attachments/Given';
import type { DayPage } from '../day/TodayScreen';
import { allowPlaces } from '../../day/placeChat';
import { expiryAction } from '../../day/expiryChat';
import { billAction } from '../../day/billChat';
import { buildLoanSurface, flipLoanRow, type LoanRow } from '../../day/loanChat';
import { buildFilesSurface } from '../../files/fileCard';
import type { PhoneFile } from '../../files/searchFiles';
import { Files, isCancel, type PickedFile } from '../../native/Files';
import { PhoneFiles } from '../../native/PhoneFiles';
import { cloudModelLabel, DEFAULT_CLOUD } from '../../cloud/CloudEngine';
import { StepTimelinePill, stepLabel } from '../components/StepTimelinePill';
import { VoiceOverlay } from '../components/VoiceOverlay';
import { face, ink } from '../day/look';
import { colors, shadows, spacing, tints } from '../theme';
import { Text, TextInput } from '../Text';

/** One light row above the box while the chat is empty. */
const SUGGESTIONS: Array<{ label: string; prompt: string }> = [
  { label: 'My OTP', prompt: 'What is my latest OTP?' },
  { label: 'Brief me', prompt: 'Brief me' },
  { label: 'Torch on', prompt: 'Turn on the torch' },
  { label: '15 minute timer', prompt: 'Set a 15 minute timer' },
  { label: 'Phone controls', prompt: 'Check battery and device controls' },
];

/** Answers are read, not skimmed: large, and a little softer than the question. */
const ANSWER = { fontSize: 19, lineHeight: 27, color: '#D8F1EC' } as const;
/** Longer questions are set smaller, so the answer stays on the screen. */
const LONG_QUESTION = 90;

interface AgentScreenProps {
  session: ChatSession;
  preferences: UserPreferences;
  runtimeConfig: RuntimeConfig;
  toolPolicies: ToolPolicyItem[];
  loadedModelName: string | null;
  /** The model being loaded now, 0–1. */
  modelLoading?: { name: string; progress: number } | null;
  bottomInset: number;
  isTablet?: boolean;
  /** Goes up each time the middle button is held: start listening. */
  talkNow?: number;
  /** Another screen is on top: nothing here should keep moving. */
  covered?: boolean;
  /** Back to the day. */
  onCloseChat?: () => void;
  /** Search what the phone has seen. */
  onOpenMemory?: () => void;
  /** A page of the day screens, over the chat. */
  onOpenPage?: (page: DayPage) => void;
  /** The other device's screen, asked for in the chat. */
  onShowDevice?: (id: string) => void;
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
  onOpenSheet?: (sheet: ActiveSheet) => void;
  /** Start a temporary chat (not saved, no memory). */
  onNewTemporaryChat?: () => void;
  voiceSettings: VoiceSettings;
  /** A prompt handed over from the assist panel, a notification, etc. */
  pendingPrompt?: { id: string; text: string; sharedFile?: PickedFile } | null;
  onPendingPromptConsumed?: () => void;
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
          baseStyle={ANSWER}
        />
      ) : null}
    </>
  );
};

function deriveChatTitle(prompt: string): string {
  const cleaned = prompt.trim().replace(/\s+/g, ' ');
  return cleaned.length > 34 ? `${cleaned.slice(0, 34)}…` : cleaned;
}

/** For looking at what it is about: rules read English. */
const GLOBE_KEY = 'mobileagent.chat.globe.v1';

const inEnglish = (m: ChatMessage): ChatMessage => (m.english ? { ...m, text: m.english } : m);

export const AgentScreen: React.FC<AgentScreenProps> = ({
  session,
  preferences,
  runtimeConfig,
  toolPolicies,
  loadedModelName,
  modelLoading = null,
  bottomInset,
  isTablet = false,
  talkNow = 0,
  covered = false,
  onCloseChat,
  onOpenMemory,
  onOpenPage,
  onShowDevice,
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
  // The globe in the box: every question is looked up online, until it is turned off. Not there when web search is off.
  const [globe, setGlobe] = useState(false);
  const webAllowed = preferences.webSearch?.enabled !== false;
  const webOn = globe && webAllowed;
  useEffect(() => {
    loadJson<boolean>(GLOBE_KEY, false).then(on => setGlobe(on === true)).catch(() => undefined);
  }, []);
  const flipWeb = useCallback(() => {
    setGlobe(!globe);
    saveJson(GLOBE_KEY, !globe).catch(() => undefined);
  }, [globe]);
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
  /** The reply shown in English too. */
  const [englishOf, setEnglishOf] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [openThinkingId, setOpenThinkingId] = useState<string | null>(null);
  const keyboardVisible = useKeyboardUp();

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
  }, [keepAtEnd, session.id, stopGeneration]);

  // Behind the day screens a chat can be drawn long before anyone opens it: it
  // counts as opened only once it is in view.
  useEffect(() => {
    if (covered) return;
    keepAtEnd();
    const settled = setTimeout(() => {
      landAtEndRef.current = false;
    }, 900);
    return () => clearTimeout(settled);
  }, [covered, keepAtEnd, session.id]);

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
          forceWebSearch: webOn,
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
          onEnglish: (askedIn, replied) => {
            onUpdateSession(targetSessionId, prev => ({
              ...prev,
              messages: prev.messages.map(m =>
                m.id === userMsg.id && askedIn ? { ...m, english: askedIn } : m.id === assistantId && replied ? { ...m, english: replied } : m,
              ),
            }));
          },
          onNeedsLanguage: lang => {
            onUpdateSession(targetSessionId, prev => ({
              ...prev,
              messages: prev.messages.map(m => (m.id === assistantId ? { ...m, needsLanguage: lang } : m)),
            }));
          },
          onShowDevice,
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
      onShowDevice,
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
      webOn,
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
        // A question about a shared text or a page: the text goes on a chip, not in the bubble.
        const given = takeGiven(text);
        executePromptRef.current(given ? given.ask : text, given ? { attachments: [asAttachment(given)] } : undefined);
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

  const askAboutFileRef = useRef<(path: string, name: string, stays?: boolean) => Promise<void>>(async () => {});

  /** Card buttons that change the card itself rather than start a turn. */
  const handleLocalAction = useCallback(
    async (userAction: A2UIUserAction): Promise<boolean> => {
      const { name, context, surfaceId } = userAction.action;
      const id = String(context.id ?? '');
      switch (name) {
        case 'open_sheet': {
          const sheet = String(context.sheet ?? 'plans') as ActiveSheet;
          onOpenSheet?.(sheet);
          return true;
        }
        case 'open_page': {
          onOpenPage?.(String(context.page) as DayPage);
          return true;
        }
        case 'open_map': {
          await openMaps(String(context.url ?? ''));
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
        // A file that was found: opened, shared or read only on this tap.
        case 'file_open':
        case 'file_share': {
          const path = String(context.path ?? '');
          try {
            await (name === 'file_open' ? PhoneFiles.open(path) : PhoneFiles.share(path));
          } catch (e) {
            Alert.alert(name === 'file_open' ? 'Couldn’t open it' : 'Couldn’t share it', (e as Error)?.message ?? 'Try again.');
          }
          return true;
        }
        case 'file_ask': {
          await askAboutFileRef.current(String(context.path ?? ''), String(context.name ?? 'the file'));
          return true;
        }
        case 'files_more': {
          applySurfaceInPlace(buildFilesSurface(surfaceId, (context.files ?? []) as PhoneFile[], Number(context.shown) || 15));
          return true;
        }
        case 'files_allow': {
          // Still off: the card stays, to try again. On: a turn starts, with the search.
          const on = await PhoneFiles.askAccess().catch(e => {
            Alert.alert('Couldn’t open that page', (e as Error)?.message ?? 'Try again.');
            return false;
          });
          return !on;
        }
        case 'map_allow': {
          // Allowed: a turn starts, with the same question.
          const may = await PlacesNative.allow(false).catch(() => null);
          // Only when the phone can't tell without it: that page also turns on Google's Location Accuracy.
          if (may?.here && !may.on && !(await PlacesNative.here().catch(() => null))) await PlacesNative.turnOn().catch(() => false);
          return !may?.here;
        }
        case 'place_allow': {
          const { card, still } = await allowPlaces((context.ids ?? []) as string[], surfaceId);
          applySurfaceInPlace(card);
          if (still) Alert.alert('One more step', still);
          return true;
        }
        case 'expiry_save':
        case 'expiry_drop': {
          const next = await expiryAction(name, context, surfaceId);
          if (typeof next === 'string') Alert.alert('One thing first', next);
          else applySurfaceInPlace(next);
          return true;
        }
        case 'bill_add':
        case 'bill_drop':
        case 'bill_undo': {
          const next = await billAction(name, context, surfaceId);
          if (typeof next === 'string') Alert.alert('One thing first', next);
          else applySurfaceInPlace(next);
          return true;
        }
        case 'loan_flip': {
          const rows = await flipLoanRow((context.rows ?? []) as LoanRow[], Number(context.index) || 0);
          applySurfaceInPlace(buildLoanSurface(surfaceId, rows));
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
    [applySurfaceInPlace, onOpenPage, onOpenSheet],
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

  /** "Ask Dex" on a file that was found: a copy goes with the next message, and stays on this phone. */
  askAboutFileRef.current = async (path: string, name: string, stays = true) => {
    if (!path || readingLabel) return;
    if (pendingAtts.length >= 4) {
      Alert.alert('Up to 4 at a time', 'Send these first, then add more.');
      return;
    }
    setVoiceOpen(false);
    setReadingLabel(`Reading ${name}…`);
    try {
      const att = await readAttachment({ ...(await PhoneFiles.attach(path)), name }, Files);
      setPendingAtts(prev => [...prev, stays ? { ...att, staysHere: true } : att]);
      setTimeout(() => inputRef.current?.focus(), 60);
    } catch (e) {
      Alert.alert('Couldn’t read it', (e as Error)?.message ?? 'Try again.');
    } finally {
      setReadingLabel(null);
    }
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
  const loadingPct =
    modelLoading && modelLoading.progress > 0
      ? ` ${Math.min(99, Math.round(modelLoading.progress * 100))}%`
      : '…';
  const modelLabel = modelLoading
    ? `Loading ${modelLoading.name}${loadingPct}`
    : loadedModelName
    ? `${loadedModelName} · on-device`
    : 'Basic mode · no AI model';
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

  const openVoice = () => {
    speakStopRef.current?.();
    speakStopRef.current = null;
    setSpeakingMsgId(null);
    setIsDictating(false);
    setVoiceTurnId(null);
    setVoiceOpen(true);
    readChatEarly();
  };
  const openVoiceRef = useRef(openVoice);
  openVoiceRef.current = openVoice;
  useEffect(() => {
    if (talkNow) openVoiceRef.current();
  }, [talkNow]);

  const canSend = !isBusy && !readingLabel;
  const toSend = hasSendText || pendingAtts.length > 0;
  const heardNothing = dictStatus === 'transcribing' || (dictStatus === 'error' && !dictatedText.trim());

  return (
    <KeyboardPad style={styles.root}>
      {/* Top bar */}
      <View style={styles.topBar}>
        {onCloseChat ? (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close the chat" activeOpacity={0.7} style={styles.closeBtn} onPress={onCloseChat}>
            <X size={26} color="#FFFFFF" strokeWidth={2.2} />
          </TouchableOpacity>
        ) : null}
        <View style={styles.flexOne} />
        {onOpenMemory ? (
          <TouchableOpacity accessibilityRole="button" activeOpacity={0.78} style={styles.topPill} onPress={onOpenMemory}>
            <Text style={styles.topPillText}>Memory</Text>
          </TouchableOpacity>
        ) : null}
        {isTablet ? null : isEmpty && !session.temporary ? (
          <TouchableOpacity accessibilityRole="button" activeOpacity={0.78} style={styles.topPill} onPress={onOpenDrawer}>
            <Text style={styles.topPillText}>Earlier chats</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Earlier chats" activeOpacity={0.78} style={styles.iconBtn} onPress={onOpenDrawer}>
            <History size={20} color="#FFFFFF" />
          </TouchableOpacity>
        )}
        {isBusy ? (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Stop response" activeOpacity={0.8} style={styles.stopPill} onPress={stopGeneration}>
            <Square size={12} color={ink} fill={ink} />
            <Text style={styles.stopText}>Stop</Text>
          </TouchableOpacity>
        ) : isEmpty && !session.temporary ? null : ( // already a new chat
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="New chat"
            activeOpacity={0.78}
            style={styles.iconBtn}
            onPress={() => {
              stopGeneration();
              onNewChat();
            }}>
            <SquarePen size={20} color="#FFFFFF" />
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
          <View style={styles.hello}>
            <BreathingMark state={markState} size={92} animated={!covered} />
            <Text accessibilityRole="header" style={styles.helloText}>
              {session.temporary ? 'This chat is not saved' : 'What do you need?'}
            </Text>
            <Text style={styles.helloSub}>
              {session.temporary
                ? 'It does not use or add memories, and it will not show in your earlier chats.'
                : 'Ask, or tell Dex to do it: send a message, set an alarm, find a file or something you were sent.'}
            </Text>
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
                      style={({ pressed }) => [styles.question, (pressed || menuOpen || beingEdited) && styles.questionActive]}>
                      <Text style={[styles.questionText, msg.text.length > LONG_QUESTION && styles.questionLong]}>{msg.text.charAt(0).toUpperCase() + msg.text.slice(1)}</Text>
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
              const asked = session.messages[idx - 1];
              const google = msg.isStreaming || !msg.text ? null : googleWords(asked?.role === 'user' ? inEnglish(asked) : undefined, inEnglish(msg), isPersonalTool, session.messages.slice(Math.max(0, idx - 13), Math.max(0, idx - 1)).map(inEnglish));
              return (
                <View key={msg.id} style={styles.assistantTurn}>
                  {msg.cloudModel ? (
                    <View style={styles.cloudTag} accessibilityLabel={`Answered by ${msg.cloudModel} in the cloud`}>
                      <Sparkles size={12} color={colors.accentBright} />
                      <Text style={styles.cloudTagText}>{msg.cloudModel}</Text>
                    </View>
                  ) : null}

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
                      <BreathingMark size={26} state="thinking" animated={!covered} />
                      <Text style={styles.thinkingText}>{modelLoading ? `Loading your AI model${loadingPct}` : 'Thinking'}</Text>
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

                  {!msg.isStreaming && msg.needsLanguage ? (
                    <LanguageCard lang={msg.needsLanguage} again={!msg.text} onReady={() => handleRetryMessage(idx)} />
                  ) : null}

                  {msg.english && englishOf === msg.id ? (
                    <View style={styles.englishBox}>
                      <Text selectable style={styles.englishText}>{markdownToPlain(msg.english)}</Text>
                    </View>
                  ) : null}

                  {!msg.isStreaming && msg.text ? (
                    <View style={styles.msgActionsRow}>
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel={isCopied ? 'Copied' : 'Copy reply'} activeOpacity={0.7} style={styles.msgIcon} onPress={() => handleCopyMessage(msg.id, markdownToPlain(msg.text))}>
                        {isCopied ? <Check size={20} color={colors.statusLive} strokeWidth={2.4} /> : <Copy size={19} color={colors.textMuted} />}
                      </TouchableOpacity>
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel={isSpeaking ? 'Stop reading aloud' : 'Read reply aloud'} activeOpacity={0.7} style={styles.msgIcon} onPress={() => handleSpeakMessage(msg.id, msg.text)}>
                        {isSpeaking ? <Square size={16} color={colors.accentBright} fill={colors.accentBright} /> : <Volume2 size={20} color={colors.textMuted} />}
                      </TouchableOpacity>
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Try again" activeOpacity={0.7} style={styles.msgIcon} onPress={() => handleRetryMessage(idx)}>
                        <RotateCcw size={19} color={colors.textMuted} />
                      </TouchableOpacity>
                      {msg.english && msg.english !== msg.text ? (
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityState={{ expanded: englishOf === msg.id }}
                          activeOpacity={0.7}
                          hitSlop={{ top: 5, bottom: 5 }}
                          style={styles.googleBtn}
                          onPress={() => setEnglishOf(curr => (curr === msg.id ? null : msg.id))}>
                          <Text style={styles.googleText}>{englishOf === msg.id ? 'Hide English' : 'See in English'}</Text>
                        </TouchableOpacity>
                      ) : null}
                      {google ? (
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityLabel={`Google it: ${google}`}
                          activeOpacity={0.7}
                          hitSlop={{ top: 5, bottom: 5 }}
                          style={styles.googleBtn}
                          onPress={() => DeviceAgent.googleIt(google).catch(e => Alert.alert('Couldn’t open Google', (e as Error)?.message ?? 'Try again.'))}>
                          <Search size={15} color={colors.accentBright} strokeWidth={2.4} />
                          <Text style={styles.googleText}>Google it</Text>
                        </TouchableOpacity>
                      ) : null}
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
            {SUGGESTIONS.map(sug => (
              <TouchableOpacity key={sug.label} accessibilityRole="button" activeOpacity={0.8} style={styles.suggestChip} onPress={() => executePrompt(sug.prompt)}>
                <Text style={styles.suggestText}>{sug.label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        ) : null}
        {!loadedModelName && !modelLoading && !isDictating && !keyboardVisible ? (
          <TouchableOpacity accessibilityRole="button" activeOpacity={0.8} style={styles.noModel} onPress={onOpenModels}>
            <Text style={styles.noModelText}>
              Without an AI model Dex can only do simple things. <Text style={styles.noModelLink}>Pick one</Text>
            </Text>
          </TouchableOpacity>
        ) : null}

        {editing || smartNext || pendingAtts.length > 0 || readingLabel ? (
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
          <View style={styles.composerRow}>
            <View style={styles.box}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Cancel dictation" style={styles.boxBtn} onPress={() => setIsDictating(false)}>
                <X size={20} color={ink} />
              </TouchableOpacity>
              <Pressable style={styles.dictCenter} onPress={() => dictStatus === 'error' && setDictRetryNonce(n => n + 1)}>
                <Text style={[styles.dictPreview, dictStatus === 'error' && styles.dictErrorText]} numberOfLines={dictStatus === 'error' ? 2 : 1} ellipsizeMode={dictStatus === 'error' ? 'tail' : 'head'}>
                  {dictStatus === 'transcribing' ? 'One moment' : dictStatus === 'error' ? `${dictError} Tap to try again` : dictatedText || 'Listening'}
                </Text>
                {dictStatus === 'listening' ? (
                  <View style={styles.dictWaveRow} importantForAccessibility="no-hide-descendants">
                    {[0.4, 0.85, 0.6, 1, 0.7, 0.9, 0.5, 0.75].map((m, i) => (
                      <Animated.View key={i} style={[styles.dictWaveBar, { height: waveAnim.interpolate({ inputRange: [0, 1], outputRange: [3 + (i % 3), 5 + m * 9] }) }]} />
                    ))}
                    <Text style={styles.dictTimer}>{formattedDictTime}</Text>
                  </View>
                ) : null}
              </Pressable>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Put the words in the box" disabled={heardNothing} style={[styles.boxBtn, heardNothing && styles.dimmed]} onPress={acceptDictationIntoBox}>
                <Check size={22} color={ink} strokeWidth={2.4} />
              </TouchableOpacity>
            </View>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Send what you said" disabled={heardNothing} activeOpacity={0.82} style={[styles.bigBtn, heardNothing && styles.dimmed]} onPress={sendDictationNow}>
              <ArrowUp size={26} color={ink} strokeWidth={2.4} />
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.composerRow}>
            <View style={styles.box}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Add a photo, a file or a tool" activeOpacity={0.7} style={styles.boxBtn} onPress={() => setPlusOpen(true)}>
                <Plus size={22} color={ink} />
              </TouchableOpacity>
              <TextInput
                ref={inputRef}
                accessibilityLabel="Ask Dex"
                // Under another page it must not catch the cursor (see Box in day/parts).
                editable={!covered}
                style={styles.input}
                value={inputText}
                onChangeText={setInputText}
                onFocus={readChatEarly}
                placeholder={webOn ? 'Ask the web' : 'Ask or tell Dex'}
                placeholderTextColor="#4C5F5C"
                selectionColor="#0B7D70"
                cursorColor="#0B7D70"
                maxFontSizeMultiplier={1.25}
                multiline
                maxLength={1000}
              />
              {webAllowed ? <TouchableOpacity accessibilityRole="switch" accessibilityState={{ checked: webOn }} accessibilityLabel="Search the web for every question" activeOpacity={0.7} style={styles.globeBtn} onPress={flipWeb}>
                <View key={webOn ? 'on' : 'off'} style={[styles.globe, webOn && styles.globeOn]}>
                  <Globe size={20} color={ink} strokeWidth={webOn ? 2.3 : 2} />
                </View>
              </TouchableOpacity> : null}
              {hasSendText ? null : (
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Say it instead of typing" activeOpacity={0.7} style={styles.boxBtn} onPress={() => setIsDictating(true)}>
                  <Mic size={21} color={ink} />
                </TouchableOpacity>
              )}
            </View>
            {toSend ? (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Send message"
                disabled={!canSend}
                activeOpacity={0.82}
                style={[styles.bigBtn, !canSend && styles.dimmed]}
                onPress={() => executePrompt(inputText, editing ? { replaceFrom: editing.index } : undefined)}>
                <ArrowUp size={26} color={ink} strokeWidth={2.4} />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Talk to Dex" disabled={isBusy} activeOpacity={0.82} style={[styles.bigBtn, isBusy && styles.dimmed]} onPress={openVoice}>
                <AudioLines size={26} color={ink} strokeWidth={2.2} />
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>

      <MapScreen online={webAllowed} />
      <PhotoViewer onAsk={(path, name, stays) => askAboutFileRef.current(path, name, stays)} />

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
        onAddReminder={onOpenSheet ? () => onOpenSheet('plans') : undefined}
        onTemporaryChat={onNewTemporaryChat}
        temporaryActive={!!session.temporary}
        webSearchOn={webOn}
        onToggleWebSearch={webAllowed ? flipWeb : undefined}
        onAttach={Files.isAvailable() ? handleAttach : undefined}
        smartOn={smartNext}
        smartLabel={smartLabel}
        onToggleSmart={smartReady ? () => setSmartNext(v => !v) : undefined}
        onSetupSmart={onOpenSheet ? () => onOpenSheet('models') : undefined}
      />
    </KeyboardPad>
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
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  closeBtn: {
    width: 44,
    height: 44,
    marginLeft: -10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topPill: {
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 22,
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  topPillText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  stopPill: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    borderRadius: 22,
    backgroundColor: '#FF9E86',
  },
  stopText: {
    fontSize: 16,
    fontWeight: '700',
    color: ink,
  },

  // Scroll
  scroll: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'flex-end',
    paddingHorizontal: 20,
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg,
  },
  tabletColumn: {
    width: '100%',
    maxWidth: 780,
    alignSelf: 'center',
  },

  hello: {
    gap: 14,
    paddingBottom: 6,
  },
  helloText: {
    fontFamily: face.head,
    fontSize: 40,
    lineHeight: 44,
    letterSpacing: -0.4,
    color: '#FFFFFF',
  },
  helloSub: {
    fontSize: 19,
    lineHeight: 26,
    color: '#D8F1EC',
  },
  suggestScroll: {
    flexGrow: 0,
    marginHorizontal: -20,
  },
  suggestRow: {
    gap: 8,
    paddingHorizontal: 20,
  },
  suggestChip: {
    height: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 22,
    backgroundColor: colors.surface,
  },
  suggestText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  noModel: {
    minHeight: 44,
    justifyContent: 'center',
  },
  noModelText: {
    fontSize: 16,
    lineHeight: 21,
    color: colors.textMuted,
  },
  noModelLink: {
    fontWeight: '700',
    color: '#FFFFFF',
    textDecorationLine: 'underline',
  },

  // Chat
  chatList: {
    gap: 22,
    paddingTop: spacing.sm,
  },
  userBubbleWrap: {
    marginBottom: -12,
  },
  question: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    marginHorizontal: -10,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 14,
  },
  questionActive: {
    backgroundColor: colors.surface,
  },
  questionText: {
    fontFamily: face.head,
    fontSize: 28,
    lineHeight: 32,
    color: '#FFFFFF',
  },
  questionLong: {
    fontFamily: face.semi,
    fontSize: 19,
    lineHeight: 26,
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
    fontSize: 14,
    color: colors.textMuted,
  },
  bubbleMenu: {
    flexDirection: 'row',
    gap: 6,
    marginLeft: -10,
    marginBottom: 6,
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
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 26,
    paddingHorizontal: 10,
    borderRadius: 13,
    backgroundColor: colors.accentSofter,
  },
  cloudTagText: {
    fontSize: 14,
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
    gap: 10,
  },
  thinkingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 30,
  },
  thinkingText: {
    fontSize: 19,
    color: '#D8F1EC',
  },
  msgActionsRow: {
    flexDirection: 'row',
    marginLeft: -12,
    marginTop: -4,
  },
  msgIcon: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  googleBtn: {
    height: 34,
    marginLeft: 6,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: colors.border,
  },
  englishBox: { padding: 14, borderRadius: 16, backgroundColor: colors.surface },
  englishText: { fontSize: 15, lineHeight: 22, color: colors.textPrimary },
  googleText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.accentBright,
  },
  msgActionBtn: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: 22,
    backgroundColor: colors.surface,
  },
  msgActionText: {
    fontSize: 16,
    fontWeight: '600',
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
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 22,
    backgroundColor: colors.surface,
  },
  followUpText: {
    flexShrink: 1,
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  scrollBottomWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 104,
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
    paddingHorizontal: 20,
    paddingTop: spacing.xs,
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
  },
  box: {
    flex: 1,
    minWidth: 0,
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 7,
    paddingVertical: 7,
    borderRadius: 29,
    backgroundColor: '#FFFFFF',
  },
  boxBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  globeBtn: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  // White from the start: a colour that comes later would lose the round corners.
  globe: { width: 34, height: 34, borderRadius: 17, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  globeOn: { backgroundColor: '#2DD4BF' },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 140,
    paddingHorizontal: 4,
    paddingTop: 10,
    paddingBottom: 10,
    fontSize: 18,
    lineHeight: 24,
    color: '#10201E',
  },
  bigBtn: {
    width: 62,
    height: 62,
    marginBottom: -2,
    borderRadius: 31,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  dictCenter: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    justifyContent: 'center',
    gap: 2,
  },
  dictWaveRow: {
    height: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  dictWaveBar: {
    width: 3,
    borderRadius: 2,
    backgroundColor: '#0B7D70',
  },
  dictTimer: {
    marginLeft: 6,
    fontSize: 14,
    fontWeight: '600',
    color: '#4C5F5C',
    fontVariant: ['tabular-nums'],
  },
  dictPreview: {
    fontSize: 18,
    lineHeight: 23,
    color: '#10201E',
  },
  dictErrorText: {
    fontSize: 15,
    lineHeight: 19,
    color: '#A92C0E',
  },
});
