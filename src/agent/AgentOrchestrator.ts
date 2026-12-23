import { extractA2UIFromText } from '../a2ui/engine';
import { ActivityLog, describeToolRun } from '../activity/ActivityLog';
import { buildAgenda, PlansStore } from '../plans/PlansStore';
import { parseTaskRequest } from '../plans/ScheduledTasks';
import { buildAgendaSurface, buildReminderSurface, buildTodoSurface } from '../plans/planSurfaces';
import { DayStore } from '../day/DayStore';
import { isTodoDone, todosForRange, TodoStore } from '../plans/TodoStore';
import { parseTodoRequest, todosFromNote } from '../plans/voiceTodos';
import {
  parseDayRange,
  parseReminderRequest,
  parseWhen,
  type RepeatKind,
  repeatLabel,
  whenLabel,
} from '../plans/timeParser';
import { bestTitle, parsePlanRequest } from '../plans/planRequests';
import type { A2UIMessage, A2UIUserAction } from '../a2ui/types';
import {
  llamaEngine,
  type LlamaEngineInterface,
  type LlamaMessage,
} from '../llm/LlamaEngine';
import {
  DeviceAgent,
  type AutoRotateResult,
  type BluetoothResult,
  type CapturedNotificationInfo,
  type DisableAccessibilityResult,
  type DismissNotificationsResult,
  type DndResult,
  type HotspotResult,
  type IrTransmitResult,
  type MediaControlResult,
  type NavigateResult,
  type NowPlayingInfo,
  type PlayMediaQueryResult,
  type RingDeviceResult,
  type RingerModeResult,
  type SmsMessageInfo,
  type UiElementInfo,
  type WifiPanelResult,
} from '../native/DeviceAgent';
import {
  DexMesh,
  isPhoneOnlyPrompt,
  type MeshSettings,
  parseMeshCommand,
} from '../mesh/DexMesh';
import {
  asksConnectedDevices,
  describeLinked,
  linkedTokenKey,
  namesMissingTablet,
  NO_DEVICES,
  parseLinkedCommand,
} from '../mesh/LinkedDevices';
import { buildDeviceFilesSurface, buildDeviceSentSurface, parseDeviceFiles, PEER, readPeerFiles } from '../mesh/deviceFiles';
import { isOffline, whyNot } from '../mesh/remote';
import {
  buildSystemPrompt,
  toolNote,
  dropToolNames,
  parseToolCalls,
  requiresApproval,
  TOOL_SPECS,
  type ParsedToolCall,
} from '../tools/ToolRegistry';
import {
  describePastChats,
  findMemoryToForget,
  parseMemoryIntent,
  parsePastChatIntent,
  type PastChatHit,
} from '../memory/MemoryBank';
import {
  askClaude,
  CloudError,
  cloudModelLabel,
  DEFAULT_CLOUD,
  looksHard,
  personalTurns,
} from '../cloud/CloudEngine';
import { findInstalledApp } from './AppNames';
import { asksMore, findSearchApp, findSearchBox, firstVideo, isSearchLabel, listedVideos, parseAppSearch, parsePick, readVideo, searchResults, START_RE, type FoundVideo, searchUrl, type AppSearch } from './AppSearch';
import { parseScreenControl } from './ScreenControl';
import { buildFileAccessOnSurface, buildFileAccessSurface, buildFilesSurface, PHOTOS_NEED_ACCESS, sayNeedsAccess, type FileToolResult } from '../files/fileCard';
import { argsFromAsk, askFromArgs, parseFindFile, type FileAsk } from '../files/findFile';
import { buildSendFileSurface, buildSendOpenedSurface, parseSendFile, type SendApp, type SendFileAsk } from '../files/sendFile';
import { buildPhotosSurface, isFolder, parsePhotos, type PhonePhoto, type PhotoAsk, photoQuery, photoArgs, photosFromArgs, sayPhotos, type PhotoToolResult } from '../files/photos';
import { type PhoneFile, placeLabel, plainName, sayFound, searchFiles } from '../files/searchFiles';
import { ageFrom, asksFact, factQuery, factsForModel, factText, forTheWeb, lookFor, mayBeAboutChat, notChecked, partFor, saysNotFound, whoIsMeant } from '../web/facts';
import { answersList, isFollowOn, startsHere } from './FollowOn';
import { findOnScreen, isRiskyTap, listedChoices, parseScreenQuestion, parseTapCommand, tapChoices, type TapCommand } from './TapCommand';
import { NetSecrets, SECRET_CLOUD_KEY, SECRET_MESH_CLIENT_TOKEN } from '../native/NetSecrets';
import {
  attachmentContext,
  attachmentMeta,
  defaultAttachmentPrompt,
  describeAttachmentsBasic,
} from '../attachments/Attachments';
import { asAttachment, asksOfLink, givenBefore, givenWith, keepsIt, listsIt, sendsIt, stillAbout, takeGiven, titleOf } from '../attachments/Given';
import type {
  Attachment,
  ChatMessage,
  ChatSummary,
  MemoryItem,
  MemoryNote,
  RuntimeConfig,
  SourceLink,
  WebSearchSettings,
  ToolCallTrace,
  ToolPolicyItem,
  UserPreferences,
} from '../types/ui';
import {
  asksWeather,
  buildSearchQuery,
  DEFAULT_WEB_SEARCH,
  cityOffset,
  describeResults,
  searchNews,
  searchWeather,
  topHeadlines,
  picturesSubject,
  freshnessFor,
  looksLikePerson,
  nameCandidates,
  needsWebSearch,
  personalNames,
  resultsForModel,
  runWebSearch,
  sanitizeQuery,
  toSources,
  weatherAnswer,
  weatherPlace,
  type WebSearchOutcome,
} from '../web/WebSearch';
import { describeQuote, fetchQuote, formatPrice, parseQuoteRequest, type Quote, type QuoteRequest } from '../web/Quotes';
import {
  buildFactSurface,
  buildQuoteSurface,
  buildPicturesSurface,
  buildWeatherSurface,
  buildWebSearchConfirmSurface,
  providerLabel,
} from '../web/webSurfaces';
import {
  buildSummaryRequest,
  cleanSummary,
  estimateTokens,
  fallbackSummary,
  mergeSameRole,
  planContext,
  REPLY_TOKENS,
} from './ContextWindow';
import {
  buildExpenseSummarySurface,
  buildNowPlayingSurface,
  buildRealCallConfirmationSurface,
  buildRealDeviceControlSurface,
  buildRealInboxSurface,
  buildRealMessageDraftSurface,
  buildRealScreenSummarySurface,
  buildRealUiElementsSurface,
  buildToolApprovalSurface,
  numberLabel,
} from './RealSurfaceBuilder';
import { briefCity, buildMorningBrief, isBriefRequest } from '../brief/MorningBrief';
import {
  answerInstantGreeting,
  convertUnitsQuestion,
  describeTime,
  describeTimeElsewhere,
  evaluateMathQuestion,
  parseOpenRequest,
  parseQuickActionIntent,
  parseTimeQuestion,
  type QuickActionIntent,
} from './LocalAnswers';
import { stripWake, tidyRequest } from './Normalize';
import { clockLabel, durationWords, parseClock, parseDuration } from './Numbers';
import { claimsDone, keepsToFacts, wantsAction } from './Honest';
import { splitRequests, understands } from './Understand';
import { checkToolArgs, doneInWords, fitResult } from '../tools/ToolArgs';
import { callKey, mayBeCall } from '../tools/ToolCalls';
import { ExpenseExclusions, ManualExpenses } from './ExpenseExclusions';
import { KindAsker } from '../day/askKind';
import { itemKey } from '../day/items';
import { ownKind } from '../day/ownKinds';
import { answerBills, scanBill } from '../day/billChat';
import { asksToAddBill, asksToScanBill } from '../day/receipt';
import { asksExpiryOf, parseExpiry } from '../day/expiries';
import { answerExpiry, answerExpiryPhoto } from '../day/expiryChat';
import { answerPlace } from '../day/placeChat';
import { parsePlace, PlacesStore, placeWhen } from '../day/places';
import { parseLoan } from '../day/loans';
import { type MapAsk, parseMapAsk } from '../web/distance';
import { answerMap } from '../web/mapChat';
import { answerLoan } from '../day/loanChat';
import { inLanguage } from '../language/inLanguage';
import type { LangId } from '../language/script';
import type { RouteKit } from './routeKit';
import { PaymentChoices } from '../day/payments';
import { wasGuessed } from '../voice/HeardRight';
import { plainlyMeant, selectTools } from '../tools/ToolSelection';
import { Needle } from '../llm/Needle';
import { CURATED_GGUF_CATALOG } from '../native/ModelManager';
import {
  formatMoney,
  parseAddExpense,
  parseClearExpenses,
  periodCutoffMs,
  parseExpenseIntent,
  parseOtpIntent,
  type ExpensePeriod,
  type ExpenseQuestion,
  type ExpenseSummary,
  type ExtractedOtp,
} from './OtpAndExpenses';
import {
  formatAutoRotateReply,
  formatBankingModeReply,
  formatBluetoothReply,
  formatDndReply,
  formatHotspotReply,
  formatMediaReply,
  formatRingerReply,
  formatWifiReply,
  parseDeviceCommand,
  type DeviceCommand,
} from './DeviceControl';
import {
  digitsOf,
  fuzzyContacts,
  noticeFrom,
  parseInboxOrSmsIntent,
  parseReadRequest,
  parseReplyRequest,
  looksLikePhoneNumber,
  numberCameFromUser,
  parseCallRequest,
  type CallRequest,
  parseCannotSend,
  parseMessageRequest,
  type MessageRequest,
  stripHonorifics,
  rankContacts,
  relationAliases,
  type ContactLike,
  type InboxOrSmsRequest,
  type MessageChannel,
} from './MessageRequest';

export interface AgentCancelToken {
  cancelled: boolean;
}

export interface AgentTurnCallbacks {
  onToolTraceUpsert: (trace: ToolCallTrace) => void;
  onTextDelta: (fullText: string) => void;
  onA2UIMessages: (messages: A2UIMessage[], attachSurfaceId?: string) => void;
  onFollowUps?: (chips: string[]) => void;
  /** A memory was saved or forgotten during this turn (shown with Undo). */
  onMemoryNote?: (note: MemoryNote) => void;
  /** Older messages were folded into the chat's running summary. */
  onContextSummary?: (summary: ChatSummary) => void;
  /** Web pages this reply is based on. */
  onSources?: (sources: SourceLink[]) => void;
  /** A cloud model wrote this reply, e.g. "Claude Opus 5.5". */
  onCloudModel?: (label: string) => void;
  /** The message and the reply in English, when they were said in another language. */
  onEnglish?: (asked: string, reply: string) => void;
  /** The language it was written in isn't on this phone yet. */
  onNeedsLanguage?: (lang: LangId) => void;
  /** "Show my tablet's screen": the page with it, for the device with this id. */
  onShowDevice?: (id: string) => void;
  onComplete: () => void;
}

export interface AgentContext {
  preferences: UserPreferences;
  runtimeConfig: RuntimeConfig;
  toolPolicies: ToolPolicyItem[];
  /** The chat's stored summary of messages that no longer fit. */
  chatSummary?: ChatSummary | null;
  /** Temporary chat: no memory, no looking at other chats. */
  temporary?: boolean;
  /** 🌐 was switched on for this message. */
  forceWebSearch?: boolean;
  /** Photos / documents sent with this message (text already read). */
  attachments?: Attachment[];
  /** ✦ Smart answer switched on for this message. */
  smart?: boolean;
  /** True when spoken via Voice mode so answers stay short & crisp. */
  fromVoice?: boolean;
  /** Internal flag set when executing a forwarded Dex Mesh request on the host. */
  skipMeshForward?: boolean;
  /** True while the AI model is still loading: a question waits for it. */
  isModelLoading?: () => boolean;
}

/** Give up waiting for a model after this long and answer without it. */
const MODEL_WAIT_MS = 120_000;
/** A fact is looked up at most this long before the AI answers from memory. */
const FACT_WAIT_MS = 7_000;

/** The result, or an error saying `late` when it takes too long. */
function inTime<T>(work: Promise<T>, ms: number, late: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(late)), ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

export interface AgentDeps {
  llm: LlamaEngineInterface;
  device: typeof DeviceAgent;
  maxSteps?: number;
}

function longDayName(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return [
    'SUNDAY',
    'MONDAY',
    'TUESDAY',
    'WEDNESDAY',
    'THURSDAY',
    'FRIDAY',
    'SATURDAY',
  ][d.getDay()];
}

let idCounter = 1;
export function nextAgentId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${Date.now()}_${idCounter}`;
}

function stripRawTagsForStreaming(text: string): string {
  // An action written without its tags: never show (or read out) the code.
  if (mayBeCall(text)) return '';
  return text
    .replace(/\{\s*"name"\s*:[\s\S]*$/, '')
    .replace(/<tool_call>[\s\S]*?(?:<\/tool_call>|$)/gi, '')
    .replace(/<a2ui>[\s\S]*?(?:<\/a2ui>|$)/gi, '')
    .trim();
}

function extractRecipientAndBody(prompt: string): {
  recipient: string;
  body: string;
  channel: string;
} {
  const lower = prompt.toLowerCase();
  const channel = lower.includes('whatsapp')
    ? 'WhatsApp'
    : lower.includes('telegram')
      ? 'Telegram'
      : 'SMS';

  const toMatch = prompt.match(
    /(?:to|text|message|reply|call)\s+([A-Za-z0-9+][A-Za-z0-9+\s-]{0,24}?)(?=\s+(?:saying|that|about|:)|$)/i,
  );
  const recipient = toMatch ? toMatch[1].trim() : 'Contact';

  const sayMatch = prompt.match(/(?:saying|that|:)\s*["']?([^"']+)["']?$/i);
  const body = sayMatch ? sayMatch[1].trim() : '';

  return { recipient, body, channel };
}

function summarizeScreenTextToBullets(rawText: string): string[] {
  const lines = rawText
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l.length > 4);
  if (lines.length === 0) {
    return ['No readable text captured on the previous screen.'];
  }
  return lines.slice(0, 4).map(l => (l.length > 120 ? `${l.slice(0, 117)}…` : l));
}

/** Strip spoken wake-words like "Hey Dex, ..." or "Dex: ..." when a command follows. */
export const stripWakePrefix = stripWake;

/** "today at 7:00 PM", for the middle of a sentence. */
const whenInWords = (at: number): string =>
  whenLabel(at)
    .replace(' · ', ' at ')
    .replace(/^Today/, 'today')
    .replace(/^Tomorrow/, 'tomorrow')
    .replace(/^(?=[A-Z][a-z]{2}\b)/, 'on ');

const AND_AFTER: Record<RepeatKind, string> = {
  none: '',
  daily: ' and every day after that',
  weekdays: ' and every weekday after that',
  weekly: ' and every week after that',
};

const ALARM_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** [2, 3, 4, 5, 6] → "on weekdays" (1 is Sunday, as Android counts). */
function alarmDays(days: number[]): string {
  const key = [...days].sort((a, b) => a - b).join('');
  if (key === '1234567') return 'every day';
  if (key === '23456') return 'on weekdays';
  if (key === '17') return 'on weekends';
  return `every ${days.map(d => ALARM_DAYS[d - 1]).join(' and ')}`;
}

/** Questions whose answer depends on what time it is. */
/** Says it can't, or sends the user off to do it themselves. */
const REFUSES = /\b(?:can['’]?t|cannot|can\s+not|unable|not\s+able|don['’]?t\s+have|no\s+(?:suitable\s+)?(?:tool|function)|try\s+(?:opening|using|searching)|need\s+to\s+(?:check|know)|(?:open|use)\s+the\s+\w+\s+app)\b/i;

const NEEDS_CLOCK = /\b(?:now|today|tonight|tomorrow|hours?|minutes?|mins?|until|till|left|late|early|morning|afternoon|evening|night|what\s+time|currently)\b/i;
/** More than one thing was asked: the first action done is not the whole of it. */
const MORE_TO_DO = /\b(?:and|then|also|after\s+that|what|which|how|why|tell\s+me)\b|,/i;

const plainWords = (t: string) => ` ${t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
/** The model named something the user said themselves. */
const saidByUser = (words: string, prompt: string): boolean =>
  !!words.trim() && plainWords(prompt).includes(plainWords(words));

const NEVER_MIND = /^(?:no|nope|cancel(?:\s+(?:it|that))?|never\s?mind|stop|leave\s+it|forget\s+it|nothing|don'?t|not\s+now|skip(?:\s+it)?)$/i;
const YES = /^(?:yes|yeah|yep|yup|ya|sure|ok|okay|do\s+it|go\s+ahead|confirm|delete(?:\s+(?:them|all))?|please\s+do|haan?)(?:\s+(?:please|delete(?:\s+(?:them|all))?|do\s+it))?$/i;

/** What an answer to Dex's question turns into: a full request, or the thing itself. */
type Completed = string | null | ((callbacks: AgentTurnCallbacks, token: AgentCancelToken) => Promise<void>);

const NEW_QUESTION = /^(?:what|when|where|who|why|how|which|do|does|did|is|are|am|will|can|could|should|would|tell|show|give|read|check)(?:['’]?s)?\b/i;
/** A name, place or title as the answer to a question. Null when it is a new question instead ("what's the time in Delhi"). */
const nameFrom = (answer: string, make: (name: string) => string): string | null => {
  const words = answer.trim().split(/\s+/).length;
  return words > 7 || (words > 2 && NEW_QUESTION.test(answer.trim())) ? null : make(answer.trim());
};

export function createAgentOrchestrator(deps: AgentDeps) {
  /** > 0 while running a step the user explicitly approved. */
  let approvalDepth = 0;
  const { llm, device, maxSteps = 5 } = deps;

  /**
   * A question Dex just asked ("For how long?"), so a bare "10 minutes"
   * finishes the request instead of starting a new one.
   */
  let pending: { question: string; at: number; complete: (answer: string) => Completed | Promise<Completed> } | null = null;
  const PENDING_MS = 3 * 60000;

  function askBack(
    question: string,
    chips: string[],
    callbacks: AgentTurnCallbacks,
    complete: (answer: string) => Completed | Promise<Completed>,
  ): void {
    pending = { question, at: Date.now(), complete };
    callbacks.onTextDelta(question);
    if (chips.length > 0) callbacks.onFollowUps?.(chips);
  }

  /** The same callbacks, as the smaller features take them. */
  function kitOf(callbacks: AgentTurnCallbacks, token: AgentCancelToken): RouteKit {
    return {
      say: text => callbacks.onTextDelta(text),
      chips: texts => callbacks.onFollowUps?.(texts),
      card: build => {
        const sid = nextAgentId('surf_card');
        callbacks.onA2UIMessages(build(sid), sid);
      },
      ask: (question, chips, next) =>
        askBack(question, chips, callbacks, a => {
          const then = next(a);
          return typeof then === 'function' ? (cbs, tok) => then(kitOf(cbs, tok)) : then;
        }),
      cancelled: () => token.cancelled,
    };
  }

  /** The waiting question, if this message comes straight after it. */
  function takePending(history: ChatMessage[]): typeof pending {
    const waiting = pending;
    pending = null;
    if (!waiting || Date.now() - waiting.at > PENDING_MS) return null;
    // Another chat, or something was said in between.
    const last = [...history].reverse().find(m => m.role === 'assistant');
    return last && !(last.text ?? '').includes(waiting.question) ? null : waiting;
  }

  /** The app Dex last opened, so "click the Asha profile" knows where. */
  let lastApp: { label: string; packageName: string; at: number } | null = null;
  const LAST_APP_MS = 30 * 60000;

  /** "Open insta": the installed app that name means. False only with `sure` and no such app. */
  async function openNamedApp(
    query: string,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
    sure = true,
  ): Promise<boolean> {
    const apps = await device.listInstalledApps().catch(() => []);
    if (token.cancelled) return true;
    const found = apps.length > 0 ? findInstalledApp(query, apps) : null;
    if (!found && !sure) return false;
    if (found && 'choices' in found) {
      askBack(`Which one: ${found.choices.join(' or ')}?`, found.choices.map(c => `Open ${c}`), callbacks, a =>
        findInstalledApp(a, apps) ? `open ${a}` : null,
      );
      return true;
    }
    if (apps.length > 0 && !found) {
      callbacks.onTextDelta(`I couldn't find an app called “${query}” on this phone.`);
      callbacks.onFollowUps?.([`Search ${query} in Play Store`]);
      return true;
    }
    const res = await executeToolWithTrace('open_app', { query: found ? found.app.packageName : query }, callbacks);
    if (token.cancelled) return true;
    const label = (res.result as { label?: string } | null)?.label ?? found?.app.label ?? query;
    callbacks.onTextDelta(res.ok ? `Opened ${label}.` : res.error ?? `Could not open ${label}.`);
    return true;
  }

  const NEEDS_ACCESSIBILITY =
    'To see and tap inside other apps, Dex needs **Accessibility** on that device:\n\n1. Open **Settings → Accessibility → Installed apps** (or Downloaded apps) and turn on **Dex**.\n2. If Android says it was denied: **Settings → Apps → Dex → ⋮ → Allow restricted settings**, then try step 1 again.\n\nIt only looks at the screen when you ask.';

  /**
   * Back, home, volume up, which app is open. `remote`: asked from the paired
   * phone, where cards can't be shown or tapped, so answers must be in words.
   */
  async function runScreenControlRoute(
    prompt: string,
    remote: boolean,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<boolean> {
    if (remote) {
      const quick = parseQuickActionIntent(prompt);
      if (quick?.kind === 'read_screen') {
        const res = await executeToolWithTrace('read_screen_text', {}, callbacks);
        if (token.cancelled) return true;
        const info = res.result as { appName?: string; text?: string } | null;
        const lines = info?.text ? summarizeScreenTextToBullets(info.text) : [];
        callbacks.onTextDelta(
          !res.ok
            ? NEEDS_ACCESSIBILITY
            : lines.length > 0
              ? `On screen in **${info?.appName || 'the app'}**:\n\n${lines.map(l => `• ${l}`).join('\n')}`
              : 'There is nothing to read: Dex itself is on screen, or the app hides its text.',
        );
        return true;
      }
    }
    const cmd = parseScreenControl(prompt);
    if (!cmd) return false;
    // Here, "type …" is more likely a question for the assistant.
    if (cmd.kind === 'type' && !remote) return false;
    if (cmd.kind === 'open_site') {
      const res = await executeToolWithTrace('open_url', { url: cmd.url }, callbacks);
      callbacks.onTextDelta(res.ok ? `Opened ${cmd.url}.` : res.error ?? 'Could not open that page.');
      return true;
    }
    if (cmd.kind === 'media') {
      const res = await executeToolWithTrace(
        'control_media',
        { action: cmd.action === 'resume' ? 'play' : 'pause' },
        callbacks,
      );
      callbacks.onTextDelta(
        res.ok ? (cmd.action === 'pause' ? 'Paused.' : 'Playing again.') : res.error ?? 'Nothing is playing.',
      );
      return true;
    }
    if (cmd.kind === 'volume_step') {
      const now = await device.getDeviceStatus().catch(() => null);
      const percent = Math.max(0, Math.min(100, (now?.mediaVolumePct ?? 50) + (cmd.up ? 15 : -15)));
      const res = await executeToolWithTrace('set_volume', { stream: 'media', percent }, callbacks);
      callbacks.onTextDelta(
        res.ok ? `Media volume is now about ${percent}%.` : res.error ?? 'Could not change the volume.',
      );
      return true;
    }
    const perms = await device.getPermissionStatus().catch(() => null);
    if (!perms?.accessibility) {
      callbacks.onTextDelta(NEEDS_ACCESSIBILITY);
      return true;
    }
    if (cmd.kind === 'front_app') {
      const screen = await device.getScreenElements().catch(() => null);
      callbacks.onTextDelta(
        screen?.appName ? `**${screen.appName}** is open.` : 'Dex or the home screen is open.',
      );
      return true;
    }
    const res = await executeToolWithTrace(
      'perform_ui_action',
      cmd.kind === 'type' ? { action: 'type', text: cmd.text } : { action: cmd.action },
      callbacks,
    );
    const done = {
      back: 'Went back.',
      home: 'Went to the home screen.',
      recents: 'Opened recent apps.',
      lock: 'Locked the screen.',
      screenshot: 'Took a screenshot. It is in the gallery.',
    };
    callbacks.onTextDelta(
      res.ok
        ? cmd.kind === 'type'
          ? 'Typed it in the text box on screen. I did not press Send or Enter.'
          : done[cmd.action]
        : res.error ?? 'That did not work.',
    );
    return true;
  }

  /** Videos last offered to the paired phone, to pick from by number. */
  let offered: { videos: FoundVideo[]; query: string; appLabel: string; at: number } | null = null;
  /** The paired device that last sent a list here. */
  let pickFrom: { id: string; at: number } | null = null;
  const PICK_MS = 30 * 60000;
  /** The paired device last controlled from here, so "click …" carries on there. */
  let controlling: { id: string; at: number } | null = null;
  const CONTROL_MS = 15 * 60000;

  async function listVideos(
    query: string,
    appLabel: string,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
    /** Videos already listed, to carry on after. */
    known: FoundVideo[] = [],
  ): Promise<boolean> {
    const perms = await device.getPermissionStatus().catch(() => null);
    if (!perms?.accessibility) return false;
    const videos: FoundVideo[] = [];
    const seen = (title: string) => [...known, ...videos].some(v => v.title === title);
    const maxScrolls = known.length > 0 ? 14 : 5;
    await device.pause(known.length > 0 ? 300 : 1500);
    let scrolls = 0;
    let looks = 0;
    for (let i = 0; i < maxScrolls + 11 && videos.length < 5 && scrolls < maxScrolls && !token.cancelled; i += 1) {
      const screen = await device.getScreenElements().catch(() => ({ appName: '', elements: [] }));
      // Scrolling can hide the search box, so once seen the page is trusted.
      if (screen.appName === appLabel && (looks > 0 || showsSearch(screen.elements, query))) {
        for (const el of screen.elements) {
          const video = readVideo(el.label);
          if (video && videos.length < 5 && !seen(video.title)) {
            videos.push(video);
          }
        }
        // The top can be all channel and Shorts: scroll on once it has loaded.
        if (screen.elements.length > 0) looks += 1;
        if (videos.length < 5 && (videos.length > 0 || known.length > 0 || looks >= 3)) {
          scrolls += 1;
          await device.performUiAction('scroll_down').catch(() => null);
        }
      }
      if (i === RESEND_AFTER && looks === 0 && !token.cancelled) await openYouTubeSearch(query);
      // Passing videos already listed needs no long wait.
      const passing = known.length > 0 && looks > 1 && videos.length === 0;
      if (videos.length < 5) await device.pause(passing ? 400 : 900);
    }
    if (videos.length === 0) return false;
    offered = { videos: [...known, ...videos], query, appLabel, at: Date.now() };
    offeredInApp = null;
    callbacks.onTextDelta(
      `${known.length > 0 ? 'More videos' : 'Videos'} for **${query}**:\n\n${videos
        .map((v, i) => `${known.length + i + 1}. ${v.title} (${v.length})`)
        .join('\n')}\n\nSay "play ${known.length + 2}", "show more", or tap one below.`,
    );
    return true;
  }

  /** "Show more", after a list: carries on down the same results. */
  async function moreOffered(prompt: string, token: AgentCancelToken, callbacks: AgentTurnCallbacks): Promise<boolean> {
    const none = (query: string) =>
      callbacks.onTextDelta(`I couldn't find more for **${query}**. You can still pick from the list above.`);
    if (offered && Date.now() - offered.at < PICK_MS) {
      const { videos, query, appLabel } = offered;
      const screen = await look();
      if (screen.appName !== appLabel || !showsSearch(screen.elements, query)) {
        await openYouTubeSearch(query);
        await device.pause(1200);
      }
      const found = await listVideos(query, appLabel, token, callbacks, videos);
      if (!found && !token.cancelled) none(query);
      return true;
    }
    if (offeredInApp && Date.now() - offeredInApp.at < PICK_MS) {
      const { labels, before, query, app, where } = offeredInApp;
      // The list was left: "scroll some more" then means the page in front.
      if (parseTapCommand(prompt)?.kind === 'scroll' && (await look()).appName !== where) return false;
      let fresh: string[] = [];
      for (let i = 0; i < 4 && fresh.length === 0 && !token.cancelled; i += 1) {
        if ((await look()).appName !== where) break;
        await device.performUiAction('scroll_down').catch(() => null);
        await device.pause(900);
        const now = (await look()).elements.filter(e => e.clickable && !e.editable).map(e => e.label);
        fresh = searchResults([...before, ...labels], now, query).filter(l => !isRiskyTap(l));
      }
      if (token.cancelled) return true;
      if (fresh.length === 0) {
        none(query);
        return true;
      }
      offeredInApp = { ...offeredInApp, labels: [...labels, ...fresh], at: Date.now() };
      callbacks.onTextDelta(
        `More results for **${query}** in **${app.label}**:\n\n${fresh
          .map((l, i) => `${labels.length + i + 1}. ${l.replace(/\s+/g, ' ').slice(0, 90)}`)
          .join('\n')}\n\nSay "play ${labels.length + 1}", "show more", or tap one below.`,
      );
      return true;
    }
    return false;
  }

  /** Results last offered from an app without a search address, by screen label. */
  let offeredInApp: { labels: string[]; before: string[]; query: string; app: { label: string; packageName: string }; where: string; at: number } | null = null;

  const look = () =>
    device.getScreenElements().catch(() => ({ appName: '', elements: [] as UiElementInfo[] }));

  const YOUTUBE = 'com.google.android.youtube';
  /** Looks to wait for the results page before sending the search again. */
  const RESEND_AFTER = 5;
  const openYouTubeSearch = (query: string) =>
    device.openUrlInApp(searchUrl(query, YOUTUBE) ?? '', YOUTUBE).catch(() => false);

  /** The results page for this search, not a page still showing from before. */
  const showsSearch = (elements: UiElementInfo[], query: string) => {
    const plain = (t: string) => t.toLowerCase().replace(/\s+/g, ' ').trim();
    return elements.some(e => plain(e.label) === plain(query));
  };

  /** Looks again every moment until `ready` finds something in that app. */
  async function waitOnScreen<T>(
    appLabel: string | null,
    token: AgentCancelToken,
    tries: number,
    ready: (elements: UiElementInfo[]) => T | null | undefined,
  ): Promise<T | null> {
    for (let i = 0; i < tries && !token.cancelled; i += 1) {
      const screen = await look();
      if (appLabel === null ? screen.appName : screen.appName.includes(appLabel)) {
        const hit = ready(screen.elements);
        if (hit) return hit;
      }
      await device.pause(700);
    }
    return null;
  }

  /** Opens an app, taps its own Search, types, and lists or starts what it finds. */
  async function searchInsideApp(
    search: AppSearch,
    app: { label: string; packageName: string },
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    const opened = await executeToolWithTrace('open_app', { query: app.packageName }, callbacks);
    if (!opened.ok) {
      callbacks.onTextDelta(opened.error ?? `Could not open ${app.label}.`);
      return;
    }
    const tap = (index: number) => device.performUiAction('click', index).catch(() => null);
    const stuck = `Opened **${app.label}**, but I couldn't find its search box. If it's asking for a profile or sign-in, finish that first, then ask again.`;

    const findEntry = (els: UiElementInfo[]) =>
      els.find(e => e.editable && isSearchLabel(e.label)) ??
      els.find(e => e.clickable && isSearchLabel(e.label));
    let entry = await waitOnScreen(app.label, token, 7, findEntry);
    // It may have come back on a page with no Search, such as a video or a
    // help page from another app. Go back, and reopen it if that closed it.
    for (let i = 0; i < 3 && !entry && !token.cancelled; i += 1) {
      await device.performUiAction('back').catch(() => null);
      await device.pause(800);
      if (!(await look()).appName.includes(app.label)) {
        await device.openApp(app.packageName).catch(() => null);
        await device.pause(800);
      }
      entry = await waitOnScreen(app.label, token, 3, findEntry);
    }
    if (token.cancelled) return;
    if (!entry) {
      callbacks.onTextDelta(stuck);
      return;
    }
    let box: UiElementInfo | null = entry.editable ? entry : null;
    if (!box) {
      await tap(entry.index);
      await device.pause(800);
      box = await waitOnScreen(null, token, 4, findSearchBox);
      if (!box) {
        // Some apps show a Search page first, with the box to tap on it.
        const again = await waitOnScreen(null, token, 2, els =>
          els.find(e => e.clickable && isSearchLabel(e.label) && e.centerY < entry.centerY) ??
          els.find(e => e.clickable && isSearchLabel(e.label)),
        );
        if (again) {
          await tap(again.index);
          await device.pause(800);
          box = await waitOnScreen(null, token, 5, findSearchBox);
        }
      }
    }
    if (token.cancelled) return;
    if (!box) {
      callbacks.onTextDelta(stuck);
      return;
    }
    const before = (await look()).elements.map(e => e.label);
    const type = (index: number) =>
      executeToolWithTrace(
        'perform_ui_action',
        { action: 'type', elementIndex: index, text: search.query },
        callbacks,
      );
    let typed = await type(box.index);
    if (!typed.ok && !token.cancelled) {
      // The page was still opening and swapped the box: find the new one.
      await device.pause(900);
      const fresh = await waitOnScreen(null, token, 3, findSearchBox);
      if (fresh) typed = await type(fresh.index);
    }
    if (!typed.ok) {
      callbacks.onTextDelta(`I opened search in **${app.label}**, but couldn't type there.`);
      return;
    }
    await device.pause(600);
    await device.performUiAction('enter').catch(() => null);
    await device.pause(2000);

    const read = (els: UiElementInfo[]) => {
      const labels = els.filter(e => e.clickable && !e.editable).map(e => e.label);
      const found = searchResults(before, labels, search.query).filter(l => !isRiskyTap(l));
      return found.length > 0 ? found : null;
    };
    const labels = await waitOnScreen(null, token, 8, read);
    if (token.cancelled) return;
    if (!labels) {
      callbacks.onTextDelta(
        `Searched for **${search.query}** in **${app.label}**. I couldn't read the results there, so please look on that screen.`,
      );
      return;
    }
    const where = (await look()).appName || app.label;
    offeredInApp = { labels, before, query: search.query, app, where, at: Date.now() };
    offered = null;
    if (search.play) {
      await openOffered(labels[0], true, token, callbacks);
      return;
    }
    callbacks.onTextDelta(
      `Results for **${search.query}** in **${app.label}**:\n\n${labels
        .map((l, i) => `${i + 1}. ${l.replace(/\s+/g, ' ').slice(0, 90)}`)
        .join('\n')}\n\nSay "play 2", "show more", or tap one below.`,
    );
  }

  /** Opens a listed result and, when asked to play, presses its Play button. */
  async function openOffered(
    label: string,
    play: boolean,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    if (!offeredInApp) return;
    const { app, where } = offeredInApp;
    const name = label.replace(/\s+/g, ' ').slice(0, 90);
    if ((await look()).appName !== where) {
      await device.openApp(app.packageName).catch(() => null);
    }
    const hit = await waitOnScreen(where, token, 5, els =>
      els.find(e => e.clickable && e.label.trim() === label),
    );
    if (token.cancelled) return;
    if (!hit) {
      callbacks.onTextDelta(`**${name}** isn't on the screen in **${app.label}** any more. Please search again.`);
      return;
    }
    const res = await executeToolWithTrace(
      'perform_ui_action',
      { action: 'click', elementIndex: hit.index },
      callbacks,
    );
    if (!res.ok) {
      callbacks.onTextDelta(res.error ?? 'Could not open it.');
      return;
    }
    if (play) {
      await device.pause(1500);
      const start = await waitOnScreen(app.label, token, 6, els =>
        els.find(e => e.clickable && START_RE.test(e.label.trim()) && !isRiskyTap(e.label)),
      );
      if (token.cancelled) return;
      if (start) {
        await tapAndForget(start.index);
        callbacks.onTextDelta(`Playing **${name}** in **${app.label}**.`);
        return;
      }
    }
    callbacks.onTextDelta(
      `Opened **${name}** in **${app.label}**.${play ? " I didn't see a Play button there." : ''}`,
    );
  }
  const tapAndForget = (index: number) => device.performUiAction('click', index).catch(() => null);

  /** "Play 2", after a list was sent: finds that video again and starts it. */
  async function playOffered(
    pick: NonNullable<ReturnType<typeof parsePick>>,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<boolean> {
    if (offeredInApp && Date.now() - offeredInApp.at < PICK_MS) {
      const { labels } = offeredInApp;
      let label: string | undefined;
      if ('index' in pick) {
        label = labels[pick.index];
        if (!label) {
          callbacks.onTextDelta(`There are ${labels.length} results in the list. Which number?`);
          return true;
        }
      } else {
        const hit = findOnScreen(pick.words, labels.map((l, index) => ({ index, label: l })));
        if (!hit || !('item' in hit)) return false;
        label = hit.item.label;
      }
      await openOffered(label, true, token, callbacks);
      return true;
    }
    if (!offered || Date.now() - offered.at > PICK_MS) return false;
    const { videos, appLabel } = offered;
    let video: FoundVideo | undefined;
    if ('index' in pick) {
      video = videos[pick.index];
      if (!video) {
        callbacks.onTextDelta(`There are ${videos.length} videos in the list. Which number?`);
        return true;
      }
    } else {
      const hit = findOnScreen(pick.words, videos.map((v, index) => ({ index, label: v.title })));
      if (!hit || !('item' in hit)) return false;
      video = videos[hit.item.index];
    }
    const wanted = video.title;
    // The same search can come back in another order: look for this exact title.
    const opened = await openYouTubeSearch(wanted);
    if (opened) await device.pause(1500);
    let looks = 0;
    for (let i = 0; opened && i < 18 && !token.cancelled; i += 1) {
      const screen = await device.getScreenElements().catch(() => ({ appName: '', elements: [] }));
      if (screen.appName === appLabel && showsSearch(screen.elements, wanted)) {
        const el = screen.elements.find(e => readVideo(e.label)?.title === wanted);
        if (el) {
          const res = await executeToolWithTrace(
            'perform_ui_action',
            { action: 'click', elementIndex: el.index },
            callbacks,
          );
          if (res.ok) {
            callbacks.onTextDelta(`Playing **${wanted}** on YouTube.`);
            return true;
          }
          break;
        }
        if (screen.elements.length > 0) looks += 1;
        if (looks >= 3 || screen.elements.some(e => readVideo(e.label))) {
          await device.performUiAction('scroll_down').catch(() => null);
        }
      }
      if (i === RESEND_AFTER && looks === 0 && !token.cancelled) await openYouTubeSearch(wanted);
      await device.pause(900);
    }
    callbacks.onTextDelta(`I couldn't find **${wanted}** in the results any more. Please search again.`);
    return true;
  }

  /** After a YouTube search opens, starts the first result. */
  async function playFirstVideo(
    query: string,
    appLabel: string,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    const opened = `Opened YouTube results for **${query}**.`;
    const perms = await device.getPermissionStatus().catch(() => null);
    if (!perms?.accessibility) {
      callbacks.onTextDelta(
        `${opened} Tap a video to play it. To let Dex start it for you, turn on **Accessibility** for Dex on that device.`,
      );
      return;
    }
    // Let the old page go before reading the new one.
    await device.pause(1500);
    let looks = 0;
    for (let i = 0; i < 12 && !token.cancelled; i += 1) {
      const screen = await device.getScreenElements().catch(() => ({ appName: '', elements: [] }));
      const ready = screen.appName === appLabel && showsSearch(screen.elements, query);
      const video = ready ? firstVideo(screen.elements) : null;
      if (video) {
        const res = await executeToolWithTrace(
          'perform_ui_action',
          { action: 'click', elementIndex: video.index },
          callbacks,
        );
        callbacks.onTextDelta(
          res.ok
            ? `Playing **${readVideo(video.label)?.title ?? query}** on YouTube.`
            : `${opened} I couldn't start the video, so please tap one.`,
        );
        return;
      }
      if (ready) looks += 1;
      if (ready && looks >= 3) await device.performUiAction('scroll_down').catch(() => null);
      if (i === RESEND_AFTER && looks === 0 && !token.cancelled) await openYouTubeSearch(query);
      await device.pause(900);
    }
    if (!token.cancelled) {
      callbacks.onTextDelta(`${opened} I couldn't pick out a video there, so please tap one.`);
    }
  }

  async function runAppSearchRoute(
    search: AppSearch,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
    remote: boolean,
  ): Promise<void> {
    // An older list must not answer "play 2" for this new search.
    offered = null;
    offeredInApp = null;
    const apps = await device.listInstalledApps().catch(() => []);
    if (token.cancelled) return;
    const app = findSearchApp(search.app, apps);
    if (app === undefined) {
      callbacks.onTextDelta(`I couldn't find an app called "${search.app}" on this device.`);
      return;
    }
    const url = searchUrl(search.query, app?.packageName ?? null);
    if (app && url === null) {
      const perms = await device.getPermissionStatus().catch(() => null);
      if (token.cancelled) return;
      if (perms?.accessibility) {
        await searchInsideApp(search, app, token, callbacks);
        return;
      }
    }
    const opened =
      url !== null &&
      (await device.openUrlInApp(url, app?.packageName ?? '').catch(() => false));
    if (opened) {
      if (app) lastApp = { ...app, at: Date.now() };
      if (search.play && app?.packageName === 'com.google.android.youtube') {
        await playFirstVideo(search.query, app.label, token, callbacks);
        return;
      }
      // Asked from the phone: it can't see this screen, so send the choices.
      if (remote && app?.packageName === 'com.google.android.youtube') {
        if (await listVideos(search.query, app.label, token, callbacks)) return;
      }
      callbacks.onTextDelta(
        `Searching for **${search.query}** in ${app ? `**${app.label}**` : 'your browser'}.`,
      );
      return;
    }
    if (!app) {
      callbacks.onTextDelta('Could not open a browser on this device.');
      return;
    }
    const res = await executeToolWithTrace('open_app', { query: app.packageName }, callbacks);
    callbacks.onTextDelta(
      res.ok
        ? `Opened **${app.label}**, but it doesn't let me start a search from outside. Please type "${search.query}" there.`
        : res.error ?? `Could not open ${app.label}.`,
    );
  }

  /** "What profiles are available?": names what can be tapped on this screen. */
  async function runChoicesRoute(
    appName: string | undefined,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    const perms = await device.getPermissionStatus().catch(() => null);
    if (!perms?.accessibility) {
      callbacks.onTextDelta(NEEDS_ACCESSIBILITY);
      return;
    }
    let where = '';
    let names: string[] = [];
    let want: string | null = null;
    if (appName) {
      const named = findInstalledApp(appName, await device.listInstalledApps().catch(() => []));
      if (named && 'app' in named) {
        want = named.app.label;
        if ((await look()).appName !== want) {
          await executeToolWithTrace('open_app', { query: named.app.packageName }, callbacks);
          await device.pause(1500);
        }
      }
    }
    for (let i = 0; i < 10 && names.length === 0 && !token.cancelled; i += 1) {
      if (i > 0) await device.pause(600);
      const screen = await look();
      if (want && screen.appName !== want) continue;
      where = screen.appName || where;
      names = tapChoices(screen.elements);
    }
    if (token.cancelled) return;
    callbacks.onTextDelta(
      names.length > 0
        ? `You can tap these in **${where}**:\n\n${names.map(n => `• ${n}`).join('\n')}\n\nSay "click" and the name.`
        : !where
          ? 'Dex itself is on that screen. Open an app first, for example "open Netflix".'
          : `I couldn't see anything to tap in **${where}**. Some apps, like video and banking ones, hide their screen from other apps.`,
    );
  }

  async function runTapRoute(
    cmd: TapCommand,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    if (cmd.kind === 'tap' && isRiskyTap(cmd.target)) {
      callbacks.onTextDelta(
        `I don't tap "${cmd.target}" for you: it could spend money, send, delete or allow something. Please tap that one yourself.`,
      );
      return;
    }
    const perms = await device.getPermissionStatus().catch(() => null);
    if (!perms?.accessibility) {
      callbacks.onTextDelta(
        NEEDS_ACCESSIBILITY,
      );
      return;
    }

    let screen = await look();
    let where = screen.appName;
    let app: { label: string; packageName: string } | null = null;
    if (cmd.app) {
      const named = findInstalledApp(cmd.app, await device.listInstalledApps().catch(() => []));
      if (named && 'app' in named) app = named.app;
      else {
        callbacks.onTextDelta(`I couldn't find an app called "${cmd.app}" on this device.`);
        return;
      }
    } else if (screen.elements.length === 0) {
      if (lastApp && Date.now() - lastApp.at < LAST_APP_MS) app = lastApp;
      else {
        askBack(
          cmd.kind === 'tap'
            ? `Which app is it in? Say, for example, "click ${cmd.target} in Netflix".`
            : 'Which app? Say, for example, "scroll down in Netflix".',
          [],
          callbacks,
          async a => {
            const name = a.replace(/^(?:in|on|it'?s\s+in|the)\s+/i, '').replace(/\s+app$/i, '');
            const known = findInstalledApp(name, await device.listInstalledApps().catch(() => []));
            if (!known) return null;
            return cmd.kind === 'tap' ? `click ${cmd.target} in ${name}` : `scroll ${cmd.direction} in ${name}`;
          },
        );
        return;
      }
    }
    if (app && (screen.elements.length === 0 || screen.appName !== app.label)) {
      const opened = await executeToolWithTrace('open_app', { query: app.packageName }, callbacks);
      if (!opened.ok) {
        callbacks.onTextDelta(opened.error ?? `Could not open ${app.label}.`);
        return;
      }
      where = app.label;
      screen = { appName: '', elements: [] };
    }

    // The app may still be opening: look again for a few seconds.
    let found: ReturnType<typeof findOnScreen> = null;
    for (let i = 0; i < 14 && !token.cancelled; i += 1) {
      if (screen.appName === where && screen.elements.length > 0) {
        if (cmd.kind === 'scroll') break;
        found = findOnScreen(cmd.target, screen.elements);
        if (found) break;
        // Loaded, and not in view: it may be further down.
        if (i >= 5 && i % 2 === 1) await device.performUiAction('scroll_down').catch(() => null);
      }
      await device.pause(600);
      screen = await look();
    }
    if (token.cancelled) return;
    if (screen.appName !== where || screen.elements.length === 0) {
      callbacks.onTextDelta(
        `I couldn't see ${where || 'the app'}'s screen. Some apps, like video and banking ones, hide it from other apps.`,
      );
      return;
    }
    if (cmd.kind === 'scroll') {
      const res = await executeToolWithTrace(
        'perform_ui_action',
        { action: `scroll_${cmd.direction}` },
        callbacks,
      );
      callbacks.onTextDelta(
        res.ok ? `Scrolled ${cmd.direction} in **${where}**.` : res.error ?? 'Could not scroll.',
      );
      return;
    }
    if (!found) {
      const seen = screen.elements
        .filter(e => e.label && !e.editable)
        .slice(0, 6)
        .map(e => e.label.slice(0, 30));
      callbacks.onTextDelta(
        `I couldn't find "${cmd.target}" in **${where}**.${seen.length > 0 ? ` I can see: ${seen.join(', ')}.` : ''}`,
      );
      return;
    }
    if ('choices' in found) {
      const { choices } = found;
      askBack(`Which one in **${where}**: ${choices.join(' or ')}?`, choices.filter(c => c.length <= 30).map(c => `Click ${c}`), callbacks, a =>
        findOnScreen(a, choices.map((label, index) => ({ index, label }))) ? `click ${a}` : null,
      );
      return;
    }
    if (isRiskyTap(found.item.label)) {
      callbacks.onTextDelta(
        `I found "${found.item.label}" in **${where}**, but I don't tap things that could spend money, send, delete or allow something. Please tap it yourself.`,
      );
      return;
    }
    const res = await executeToolWithTrace(
      'perform_ui_action',
      { action: 'click', elementIndex: found.item.index },
      callbacks,
    );
    callbacks.onTextDelta(
      res.ok ? `Tapped **${found.item.label}** in **${where}**.` : res.error ?? 'Could not tap it.',
    );
  }

  async function executeToolWithTrace(
    toolName: string,
    args: Record<string, unknown>,
    callbacks: AgentTurnCallbacks,
  ): Promise<{ ok: boolean; result: unknown; error?: string }> {
    const traceId = nextAgentId('tool');
    const start = Date.now();
    callbacks.onToolTraceUpsert({
      id: traceId,
      toolName,
      args,
      status: 'running',
    });

    const spec = TOOL_SPECS[toolName];
    if (!spec) {
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName,
        args,
        status: 'error',
        durationMs: Date.now() - start,
        resultSummary: `Unknown tool: ${toolName}`,
      });
      return { ok: false, result: null, error: `Unknown tool: ${toolName}` };
    }

    // Remember settings before changing them so the Activity sheet can undo.
    let before: Record<string, unknown> | null = null;
    if (
      toolName === 'set_volume' ||
      toolName === 'set_brightness' ||
      toolName === 'set_flashlight'
    ) {
      before = (await device
        .getDeviceStatus()
        .catch(() => null)) as unknown as Record<string, unknown> | null;
    }

    const logRun = (run: { ok: boolean; result: unknown; error?: string }) => {
      try {
        const entry = describeToolRun(
          toolName,
          args,
          { ...run, before },
          approvalDepth > 0,
        );
        if (entry) ActivityLog.record(entry);
      } catch {
        // Logging must never break a tool run.
      }
    };

    try {
      const result = await spec.execute(args, device);
      if (toolName === 'open_app') {
        const app = result as { label?: string; packageName?: string } | null;
        if (app?.label && app.packageName) {
          lastApp = { label: app.label, packageName: app.packageName, at: Date.now() };
        }
      }
      logRun({ ok: true, result });
      const memory = (result as { memory?: MemoryItem } | null)?.memory;
      if (memory && toolName === 'save_memory') {
        callbacks.onMemoryNote?.({ kind: 'saved', item: memory });
      } else if (memory && toolName === 'forget_memory') {
        callbacks.onMemoryNote?.({ kind: 'forgot', item: memory });
      }
      const durationMs = Date.now() - start;
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName,
        args,
        status: 'success',
        durationMs,
        resultSummary: summarizeToolResult(toolName, result),
        resultJson: JSON.stringify(result, null, 2).slice(0, 2000),
      });
      return { ok: true, result };
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : String(e);
      logRun({ ok: false, result: null, error: message });
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName,
        args,
        status: 'error',
        durationMs: Date.now() - start,
        resultSummary: message,
      });
      return { ok: false, result: null, error: message };
    }
  }

  function summarizeToolResult(toolName: string, result: unknown): string {
    if (Array.isArray(result)) {
      return `Returned ${result.length} items`;
    }
    if (result && typeof result === 'object') {
      const obj = result as Record<string, unknown>;
      if (toolName === 'get_device_status' && typeof obj.batteryPct === 'number') {
        return `Battery ${obj.batteryPct}%, ${String(obj.networkType ?? '')}`;
      }
      if (toolName === 'read_screen_text') {
        return `Captured ${String(obj.appName || 'screen')}`;
      }
      if (toolName === 'search_past_chats' && typeof obj.found === 'number') {
        return obj.found === 1 ? 'Found 1 chat' : `Found ${obj.found} chats`;
      }
      if (toolName === 'save_memory') {
        return obj.saved ? 'Saved to memory' : 'Already remembered';
      }
      if (toolName === 'set_hotspot' && typeof obj.toggled === 'boolean') {
        return obj.toggled
          ? obj.enabled
            ? 'Hotspot on'
            : 'Hotspot off'
          : 'Opened Hotspot settings';
      }
      if (toolName === 'set_ringer_mode' && typeof obj.mode === 'string') {
        return obj.applied ? `Sound: ${obj.mode}` : 'Needs DND access';
      }
      if (toolName === 'set_dnd' && typeof obj.enabled === 'boolean') {
        return obj.applied
          ? obj.enabled
            ? 'Do Not Disturb on'
            : 'Do Not Disturb off'
          : 'Needs DND access';
      }
      if (toolName === 'set_auto_rotate' && typeof obj.enabled === 'boolean') {
        return obj.applied
          ? obj.enabled
            ? 'Auto-rotate on'
            : 'Auto-rotate off'
          : 'Needs Modify settings';
      }
      if (toolName === 'control_media' && typeof obj.action === 'string') {
        return `Media: ${obj.action}`;
      }
      if (toolName === 'set_wifi' && typeof obj.mode === 'string') {
        return obj.mode === 'panel' ? 'Opened Internet panel' : 'Opened Wi-Fi settings';
      }
      if (toolName === 'set_bluetooth' && typeof obj.mode === 'string') {
        return obj.mode === 'prompt' ? 'Bluetooth popup' : 'Opened Bluetooth settings';
      }
      if (toolName === 'open_system_setting' && typeof obj.target === 'string') {
        return `Opened ${obj.target.replace(/_/g, ' ')} settings`;
      }
      if (toolName === 'pause_accessibility') {
        return obj.disabled ? 'Paused for banking' : 'Already off';
      }
      if (toolName === 'get_latest_otp') {
        return obj.found ? `OTP ${String(obj.code ?? '')}` : 'No recent OTP';
      }
      if (toolName === 'get_expense_summary' && typeof obj.totalSpent === 'number') {
        return `${formatMoney(obj.totalSpent, String(obj.currency ?? '₹'))} spent`;
      }
      if (toolName === 'get_now_playing') {
        return obj.hasSession ? String(obj.title || 'Active media') : 'Nothing playing';
      }
      if (toolName === 'navigate_to' && typeof obj.destination === 'string') {
        return `Navigating to ${obj.destination}`;
      }
      if (toolName === 'play_media_query' && typeof obj.app === 'string') {
        return `Playing on ${obj.app}`;
      }
    }
    return 'Completed';
  }

  async function runDeviceCommandRoute(
    cmd: DeviceCommand,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    switch (cmd.kind) {
      case 'banking_mode': {
        const res = await executeToolWithTrace('pause_accessibility', {}, callbacks);
        if (token.cancelled) return;
        callbacks.onTextDelta(
          res.ok
            ? formatBankingModeReply(res.result as DisableAccessibilityResult)
            : `Couldn't pause Screen reader & taps: ${res.error ?? 'unknown error'}.`,
        );
        return;
      }
      case 'hotspot': {
        if (cmd.action === 'open') {
          const res = await executeToolWithTrace(
            'open_system_setting',
            { target: 'hotspot' },
            callbacks,
          );
          if (token.cancelled) return;
          callbacks.onTextDelta(
            res.ok
              ? 'Opened Hotspot settings.'
              : `I couldn't open Hotspot settings: ${res.error ?? 'unknown error'}.`,
          );
          return;
        }
        const res = await executeToolWithTrace(
          'set_hotspot',
          { enabled: cmd.action === 'on' },
          callbacks,
        );
        if (token.cancelled) return;
        callbacks.onTextDelta(
          res.ok
            ? formatHotspotReply(res.result as HotspotResult)
            : `I couldn't change the hotspot: ${res.error ?? 'unknown error'}.`,
        );
        return;
      }
      case 'dnd': {
        const res = await executeToolWithTrace('set_dnd', { enabled: cmd.enabled }, callbacks);
        if (token.cancelled) return;
        callbacks.onTextDelta(
          res.ok
            ? formatDndReply(res.result as DndResult)
            : `I couldn't change Do Not Disturb: ${res.error ?? 'unknown error'}.`,
        );
        return;
      }
      case 'ringer': {
        const res = await executeToolWithTrace('set_ringer_mode', { mode: cmd.mode }, callbacks);
        if (token.cancelled) return;
        callbacks.onTextDelta(
          res.ok
            ? formatRingerReply(res.result as RingerModeResult)
            : `I couldn't change sound mode: ${res.error ?? 'unknown error'}.`,
        );
        return;
      }
      case 'auto_rotate': {
        const res = await executeToolWithTrace(
          'set_auto_rotate',
          { enabled: cmd.enabled },
          callbacks,
        );
        if (token.cancelled) return;
        callbacks.onTextDelta(
          res.ok
            ? formatAutoRotateReply(res.result as AutoRotateResult)
            : `I couldn't change Auto-rotate: ${res.error ?? 'unknown error'}.`,
        );
        return;
      }
      case 'flashlight': {
        const res = await executeToolWithTrace(
          'set_flashlight',
          { enabled: cmd.enabled },
          callbacks,
        );
        if (token.cancelled) return;
        callbacks.onTextDelta(
          res.ok
            ? `✓ Turned ${cmd.enabled ? 'on' : 'off'} the flashlight.`
            : `I couldn't switch the flashlight: ${res.error ?? 'unknown error'}.`,
        );
        return;
      }
      case 'volume': {
        const res = await executeToolWithTrace(
          'set_volume',
          { stream: cmd.stream, percent: cmd.percent },
          callbacks,
        );
        if (token.cancelled) return;
        callbacks.onTextDelta(
          res.ok
            ? `✓ Set ${cmd.stream} volume to ${cmd.percent}%.`
            : `I couldn't change the volume: ${res.error ?? 'unknown error'}.`,
        );
        return;
      }
      case 'brightness': {
        const res = await executeToolWithTrace(
          'set_brightness',
          { percent: cmd.percent },
          callbacks,
        );
        if (token.cancelled) return;
        callbacks.onTextDelta(
          res.ok
            ? `✓ Set brightness to ${cmd.percent}%.`
            : `I couldn't change brightness: ${res.error ?? 'unknown error'}.`,
        );
        return;
      }
      case 'volume_step': {
        const now = await device.getDeviceStatus().catch(() => null);
        if (token.cancelled) return;
        const level = { media: now?.mediaVolumePct, ring: now?.ringVolumePct, alarm: now?.alarmVolumePct, notification: now?.notificationVolumePct }[cmd.stream];
        const name = cmd.stream[0].toUpperCase() + cmd.stream.slice(1);
        if (typeof level !== 'number') {
          askBack(`What should the ${cmd.stream} volume be, from 0 to 100%?`, ['30%', '50%', '80%'], callbacks, a =>
            /\d/.test(a) ? `set ${cmd.stream} volume to ${a}` : null,
          );
          return;
        }
        const percent = Math.max(0, Math.min(100, level + (cmd.up ? cmd.by : -cmd.by)));
        if (percent === level) {
          callbacks.onTextDelta(`${name} volume is already ${cmd.up ? 'at its highest' : 'at 0%'}.`);
          return;
        }
        const res = await executeToolWithTrace('set_volume', { stream: cmd.stream, percent }, callbacks);
        if (token.cancelled) return;
        callbacks.onTextDelta(
          res.ok ? `✓ ${name} volume is now ${percent}%.` : `I couldn't change the volume: ${res.error ?? 'unknown error'}.`,
        );
        return;
      }
      case 'brightness_step': {
        const now = await device.getDeviceStatus().catch(() => null);
        if (token.cancelled) return;
        const level = now?.brightnessPct ?? 50;
        const percent = Math.max(5, Math.min(100, level + (cmd.up ? cmd.by : -cmd.by)));
        if (percent === level) {
          callbacks.onTextDelta(`Brightness is already at its ${cmd.up ? 'highest' : 'lowest'}.`);
          return;
        }
        const res = await executeToolWithTrace('set_brightness', { percent }, callbacks);
        if (token.cancelled) return;
        callbacks.onTextDelta(
          res.ok ? `✓ Brightness is now ${percent}%.` : `I couldn't change brightness: ${res.error ?? 'unknown error'}.`,
        );
        return;
      }
      case 'media': {
        const res = await executeToolWithTrace(
          'control_media',
          { action: cmd.action },
          callbacks,
        );
        if (token.cancelled) return;
        callbacks.onTextDelta(
          res.ok
            ? formatMediaReply(res.result as MediaControlResult)
            : `I couldn't control media playback: ${res.error ?? 'unknown error'}.`,
        );
        return;
      }
      case 'wifi': {
        const res = await executeToolWithTrace(
          'set_wifi',
          { enabled: cmd.enabled, label: cmd.label },
          callbacks,
        );
        if (token.cancelled) return;
        callbacks.onTextDelta(
          res.ok
            ? formatWifiReply(res.result as WifiPanelResult, cmd.enabled, cmd.label)
            : `I couldn't open ${cmd.label} controls: ${res.error ?? 'unknown error'}.`,
        );
        return;
      }
      case 'bluetooth': {
        const res = await executeToolWithTrace(
          'set_bluetooth',
          { enabled: cmd.enabled },
          callbacks,
        );
        if (token.cancelled) return;
        callbacks.onTextDelta(
          res.ok
            ? formatBluetoothReply(res.result as BluetoothResult)
            : `I couldn't open Bluetooth controls: ${res.error ?? 'unknown error'}.`,
        );
        return;
      }
      case 'open_setting': {
        const res = await executeToolWithTrace(
          'open_system_setting',
          { target: cmd.target, label: cmd.label },
          callbacks,
        );
        if (token.cancelled) return;
        if (!res.ok) {
          callbacks.onTextDelta(
            `I couldn't open ${cmd.label} settings: ${res.error ?? 'unknown error'}.`,
          );
          return;
        }
        callbacks.onTextDelta(
          cmd.desired
            ? `Opened ${cmd.label} settings — tap the switch to turn it ${cmd.desired}.`
            : `Opened ${cmd.label} settings.`,
        );
        return;
      }
      case 'now_playing': {
        const res = await executeToolWithTrace('get_now_playing', {}, callbacks);
        if (token.cancelled) return;
        if (!res.ok) {
          callbacks.onTextDelta(`I couldn't check what's playing: ${res.error ?? 'unknown error'}.`);
          return;
        }
        const info = res.result as NowPlayingInfo;
        if (info.needsNotificationAccess) {
          callbacks.onTextDelta(
            'Turn on **App notifications** in Phone access & safety so Dex can read the active media player.',
          );
          return;
        }
        if (!info.hasSession) {
          callbacks.onTextDelta('Nothing is playing on your phone right now.');
          return;
        }
        const by = info.artist ? ` by ${info.artist}` : '';
        const onApp = info.appName ? ` on ${info.appName}` : '';
        callbacks.onTextDelta(
          `${info.playing ? '🎵 Now playing' : '⏸ Paused'}: **${info.title || 'Unknown track'}**${by}${onApp}.`,
        );
        const sid = nextAgentId('surf_now');
        callbacks.onA2UIMessages(buildNowPlayingSurface(sid, info), sid);
        return;
      }
      case 'seek_media': {
        const ok = await device.seekMedia(cmd.offsetSeconds).catch(() => false);
        if (token.cancelled) return;
        const abs = Math.abs(cmd.offsetSeconds);
        callbacks.onTextDelta(
          ok
            ? `✓ ${cmd.offsetSeconds >= 0 ? 'Skipped ahead' : 'Rewound'} ${abs}s.`
            : 'Could not seek the current track (make sure App notifications is on and media is playing).',
        );
        return;
      }
      case 'play_query': {
        const res = await executeToolWithTrace(
          'play_media_query',
          { query: cmd.query, app: cmd.app ?? '' },
          callbacks,
        );
        if (token.cancelled) return;
        if (!res.ok) {
          callbacks.onTextDelta(`I couldn't play "${cmd.query}": ${res.error ?? 'unknown error'}.`);
          return;
        }
        const r = res.result as PlayMediaQueryResult;
        callbacks.onTextDelta(`✓ Opened **${r.app}** for “${r.query}”.`);
        return;
      }
      case 'navigate': {
        const res = await executeToolWithTrace(
          'navigate_to',
          { destination: cmd.destination, mode: cmd.mode },
          callbacks,
        );
        if (token.cancelled) return;
        if (!res.ok) {
          callbacks.onTextDelta(
            `I couldn't start navigation: ${res.error ?? 'unknown error'}.`,
          );
          return;
        }
        const r = res.result as NavigateResult;
        callbacks.onTextDelta(`🗺️ Starting ${r.mode} navigation to **${r.destination}**.`);
        return;
      }
      case 'maps_search': {
        const res = await executeToolWithTrace(
          'search_maps',
          { query: cmd.query },
          callbacks,
        );
        if (token.cancelled) return;
        callbacks.onTextDelta(
          res.ok
            ? `🗺️ Opened Google Maps for **${cmd.query}**.`
            : `I couldn't open Maps: ${res.error ?? 'unknown error'}.`,
        );
        return;
      }
      case 'clock': {
        const res = await executeToolWithTrace(
          'open_clock',
          { target: cmd.target },
          callbacks,
        );
        if (token.cancelled) return;
        const msg =
          cmd.target === 'dismiss'
            ? '✓ Dismissed ringing alarm.'
            : cmd.target === 'timers'
              ? 'Opened your timers.'
              : 'Opened your alarms.';
        callbacks.onTextDelta(
          res.ok ? msg : `I couldn't open the Clock app: ${res.error ?? 'unknown error'}.`,
        );
        return;
      }
      case 'dismiss_notifs': {
        const res = await executeToolWithTrace(
          'dismiss_notifications',
          { appFilter: cmd.appFilter ?? '' },
          callbacks,
        );
        if (token.cancelled) return;
        if (!res.ok) {
          callbacks.onTextDelta(
            res.error ?? 'Turn on App notifications in Phone access & safety to clear notifications.',
          );
          return;
        }
        const r = res.result as DismissNotificationsResult;
        callbacks.onTextDelta(
          r.dismissed > 0
            ? `✓ Cleared ${r.dismissed} ${r.dismissed === 1 ? 'notification' : 'notifications'}${cmd.appFilter ? ` matching “${cmd.appFilter}”` : ''}.`
            : `No clearable notifications${cmd.appFilter ? ` matching “${cmd.appFilter}”` : ''} right now.`,
        );
        return;
      }
      case 'ir_control': {
        const res = await executeToolWithTrace(
          'control_ir_appliance',
          {
            deviceType: cmd.deviceType,
            brand: cmd.brand,
            action: cmd.action,
          },
          callbacks,
        );
        if (token.cancelled) return;
        if (res.ok) {
          const r = res.result as IrTransmitResult;
          callbacks.onTextDelta(`✓ Sent IR command: **${r.label}**.`);
        } else {
          callbacks.onTextDelta(
            `Could not send IR signal: ${res.error ?? 'unknown error'}. If you are on a tablet without an IR blaster, pair a phone that has one in **Paired devices** to send IR commands through it.`,
          );
        }
        return;
      }
      case 'ring_phone': {
        const res = await executeToolWithTrace(
          'ring_phone',
          { durationSeconds: 8, stop: cmd.stop },
          callbacks,
        );
        if (token.cancelled) return;
        if (res.ok) {
          const r = res.result as RingDeviceResult;
          callbacks.onTextDelta(
            r.ringing
              ? `✓ Ringing phone loudly for ${r.durationSeconds} seconds.`
              : '✓ Stopped phone ring.',
          );
        } else {
          callbacks.onTextDelta(`Could not ring phone: ${res.error ?? 'unknown error'}.`);
        }
        return;
      }
    }
  }

  async function tryRunMeshRoute(
    prompt: string,
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
    mode: 'early' | 'fallback',
  ): Promise<boolean> {
    if (ctx.skipMeshForward) return false;
    const mesh = ctx.preferences.mesh;
    if (mode === 'early' && asksConnectedDevices(prompt)) {
      callbacks.onTextDelta(await describeLinked(mesh));
      return true;
    }
    if (
      mode === 'early' &&
      !mesh?.pairedPeerUrl &&
      (namesMissingTablet(prompt, mesh?.linkedDevices ?? []) || parseDeviceFiles(prompt, mesh)?.device === null)
    ) {
      callbacks.onTextDelta(NO_DEVICES);
      return true;
    }
    if (!mesh) return false;
    if (mode === 'early' && (await runDeviceFilesRoute(prompt, ctx, token, callbacks))) return true;
    // A tablet paired with this phone: only when the user names it.
    let linked =
      mode === 'early' ? parseLinkedCommand(prompt, mesh.linkedDevices ?? []) : null;
    let assumed = false;
    if (!linked && mode === 'early') {
      if (startsHere(prompt)) {
        controlling = null;
        pickFrom = null;
      }
      const now = Date.now();
      // "Play 2" after a tablet sent a list; "click …" after opening an app there.
      const id =
        pickFrom && now - pickFrom.at < PICK_MS && answersList(prompt)
          ? pickFrom.id
          : controlling && now - controlling.at < CONTROL_MS && isFollowOn(prompt)
            ? controlling.id
            : null;
      const chosen = id !== null && mesh.linkedDevices?.find(d => d.id === id);
      if (chosen) {
        linked = { device: chosen, command: { kind: 'forward_prompt', prompt } };
        assumed = true;
      }
    }
    if (linked && !linked.device.control) {
      callbacks.onTextDelta(
        `**${linked.device.name}** is connected, but it doesn't let this phone control it yet. On it, open Dex → **Devices** and turn on **Let your phone control this device**.`,
      );
      return true;
    }
    if (linked?.command.kind === 'view_screen') {
      if (callbacks.onShowDevice) {
        callbacks.onShowDevice(linked.device.id);
        callbacks.onTextDelta(`The screen of **${linked.device.name}** is open. Tap and swipe on it as if it were in your hand.`);
      } else {
        callbacks.onTextDelta(`Open Dex and ask there, or go to **Devices** and tap **Control screen** under ${linked.device.name}.`);
      }
      return true;
    }
    const peerUrl = linked ? linked.device.url : mesh.pairedPeerUrl;
    if (!peerUrl) return false;

    const explicitCmd = linked?.command ?? (mode === 'early' ? parseMeshCommand(prompt) : null);
    const offloadMode = mesh.offloadMode ?? 'phone_only';
    const shouldAuto =
      mode === 'early'
        ? (offloadMode === 'always_phone' ||
            ((offloadMode === 'phone_only' || offloadMode === 'smart_auto') &&
              isPhoneOnlyPrompt(prompt)))
        : offloadMode === 'smart_auto';

    if (!explicitCmd && !shouldAuto) return false;

    const peerToken = await NetSecrets.getSecret(
      linked ? linkedTokenKey(linked.device.id) : SECRET_MESH_CLIENT_TOKEN,
    ).catch(() => null);
    const peerName = linked?.device.name || mesh.pairedPeerName || 'paired phone';
    if (!peerToken) {
      if (explicitCmd) {
        callbacks.onTextDelta(
          linked
            ? `**${peerName}** hasn't checked in yet. Open Dex on it, then try again.`
            : `Your ${peerName} is saved in Paired devices, but its security token is missing. Pair it again with the 6-digit PIN.`,
        );
        return true;
      }
      return false;
    }

    const traceId = `mesh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const t0 = Date.now();
    callbacks.onToolTraceUpsert({
      id: traceId,
      toolName: 'dex_mesh',
      args: { peer: peerName, kind: explicitCmd?.kind ?? offloadMode },
      status: 'running',
    });

    try {
      const myName = mesh.deviceName?.trim() || ctx.preferences.displayName?.trim() || (linked ? 'Phone' : 'Tablet');
      let reply = '';

      if (explicitCmd?.kind === 'ring_peer') {
        await DexMesh.ringPeer(peerUrl, peerToken, 8, Boolean(explicitCmd.stop));
        reply = explicitCmd.stop
          ? `✓ Stopped ringing **${peerName}**.`
          : `✓ Ringing **${peerName}** loudly over local Wi-Fi.`;
      } else if (explicitCmd?.kind === 'pull_clipboard') {
        const clip = await DexMesh.pullClipboard(peerUrl, peerToken);
        if (clip) {
          await device.setClipboard(clip).catch(() => false);
          reply = `✓ Copied from **${peerName}** to this clipboard:\n\n${clip}`;
        } else {
          reply = `Nothing to copy: the clipboard on **${peerName}** is empty, or Dex isn't open on its screen (Android only shares it then).`;
        }
      } else if (explicitCmd?.kind === 'push_clipboard') {
        const textToPush = explicitCmd.text || (await device.getClipboard().catch(() => ''));
        if (!textToPush) {
          reply = 'Nothing on this device clipboard to send.';
        } else {
          await DexMesh.pushClipboard(peerUrl, peerToken, textToPush);
          reply = `✓ Sent clipboard text to **${peerName}**.`;
        }
      } else if (explicitCmd?.kind === 'peer_status') {
        const st = await DexMesh.fetchPeerStatus(peerUrl, peerToken);
        reply = `**${st.deviceName}** (${st.model})\n• Battery: ${st.batteryPercent >= 0 ? `${st.batteryPercent}%` : 'Unknown'}\n• Wi-Fi: ${st.wifiConnected ? 'Connected' : 'Disconnected'}\n• IR blaster: ${st.hasIr ? 'Available' : 'None'}`;
      } else {
        const targetPrompt =
          explicitCmd?.kind === 'peer_hotspot'
            ? `turn ${explicitCmd.enabled ? 'on' : 'off'} mobile hotspot`
            : explicitCmd?.kind === 'pull_otp'
              ? 'get latest OTP'
              : explicitCmd?.kind === 'forward_prompt'
                ? explicitCmd.prompt
                : prompt;
        const resp = await DexMesh.sendPromptToPeer(
          peerUrl,
          peerToken,
          targetPrompt,
          myName,
        );
        reply = resp.reply;
        if (linked) controlling = { id: linked.device.id, at: Date.now() };
        // No device was named, so say where it happened.
        const choices = linked ? listedChoices(reply) : [];
        if (choices.length > 0) callbacks.onFollowUps?.(choices.slice(0, 6).map(c => `Click ${c}`));
        if (assumed && !answersList(prompt)) reply = `On **${peerName}**: ${reply}`;
        const listed = linked ? listedVideos(reply) : [];
        if (linked && listed.length > 0) {
          pickFrom = { id: linked.device.id, at: Date.now() };
          callbacks.onFollowUps?.([...listed.map(n => `Play ${n}`), 'Show more']);
        }
      }

      if (token.cancelled) return true;
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName: 'dex_mesh',
        args: { peer: peerName, kind: explicitCmd?.kind ?? offloadMode },
        status: 'success',
        durationMs: Date.now() - t0,
        resultSummary: reply.slice(0, 120),
      });
      callbacks.onTextDelta(reply);
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName: 'dex_mesh',
        args: { peer: peerName, kind: explicitCmd?.kind ?? offloadMode },
        status: 'error',
        durationMs: Date.now() - t0,
        resultSummary: msg,
      });
      if (explicitCmd) {
        callbacks.onTextDelta(
          linked
            ? `Couldn't reach **${peerName}**${/connect|timed? ?out|refused|unreachable/i.test(msg) ? '' : `: ${msg}`}.\n\nOpen Dex on it and keep both devices on the same Wi-Fi or hotspot.`
            : `Couldn't reach **${peerName}** (${peerUrl}): ${msg}.\n\nMake sure both devices are on the same Wi-Fi and **Host mode** is turned on in **Paired devices**.`,
        );
        return true;
      }
      return false;
    }
  }

  async function executeSmsToolWithPermission(
    toolName: string,
    args: Record<string, unknown>,
    callbacks: AgentTurnCallbacks,
  ): Promise<{ ok: boolean; result: unknown; error?: string; noPermission?: boolean }> {
    let res = await executeToolWithTrace(toolName, args, callbacks);
    if (!res.ok && /permission/i.test(res.error ?? '')) {
      const status = await device.requestRuntimePermissions(['sms_read']).catch(() => null);
      if (!status?.smsRead) {
        return { ...res, noPermission: true };
      }
      res = await executeToolWithTrace(toolName, args, callbacks);
      if (!res.ok && /permission/i.test(res.error ?? '')) {
        return { ...res, noPermission: true };
      }
    }
    return res;
  }

  async function runOtpRoute(
    copy: boolean,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    let res = await executeToolWithTrace('get_latest_otp', { copy }, callbacks);
    if (token.cancelled) return;
    if (!res.ok) {
      callbacks.onTextDelta(`I couldn't check for OTPs: ${res.error ?? 'unknown error'}.`);
      return;
    }
    let r = res.result as ({ found: false } | ({ found: true; copied: boolean } & ExtractedOtp));
    if (!r.found) {
      const perms = await device.getPermissionStatus().catch(() => null);
      if (perms && !perms.smsRead) {
        const next = await device.requestRuntimePermissions(['sms_read']).catch(() => null);
        if (token.cancelled) return;
        if (next?.smsRead) {
          res = await executeToolWithTrace('get_latest_otp', { copy }, callbacks);
          if (token.cancelled) return;
          if (res.ok) {
            r = res.result as ({ found: false } | ({ found: true; copied: boolean } & ExtractedOtp));
          }
        }
      }
    }
    if (!r.found) {
      callbacks.onTextDelta(
        'No recent OTP or verification code found in your notifications or SMS. Make sure **Messages & contacts** or **App notifications** is turned on in Phone access & safety.',
      );
      return;
    }
    const age = r.ageMinutes <= 0 ? 'just now' : `${r.ageMinutes} min ago`;
    callbacks.onTextDelta(
      `🔑 Latest OTP: **${r.code}** (from ${r.sender}, ${age})${r.copied ? ' — copied to clipboard.' : '.'}`,
    );
  }

  async function runExpenseRoute(
    { period, category }: ExpenseQuestion,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    const res = await executeSmsToolWithPermission('get_expense_summary', { period }, callbacks);
    if (token.cancelled) return;
    if (!res.ok) {
      callbacks.onTextDelta(
        res.noPermission || /permission/i.test(res.error ?? '')
          ? 'Turn on **Messages & contacts** in Phone access & safety so Dex can summarize your bank and UPI SMS alerts locally on your phone.'
          : `I couldn't read your expense SMS alerts: ${res.error ?? 'unknown error'}.`,
      );
      return;
    }
    const summary = res.result as ExpenseSummary;
    const n = summary.toCheck;
    const waiting = n ? ` ${n} more ${n === 1 ? 'payment waits' : 'payments wait'} for your yes or no in **Money**.` : '';
    if (summary.debitCount === 0 && summary.creditCount === 0) {
      callbacks.onTextDelta(
        n
          ? `Nothing counted for **${summary.periodLabel.toLowerCase()}** yet.${waiting.replace(' more', '')}`
          : `No spending found for **${summary.periodLabel.toLowerCase()}**. I count bank and UPI messages that came after Dex was installed, and anything you add, like “add 50 for tea”.`,
      );
      return;
    }
    // "How much on food today?": that figure first.
    if (category) {
      const part = summary.byCategory.find(c => c.category === category);
      callbacks.onTextDelta(
        `**${summary.periodLabel}:** ${part ? `**${formatMoney(part.amount, summary.currency)}**` : 'nothing'} on ${category}, out of ${formatMoney(summary.totalSpent, summary.currency)} spent in all.${waiting}`,
      );
      const card = nextAgentId('surf_exp');
      callbacks.onA2UIMessages(buildExpenseSummarySurface(card, summary), card);
      return;
    }
    const top = summary.byCategory[0];
    const topNote = top
      ? ` Top category: **${top.category}** (${formatMoney(top.amount, summary.currency)}, ${top.pct}%).`
      : '';
    const creditNote =
      summary.totalCredited > 0
        ? ` Credited: **${formatMoney(summary.totalCredited, summary.currency)}**.`
        : '';
    callbacks.onTextDelta(
      `**${summary.periodLabel}:** spent **${formatMoney(summary.totalSpent, summary.currency)}** across ${summary.debitCount} ${summary.debitCount === 1 ? 'transaction' : 'transactions'}.${topNote}${creditNote}${waiting}`,
    );
    const sid = nextAgentId('surf_exp');
    callbacks.onA2UIMessages(buildExpenseSummarySurface(sid, summary), sid);
  }

  /**
   * "Remember that…", "Forget…", "What do you know about me?" — handled the
   * same reliable way with or without a model. Returns true when answered.
   */
  async function runMemoryRoute(
    prompt: string,
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<boolean> {
    const intent = parseMemoryIntent(prompt);
    // "Remember this", with nothing to go by: asked for, never guessed.
    if (!intent && keepsIt(prompt) && /\b(?:remember|memory)\b/i.test(prompt)) {
      askBack('What should I remember?', [], callbacks, a => `remember that ${a.replace(/^(?:remember\s+)?(?:that\s+)?/i, '')}`);
      return true;
    }
    if (!intent) return false;

    if (ctx.temporary) {
      callbacks.onTextDelta(
        intent.kind === 'list'
          ? 'This is a temporary chat, so I’m not using your saved memories here.'
          : 'This is a temporary chat, so I won’t remember or change anything from it. Start a normal chat to save memories.',
      );
      return true;
    }

    if (intent.kind === 'list') {
      const list = ctx.preferences.memories;
      if (!ctx.preferences.memoryEnabled) {
        callbacks.onTextDelta(
          'Memory is turned off, so I’m not using anything saved. Turn on “Use memories in replies” in Personalize › Memory.',
        );
      } else if (list.length === 0) {
        callbacks.onTextDelta(
          'I don’t have anything saved about you yet. Say “Remember that…” and I’ll keep it for every chat.',
        );
      } else {
        callbacks.onTextDelta(
          `Here’s what I remember about you:\n\n${list
            .slice(0, 30)
            .map(m => `• ${m.text}`)
            .join('\n')}${list.length > 30 ? `\n…and ${list.length - 30} more` : ''}\n\nSay “Forget that…” to remove one.`,
        );
      }
      return true;
    }

    if (intent.kind === 'save') {
      const res = await executeToolWithTrace('save_memory', { text: intent.text }, callbacks);
      if (token.cancelled) return true;
      if (!res.ok) {
        if (res.error === 'Nothing to remember') return false;
        callbacks.onTextDelta(
          'Memory is turned off. Turn on “Use memories in replies” in Personalize › Memory, then ask again.',
        );
        return true;
      }
      const r = res.result as { saved: boolean; alreadyRemembered?: string };
      callbacks.onTextDelta(
        r.saved
          ? 'Got it. I’ll remember that in every chat.'
          : `I already remember that: “${r.alreadyRemembered}”.`,
      );
      return true;
    }

    // forget
    if (!findMemoryToForget(intent.query, ctx.preferences.memories)) {
      // "Forget the last answer, try again" is not about memory: let the model have it.
      if (llm.isLoaded()) return false;
      callbacks.onTextDelta(
        'I don’t have anything saved about that. Say “What do you remember about me?” to see everything.',
      );
      return true;
    }
    const res = await executeToolWithTrace('forget_memory', { query: intent.query }, callbacks);
    if (token.cancelled) return true;
    callbacks.onTextDelta(
      res.ok
        ? `Done. I’ve forgotten “${(res.result as { memory: MemoryItem }).memory.text}”.`
        : 'I couldn’t remove that memory just now.',
    );
    return true;
  }

  /** "What did we talk about yesterday?" without a model. */
  async function runPastChatsRoute(
    query: string,
    rangeLabel: string | null,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    const res = await executeToolWithTrace(
      'search_past_chats',
      { query, when: rangeLabel ?? '' },
      callbacks,
    );
    if (token.cancelled) return;
    if (!res.ok) {
      callbacks.onTextDelta('I couldn’t search your earlier chats just now.');
      return;
    }
    const out = res.result as {
      chats: Array<{ title: string; when: string; lines: string[] }>;
    };
    const hits: PastChatHit[] = out.chats.map(c => ({
      sessionId: '',
      title: c.title,
      when: c.when,
      updatedAt: 0,
      snippets: c.lines,
    }));
    callbacks.onTextDelta(describePastChats(hits, query, rangeLabel));
  }

  /** One web search, shown as a step with the exact words sent, and logged. */
  async function webSearchStep(
    query: string,
    removed: string[],
    settings: WebSearchSettings,
    freshness: 'day' | 'week' | null,
    callbacks: AgentTurnCallbacks,
    /** Given when something else is said if the search fails; then it also isn't waited for long. */
    onFail?: (why: string) => void,
  ): Promise<WebSearchOutcome | null> {
    const traceId = nextAgentId('tool');
    const started = Date.now();
    const args: Record<string, unknown> = removed.length ? { query, keptPrivate: removed } : { query };
    callbacks.onToolTraceUpsert({ id: traceId, toolName: 'web_search', args, status: 'running' });
    const log = (ok: boolean, error?: string) => {
      try {
        const entry = describeToolRun(
          'web_search',
          { query, removed },
          { ok, result: null, error },
          approvalDepth > 0,
        );
        if (entry) ActivityLog.record(entry);
      } catch {
        // Logging must never break a search.
      }
    };
    try {
      const search = runWebSearch(query, removed, settings, freshness);
      const outcome = await (onFail ? inTime(search, FACT_WAIT_MS, 'the internet is too slow right now') : search);
      log(true);
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName: 'web_search',
        args,
        status: 'success',
        durationMs: Date.now() - started,
        resultSummary: `${outcome.results.length} results from ${providerLabel(settings.provider)}${
          removed.length ? ` · kept private: ${removed.join(', ')}` : ''
        }`,
        resultJson: JSON.stringify(
          outcome.results.map(r => ({ title: r.title, url: r.url })),
          null,
          2,
        ).slice(0, 2000),
      });
      return outcome;
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : String(e);
      log(false, message);
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName: 'web_search',
        args,
        status: 'error',
        durationMs: Date.now() - started,
        resultSummary: message,
      });
      if (onFail) onFail(message);
      else callbacks.onTextDelta(`I couldn’t search the web: ${message}.`);
      return null;
    }
  }

  /** Question → search words, with names, numbers and emails taken out. */
  /** Written like names, so that people the user knows are noticed and kept out. */
  const namesUp = (text: string, who: string): string =>
    text.replace(who, who.replace(/(^|\s)(\p{Ll})/gu, (_, gap: string, c: string) => gap + c.toUpperCase()));

  async function prepareSearch(prompt: string, ctx: AgentContext) {
    const raw = buildSearchQuery(prompt) || prompt.trim();
    const names = personalNames(ctx.preferences);
    const known = new Set(names.map(n => n.toLowerCase()));
    for (const cand of nameCandidates(raw)) {
      if (known.has(cand.toLowerCase())) continue;
      try {
        const hits = await device.searchContacts(cand, 3);
        if (hits.some(h => looksLikePerson(h.name, cand))) {
          names.push(cand);
          known.add(cand.toLowerCase());
        }
      } catch {
        // No contacts access: names from memory and the profile still apply.
      }
    }
    return { ...sanitizeQuery(raw, names), freshness: freshnessFor(prompt) };
  }

  async function runWebRoute(
    prompt: string,
    history: ChatMessage[],
    ctx: AgentContext,
    settings: WebSearchSettings,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
    /** What to look up, when it isn't simply the question. */
    look = prompt,
    /** A fact: answered from the AI's memory, and marked so, when it can't be looked up. */
    fact = false,
    /** Who or what it is about, when that is known. */
    who = '',
  ): Promise<void> {
    const prep = await prepareSearch(look, ctx);
    if (token.cancelled) return;
    const left = prep.query.toLowerCase();
    const known = !!who && prep.removed.length > 0 && !who.toLowerCase().split(/\s+/).some(w => w.length > 2 && left.includes(w));
    if ((!prep.query || known) && fact) {
      // Only the name of someone the user knows: not a question for the web.
      if (llm.isLoaded()) await runLocalLlmMode(prompt, history, ctx, token, callbacks);
      else await runDirectNativeMode(prompt, ctx, token, callbacks);
      return;
    }
    if (!prep.query) {
      callbacks.onTextDelta(
        'After keeping your personal details private there was nothing left to search for. Try asking with more general words.',
      );
      return;
    }
    if (requiresApproval('web_search', ctx.toolPolicies)) {
      const sid = nextAgentId('surf_web');
      callbacks.onTextDelta('Is it okay to search the web for this?');
      callbacks.onA2UIMessages(
        buildWebSearchConfirmSurface(sid, {
          query: prep.query,
          removed: prep.removed,
          prompt,
          provider: providerLabel(settings.provider),
        }),
        sid,
      );
      return;
    }
    await answerWithWeb(
      prompt,
      history,
      ctx,
      settings,
      prep.query,
      prep.removed,
      prep.freshness,
      token,
      callbacks,
      fact,
    );
  }

  /** The AI's own answer to a fact, marked as not looked up. */
  async function factFromMemory(
    why: string,
    prompt: string,
    history: ChatMessage[],
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    // Something on the phone was read after all: then it isn't from memory.
    let looked = false;
    await runLocalLlmMode(prompt, history, ctx, token, {
      ...callbacks,
      onToolTraceUpsert: t => {
        if (t.toolName !== 'summarize_chat') looked = true;
        callbacks.onToolTraceUpsert(t);
      },
      onTextDelta: t => callbacks.onTextDelta(looked ? t : notChecked(why) + t),
    });
  }

  async function answerWithWeb(
    prompt: string,
    history: ChatMessage[],
    ctx: AgentContext,
    settings: WebSearchSettings,
    query: string,
    removed: string[],
    freshness: 'day' | 'week' | null,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
    fact = false,
  ): Promise<void> {
    const ownAnswer = fact && llm.isLoaded();
    let why = '';
    const outcome = await webSearchStep(query, removed, settings, freshness, callbacks, ownAnswer ? w => { why = w; } : undefined);
    if (token.cancelled) return;
    if (ownAnswer && (!outcome || (outcome.results.length === 0 && !outcome.answer))) {
      await factFromMemory(why || 'nothing was found about it', prompt, history, ctx, token, callbacks);
      return;
    }
    if (!outcome) return;
    if (outcome.results.length > 0) callbacks.onSources?.(toSources(outcome));

    // Quick answers: no need to wait for the model.
    if (outcome.kind === 'weather' && outcome.weather) {
      callbacks.onTextDelta(weatherAnswer(prompt, outcome.weather));
      const sid = nextAgentId('surf_weather');
      callbacks.onA2UIMessages(buildWeatherSurface(sid, outcome.weather), sid);
      return;
    }
    if (outcome.kind === 'pictures' && outcome.pictures?.length) {
      const subject = picturesSubject(outcome.query) ?? outcome.query;
      callbacks.onTextDelta(`Here are pictures of ${subject}. Tap one to see it big.`);
      const sid = nextAgentId('surf_pics');
      callbacks.onA2UIMessages(buildPicturesSurface(sid, subject, outcome.pictures), sid);
      return;
    }
    if (outcome.kind === 'news') {
      if (llm.isLoaded() && outcome.results.length > 0) {
        // A real answer in its own words, from the headlines (no page reads, so it's quick).
        await runLocalLlmMode(prompt, history, ctx, token, callbacks, {
          extraContext: resultsForModel(outcome),
        });
        return;
      }
      callbacks.onTextDelta(describeResults(outcome));
      return;
    }
    const card = outcome.fact;
    const showFact = () => {
      if (!card?.image) return;
      const sid = nextAgentId('surf_fact');
      callbacks.onA2UIMessages(buildFactSurface(sid, card), sid);
    };

    if (llm.isLoaded() && outcome.pages?.length) {
      // Worded by the AI, but the names and numbers are the page's own.
      const { pages } = outcome;
      const known = [ageFrom(prompt, pages[0]), outcome.answer].filter(Boolean).join(' ') || undefined;
      let last = '';
      await runLocalLlmMode(prompt, history, ctx, token, { ...callbacks, onTextDelta: t => { last = t; callbacks.onTextDelta(t); } }, {
        extraContext: factsForModel(prompt, pages, known),
        facts: factText(prompt, pages, known),
        fallback: `${partFor(prompt, pages[0], 320)} [1]`,
      });
      if (token.cancelled) return;
      if (saysNotFound(last) && fact) {
        callbacks.onSources?.([]);
        await factFromMemory('the pages found didn’t say', prompt, history, ctx, token, callbacks);
        return;
      }
      showFact();
      return;
    }

    if (llm.isLoaded() && (outcome.results.length > 0 || outcome.answer)) {
      showFact();
      // Read the top page for detail (same private, cookie-free request);
      // a Wikipedia summary already is that detail.
      let pageText: string | undefined = card?.extract;
      const top = outcome.results[0];
      if (top && !pageText) {
        const page = await executeToolWithTrace('fetch_url', { url: top.url }, callbacks);
        if (token.cancelled) return;
        if (page.ok) pageText = (page.result as { text?: string }).text;
      }
      await runLocalLlmMode(prompt, history, ctx, token, callbacks, {
        extraContext: resultsForModel(outcome, pageText),
      });
      return;
    }
    if (card) {
      // Without a model: Wikipedia's own words, with the photo.
      callbacks.onTextDelta(`${card.extract} [1]`);
      showFact();
      return;
    }
    callbacks.onTextDelta(describeResults(outcome));
  }

  /** Reminders and calendar, understood without an AI model. */
  /** "Every morning at 8, brief me": a task that runs on its own later. */
  /**
   * Who a message or call goes to. A number counts only if the user typed it;
   * otherwise the name is looked up in contacts. The model never picks a number.
   */
  async function resolveRecipient(
    who: { name?: string; number?: string },
    userTexts: string[],
    callbacks: AgentTurnCallbacks,
  ): Promise<{ name: string; number: string; note: string; matches?: ContactLike[]; certain?: boolean }> {
    const rawName = (who.name ?? '').trim();
    const rawNumber = (who.number ?? '').trim();
    if (rawNumber && numberCameFromUser(rawNumber, userTexts)) {
      return { name: rawName || rawNumber, number: rawNumber, note: '', certain: true };
    }
    if (looksLikePhoneNumber(rawName) && numberCameFromUser(rawName, userTexts)) {
      return { name: rawName, number: rawName, note: '', certain: true };
    }
    const name = looksLikePhoneNumber(rawName) ? '' : stripHonorifics(rawName);
    if (!name) {
      return { name: '', number: '', note: 'Who should I send it to? Tap Choose contact, or type a name or number in To.' };
    }
    const found = await findContacts(name, callbacks);
    if (found.error) {
      return {
        name,
        number: '',
        note: found.noPermission
          ? `I can't search your contacts without permission. Tap Choose contact to pick ${name}, or allow Contacts in Phone access & safety.`
          : `I couldn't look up ${name}. Tap Choose contact, or type the number in To.`,
      };
    }
    const ranked = found.matches;
    const best = ranked[0];
    if (!best) {
      return { name, number: '', note: `I couldn't find "${name}" in your contacts. Tap Choose contact, or type the number in To.` };
    }
    // Several different people as good as the best one: let the user pick.
    const tied = ranked.filter(r => r.score === best.score);
    const ambiguous = new Set(tied.map(r => r.name.trim().toLowerCase())).size > 1;
    return {
      name: best.name,
      number: best.phoneNumber,
      note: ambiguous ? 'More than one contact matches. Pick the right one on the card.' : '',
      matches: ambiguous ? ranked : undefined,
      // Sure enough to send without a card: one person, by name or family word,
      // not a spelling guess or one the microphone made.
      certain: !ambiguous && best.score <= 3 && !wasGuessed(name),
    };
  }

  /**
   * Contacts for a name, best first. Asks for the Contacts permission the
   * first time, and also tries family words ("amma" → Mom, Mummy, Maa).
   */
  async function findContacts(
    name: string,
    callbacks: AgentTurnCallbacks,
  ): Promise<{ matches: ReturnType<typeof rankContacts>; error?: string; noPermission?: boolean }> {
    const search = (query: string) =>
      executeToolWithTrace('search_contacts', { query, limit: 6 }, callbacks);
    let res = await search(name);
    if (!res.ok && /permission/i.test(res.error ?? '')) {
      // Android's own "Allow Dex to access your contacts?" prompt.
      const status = await device.requestRuntimePermissions(['contacts']).catch(() => null);
      if (!status?.contacts) return { matches: [], error: res.error, noPermission: true };
      res = await search(name);
    }
    if (!res.ok) return { matches: [], error: res.error };
    const all: ContactLike[] = Array.isArray(res.result) ? [...(res.result as ContactLike[])] : [];
    const aliases = relationAliases(name);
    // A real name match wins; family words only when the name itself found nothing exact.
    const direct = rankContacts(name, all);
    if (!direct.length || direct[0].score > 1) {
      // Quietly: one "searched contacts" step is enough to show.
      for (const alias of aliases.slice(0, 6)) {
        const more = await device.searchContacts(alias, 6).catch(() => [] as ContactLike[]);
        if (Array.isArray(more)) all.push(...more);
      }
    }
    const ranked = rankContacts(name, all, aliases);
    if (ranked.length > 0) return { matches: ranked };
    // Spelled differently in contacts (Yugender / Yugendher): compare by sound.
    const everyone = await device.searchContacts('', 5000).catch(() => [] as ContactLike[]);
    return { matches: fuzzyContacts(name, Array.isArray(everyone) ? everyone : []) };
  }

  /** "Brief me": weather, gold, news, today's plans and messages, no model needed. */
  async function runBriefRoute(
    prompt: string,
    history: ChatMessage[],
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    const web = { ...DEFAULT_WEB_SEARCH, ...(ctx.preferences.webSearch ?? {}) };
    const online = web.enabled;
    const traceId = nextAgentId('tool');
    const started = Date.now();
    callbacks.onToolTraceUpsert({ id: traceId, toolName: 'morning_brief', args: {}, status: 'running' });
    const brief = await buildMorningBrief(
      { city: briefCity(ctx.preferences), name: ctx.preferences.displayName },
      {
        weather: async city => {
          if (!online) return null;
          logOutgoing(`Open-Meteo weather: ${city}`);
          return (await searchWeather(city))?.weather ?? null;
        },
        news: async q => {
          if (!online) return [];
          logOutgoing(`Google News: ${q}`);
          return searchNews(q);
        },
        topNews: async () => {
          if (!online) return [];
          logOutgoing('Google News: top stories');
          return topHeadlines();
        },
        agenda: async () => {
          const end = new Date();
          end.setHours(24, 0, 0, 0);
          const { items } = await buildAgenda(Date.now(), end.getTime());
          return items
            .filter(i => !('done' in i && i.done))
            .map(i => `${i.title} at ${i.timeLabel}`);
        },
        todos: async () => {
          const today = new Date();
          today.setHours(0, 0, 0, 0);
          return (await TodoStore.today())
            .filter(t => !isTodoDone(t) && !(t.dueAt && t.dueAt > Date.now()))
            .map(t => ({ text: t.text, leftOver: t.day < today.getTime() }));
        },
        notifications: async () => {
          const list = await device.getRecentNotifications(undefined, 30);
          return Array.isArray(list) ? list : [];
        },
        sms: async () => {
          const list = await device.readSms(10).catch(() => []);
          if (!Array.isArray(list)) return [];
          return list
            .filter(m => m.isInbox)
            .map(m => ({ sender: m.contactName || m.address }));
        },
        // As on People: banks, groups and answered chats left out.
        waiting: async () => {
          await DayStore.refresh();
          const { access, waiting } = DayStore.get();
          return access.sms || access.chats ? waiting.map(p => p.name) : null;
        },
      },
    );
    if (token.cancelled) return;
    callbacks.onToolTraceUpsert({
      id: traceId,
      toolName: 'morning_brief',
      args: {},
      status: 'success',
      durationMs: Date.now() - started,
    });
    if (brief.sources.length) callbacks.onSources?.(brief.sources);
    callbacks.onTextDelta(brief.text);
  }

  /** Notifications from one person, newest first. */
  async function noticesFrom(name: string): Promise<CapturedNotificationInfo[]> {
    const list = await device.getRecentNotifications(undefined, 60).catch(() => [] as CapturedNotificationInfo[]);
    return (Array.isArray(list) ? list : [])
      .filter(n => noticeFrom(name, n.title))
      .sort((a, b) => b.timestamp - a.timestamp);
  }

  function ago(ts: number): string {
    const mins = Math.max(0, Math.round((Date.now() - ts) / 60000));
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    const h = Math.round(mins / 60);
    return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
  }

  /** "What did Amma say?": her latest messages from notifications, with Reply. */
  async function runReadFromRoute(
    prompt: string,
    history: ChatMessage[],
    ctx: AgentContext,
    from: string,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    const traceId = nextAgentId('tool');
    callbacks.onToolTraceUpsert({ id: traceId, toolName: 'get_recent_notifications', args: { from }, status: 'running' });
    const found = await noticesFrom(from);
    if (token.cancelled) return;
    callbacks.onToolTraceUpsert({
      id: traceId,
      toolName: 'get_recent_notifications',
      args: { from },
      status: 'success',
      resultSummary: `${found.length} from ${from}`,
    });
    if (found.length === 0) {
      // Not in active notifications: search Contacts quietly for aliases/phone tails, then scan SMS history.
      const contactHints: ContactLike[] = [];
      const seenQueries = new Set<string>([from.toLowerCase()]);
      const directContacts = await device.searchContacts(from, 6).catch(() => [] as ContactLike[]);
      if (Array.isArray(directContacts)) contactHints.push(...directContacts);
      const aliases = relationAliases(from);
      if (contactHints.length === 0) {
        for (const alias of aliases.slice(0, 4)) {
          const more = await device.searchContacts(alias, 6).catch(() => [] as ContactLike[]);
          if (Array.isArray(more)) contactHints.push(...more);
        }
      }
      if (token.cancelled) return;

      const phoneTails = contactHints
        .map(c => digitsOf(c.phoneNumber).slice(-10))
        .filter(d => d.length >= 6);
      const primaryQuery = phoneTails[0] ?? from;

      let sms = await executeSmsToolWithPermission(
        'read_sms',
        { limit: 15, senderQuery: primaryQuery },
        callbacks,
      );
      if (token.cancelled) return;
      if (sms.noPermission) {
        callbacks.onTextDelta(
          `I need **Messages & contacts** permission to read SMS messages from ${from}. Allow it in Phone access & safety and ask again.`,
        );
        return;
      }

      const matchesSender = (m: SmsMessageInfo) => {
        const who = m.contactName || m.address;
        if (noticeFrom(from, who)) return true;
        const msgDigits = digitsOf(m.address);
        if (msgDigits.length >= 6 && phoneTails.some(t => msgDigits.endsWith(t))) return true;
        return contactHints.some(c => noticeFrom(c.name, who));
      };

      const collected: SmsMessageInfo[] = [];
      const seenIds = new Set<string>();
      const pushMatching = (list: unknown, strictFilter: boolean) => {
        if (!Array.isArray(list)) return;
        for (const item of list as SmsMessageInfo[]) {
          const id = item.id || `${item.address}_${item.timestamp}`;
          if (seenIds.has(id)) continue;
          if (!strictFilter || matchesSender(item)) {
            seenIds.add(id);
            collected.push(item);
          }
        }
      };

      if (sms.ok) pushMatching(sms.result, false);

      if (collected.length === 0) {
        const extraQueries = [
          from,
          ...aliases.slice(0, 3),
          ...contactHints.map(c => c.name).slice(0, 3),
        ].filter(q => {
          const low = q.trim().toLowerCase();
          if (!low || seenQueries.has(low)) return false;
          seenQueries.add(low);
          return true;
        });
        for (const q of extraQueries) {
          if (token.cancelled) return;
          const retry = await executeToolWithTrace('read_sms', { limit: 15, senderQuery: q }, callbacks);
          if (retry.ok) pushMatching(retry.result, true);
          if (collected.length >= 3) break;
        }
      }

      if (collected.length === 0) {
        const broad = await executeToolWithTrace('read_sms', { limit: 50 }, callbacks);
        if (token.cancelled) return;
        if (broad.ok) pushMatching(broad.result, true);
      }

      const inboxFirst = collected.filter(m => m.isInbox);
      const theirs = (inboxFirst.length > 0 ? inboxFirst : collected).slice(0, 5);
      if (theirs.length > 0) {
        callbacks.onTextDelta(
          theirs
            .map(m => `**${m.contactName || m.address}** · SMS, ${ago(m.timestamp)}\n${m.body}`)
            .join('\n\n'),
        );
        const sid = nextAgentId('surf_sms');
        callbacks.onA2UIMessages(buildRealInboxSurface(sid, [], theirs), sid);
        return;
      }
      callbacks.onTextDelta(
        `No messages from ${from} found since Dex was installed.`,
      );
      return;
    }
    const lines = found.slice(0, 3).map(n => {
      const who = n.title.replace(/\s*\(\d+ (?:new )?messages?\)$/i, '');
      const text = n.text.length > 400 ? `${n.text.slice(0, 399)}…` : n.text;
      return `**${who}** · ${n.appName}, ${ago(n.timestamp)}\n${text}`;
    });
    const canReply = found.some(n => n.canReply);
    const sid = nextAgentId('surf_inbox');
    callbacks.onA2UIMessages(buildRealInboxSurface(sid, found.slice(0, 3), []), sid);
    await speak(
      prompt,
      history,
      ctx,
      token,
      callbacks,
      `Latest messages from ${from} (from the phone's notifications):\n${lines.join('\n\n')}\nTell the user what ${from} said, in a sentence or two, without adding anything.${canReply ? ` Mention they can say "reply: …" to answer.` : ''}`,
      `${lines.join('\n\n')}${canReply ? `\n\nSay "reply: …" to answer ${from}.` : ''}`,
    );
  }

  /** "Reply to Amma: I'll call in 10 minutes": answer from her notification. */
  async function runReplyRoute(
    to: string,
    body: string,
    userTexts: string[],
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
    autoSend = false,
  ): Promise<void> {
    const latest = (await noticesFrom(to)).find(n => n.canReply);
    if (token.cancelled) return;
    if (!body.trim()) {
      askBack(`What should I reply to ${to}?`, [], callbacks, a => `reply to ${to}: ${a}`);
      return;
    }
    if (latest) {
      const who = latest.title.replace(/\s*\(\d+ (?:new )?messages?\)$/i, '');
      // Without a card only when it is clearly them, not a name that looks close.
      const sure = rankContacts(to, [{ name: who, phoneNumber: '0' }], relationAliases(to)).some(r => r.score <= 3);
      if (autoSend && sure) {
        const res = await executeToolWithTrace(
          'reply_to_notification',
          { key: latest.key, message: body, recipient: who, appName: latest.appName },
          callbacks,
        );
        if (res.ok) {
          callbacks.onTextDelta(`✓ Replied to ${who} on ${latest.appName}: “${body}”`);
          return;
        }
      }
      callbacks.onTextDelta(`Reply to ${who} on ${latest.appName}? Check it and tap Send Now.`);
      const sid = nextAgentId('surf_draft');
      callbacks.onA2UIMessages(
        buildRealMessageDraftSurface(sid, {
          recipient: who,
          notificationKey: latest.key,
          channel: latest.appName,
          body,
        }),
        sid,
      );
      return;
    }
    // No message to answer: start a new WhatsApp message instead.
    await draftMessage(
      { recipient: to, body, channel: 'WhatsApp' },
      userTexts,
      token,
      callbacks,
      `There's no recent message from ${to} to reply to, so here's a new WhatsApp message.`,
      autoSend,
    );
  }

  /** "reply: ok", "call him": whoever the last read, reply, message or call was about. */
  function lastPerson(history: ChatMessage[]): string | null {
    for (let i = history.length - 1; i >= 0; i--) {
      const m = history[i];
      if (m.role !== 'user') continue;
      const said = tidyRequest(m.text ?? '');
      const who =
        parseReadRequest(said)?.from ??
        parseReplyRequest(said)?.to ??
        (parseMessageRequest(said)?.recipient || null) ??
        (parseCallRequest(said)?.emergency ? null : parseCallRequest(said)?.recipient || null);
      if (who) return who;
    }
    return null;
  }

  /**
   * The reply itself: with a model loaded, the model writes it from the facts
   * Dex gathered (a real chatbot answer); without one, the plain text.
   */
  async function speak(
    prompt: string,
    history: ChatMessage[],
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
    facts: string,
    fallback: string,
  ): Promise<void> {
    if (!llm.isLoaded()) {
      callbacks.onTextDelta(fallback);
      return;
    }
    await runLocalLlmMode(prompt, history, ctx, token, callbacks, {
      extraContext: `${facts}\nAnswer the user naturally and briefly from these facts only. Do not call any tools.`,
      maxTokens: 160,
      facts,
      fallback,
    });
  }

  /** "Read my WhatsApp messages": that app's alerts only, no texts mixed in. */
  async function runAppNoticesRoute(
    app: string,
    all: CapturedNotificationInfo[],
    problem: string | null,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    if (problem) {
      callbacks.onTextDelta(`I can't see ${app} messages yet. Turn on **App notifications** for Dex in Phone access & safety, then ask again.`);
      return;
    }
    const theirs = all.filter(n => `${n.appName} ${n.packageName}`.toLowerCase().includes(app.toLowerCase()) || (app === 'Gmail' && /\bmail\b/i.test(n.appName)));
    if (theirs.length === 0) {
      callbacks.onTextDelta(`No new ${app} ${app === 'Gmail' ? 'mail' : 'messages'} in your notifications right now. Ones you already opened don't show here.`);
      return;
    }
    const lines = theirs.slice(0, 5).map(n => {
      const who = n.title.replace(/\s*\(\d+ (?:new )?messages?\)$/i, '');
      const text = (n.text || '').replace(/\s+/g, ' ').trim();
      return `• **${who}** (${ago(n.timestamp)}): ${text.length > 160 ? `${text.slice(0, 159)}…` : text}`;
    });
    callbacks.onTextDelta(`${theirs.length} from ${app}:\n\n${lines.join('\n')}`);
    const sid = nextAgentId('surf_inbox');
    callbacks.onA2UIMessages(buildRealInboxSurface(sid, theirs.slice(0, 8), []), sid);
  }

  async function runInboxOrSmsRoute(
    req: InboxOrSmsRequest,
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    let notifications: CapturedNotificationInfo[] = [];
    if (req.mode === 'inbox') {
      const notifRes = await executeToolWithTrace(
        'get_recent_notifications',
        { limit: 15 },
        callbacks,
      );
      if (token.cancelled) return;
      notifications = Array.isArray(notifRes.result)
        ? (notifRes.result as CapturedNotificationInfo[])
        : [];
      if (req.app) {
        await runAppNoticesRoute(req.app, notifications, notifRes.ok ? null : notifRes.error ?? 'no access', callbacks);
        return;
      }
    }

    const smsArgs: Record<string, unknown> = {
      limit: req.limit,
      ...(req.query ? { senderQuery: req.query } : {}),
    };
    const smsRes = await executeSmsToolWithPermission('read_sms', smsArgs, callbacks);
    if (token.cancelled) return;
    const rawSms = Array.isArray(smsRes.result) ? (smsRes.result as SmsMessageInfo[]) : [];
    const inboxSms = rawSms.filter(m => m.isInbox);
    const smsList = req.query ? rawSms : inboxSms.length > 0 ? inboxSms : rawSms;

    if (smsRes.noPermission && notifications.length === 0) {
      callbacks.onTextDelta(
        'Turn on **Messages & contacts** in Phone access & safety so Dex can read new SMS messages.',
      );
      return;
    }

    const total = notifications.length + smsList.length;
    if (total === 0) {
      callbacks.onTextDelta(
        req.query
          ? `No SMS messages matching “${req.query}” since Dex was installed.`
          : req.mode === 'sms'
            ? 'No new SMS messages since Dex was installed.'
            : 'No unread notifications or new SMS messages since Dex was installed.',
      );
      const sid = nextAgentId('surf_inbox');
      callbacks.onA2UIMessages(buildRealInboxSurface(sid, [], []), sid);
      return;
    }

    const lines: string[] = [];
    const shownSms = ctx.preferences.responseStyle === 'concise' ? 3 : 5;
    for (const n of notifications.slice(0, 3)) {
      const who = n.title.replace(/\s*\(\d+ (?:new )?messages?\)$/i, '');
      const snippet = (n.text || '').replace(/\s+/g, ' ').trim();
      const short = snippet.length > 120 ? `${snippet.slice(0, 119)}…` : snippet;
      lines.push(`• **${who}** (${n.appName}, ${ago(n.timestamp)}): ${short}`);
    }
    for (const m of smsList.slice(0, shownSms)) {
      const who = m.contactName || m.address || 'SMS';
      const snippet = (m.body || '').replace(/\s+/g, ' ').trim();
      const short = snippet.length > 120 ? `${snippet.slice(0, 119)}…` : snippet;
      lines.push(`• **${who}** (SMS, ${ago(m.timestamp)}): ${short}`);
    }

    const heading =
      req.mode === 'sms'
        ? req.query
          ? `Found **${smsList.length}** SMS matching “${req.query}”:`
          : `Here are your **${smsList.length}** recent SMS messages:`
        : `Found **${notifications.length}** notification${notifications.length === 1 ? '' : 's'} and **${smsList.length}** SMS:`;
    const permNote = smsRes.noPermission
      ? '\n\n_(Turn on **Messages & contacts** in Phone access & safety to include SMS.)_'
      : '';

    callbacks.onTextDelta(`${heading}\n\n${lines.join('\n')}${permNote}`);
    const sid = nextAgentId('surf_inbox');
    callbacks.onA2UIMessages(buildRealInboxSurface(sid, notifications, smsList), sid);
    callbacks.onFollowUps?.(['Phone controls', 'Check expenses']);
  }

  /** Every request that leaves the phone goes in the Activity log. */
  function logOutgoing(what: string, ok = true, error?: string) {
    try {
      const entry = describeToolRun('web_search', { query: what, removed: [] }, { ok, result: null, error }, false);
      if (entry) ActivityLog.record(entry);
    } catch {
      // Logging must never break an answer.
    }
  }

  /** Is this in the name of someone in the contacts, or of the user? */
  async function inSomeonesName(place: string, ctx: AgentContext): Promise<boolean> {
    const own = new Set(personalNames(ctx.preferences).map(n => n.toLowerCase()));
    const words = place.split(/\s+/).map(w => w.replace(/['’]s$/i, '').replace(/[^A-Za-zÀ-ɏ]/g, '')).filter(w => w.length > 2);
    for (const w of words.slice(0, 4)) {
      if (own.has(w.toLowerCase())) return true;
      const hits = await device.searchContacts(w, 10).catch(() => []);
      if (hits.some(h => looksLikePerson(h.name, w))) return true;
    }
    return false;
  }

  /** Distances and places, from the map. */
  function runMapRoute(ask: MapAsk, prompt: string, ctx: AgentContext, token: AgentCancelToken, callbacks: AgentTurnCallbacks, ok = false): Promise<boolean> {
    return answerMap(
      ask,
      kitOf(callbacks, token),
      {
        prompt,
        online: { ...DEFAULT_WEB_SEARCH, ...(ctx.preferences.webSearch ?? {}) }.enabled,
        askFirst: requiresApproval('web_search', ctx.toolPolicies),
        person: place => inSomeonesName(place, ctx),
        log: logOutgoing,
        step: what => {
          const id = nextAgentId('tool');
          const started = Date.now();
          const args = { what };
          callbacks.onToolTraceUpsert({ id, toolName: 'map_search', args, status: 'running' });
          return (done, summary) => callbacks.onToolTraceUpsert({ id, toolName: 'map_search', args, status: done ? 'success' : 'error', durationMs: Date.now() - started, resultSummary: summary });
        },
      },
      ok,
    );
  }

  /** "Sensex value", "Reliance share price", "dollar rate": the live price. */
  async function runQuoteRoute(
    prompt: string,
    history: ChatMessage[],
    req: QuoteRequest,
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<boolean> {
    if ('company' in req) {
      // A company name, never a person's: checked against profile, memories and contacts.
      const prep = await prepareSearch(req.company, ctx);
      if (prep.removed.length > 0 || !prep.query) return false;
    }
    const traceId = nextAgentId('tool');
    const started = Date.now();
    const label = 'symbol' in req ? req.name : req.company;
    callbacks.onToolTraceUpsert({ id: traceId, toolName: 'live_price', args: { what: label }, status: 'running' });
    let quote: Quote | null = null;
    try {
      quote = await fetchQuote(req);
      logOutgoing(`Yahoo Finance: ${'symbol' in req ? req.symbol : req.company}`);
    } catch (e) {
      logOutgoing(`Yahoo Finance: ${'symbol' in req ? req.symbol : req.company}`, false, e instanceof Error ? e.message : String(e));
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName: 'live_price',
        args: { what: label },
        status: 'error',
        durationMs: Date.now() - started,
        resultSummary: e instanceof Error ? e.message : String(e),
      });
      return false;
    }
    if (token.cancelled) return true;
    callbacks.onToolTraceUpsert({
      id: traceId,
      toolName: 'live_price',
      args: { what: label },
      status: quote ? 'success' : 'error',
      durationMs: Date.now() - started,
      resultSummary: quote ? `${quote.name} ${quote.price}` : 'not found',
    });
    if (!quote) return false;
    const d = describeQuote(quote);
    const range =
      quote.dayLow != null && quote.dayHigh != null
        ? `Today's range ${formatPrice(quote.dayLow, quote.symbol.startsWith('^') ? '' : quote.currency)} – ${formatPrice(quote.dayHigh, quote.symbol.startsWith('^') ? '' : quote.currency)}`
        : undefined;
    const sid = nextAgentId('surf_quote');
    callbacks.onA2UIMessages(buildQuoteSurface(sid, { name: quote.name, ...d, range }), sid);
    await speak(
      prompt,
      history,
      ctx,
      token,
      callbacks,
      `Live price (Yahoo Finance): ${quote.name} ${d.headline}, ${d.change}. ${d.when}.${range ? ` ${range}.` : ''}`,
      `**${quote.name}: ${d.headline}**, ${d.change}. ${d.when}.`,
    );
    return true;
  }

  /** "Call Yugendher sir": find them, then the card to check and call. */
  async function draftCall(
    req: CallRequest,
    userTexts: string[],
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
    lead?: string,
    autoCall = false,
  ): Promise<void> {
    if (req.emergency) {
      // An app can't place this one: the dialer opens, ready to press.
      const res = await executeToolWithTrace('make_call', { phoneNumber: '112', contactName: req.emergency }, callbacks);
      callbacks.onTextDelta(
        res.ok
          ? '**112** is ready in your phone app. Press the call button now. It reaches police, ambulance and fire.'
          : 'I couldn’t open the phone app. Dial **112** now: it reaches police, ambulance and fire.',
      );
      return;
    }
    const recipient = req.recipient;
    const who = await resolveRecipient({ name: recipient }, userTexts, callbacks);
    if (token.cancelled) return;
    const note =
      req.how === 'whatsapp'
        ? 'I can only start normal phone calls, not WhatsApp calls.'
        : req.how === 'video'
          ? 'I can only start normal phone calls, not video calls.'
          : req.how === 'speaker'
            ? 'Tap Speaker once the call starts: I can’t switch that on for you.'
            : '';
    if (autoCall && who.certain && who.number && (!req.how || req.how === 'speaker')) {
      const res = await executeToolWithTrace('make_call', { phoneNumber: who.number, contactName: who.name }, callbacks);
      if (res.ok) {
        const dialer = (res.result as { mode?: string } | null)?.mode === 'dialer';
        callbacks.onTextDelta(
          `${dialer ? `${who.name} (${who.number}) is ready in your phone app. Press the call button.` : `📞 Calling ${who.name} (${who.number}).`}${note ? ` ${note}` : ''}`,
        );
        return;
      }
    }
    const text = who.number
      ? `${[lead, note].filter(Boolean).map(t => `${t}\n\n`).join('')}Call ${who.name} (${who.number})? Tap Call Now.${who.note ? `\n\n${who.note}` : ''}`
      : who.note.replace('Who should I send it to?', 'Who should I call?').replace(' in To', '');
    callbacks.onTextDelta(text);
    const sid = nextAgentId('surf_call');
    callbacks.onA2UIMessages(
      buildRealCallConfirmationSurface(sid, who.name || recipient, who.number, who.matches ?? []),
      sid,
    );
  }

  /**
   * Send without a card (the user turned off asking). True when it went out,
   * or WhatsApp was left open for the last tap.
   */
  async function sendNow(
    who: { name: string; number: string },
    body: string,
    channel: MessageChannel,
    callbacks: AgentTurnCallbacks,
  ): Promise<boolean> {
    if (channel === 'Telegram') {
      const recentTg = (await noticesFrom(who.name)).find(
        n => n.canReply && /telegram|challegram/i.test(n.packageName),
      );
      if (recentTg) {
        const res = await executeToolWithTrace(
          'reply_to_notification',
          { key: recentTg.key, message: body, recipient: who.name, appName: 'Telegram' },
          callbacks,
        );
        if (res.ok) {
          callbacks.onTextDelta(`✓ Sent to ${who.name} on Telegram: “${body}”`);
          return true;
        }
      }
      const tgRes = await executeToolWithTrace(
        'send_telegram',
        { phoneNumber: who.number, message: body, recipient: who.name },
        callbacks,
      );
      if (!tgRes.ok) {
        callbacks.onTextDelta(`I couldn't open Telegram: ${tgRes.error ?? 'unknown problem'}.`);
        return true;
      }
      callbacks.onTextDelta(
        `Telegram is open with your message to ${who.name}. Tap Send there.`,
      );
      return true;
    }
    if (channel === 'SMS') {
      const res = await executeToolWithTrace('send_sms', { phoneNumber: who.number, message: body, contactName: who.name }, callbacks);
      if (!res.ok) {
        callbacks.onTextDelta(`I couldn't send it: ${res.error ?? 'the text failed'}.`);
        return true;
      }
      callbacks.onTextDelta(`✓ Sent to ${who.name} (${who.number}) by SMS: “${body}”`);
      return true;
    }
    // WhatsApp: reply from their latest message if there is one (stays in Dex).
    const recent = (await noticesFrom(who.name)).find(n => n.canReply && /whatsapp/i.test(n.packageName));
    if (recent) {
      const res = await executeToolWithTrace('reply_to_notification', { key: recent.key, message: body, recipient: who.name, appName: 'WhatsApp' }, callbacks);
      if (res.ok) {
        callbacks.onTextDelta(`✓ Sent to ${who.name} on WhatsApp: “${body}”`);
        return true;
      }
    }
    const res = await executeToolWithTrace('send_whatsapp', { phoneNumber: who.number, message: body, recipient: who.name }, callbacks);
    if (!res.ok) {
      callbacks.onTextDelta(`I couldn't open WhatsApp: ${res.error ?? 'unknown problem'}.`);
      return true;
    }
    const sent = !!(res.result as { sent?: boolean } | null)?.sent;
    callbacks.onTextDelta(
      sent
        ? `✓ Sent to ${who.name} on WhatsApp: “${body}”`
        : `WhatsApp is open with your message to ${who.name}. Tap Send there.\n\nTo have Dex press Send for you, turn on Screen reader & taps in Phone access & safety.`,
    );
    return true;
  }

  /** A message to someone: look them up, then send, or show the card to check first. */
  async function draftMessage(
    req: { recipient: string; number?: string; body: string; channel: MessageChannel | null },
    userTexts: string[],
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
    lead?: string,
    autoSend = false,
  ): Promise<void> {
    const who = await resolveRecipient({ name: req.recipient, number: req.number }, userTexts, callbacks);
    if (token.cancelled) return;
    const channel = req.channel ?? 'SMS';
    if (who.number && !req.body.trim()) {
      const app = channel === 'SMS' ? 'text' : `${channel} message`;
      askBack(`What should the ${app} to ${who.name} say?`, [], callbacks, a => `send a ${app === 'text' ? 'text message' : app} to ${req.recipient || who.name} saying ${a}`);
      if (lead || who.note) callbacks.onTextDelta([lead, `What should the ${app} to ${who.name} say?`, who.note].filter(Boolean).join('\n\n'));
      const card = nextAgentId('surf_draft');
      callbacks.onA2UIMessages(
        buildRealMessageDraftSurface(card, { recipient: who.name || req.recipient, phoneNumber: who.number, channel, body: '', matches: who.matches }),
        card,
      );
      return;
    }
    // Asking is off and it's clearly this person: just send.
    if (autoSend && who.certain && who.number && req.body.trim()) {
      if (await sendNow(who, req.body.trim(), channel, callbacks)) return;
    }
    const to = who.number ? `${who.name} (${who.number})` : who.name || 'someone';
    const how =
      channel === 'WhatsApp'
        ? 'Check it, then tap Send Now: WhatsApp opens with it typed in, and you tap Send there.'
        : 'Check it, then tap Send Now.';
    const text = who.number
      ? `${lead ? `${lead}\n\n` : ''}Here's your ${channel} message to ${to}. ${how}`
      : who.note;
    callbacks.onTextDelta(who.number && who.note ? `${text}\n\n${who.note}` : text);
    const sid = nextAgentId('surf_draft');
    callbacks.onA2UIMessages(
      buildRealMessageDraftSurface(sid, {
        recipient: who.name || req.recipient,
        phoneNumber: who.number,
        channel,
        body: req.body,
        matches: who.matches,
      }),
      sid,
    );
  }

  /** "Send hi to Amma", with everything a sentence can ask for besides. */
  async function runMessageRoute(
    req: MessageRequest,
    history: ChatMessage[],
    prompt: string,
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<boolean> {
    // "text ravi meeting postponed": only if there is a Ravi.
    if (req.unsure) {
      const known = await device.searchContacts(req.recipient, 3).catch(() => [] as ContactLike[]);
      if (rankContacts(req.recipient, Array.isArray(known) ? known : [], relationAliases(req.recipient)).length === 0) return false;
    }
    const to = req.refersBack ? lastPerson(history) : req.recipient;
    if (!to) {
      askBack('Who should I send it to?', [], callbacks, a => nameFrom(a, n => `send a message to ${n} saying ${req.body}`));
      return true;
    }
    const lead = req.otherApp
      ? `I can't write in ${req.otherApp} for you. Here it is as a normal message: pick WhatsApp, SMS or Telegram on the card.`
      : req.reworded
        ? 'I put it this way. Change anything you like.'
        : undefined;
    const texts = userTextsOf(history, prompt);
    // "Ravi and Priya": one card each, unless that is one contact's name.
    const names = to.split(/\s*(?:,|&|\band\b)\s*/i).map(n => n.trim()).filter(Boolean);
    if (names.length > 1 && req.body.trim()) {
      const whole = await device.searchContacts(to, 3).catch(() => [] as ContactLike[]);
      if (token.cancelled) return true;
      if (rankContacts(to, Array.isArray(whole) ? whole : []).length === 0) {
        const quiet = { ...callbacks, onTextDelta: () => undefined };
        for (const name of names.slice(0, 3)) {
          await draftMessage({ ...req, recipient: name }, texts, token, quiet);
          if (token.cancelled) return true;
        }
        callbacks.onTextDelta(`${lead ? `${lead}\n\n` : ''}One message each for ${names.slice(0, 3).join(' and ')}. Check them, then tap Send Now on each.`);
        return true;
      }
    }
    await draftMessage(
      { ...req, recipient: to },
      texts,
      token,
      callbacks,
      lead,
      !req.reworded && !req.otherApp && !req.refersBack && !requiresApproval('send_sms', ctx.toolPolicies),
    );
    return true;
  }

  /** "Send 500 to Ravi", "share my location": said plainly, with the next best thing. */
  function runCannotSendRoute(what: NonNullable<ReturnType<typeof parseCannotSend>>, callbacks: AgentTurnCallbacks): void {
    const to = what.to ? ` to ${what.to}` : '';
    if (what.what === 'otp') {
      callbacks.onTextDelta('I won’t send an OTP, PIN or password to anyone. Banks and companies never ask for these. If someone is asking you for it, it is very likely a scam.');
      return;
    }
    if (what.what === 'money') {
      callbacks.onTextDelta(`I can't send money. Only you should do that, with your own PIN. I can open your payment app.`);
      callbacks.onFollowUps?.(['Open GPay', 'Open PhonePe', 'Open Paytm']);
      return;
    }
    callbacks.onTextDelta(
      what.what === 'location'
        ? `I can't share your location${to}. In WhatsApp, open the chat, tap the clip and choose Location.`
        : `Which one? Say what it is, for example “send my last photo${to}” or “send my resume${to}”.`,
    );
    if (what.what === 'location') callbacks.onFollowUps?.(['Open WhatsApp']);
  }

  function userTextsOf(history: ChatMessage[], prompt: string): string[] {
    return [...history.filter(m => m.role === 'user').map(m => m.text ?? ''), prompt];
  }

  async function runTaskRoute(
    prompt: string,
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<boolean> {
    const task = parseTaskRequest(prompt);
    if (!task) return false;
    if (ctx.temporary) {
      callbacks.onTextDelta(
        'Temporary chats can’t schedule tasks. Open a normal chat and ask again.',
      );
      return true;
    }
    const traceId = nextAgentId('tool');
    const args = { task: task.prompt, repeat: task.repeat };
    callbacks.onToolTraceUpsert({ id: traceId, toolName: 'schedule_task', args, status: 'running' });
    try {
      const { item, exact } = await PlansStore.add({
        title: task.title,
        dueAt: task.dueAt,
        repeat: task.repeat,
        prompt: task.prompt,
      });
      if (token.cancelled) return true;
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName: 'schedule_task',
        args,
        status: 'success',
        resultSummary: `${repeatLabel(item.repeat)} · ${whenLabel(item.dueAt)}`,
      });
      const when = whenInWords(item.dueAt);
      const repeatText = AND_AFTER[item.repeat ?? 'none'];
      callbacks.onTextDelta(
        `Scheduled. I’ll run “${task.prompt}” ${when}${repeatText}, and send you the answer as a notification. ` +
          'It runs with the phone locked too. You’ll find it in Plans, where you can delete it.' +
          (exact ? '' : '\n\nAndroid may run it a few minutes late. Allow exact alarms for Dex to make it run on time.'),
      );
      const sid = nextAgentId('surf_rem');
      callbacks.onA2UIMessages(buildReminderSurface(sid, item, { guessedTime: !task.hadTime }), sid);
      callbacks.onFollowUps?.([`${task.prompt} now`, 'Show my plans']);
    } catch (e: unknown) {
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName: 'schedule_task',
        args,
        status: 'error',
        resultSummary: e instanceof Error ? e.message : String(e),
      });
      callbacks.onTextDelta('I couldn’t schedule that. Try again, or set it up in Plans.');
    }
    return true;
  }

  /** "Make a to-do list: …", "add milk to my to-do list", "my to-do list". */
  async function runTodoRoute(
    prompt: string,
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<boolean> {
    const req = parseTodoRequest(prompt);
    if (!req) return false;
    if (req.kind === 'done') {
      await TodoStore.today();
      const hit = TodoStore.findOpen(req.title);
      // "Mark…" can mean other things too: only claim it when a to-do matches.
      if (!hit) return false;
      await TodoStore.setDone(hit.id, true);
      const left = (await TodoStore.today()).filter(t => !isTodoDone(t)).length;
      callbacks.onTextDelta(`✓ Done: ${hit.text}. ${left ? `${left} left today.` : 'That was the last one for today.'}`);
      return true;
    }
    if (req.kind === 'add') {
      const drafts = await todosFromNote(
        req.note,
        llm.isLoaded()
          ? {
              isLoaded: () => llm.isLoaded(),
              generate: async (messages, maxTokens) =>
                (await llm.generate(messages, ctx.runtimeConfig, undefined, { maxTokens, temperature: 0.1 })).content,
              stop: () => llm.stop(),
            }
          : null,
        req.tomorrow ? { defaultDay: parseDayRange('tomorrow').start } : {},
      );
      if (token.cancelled) return true;
      if (!drafts.length) {
        callbacks.onTextDelta('I couldn’t find a task in that. Try “add call the bank to my to-do list”.');
        return true;
      }
      const added = await TodoStore.addAll(drafts);
      const timed = added.filter(t => t.reminderId).length;
      callbacks.onTextDelta(
        `Added ${added.length === 1 ? `“${added[0].text}”` : `${added.length} things`} to your to-do list.${
          timed ? ` I’ll remind you about ${timed === added.length ? (timed === 1 ? 'it' : 'them') : `${timed} of them`}.` : ''
        }`,
      );
      const sid = nextAgentId('surf_todo');
      callbacks.onA2UIMessages(buildTodoSurface(sid, 'JUST ADDED', added), sid);
      return true;
    }
    await TodoStore.load();
    await PlansStore.refresh();
    const range = parseDayRange(req.tomorrow ? 'tomorrow' : 'today');
    const list = todosForRange(TodoStore.all(), range.start, range.end);
    if (token.cancelled) return true;
    const when = req.tomorrow ? 'tomorrow' : 'today';
    if (!list.length) {
      callbacks.onTextDelta(
        `Your to-do list is empty for ${when}. Open Plans and tap **Say your day**, or tell me “add call the bank to my to-do list”.`,
      );
      return true;
    }
    const open = list.filter(t => !isTodoDone(t)).length;
    callbacks.onTextDelta(open ? `${open} ${open === 1 ? 'thing' : 'things'} to do ${when}.` : `Everything for ${when} is done.`);
    const sid = nextAgentId('surf_todo');
    callbacks.onA2UIMessages(buildTodoSurface(sid, range.label, list), sid);
    return true;
  }

  async function runPlansRoute(
    prompt: string,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<boolean> {
    const req = parsePlanRequest(prompt);
    if (!req) return false;
    const lower = prompt.toLowerCase();

    if (req.kind === 'cancel_event') {
      const cleanedTitle = parseWhen(prompt).rest
        .replace(/\b(please|can you|cancel|delete|remove|my|the|calendar|event|meeting|appointment|today|tomorrow|this week|on|for|from|with)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!cleanedTitle) {
        askBack('Which event should I delete?', [], callbacks, a => nameFrom(a, n => `delete the ${n} event`));
        return true;
      }
      const res = await executeToolWithTrace(
        'delete_calendar_event',
        { title: cleanedTitle, range: lower },
        callbacks,
      );
      if (token.cancelled) return true;
      callbacks.onTextDelta(
        res.ok
          ? `Deleted “${(res.result as { title: string }).title}” from your calendar.`
          : `I couldn’t delete that calendar event: ${res.error ?? 'not found'}.`,
      );
      return true;
    }

    if (req.kind === 'cancel_reminder') {
      await PlansStore.refresh();
      const open = PlansStore.all().filter(r => !r.done);
      await PlacesStore.load();
      if (token.cancelled) return true;
      const byPlace = PlacesStore.open();
      const there = req.title ? bestTitle(req.title, byPlace) : !open.length && byPlace.length === 1 ? byPlace[0] : null;
      if (there && !(req.title && bestTitle(req.title, open))) {
        await PlacesStore.remove(there.id);
        callbacks.onTextDelta(`Deleted the reminder “${there.title}”, ${placeWhen(there)}.`);
        return true;
      }
      if (open.length === 0) {
        callbacks.onTextDelta('You have no reminders to delete.');
        return true;
      }
      if (req.all && open.length > 1) {
        askBack(`Delete all ${open.length} reminders?`, ['Yes, delete all', 'No'], callbacks, a =>
          YES.test(a.replace(/[.!,]+/g, ' ').replace(/\s+/g, ' ').trim())
            ? async cbs => {
                for (const r of open) await PlansStore.remove(r.id);
                cbs.onTextDelta(`Deleted ${open.length} reminders.`);
              }
            : null,
        );
        return true;
      }
      const hit = req.title ? bestTitle(req.title, open) : open.length === 1 ? open[0] : null;
      if (!hit) {
        const names = open.slice(0, 5).map(r => r.title);
        askBack(
          `${req.title ? `I couldn’t find a reminder about “${req.title}”. ` : ''}Which one should I delete?`,
          names.map(n => `Delete the reminder “${n}”`),
          callbacks,
          a => (bestTitle(a, open) ? `delete the reminder ${a}` : null),
        );
        return true;
      }
      const res = await executeToolWithTrace('cancel_reminder', { id: hit.id, title: hit.title }, callbacks);
      if (token.cancelled) return true;
      callbacks.onTextDelta(
        res.ok
          ? `Deleted the reminder “${(res.result as { title: string }).title}”.`
          : 'I couldn’t find that reminder. Open Plans to see them all.',
      );
      return true;
    }

    if (req.kind === 'reminder') {
      const parsed = parseReminderRequest(prompt);
      if (parsed.title === 'Reminder') {
        askBack('What should I remind you about?', [], callbacks, a => `${prompt.replace(/[?.!,\s]+$/, '')} to ${a.replace(/^(?:to|about)\s+/i, '')}`);
        return true;
      }
      const res = await executeToolWithTrace(
        'create_reminder',
        { title: parsed.title, dueAt: parsed.dueAt, repeat: parsed.repeat },
        callbacks,
      );
      if (token.cancelled) return true;
      if (!res.ok) {
        callbacks.onTextDelta(`I couldn’t set that reminder: ${res.error ?? 'unknown error'}.`);
        return true;
      }
      const r = res.result as { id: string; exact: boolean };
      const item = PlansStore.find(r.id);
      if (item) {
        const sid = nextAgentId('surf_rem');
        const cant = parsed.cantRepeat
          ? ` I can’t repeat it ${parsed.cantRepeat}: reminders repeat every day, on weekdays or every week. This one rings once.`
          : '';
        callbacks.onTextDelta(
          `Done. I’ll remind you ${whenInWords(item.dueAt)}${AND_AFTER[item.repeat ?? 'none']}.${
            parsed.hadTime ? '' : ' You didn’t say when, so pick another time if you like.'
          }${cant}`,
        );
        callbacks.onA2UIMessages(
          buildReminderSurface(sid, item, { guessedTime: !parsed.hadTime }),
          sid,
        );
        if (!r.exact) {
          callbacks.onFollowUps?.(['Make reminders ring on time']);
        }
      }
      return true;
    }

    if (req.kind === 'add_event') {
      const { dueAt, hadTime, rest } = parseWhen(prompt);
      const what = prompt.match(/\b(meeting|appointment|call|class|interview)\b/i)?.[1]?.toLowerCase();
      const title = rest
        .replace(/\b(?:add|create|put|schedule|book|make|set(?:\s+up)?|fix|block)\b/gi, ' ')
        .replace(/\b(?:an?|the|my|to|in|on|at|calendar|event|called|named|for|titled)\b/gi, ' ')
        .replace(/\b(?:meeting|appointment|call|class|interview)\b/i, ' ')
        .replace(/[\s,.:;]+/g, ' ')
        .trim();
      // "A meeting with Ravi" → "Meeting with Ravi", "dentist appointment" → "Dentist appointment"
      const full = !what ? title || 'Event' : /^with\b/i.test(title) ? `${what} ${title}` : title ? (what === 'meeting' ? title : `${title} ${what}`) : what;
      const nice = full.charAt(0).toUpperCase() + full.slice(1);
      if (!hadTime && dueAt - Date.now() < 26 * 3600000 && !/\b(?:today|tomorrow|tonight)\b/i.test(prompt)) {
        askBack(`When is “${nice}”?`, ['Today at 5 PM', 'Tomorrow at 10 AM'], callbacks, a => `${prompt.replace(/[?.!,\s]+$/, '')} ${a}`);
        return true;
      }
      const res = await executeToolWithTrace(
        'add_calendar_event',
        { title: nice, when: prompt, durationMinutes: /meeting|standup|call/i.test(prompt) ? 30 : 60 },
        callbacks,
      );
      if (token.cancelled) return true;
      callbacks.onTextDelta(
        res.ok
          ? `Added “${nice}” to your calendar for ${whenInWords(dueAt).replace(/^on /, '')}.${hadTime ? '' : ' You didn’t say a time, so change it in your calendar if you need to.'}`
          : res.error === 'Calendar access is off'
          ? 'I need calendar access to add events. Allow it and ask again.'
          : `I couldn’t add the event: ${res.error ?? 'unknown error'}.`,
      );
      if (!res.ok) {
        callbacks.onFollowUps?.(['Connect calendar']);
      }
      return true;
    }

    if (req.kind === 'list_reminders' || req.kind === 'agenda') {
      const wantsList = req.kind === 'list_reminders';
      const range = wantsList && !/\b(today|tomorrow|week|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/.test(lower)
        ? { ...parseDayRange('this week'), label: 'UPCOMING REMINDERS' }
        : parseDayRange(lower);
      const res = await executeToolWithTrace(
        'get_calendar_events',
        { range: wantsList ? 'this week' : lower },
        callbacks,
      );
      if (token.cancelled) return true;
      const { items, calendarConnected } = await buildAgenda(range.start, range.end);
      // What Dex does by itself then is on the reminders list, but is no plan of theirs.
      const shown = items.filter(i => (wantsList ? i.kind === 'reminder' : !i.job));
      const sid = nextAgentId('surf_agenda');
      const when = range.days > 1 ? 'this week' : range.label.startsWith(longDayName(0)) ? 'today' : range.label.startsWith(longDayName(1)) ? 'tomorrow' : 'that day';
      const first = shown.find(i => !i.done);
      if (wantsList) await PlacesStore.load();
      const byPlace = wantsList ? PlacesStore.open().slice(0, 5) : [];
      const alsoByPlace = byPlace.length ? `\n\nBy place: ${byPlace.map(r => `${r.title}, ${placeWhen(r)}`).join('; ')}.` : '';
      const countWord = ['Nothing', 'One thing', 'Two things', 'Three things', 'Four things', 'Five things'][shown.length] ?? `${shown.length} things`;
      callbacks.onTextDelta(
        (!res.ok
          ? 'I couldn’t read your plans just now.'
          : shown.length === 0
          ? `Nothing planned ${when}.${calendarConnected ? '' : ' Connect your calendar to include events.'}`
          : shown.length === 1 && first
          ? `One thing ${when}: ${first.title}, ${first.timeLabel === 'All day' ? 'all day' : `at ${first.timeLabel}`}.`
          : `${countWord} ${when}.${first && first.timeLabel !== 'All day' ? ` The ${shown[0].done ? 'next' : 'first'} is at ${first.timeLabel}.` : ''}`) + alsoByPlace,
      );
      callbacks.onA2UIMessages(
        buildAgendaSurface(sid, range.label, shown, {
          calendarConnected,
          multiDay: range.days > 1,
        }),
        sid,
      );
      return true;
    }

    return false;
  }

  /** Reads a link and answers from it; without a model, its first sentences. */
  async function runLinkRoute(
    prompt: string,
    url: string,
    history: ChatMessage[],
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    const res = await executeToolWithTrace('fetch_url', { url }, callbacks);
    if (token.cancelled) return;
    if (!res.ok) {
      callbacks.onTextDelta(`I couldn’t open that link: ${res.error ?? 'no answer'}.`);
      return;
    }
    const page = res.result as { title: string; description: string; text: string; url: string };
    if (llm.isLoaded()) {
      const text = [page.description, page.text].filter(Boolean).join('\n');
      if (text.length < 80) {
        callbacks.onTextDelta(`${page.title ? `The page is called **${page.title}**, but it` : 'That page'} has almost no text I can read.`);
        return;
      }
      await runLocalLlmMode(prompt || 'Summarize this page in a few sentences.', history, ctx, token, callbacks, {
        attachmentText: attachmentContext([asAttachment({ name: page.title ? `The page "${page.title}"` : 'The page', text })], { ask: prompt }),
      });
      return;
    }
    const sentences = (page.description ? `${page.description}. ` : '')
      .concat(page.text)
      .replace(/\s+/g, ' ')
      .split(/(?<=[.!?])\s+/)
      .map(x => x.trim())
      .filter(x => x.length > 50 && x.length < 300);
    const unique: string[] = [];
    for (const sentence of sentences) {
      if (!unique.some(u => u.slice(0, 40) === sentence.slice(0, 40))) unique.push(sentence);
      if (unique.length >= 4) break;
    }
    const wantsPoints = /key points|bullet|list/i.test(prompt);
    const header = page.title ? `**${page.title}**\n\n` : '';
    const body =
      unique.length === 0
        ? 'The page has little readable text.'
        : wantsPoints
        ? unique.map(u => `• ${u}`).join('\n')
        : unique.slice(0, 3).join(' ');
    callbacks.onTextDelta(`${header}${body}\n\nLoad an AI model for a real summary, translations and answers about the page.`);
    callbacks.onFollowUps?.(['Remind me to read this tonight']);
  }

  async function runQuickActionRoute(
    action: QuickActionIntent,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    if (action.kind === 'open_app') {
      await openNamedApp(action.query, token, callbacks);
      return;
    }

    if (action.kind === 'device_status') {
      const res = await executeToolWithTrace('get_device_status', {}, callbacks);
      if (token.cancelled) return;
      if (!res.ok || !res.result) {
        callbacks.onTextDelta(res.error ?? 'Could not read device status.');
        return;
      }
      const status = res.result as Awaited<ReturnType<typeof device.getDeviceStatus>>;
      const availGb = (status.availRamBytes / 1024 ** 3).toFixed(1);
      callbacks.onTextDelta(
        `Battery is ${status.batteryPct}% (${status.isCharging ? 'charging' : 'on battery'}) with ${availGb} GB memory free. Adjust live controls below:`,
      );
      const sid = nextAgentId('surf_controls');
      callbacks.onA2UIMessages(buildRealDeviceControlSurface(sid, status), sid);
      callbacks.onFollowUps?.(['Set a 15m timer', 'Summarize unread messages']);
      return;
    }

    if (action.kind === 'read_screen') {
      const res = await executeToolWithTrace('read_screen_text', {}, callbacks);
      if (token.cancelled) return;
      if (!res.ok) {
        callbacks.onTextDelta(
          res.error ??
            'Enable Screen Reader & Actions in Phone Access & Safety to summarize other apps.',
        );
        return;
      }
      const info = res.result as {
        packageName: string;
        appName: string;
        text: string;
      };
      const bullets = summarizeScreenTextToBullets(info.text);
      callbacks.onTextDelta(
        info.text
          ? `Here is what was captured from ${info.appName || 'your last app'}:`
          : 'Dex reads the screen only when you ask, and right now Dex itself is in front. Open the app you want read, then ask from the Dex bubble or the assistant gesture while it’s on screen. (Screen reader & taps must be on.)',
      );
      const sid = nextAgentId('surf_screen');
      callbacks.onA2UIMessages(
        buildRealScreenSummarySurface(sid, info, bullets),
        sid,
      );
      callbacks.onFollowUps?.(['Copy screen text', 'Phone controls']);
      return;
    }

    if (action.kind === 'ask_timer') {
      askBack('For how long?', ['5 minutes', '10 minutes', '15 minutes', '30 minutes'], callbacks, a => {
        const bare = /^\s*\d{1,3}\s*$/.test(a) ? `${a.trim()} minutes` : a;
        return parseDuration(bare) ? `set a timer for ${bare}` : null;
      });
      return;
    }

    if (action.kind === 'ask_alarm') {
      const what = action.label ? `${action.label} alarm` : 'alarm';
      askBack('What time?', ['6:00 AM', '6:30 AM', '7:00 AM', '8:00 AM'], callbacks, a =>
        parseClock(/^\s*\d{1,2}\s*$/.test(a) ? `at ${a}` : a) ? `set an ${what} for ${a}` : null,
      );
      return;
    }

    if (action.kind === 'set_timer') {
      const res = await executeToolWithTrace(
        'set_timer',
        { seconds: action.seconds, label: action.label ?? 'Dex' },
        callbacks,
      );
      if (token.cancelled) return;
      callbacks.onTextDelta(
        res.ok
          ? `✓ ${action.label ? `${action.label} timer` : 'Timer'} started for ${durationWords(action.seconds).words}.`
          : res.error ?? 'Could not start the timer.',
      );
      return;
    }

    if (action.kind === 'set_alarm') {
      const at = clockLabel(action.hour, action.minute);
      // Further off than the clock app can be set for: a reminder rings instead.
      if (action.laterAt) {
        const title = action.label === 'Dex' ? 'Alarm' : action.label;
        const res = await executeToolWithTrace('create_reminder', { title, dueAt: action.laterAt }, callbacks);
        if (token.cancelled) return;
        callbacks.onTextDelta(
          res.ok
            ? `The clock app can't hold an alarm for that day, so I set a reminder ${whenInWords(action.laterAt)}. It rings as a notification, not as a full alarm.`
            : res.error ?? 'Could not set alarm.',
        );
        return;
      }
      const res = await executeToolWithTrace(
        'set_alarm',
        { hour: action.hour, minute: action.minute, label: action.label, ...(action.days ? { days: action.days } : null) },
        callbacks,
      );
      if (token.cancelled) return;
      const next = new Date();
      next.setHours(action.hour, action.minute, 0, 0);
      const day = next.getTime() > Date.now() ? 'today' : 'tomorrow';
      callbacks.onTextDelta(
        res.ok
          ? `✓ Alarm set for ${at} ${action.days ? alarmDays(action.days) : day}.`
          : res.error ?? 'Could not set alarm.',
      );
      return;
    }

    const res = await executeToolWithTrace('get_clipboard', {}, callbacks);
    if (token.cancelled) return;
    if (!res.ok) {
      callbacks.onTextDelta(res.error ?? 'Could not read your clipboard.');
      return;
    }
    const text =
      typeof (res.result as { text?: unknown } | undefined)?.text === 'string'
        ? (res.result as { text: string }).text.trim()
        : '';
    callbacks.onTextDelta(
      text ? `On your clipboard:\n\n${text}` : 'Your clipboard is empty.',
    );
  }

  async function runDirectNativeMode(
    prompt: string,
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    const lower = prompt.toLowerCase();
    const style = ctx.preferences.responseStyle;

    // 0. Plans first: "remind me to call Mom" must not place a call.
    if (await runPlansRoute(prompt, token, callbacks)) {
      return;
    }

    // 0b. A shared or pasted link: read the page and summarize it.
    const urlMatch = prompt.match(/https?:\/\/[^\s<>"')]+/i);
    if (urlMatch) {
      await runLinkRoute(prompt, urlMatch[0], [], ctx, token, callbacks);
      return;
    }

    // 1. Morning Brief / Unread Messages / Inbox
    const briefing =
      lower.includes('morning brief') ||
      lower.includes('briefing') ||
      /\b(?:brief me|daily brief|evening brief)\b/.test(lower);
    if (
      briefing ||
      lower.includes('unread') ||
      lower.includes('catch') ||
      lower.includes('messages') ||
      lower.includes('notification') ||
      lower.includes('sms') ||
      lower.includes('inbox')
    ) {
      if (lower.includes('screen')) {
        // Fall through to screen reader below
      } else {
        const notifRes = await executeToolWithTrace(
          'get_recent_notifications',
          { limit: 15 },
          callbacks,
        );
        if (token.cancelled) return;
        const notifications = Array.isArray(notifRes.result)
          ? (notifRes.result as CapturedNotificationInfo[])
          : [];

        const smsRes = await executeToolWithTrace(
          'read_sms',
          { limit: 8 },
          callbacks,
        );
        if (token.cancelled) return;
        const smsList = Array.isArray(smsRes.result)
          ? (smsRes.result as SmsMessageInfo[])
          : [];

        let deviceNote = '';
        if (briefing) {
          // Today's plans first: events and reminders still to come.
          try {
            const now = Date.now();
            const end = new Date();
            end.setHours(24, 0, 0, 0);
            const { items } = await buildAgenda(now, end.getTime());
            const left = items.filter(i => !('done' in i && i.done));
            if (left.length) {
              const shown = left
                .slice(0, 4)
                .map(i => `${i.title} at ${i.timeLabel}`)
                .join(', ');
              deviceNote += `Today: ${shown}${left.length > 4 ? ` and ${left.length - 4} more` : ''}. `;
            } else {
              deviceNote += 'Nothing else planned today. ';
            }
          } catch {
            // Calendar not available: carry on with messages.
          }
          if (token.cancelled) return;
          const devRes = await executeToolWithTrace(
            'get_device_status',
            {},
            callbacks,
          );
          if (devRes.ok && devRes.result && typeof devRes.result === 'object') {
            const st = devRes.result as { batteryPct?: number };
            if (typeof st.batteryPct === 'number') {
              deviceNote += `Battery is at ${st.batteryPct}%. `;
            }
          }
        }

        const total = notifications.length + smsList.length;
        const smsHint = smsRes.ok
          ? ''
          : ' (SMS access not granted — enable in Phone Access & Safety.)';
        const summary =
          total > 0
            ? style === 'concise'
              ? `${deviceNote}Found ${notifications.length} notifications and ${smsList.length} recent SMS.`
              : `${deviceNote}Found ${notifications.length} active notifications and ${smsList.length} recent SMS messages${smsHint} Tap any item below to reply:`
            : `${deviceNote}No unread notifications or SMS messages found right now${smsHint}`;

        callbacks.onTextDelta(summary);
        const sid = nextAgentId('surf_inbox');
        callbacks.onA2UIMessages(
          buildRealInboxSurface(sid, notifications, smsList),
          sid,
        );
        callbacks.onFollowUps?.(['Phone controls', 'Read screen']);
        return;
      }
    }

    // 2. Read Screen
    if (lower.includes('screen')) {
      const res = await executeToolWithTrace('read_screen_text', {}, callbacks);
      if (token.cancelled) return;
      if (!res.ok) {
        callbacks.onTextDelta(
          res.error ??
            'Enable Screen Reader & Actions in Phone Access & Safety to summarize other apps.',
        );
        return;
      }
      const info = res.result as {
        packageName: string;
        appName: string;
        text: string;
      };
      const bullets = summarizeScreenTextToBullets(info.text);
      callbacks.onTextDelta(
        info.text
          ? `Here is what was captured from ${info.appName || 'your last app'}:`
          : 'Dex reads the screen only when you ask, and right now Dex itself is in front. Open the app you want read, then ask from the Dex bubble or the assistant gesture while it’s on screen. (Screen reader & taps must be on.)',
      );
      const sid = nextAgentId('surf_screen');
      callbacks.onA2UIMessages(
        buildRealScreenSummarySurface(sid, info, bullets),
        sid,
      );
      callbacks.onFollowUps?.(['Copy screen text', 'Phone controls']);
      return;
    }

    // 3. Send Message / Reply
    if (/^(?:send|text|message|reply|whatsapp)\s/.test(lower)) {
      const { recipient, body, channel } = extractRecipientAndBody(prompt);
      let phoneNumber = '';
      if (/^[+\d\s()-]{6,}$/.test(recipient)) {
        phoneNumber = recipient;
      } else if (recipient && recipient !== 'Contact') {
        const res = await executeToolWithTrace(
          'search_contacts',
          { query: recipient, limit: 5 },
          callbacks,
        );
        if (res.ok && Array.isArray(res.result) && res.result.length > 0) {
          const match = res.result[0] as { name: string; phoneNumber: string };
          phoneNumber = match.phoneNumber;
        }
      }
      if (token.cancelled) return;

      callbacks.onTextDelta(
        phoneNumber
          ? `Drafted a ${channel} message to ${recipient} (${phoneNumber}). Review below before sending:`
          : `Drafted a ${channel} message to ${recipient}. Enter or confirm the recipient and tap Send Now:`,
      );
      const sid = nextAgentId('surf_draft');
      callbacks.onA2UIMessages(
        buildRealMessageDraftSurface(sid, {
          recipient,
          phoneNumber,
          channel,
          body,
        }),
        sid,
      );
      return;
    }

    // 4. Make a Phone Call
    if (lower.startsWith('call ') || lower.includes('phone call')) {
      const { recipient } = extractRecipientAndBody(prompt);
      let phoneNumber = /^[+\d\s()-]{6,}$/.test(recipient) ? recipient : '';
      if (!phoneNumber && recipient) {
        const res = await executeToolWithTrace(
          'search_contacts',
          { query: recipient, limit: 5 },
          callbacks,
        );
        if (res.ok && Array.isArray(res.result) && res.result.length > 0) {
          phoneNumber = (res.result[0] as { phoneNumber: string }).phoneNumber;
        }
      }
      if (token.cancelled) return;
      callbacks.onTextDelta(
        `Confirm the phone number below to call ${recipient}:`,
      );
      const sid = nextAgentId('surf_call');
      callbacks.onA2UIMessages(
        buildRealCallConfirmationSurface(sid, recipient, phoneNumber),
        sid,
      );
      return;
    }

    // 5. Device Status & Quick Controls
    if (
      lower.includes('battery') ||
      lower.includes('device') ||
      lower.includes('status') ||
      lower.includes('control') ||
      lower.includes('volume') ||
      lower.includes('brightness') ||
      lower.includes('flashlight') ||
      lower.includes('torch') ||
      lower.includes('phone')
    ) {
      if (lower.includes('flashlight on') || lower.includes('torch on')) {
        await executeToolWithTrace('set_flashlight', { enabled: true }, callbacks);
      } else if (lower.includes('flashlight off') || lower.includes('torch off')) {
        await executeToolWithTrace('set_flashlight', { enabled: false }, callbacks);
      }

      const res = await executeToolWithTrace('get_device_status', {}, callbacks);
      if (token.cancelled) return;
      if (!res.ok || !res.result) {
        callbacks.onTextDelta(res.error ?? 'Could not read device status.');
        return;
      }
      const status = res.result as Awaited<
        ReturnType<typeof device.getDeviceStatus>
      >;
      const availGb = (status.availRamBytes / 1024 ** 3).toFixed(1);
      callbacks.onTextDelta(
        `Battery is ${status.batteryPct}% (${status.isCharging ? 'charging' : 'on battery'}) with ${availGb} GB memory free. Adjust live controls below:`,
      );
      const sid = nextAgentId('surf_controls');
      callbacks.onA2UIMessages(
        buildRealDeviceControlSurface(sid, status),
        sid,
      );
      callbacks.onFollowUps?.(['Set a 15m timer', 'Summarize unread messages']);
      return;
    }

    // 6. General conversation fallback when no GGUF model is loaded
    callbacks.onTextDelta(
      'Direct device tools are live (try "Check battery & controls", "Summarize unread messages", "Open WhatsApp", or "Set a 15m timer"). To chat freely offline with full AI reasoning, download & load a local model in Local Models.',
    );
    callbacks.onFollowUps?.([
      'Check battery & phone controls',
      'Summarize unread messages',
    ]);
  }

  async function runLocalLlmMode(
    prompt: string,
    history: ChatMessage[],
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
    extra: {
      extraContext?: string;
      /** What was found in attached files; goes before the question. */
      attachmentText?: string;
      /** About a text given a moment ago: it is in the chat already. */
      fromText?: boolean;
      /** Attached photos, for a model that can see. */
      images?: string[];
      /** Cap generated tokens (e.g., short spoken/fact replies). */
      maxTokens?: number;
      /** Tool calls already picked (by Needle): run these first, no generation. */
      presetCalls?: ParsedToolCall[];
      /** What the reply may say, and what to say instead when it strays from it. */
      facts?: string;
      fallback?: string;
    } = {},
  ): Promise<void> {
    // Only the tools this request can need: a far shorter prompt, so the
    // model answers sooner and picks the right tool more often.
    const previousUser = [...history].reverse().find(m => m.role === 'user')?.text ?? null;
    const systemPrompt = chatSystemPrompt(ctx.preferences, !!ctx.temporary);
    const blocked = blockedTools(ctx.preferences, !!ctx.temporary);
    // About a text it was given: read, not looked up on the phone. "Add this to my calendar" still acts.
    const textOnly = extra.fromText || (!!extra.attachmentText && !wantsAction(tidyRequest(prompt)));
    let userContent = extra.extraContext ? `${prompt}\n\n[${extra.extraContext}]` : prompt;
    if (extra.attachmentText) {
      userContent = `${extra.attachmentText}\n\n${userContent}`;
    }

    // "What did we decide about X last week?" — look it up first, so even a
    // small model answers from the real chat instead of guessing.
    const past =
      ctx.temporary || extra.extraContext || extra.attachmentText || textOnly
        ? null
        : parsePastChatIntent(prompt);
    if (past) {
      const found = await executeToolWithTrace(
        'search_past_chats',
        { query: past.query, when: past.range?.label ?? '' },
        callbacks,
      );
      if (token.cancelled) return;
      if (found.ok) {
        userContent = `${prompt}\n\n[From our earlier chats: ${JSON.stringify(found.result).slice(0, 2400)}]`;
      }
    }

    // Fit the chat into the memory window; fold older messages into a summary.
    const ctxLen = ctx.runtimeConfig.contextLength;
    const toolRoom = Math.min(700, Math.round(ctxLen * 0.12));
    // Each picture takes up to ~512 tokens (see LlamaEngine image_max_tokens).
    const imageTokens = (extra.images?.length ?? 0) * 560;
    const budget =
      ctxLen -
      REPLY_TOKENS -
      toolRoom -
      imageTokens -
      estimateTokens(systemPrompt) -
      estimateTokens(userContent);
    const plan = planContext(history, Math.max(0, budget), ctx.chatSummary);
    let summaryText = plan.summary?.text ?? null;
    if (plan.toSummarize.length > 0 && llm.isLoaded()) {
      const traceId = nextAgentId('tool');
      const started = Date.now();
      const traceArgs = { messages: plan.toSummarize.length };
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName: 'summarize_chat',
        args: traceArgs,
        status: 'running',
      });
      let next = '';
      try {
        const out = await llm.generate(
          buildSummaryRequest(summaryText, plan.toSummarize, ctxLen - 300),
          ctx.runtimeConfig,
          undefined,
          { maxTokens: 220, temperature: 0.2 },
        );
        next = cleanSummary(out.content || out.text);
      } catch {
        next = '';
      }
      if (token.cancelled) return;
      summaryText = next || fallbackSummary(summaryText, plan.toSummarize);
      callbacks.onContextSummary?.({
        text: summaryText,
        coversCount: plan.cut,
        coversUntilId: history[plan.cut - 1].id,
      });
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName: 'summarize_chat',
        args: traceArgs,
        status: 'success',
        durationMs: Date.now() - started,
        resultSummary: `Summarized ${plan.toSummarize.length} earlier messages`,
      });
    }

    const start = chatStart(ctx.preferences, !!ctx.temporary, plan.window, summaryText);
    // Facts already gathered: the model only has to word the answer.
    if (!extra.extraContext) {
      // The clock changes every minute, so it goes only with questions that need it.
      if (NEEDS_CLOCK.test(prompt)) userContent = `[Now: ${clockLabel(new Date().getHours(), new Date().getMinutes())}]\n${userContent}`;
      if (!textOnly) userContent = start.withTools(userContent, prompt, previousUser);
    }

    const messages: LlamaMessage[] = mergeSameRole([
      ...start.messages,
      {
        role: 'user',
        content: userContent,
        ...(extra.images?.length ? { images: extra.images } : null),
      },
    ]);

    /** What was done, in words: the reply when the model doesn't write one. */
    const done: string[] = [];
    /** Ran already, so the same call again means the model is going in circles. */
    const ran = new Set<string>();
    let nudged = false;
    const factsOnly = !!extra.extraContext || textOnly;
    const mustAct = !factsOnly && wantsAction(prompt);
    const untrue = (text: string) => mustAct && done.length === 0 && claimsDone(text);
    const meant = factsOnly
      ? { look: null, act: null }
      : plainlyMeant(prompt, name => !!TOOL_SPECS[name] && !blocked.has(name));

    for (let step = 0; step <= maxSteps; step += 1) {
      if (token.cancelled) return;
      // Out of steps: whatever it writes now is the reply.
      const lastStep = step === maxSteps;

      const replyCap = extra.maxTokens ?? (ctx.fromVoice ? 240 : undefined);
      let streamedRaw = '';
      const preset = step === 0 && extra.presetCalls?.length ? extra.presetCalls : null;
      const genResult = preset
        ? {
            text: '',
            content: preset.map(c => `<tool_call>${JSON.stringify(c)}</tool_call>`).join(''),
            nativeToolCalls: [],
          }
        : await llm.generate(
        messages,
        ctx.runtimeConfig,
        tok => {
          if (token.cancelled) return;
          streamedRaw += tok;
          const visible = stripRawTagsForStreaming(streamedRaw);
          // "I've turned it on" before anything was: held back, then put right.
          // Nor is a fact about the phone shown before the phone was read.
          if (visible && !untrue(visible) && !(meant.look && ran.size === 0)) {
            callbacks.onTextDelta(visible);
          }
        },
        replyCap ? { maxTokens: replyCap } : undefined,
      );
      if (token.cancelled) return;

      let rawOutput = genResult.content || genResult.text || streamedRaw;
      let parsed = parseToolCalls(rawOutput, genResult.nativeToolCalls);
      // "Is my phone about to die": answered without looking, so it is made up.
      if (meant.look && ran.size === 0 && parsed.calls.length === 0 && !lastStep) {
        rawOutput = `<tool_call>\n${JSON.stringify({ name: meant.look, arguments: {} })}\n</tool_call>`;
        parsed = parseToolCalls(rawOutput);
      }
      const calls = factsOnly || lastStep ? [] : parsed.calls.filter(c => !ran.has(callKey(c)));

      const { cleanText: finalProse, messages: inlineA2UI } =
        extractA2UIFromText(parsed.cleanText);

      if (inlineA2UI.length > 0) {
        const firstCreate = inlineA2UI.find(m => 'createSurface' in m);
        const sid =
          firstCreate && 'createSurface' in firstCreate
            ? firstCreate.createSurface.surfaceId
            : undefined;
        callbacks.onA2UIMessages(inlineA2UI, sid);
      }

      if (calls.length === 0) {
        let said = dropToolNames(finalProse);
        // An action it doesn't have, one that can't be read, or one it only
        // says it did: told once, and it tries again.
        const wrong = parsed.unknown?.length
          ? `There is no tool called ${parsed.unknown[0]}. Use one of the listed tools, exactly as it is written there, or tell the user plainly that you can't do this.`
          : parsed.broken && !said
            ? 'That tool call could not be read. Write it again as <tool_call>{"name":"...","arguments":{...}}</tool_call>'
            : untrue(said)
              ? 'You have not done anything yet: only a tool call does it. Call the right tool now, or tell the user plainly that you can\'t.'
              : meant.act && done.length === 0 && (mustAct || REFUSES.test(said))
                ? `Nothing has been done yet, and you can do this: call ${meant.act} now, with its arguments filled in from what the user said.`
                : null;
        if (wrong && !nudged && !lastStep && !factsOnly) {
          nudged = true;
          messages.push({ role: 'assistant', content: rawOutput }, { role: 'user', content: wrong });
          continue;
        }
        if (untrue(said)) said = '';
        if (extra.fallback && (!said || !keepsToFacts(said, `${extra.facts ?? ''} ${prompt}`))) said = extra.fallback;
        callbacks.onTextDelta(
          said ||
            (done.length > 0
              ? done.join('\n')
              : inlineA2UI.length > 0
                ? 'Here you go.'
                : mustAct
                  ? 'I couldn’t work out how to do that. Could you say it another way?'
                  : "I didn't get that. Could you say it another way?"),
        );
        return;
      }

      // Execute tool calls
      const observations: string[] = [];
      /** Texts shown so far in this reply; a card's own text is added to them. */
      const shown: string[] = [];
      const adding: AgentTurnCallbacks = {
        ...callbacks,
        onTextDelta: t => callbacks.onTextDelta([...shown, t].join('\n\n')),
      };
      let waiting = false;
      /** Every call was a simple action that worked, with nothing left to say about it. */
      let allPlain = true;

      for (const call of calls) {
        if (token.cancelled) return;
        ran.add(callKey(call));

        if (blocked.has(call.name)) {
          allPlain = false;
          observations.push(`Tool ${call.name} result: {"error": "Not available in this chat"}`);
          continue;
        }

        // What it filled in is checked first: a missing time is asked for,
        // never made up.
        const checked = checkToolArgs(call.name, call.arguments, prompt);
        if ('ask' in checked) {
          waiting = true;
          const base = prompt.replace(/[?.!,\s]+$/, '');
          const to = String(call.arguments.recipient ?? call.arguments.contactName ?? '');
          askBack(checked.ask, [], adding, a =>
            checked.missing === 'message' && to ? `send a message to ${to} saying ${a}` : `${base} ${a}`,
          );
          shown.push(checked.ask);
          continue;
        }
        call.arguments = checked.args;

        // "Click gokul profile": found on the screen by its name, not by a number the model made up.
        if (
          call.name === 'perform_ui_action' &&
          call.arguments.action === 'click' &&
          typeof call.arguments.text === 'string' &&
          saidByUser(call.arguments.text, prompt)
        ) {
          waiting = true;
          await runTapRoute({ kind: 'tap', target: call.arguments.text }, token, { ...adding, onTextDelta: t => { shown.push(t); callbacks.onTextDelta(shown.join('\n\n')); } });
          continue;
        }

        if (requiresApproval(call.name, ctx.toolPolicies)) {
          waiting = true;
          const sid = nextAgentId('surf_confirm');
          let text = '';
          const card: AgentTurnCallbacks = { ...callbacks, onTextDelta: t => { text = t; callbacks.onTextDelta([...shown, t].join('\n\n')); } };
          if (
            call.name === 'send_sms' ||
            call.name === 'send_whatsapp' ||
            call.name === 'send_telegram'
          ) {
            await draftMessage(
              {
                recipient: String(call.arguments.recipient ?? ''),
                number: call.arguments.phoneNumber ? String(call.arguments.phoneNumber) : undefined,
                body: String(call.arguments.message ?? ''),
                channel:
                  call.name === 'send_whatsapp'
                    ? 'WhatsApp'
                    : call.name === 'send_telegram'
                      ? 'Telegram'
                      : 'SMS',
              },
              userTextsOf(history, prompt),
              token,
              card,
              claimsDone(finalProse) ? undefined : finalProse || undefined,
            );
          } else if (call.name === 'reply_to_notification') {
            const key = call.arguments.key ? String(call.arguments.key) : '';
            const known = (await device.getRecentNotifications(undefined, 60).catch(() => [] as CapturedNotificationInfo[]));
            const from = (Array.isArray(known) ? known : []).find(n => n.key === key);
            const recipient = from
              ? from.title.replace(/\s*\(\d+ (?:new )?messages?\)$/i, '')
              : String(call.arguments.recipient ?? call.arguments.phoneNumber ?? '');
            card.onTextDelta(
              recipient ? `Review this message to ${recipient} below before sending:` : 'Who is this for? Choose them on the card, then send.',
            );
            callbacks.onA2UIMessages(
              buildRealMessageDraftSurface(sid, {
                recipient,
                phoneNumber: call.arguments.phoneNumber
                  ? String(call.arguments.phoneNumber)
                  : '',
                notificationKey: from ? key : '',
                channel: String(from?.appName ?? call.arguments.appName ?? 'WhatsApp'),
                body: String(call.arguments.message ?? ''),
              }),
              sid,
            );
          } else if (call.name === 'make_call') {
            const who = await resolveRecipient(
              {
                name: String(call.arguments.recipient ?? ''),
                number: String(call.arguments.phoneNumber ?? ''),
              },
              userTextsOf(history, prompt),
              callbacks,
            );
            if (token.cancelled) return;
            card.onTextDelta(
              who.number
                ? `Call ${who.name} (${who.number})? Confirm below.${who.note ? `\n\n${who.note}` : ''}`
                : who.note,
            );
            callbacks.onA2UIMessages(
              buildRealCallConfirmationSurface(sid, who.name || 'Contact', who.number, who.matches ?? []),
              sid,
            );
          } else if (call.name === 'perform_ui_action') {
            const els = await device.getScreenElements().catch(() => ({
              appName: 'Active app',
              elements: [],
            }));
            card.onTextDelta(claimsDone(finalProse) || !finalProse ? 'Approve this on-screen action below:' : finalProse);
            callbacks.onA2UIMessages(
              buildRealUiElementsSurface(sid, els.appName, els.elements, {
                action: String(call.arguments.action ?? 'click'),
                elementIndex: Number(call.arguments.elementIndex ?? 1),
                text: call.arguments.text
                  ? String(call.arguments.text)
                  : undefined,
              }),
              sid,
            );
          } else {
            // Any other action the user asked to be checked with first.
            const what = TOOL_SPECS[call.name].description.split(/[.(]/)[0].trim();
            card.onTextDelta(`Is it okay to do this? ${what}.`);
            callbacks.onA2UIMessages(buildToolApprovalSurface(sid, { tool: call.name, what, args: call.arguments }), sid);
          }
          shown.push(text);
          continue;
        }

        // Sending or calling without a check first: the number must still be
        // one the user typed or a contact's, never the model's.
        if (
          call.name === 'send_sms' ||
          call.name === 'make_call' ||
          call.name === 'send_whatsapp' ||
          call.name === 'send_telegram'
        ) {
          const who = await resolveRecipient(
            {
              name: String(call.arguments.recipient ?? ''),
              number: String(call.arguments.phoneNumber ?? ''),
            },
            userTextsOf(history, prompt),
            callbacks,
          );
          if (!who.number || !who.certain) {
            // Not sure enough to act on its own: the card, to check first.
            waiting = true;
            let text = '';
            const card: AgentTurnCallbacks = { ...callbacks, onTextDelta: t => { text = t; callbacks.onTextDelta([...shown, t].join('\n\n')); } };
            if (call.name === 'make_call') await draftCall({ recipient: String(call.arguments.recipient ?? '') }, userTextsOf(history, prompt), token, card);
            else {
              await draftMessage(
                { recipient: String(call.arguments.recipient ?? ''), body: String(call.arguments.message ?? ''), channel: call.name === 'send_whatsapp' ? 'WhatsApp' : call.name === 'send_telegram' ? 'Telegram' : 'SMS' },
                userTextsOf(history, prompt),
                token,
                card,
              );
            }
            shown.push(text);
            continue;
          }
          call.arguments = { ...call.arguments, phoneNumber: who.number, recipient: who.name };
        }
        // What was found is said as it is, with its card: names of files are not for the model to retell.
        if (call.name === 'find_files' || call.name === 'find_photos') {
          waiting = true;
          shown.push(await (call.name === 'find_files' ? showFiles : showPhotos)(call.arguments, token, adding, Boolean(ctx.skipMeshForward)));
          continue;
        }
        const exec = await executeToolWithTrace(
          call.name,
          call.arguments,
          callbacks,
        );
        const plain = exec.ok ? doneInWords(call.name, call.arguments, exec.result) : null;
        if (!plain) allPlain = false;
        const summary = exec.ok ? summarizeToolResult(call.name, exec.result) : '';
        done.push(
          !exec.ok
            ? `I couldn't do that: ${(exec.error ?? 'unknown error').replace(/[.\s]+$/, '')}.`
            : plain
              ? `✓ ${plain}`
              : summary !== 'Completed'
                ? `✓ ${summary}`
                : `✓ ${describeToolRun(call.name, call.arguments, { ok: true, result: exec.result, before: null }, false)?.title ?? 'Done'}`,
        );
        observations.push(`Tool ${call.name} result: ${fitResult(exec.ok ? exec.result : { error: exec.error }, 1400)}`);

        // Attach rich A2UI surface when applicable
        if (exec.ok && exec.result) {
          if (call.name === 'get_device_status') {
            const sid = nextAgentId('surf_dev');
            callbacks.onA2UIMessages(
              buildRealDeviceControlSurface(
                sid,
                exec.result as Awaited<
                  ReturnType<typeof device.getDeviceStatus>
                >,
              ),
              sid,
            );
          } else if (call.name === 'get_recent_notifications') {
            const sid = nextAgentId('surf_notif');
            callbacks.onA2UIMessages(
              buildRealInboxSurface(
                sid,
                exec.result as CapturedNotificationInfo[],
                [],
              ),
              sid,
            );
          } else if (call.name === 'read_sms') {
            const sid = nextAgentId('surf_sms');
            callbacks.onA2UIMessages(
              buildRealInboxSurface(sid, [], exec.result as SmsMessageInfo[]),
              sid,
            );
          } else if (call.name === 'create_reminder') {
            const r = exec.result as { id: string; guessedTime?: boolean };
            const item = PlansStore.find(r.id);
            if (item) {
              const sid = nextAgentId('surf_rem');
              callbacks.onA2UIMessages(
                buildReminderSurface(sid, item, { guessedTime: r.guessedTime }),
                sid,
              );
            }
          } else if (call.name === 'get_calendar_events') {
            const range = parseDayRange(String(call.arguments.range ?? 'today'));
            const agenda = await buildAgenda(range.start, range.end);
            const sid = nextAgentId('surf_agenda');
            callbacks.onA2UIMessages(
              buildAgendaSurface(sid, range.label, agenda.items, {
                calendarConnected: agenda.calendarConnected,
                multiDay: range.days > 1,
              }),
              sid,
            );
          } else if (call.name === 'get_now_playing') {
            const info = exec.result as NowPlayingInfo;
            if (info.hasSession) {
              const sid = nextAgentId('surf_now');
              callbacks.onA2UIMessages(buildNowPlayingSurface(sid, info), sid);
            }
          } else if (call.name === 'get_expense_summary') {
            const spent = exec.result as ExpenseSummary;
            if (spent.debitCount > 0 || spent.creditCount > 0) {
              const sid = nextAgentId('surf_exp');
              callbacks.onA2UIMessages(buildExpenseSummarySurface(sid, spent), sid);
            }
          }
        }
      }

      // A card or a question is waiting for the user: the reply ends here,
      // with what was already done on top.
      if (waiting) {
        if (done.length > 0) callbacks.onTextDelta([done.join('\n'), ...shown].filter(Boolean).join('\n\n'));
        return;
      }

      // Say plainly what was done, without waiting for the model to word it:
      // when there is no chat model, or the whole request was these actions.
      if (!llm.isLoaded() || (allPlain && done.length > 0 && !MORE_TO_DO.test(prompt))) {
        callbacks.onTextDelta(done.length ? done.join('\n') : 'Done.');
        return;
      }

      messages.push({ role: 'assistant', content: rawOutput });
      messages.push({
        role: 'user',
        content: `${observations.join('\n')}\nNow answer the user in a sentence or two, using only these results. If something failed, say so plainly. Call another tool only if the request still needs one.`,
      });
    }
  }

  /**
   * Smart mode: ask Claude in the cloud. Returns false (with a note for the
   * reply) when it couldn't answer and the phone should answer instead.
   */
  async function runCloudRoute(
    prompt: string,
    history: ChatMessage[],
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<{ answered: boolean; note?: string }> {
    const settings = { ...DEFAULT_CLOUD, ...(ctx.preferences.cloud ?? {}) };
    const label = cloudModelLabel(settings.model);
    const key = await NetSecrets.getSecret(SECRET_CLOUD_KEY).catch(() => null);
    if (!key) {
      callbacks.onTextDelta(
        'Smart answers need your Anthropic API key. Add it in **Models › Smart mode**.',
      );
      return { answered: true };
    }
    const atts = ctx.attachments ?? [];
    const traceId = nextAgentId('tool');
    const started = Date.now();
    const args = { model: label };
    callbacks.onToolTraceUpsert({ id: traceId, toolName: 'ask_cloud', args, status: 'running' });
    const controller = new AbortController();
    const watch = setInterval(() => {
      if (token.cancelled) controller.abort();
    }, 300);
    try {
      const answer = await askClaude(
        key,
        {
          question: prompt.trim() || defaultAttachmentPrompt(atts),
          history,
          preferences: ctx.preferences,
          settings,
          attachmentText: atts.length ? attachmentContext(atts, { ask: prompt }) : undefined,
        },
        controller.signal,
      );
      if (token.cancelled) return { answered: true };
      const by = cloudModelLabel(answer.model);
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName: 'ask_cloud',
        args,
        status: 'success',
        durationMs: Date.now() - started,
        resultSummary: answer.fallbackUsed ? `Answered by ${by} (fallback)` : `Answered by ${by}`,
      });
      callbacks.onCloudModel?.(by);
      callbacks.onTextDelta(answer.text || '(No answer came back.)');
      return { answered: true };
    } catch (e: unknown) {
      if (token.cancelled) return { answered: true };
      const err = e instanceof CloudError ? e : new CloudError(String(e), true);
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName: 'ask_cloud',
        args,
        status: 'error',
        durationMs: Date.now() - started,
        resultSummary: err.message,
      });
      if (!err.fallBackLocally) {
        callbacks.onTextDelta(err.message);
        return { answered: true };
      }
      return { answered: false, note: err.message };
    } finally {
      clearInterval(watch);
    }
  }

  /** Puts a short note above whatever the phone answers instead. */
  function withNote(callbacks: AgentTurnCallbacks, note?: string): AgentTurnCallbacks {
    if (!note) return callbacks;
    const prefix = `_${note} Answered on the phone instead._\n\n`;
    return { ...callbacks, onTextDelta: t => callbacks.onTextDelta(prefix + t) };
  }

  async function runAttachmentRoute(
    prompt: string,
    history: ChatMessage[],
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    const atts = ctx.attachments ?? [];
    callbacks.onToolTraceUpsert({
      id: nextAgentId('tool'),
      toolName: 'read_attachment',
      args: { files: atts.map(a => a.name) },
      status: 'success',
      durationMs: 0,
      resultSummary: atts.map(a => `${a.name}: ${attachmentMeta(a)}`).join(' · '),
    });
    if (!llm.isLoaded()) {
      callbacks.onTextDelta(describeAttachmentsBasic(atts, prompt));
      return;
    }
    const canSee = !!llm.supportsImages?.();
    const images = canSee
      ? atts.filter(a => a.kind === 'image').map(a => a.path).slice(0, 2)
      : [];
    await runLocalLlmMode(
      prompt.trim() || defaultAttachmentPrompt(atts),
      history,
      ctx,
      token,
      callbacks,
      { attachmentText: attachmentContext(atts, { canSee, ask: prompt }), images },
    );
  }

  /** Looks for a file by its name and shows what was found. Returns what it said. */
  async function showFiles(
    args: Record<string, unknown>,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
    /** Asked from another device: nothing can be tapped there, so the names are in the text. */
    fromAfar = false,
  ): Promise<string> {
    const say = (text: string) => {
      callbacks.onTextDelta(text);
      return text;
    };
    const needsAccess = (label: string) => {
      const sid = nextAgentId('surf_files');
      callbacks.onA2UIMessages(buildFileAccessSurface(sid, args), sid);
      return say(`${sayNeedsAccess(label)}${fromAfar ? ' Ask for it in Dex on that device to turn it on.' : ''}`);
    };
    // Asked first: a step "Looked through file names" would not be true.
    if ((await device.filesAllowed().catch(() => true)) === false) return token.cancelled ? '' : needsAccess(askFromArgs(args).label);
    const res = await executeToolWithTrace('find_files', args, callbacks);
    if (token.cancelled) return '';
    const found = res.result as FileToolResult | null;
    if (!res.ok || !found) return say(`I couldn't look through the files: ${(res.error ?? 'unknown error').replace(/[.\s]+$/, '')}.`);
    if (found.needsAccess) return needsAccess(found.label);
    const sid = nextAgentId('surf_files');
    if (found.files.length) callbacks.onA2UIMessages(buildFilesSurface(sid, found.files), sid);
    justFound = { files: found.files, at: Date.now() };
    if (!fromAfar) return say(sayFound(found));
    const names = found.files.slice(0, 5).map(f => `- ${plainName(f.name)} (${placeLabel(f.path)})`);
    return say([sayFound(found).replace(/ Tap (?:it|one) to open it\.$/, ''), ...names].join('\n'));
  }

  /** Photos on this phone by date or folder, as a row of pictures. Returns what it said. */
  async function showPhotos(args: Record<string, unknown>, token: AgentCancelToken, callbacks: AgentTurnCallbacks, fromAfar = false): Promise<string> {
    const say = (text: string) => {
      callbacks.onTextDelta(text);
      return text;
    };
    // The same dates when it goes on after access was turned on.
    const ask = photosFromArgs(args);
    const needsAccess = () => {
      const sid = nextAgentId('surf_files');
      callbacks.onA2UIMessages(buildFileAccessSurface(sid, photoArgs(ask)), sid);
      return say(`${PHOTOS_NEED_ACCESS}${fromAfar ? ' Ask for it in Dex on that device to turn it on.' : ''}`);
    };
    if ((await device.filesAllowed().catch(() => true)) === false) return token.cancelled ? '' : needsAccess();
    const res = await executeToolWithTrace('find_photos', photoArgs(ask), callbacks);
    if (token.cancelled) return '';
    const found = res.result as PhotoToolResult | null;
    if (!res.ok || !found) return say(`I couldn't look for photos: ${(res.error ?? 'unknown error').replace(/[.\s]+$/, '')}.`);
    if (found.needsAccess) return needsAccess();
    const words = sayPhotos(ask, found);
    justFound = { files: found.photos.map(asFile), at: Date.now() };
    // Pictures aren't sent between devices.
    if (fromAfar) return say(found.photos.length ? `${words.replace(/ Tap (?:it|one) to see it big\.$/, '')} Open Dex on that device to see them.` : words);
    if (found.photos.length) {
      const sid = nextAgentId('surf_photos');
      callbacks.onA2UIMessages(buildPhotosSurface(sid, found.photos), sid);
    }
    return say(words);
  }

  /** What was last shown, for "send it to Ravi". */
  let justFound: { files: PhoneFile[]; at: number } | null = null;
  const JUST_FOUND_MS = 15 * 60000;
  const asFile = (p: PhonePhoto): PhoneFile => ({ name: p.name, path: p.path, size: p.size, modified: p.at });
  /** More than this at once is a job for the gallery. */
  const MOST_SENT = 30;

  /** The files that "my resume" or "my last 3 photos" mean, best first; `all` when every one of them goes. */
  async function filesToSend(ask: SendFileAsk, ctx: Pick<AgentContext, 'attachments'>): Promise<{ files: PhoneFile[]; all: boolean; note?: string } | 'no_access' | null> {
    if (ask.back) {
      const attached = ctx.attachments?.map(a => ({ name: a.name, path: a.path, size: 0, modified: Date.now() }));
      const recent = justFound && Date.now() - justFound.at < JUST_FOUND_MS ? justFound.files : [];
      const files = attached?.length ? attached : recent;
      return files.length ? { files: files.slice(0, MOST_SENT), all: !!attached?.length || ask.back === 'all' } : null;
    }
    if ((await device.filesAllowed().catch(() => true)) === false) return 'no_access';
    if (ask.photos && (!ask.photos.maybe || (await hasPhotoFolder(ask.photos)))) {
      const got = await device.findPhotos(photoQuery({ ...ask.photos, count: Math.min(ask.photos.count ?? MOST_SENT, MOST_SENT) }));
      const more = got.total > got.photos.length && ask.photos.count === null;
      return { files: got.photos.map(asFile), all: true, note: more ? `There are ${got.total}; these are the newest ${got.photos.length}.` : undefined };
    }
    if (!ask.file) return null;
    const got = await searchFiles(ask.file, q => device.findFiles(q));
    // Only a file with that name, or the newest of a type when no name was said.
    return { files: got.how === 'named' || got.how === 'list' || got.how === 'other' ? got.files : [], all: false, note: got.how === 'other' ? 'It is not quite what you asked for, so look at it first.' : undefined };
  }

  /** "Send my resume to Ravi": the card with the file, the person and the app. False when it isn't about a file after all. */
  async function runSendFileRoute(ask: SendFileAsk, history: ChatMessage[], ctx: AgentContext, token: AgentCancelToken, callbacks: AgentTurnCallbacks): Promise<boolean> {
    const say = (text: string) => {
      callbacks.onTextDelta(text);
      return true;
    };
    if (ctx.skipMeshForward) return say('Files can only be sent from the device they are on. Ask for it in Dex there.');
    const found = await filesToSend(ask, ctx).catch((e: unknown) => {
      callbacks.onTextDelta(`I couldn't look for it: ${e instanceof Error ? e.message : String(e)}.`);
      return undefined;
    });
    if (found === undefined || token.cancelled) return true;
    if (found === 'no_access') {
      const sid = nextAgentId('surf_files');
      callbacks.onA2UIMessages(buildFileAccessSurface(sid, { send: ask }), sid);
      return say(sayNeedsAccess(ask.what));
    }
    if (!found) return false;
    const name = plainName(ask.what.replace(/^(?:my|the|a|an)\s+/i, ''));
    if (!found.files.length) {
      return say(ask.photos ? `I found no photos for “${name}”, so there is nothing to send.` : `I looked through the file names on this phone, and none is like “${name}”. Say it as the file is named, or open it and use Share.`);
    }
    if (!ask.to) {
      askBack('Who should I send it to?', [], callbacks, a => nameFrom(a, n => `send ${ask.what} to ${n.replace(/^(?:send\s+(?:it\s+)?)?to\s+/i, '')}${ask.app ? ` on ${ask.app}` : ''}`));
      return true;
    }
    const email = /@/.test(ask.to);
    const who = email ? { name: ask.to, number: '', note: '', matches: undefined } : await resolveRecipient({ name: ask.to }, userTextsOf(history, `${ask.what} ${ask.to}`), callbacks);
    if (token.cancelled) return true;
    const app = ask.app ?? (email ? 'Email' : 'WhatsApp');
    const files = found.all ? found.files : found.files.slice(0, 4);
    const send = found.all ? files : files.slice(0, 1);
    const sid = nextAgentId('surf_send');
    callbacks.onA2UIMessages(
      buildSendFileSurface(sid, {
        send,
        ...(found.all ? null : { oneOf: files }),
        to: who.name || ask.to,
        number: who.number,
        numberLabel: email ? 'By email' : numberLabel(who.number),
        matches: who.matches,
        app,
      }),
      sid,
    );
    const what = send.length > 1 ? `These ${send.length} ${ask.photos ? 'photos' : 'files'}` : files.length > 1 ? 'Pick the right file' : `**${plainName(send[0].name)}**`;
    const lead = files.length > 1 && !found.all ? `${what}, for ${who.name || ask.to}.` : `${what} for ${who.name || ask.to}.`;
    return say([`${lead} Check it, then tap **Open to send**. Nothing goes until you tap Send there.`, found.note, who.note].filter(Boolean).join('\n\n'));
  }

  /** Where a file goes to or comes from, or why it can't. */
  async function reachDevice(id: string, mesh: MeshSettings | undefined): Promise<{ name: string; url: string; key: string } | { why: string }> {
    const linked = mesh?.linkedDevices?.find(d => d.id === id);
    const name = id === PEER ? mesh?.pairedPeerName.trim() || 'your phone' : linked?.name ?? 'That device';
    const url = id === PEER ? mesh?.pairedPeerUrl : linked?.url;
    if (id !== PEER && !linked) return { why: 'That device isn’t connected any more. Look in **Devices**.' };
    if (!url) return { why: whyNot(403, 'not_allowed', name) };
    const key = await NetSecrets.getSecret(id === PEER ? SECRET_MESH_CLIENT_TOKEN : linkedTokenKey(id)).catch(() => null);
    return key ? { name, url, key } : { why: id === PEER ? whyNot(401, 'removed', name) : whyNot(0, undefined, name) };
  }

  const meshTrouble = (e: unknown, name: string): string => {
    const said = e instanceof Error ? e.message : String(e);
    return isOffline(said) ? whyNot(0, undefined, name) : said;
  };

  /** "Send my resume to my tablet", "get my last photo from my tablet": found, looked at on a card, and only then passed over. */
  async function runDeviceFilesRoute(prompt: string, ctx: AgentContext, token: AgentCancelToken, callbacks: AgentTurnCallbacks): Promise<boolean> {
    const said = parseDeviceFiles(prompt, ctx.preferences.mesh);
    if (!said?.device) return false;
    if (said.maybe && !(said.ask.file && (await hasFileNamed(said.ask.file)))) return false;
    const say = (text: string) => {
      callbacks.onTextDelta(text);
      return true;
    };
    const { device: other, way, ask, what } = said;
    const at = await reachDevice(other.id, ctx.preferences.mesh);
    if ('why' in at) return say(at.why);
    const show = (files: PhoneFile[], all: boolean, note?: string) => {
      const sid = nextAgentId('surf_device');
      callbacks.onA2UIMessages(buildDeviceFilesSurface(sid, { way, device: other, files, all }), sid);
      const lead = !all && files.length > 1 ? `More than one file fits. Pick the right one, then tap **${way === 'to' ? 'Send' : 'Get'}**.` : `${files.length > 1 ? `These ${files.length}` : `**${plainName(files[0].name)}**`}. Tap **${way === 'to' ? 'Send' : 'Get'}** and ${files.length > 1 ? 'they go' : 'it goes'} into Downloads on ${way === 'to' ? other.name : 'this device'}.`;
      return say([lead, note].filter(Boolean).join('\n\n'));
    };
    if (way === 'from') {
      try {
        const got = await DexMesh.filesOn(at.url, at.key, what);
        if (token.cancelled) return true;
        if (got.error !== undefined) return say(whyNot(got.status, got.error, at.name));
        const there = readPeerFiles(got.reply);
        if (there.needsAccess) return say(whyNot(412, 'no_files', at.name));
        return there.files.length ? show(there.files, there.all, there.note) : say(`I looked through the file names on ${at.name}, and none is like “${plainName(what.replace(/^(?:my|the|a|an)\s+/i, ''))}”.`);
      } catch (e) {
        return say(meshTrouble(e, at.name));
      }
    }
    const found = await filesToSend(ask, ctx).catch((e: unknown) => (e instanceof Error ? e : new Error(String(e))));
    if (token.cancelled) return true;
    if (found instanceof Error) return say(`I couldn't look for it: ${found.message}.`);
    if (found === 'no_access') {
      const sid = nextAgentId('surf_files');
      callbacks.onA2UIMessages(buildFileAccessSurface(sid, { device: prompt }), sid);
      return say(sayNeedsAccess(what));
    }
    if (!found) return say('Which file? Find it first, or say its name: “send my resume to my tablet”.');
    if (!found.files.length) return say(`I looked through the file names on this device, and none is like “${plainName(what.replace(/^(?:my|the|a|an)\s+/i, ''))}”.`);
    return show(found.files, found.all, found.note);
  }

  /** The names here that fit what the paired phone asks for. The file itself goes only when it is tapped there. */
  async function filesForPeer(what: string): Promise<string> {
    const ask = parseSendFile(`send ${what} to Device`);
    if (!ask || ask.back) return JSON.stringify({ files: [] });
    const found = await filesToSend(ask, {});
    if (found === 'no_access') return JSON.stringify({ files: [], needsAccess: true });
    return JSON.stringify(found ?? { files: [] });
  }

  const runFileRoute = (ask: FileAsk, ctx: AgentContext, token: AgentCancelToken, callbacks: AgentTurnCallbacks) =>
    showFiles(argsFromAsk(ask), token, callbacks, Boolean(ctx.skipMeshForward));

  /** Quietly: is there a file by that name? For words that may well mean something else. */
  async function hasFileNamed(ask: FileAsk): Promise<boolean> {
    try {
      if (!(await device.filesAllowed())) return false;
      return (await searchFiles(ask, q => device.findFiles(q))).how === 'named';
    } catch {
      return false;
    }
  }

  /** Quietly: is there a photo folder by that name? */
  async function hasPhotoFolder(ask: PhotoAsk): Promise<boolean> {
    try {
      if (!(await device.filesAllowed())) return false;
      return isFolder(ask, await device.findPhotos(photoQuery({ ...ask, when: null, count: null })));
    } catch {
      return false;
    }
  }

  /** Needle's tool calls for this request, shown as a step. */
  async function pickWithNeedle(
    prompt: string,
    candidates: string[],
    callbacks: AgentTurnCallbacks,
  ): Promise<ParsedToolCall[]> {
    const traceId = nextAgentId('tool');
    const started = Date.now();
    const args = { tools: candidates.length };
    callbacks.onToolTraceUpsert({ id: traceId, toolName: 'needle_pick', args, status: 'running' });
    try {
      const calls = await Needle.pick(prompt, candidates);
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName: 'needle_pick',
        args,
        status: 'success',
        durationMs: Date.now() - started,
        resultSummary: calls.length ? calls.map(c => c.name).join(', ') : 'no action',
      });
      return calls;
    } catch (e) {
      callbacks.onToolTraceUpsert({
        id: traceId,
        toolName: 'needle_pick',
        args,
        status: 'error',
        durationMs: Date.now() - started,
        resultSummary: e instanceof Error ? e.message : String(e),
      });
      return [];
    }
  }

  /** Holds a question that needs the model until loading ends, fails or is stopped. */
  async function waitForModel(ctx: AgentContext, token: AgentCancelToken): Promise<void> {
    const until = Date.now() + MODEL_WAIT_MS;
    while (
      !token.cancelled &&
      !llm.isLoaded() &&
      ctx.isModelLoading?.() &&
      Date.now() < until
    ) {
      await new Promise<void>(resolve => setTimeout(resolve, 150));
    }
  }

  async function runEnglishTurn(
    asked: string,
    history: ChatMessage[],
    turn: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    try {
      // A question that came with a text (shared, or on the screen): the text
      // is something to answer from, never something to do.
      const given = turn.attachments?.length ? givenWith(asked, turn.attachments) : takeGiven(asked);
      const rawPrompt = given ? given.ask : asked;
      const ctx = given && !turn.attachments?.length ? { ...turn, attachments: [asAttachment(given)] } : turn;
      if (given) {
        const to = sendsIt(given.ask);
        if (to) {
          await runMessageRoute({ ...to, body: given.text }, history, given.ask, turn, token, callbacks);
          return;
        }
        if (listsIt(given.ask) && (await runTodoRoute(`add ${titleOf(given.text)} to my to-do list`, turn, token, callbacks))) return;
      }
      const said = stripWake(rawPrompt);
      let request = rawPrompt;
      const waiting = ctx.attachments?.length ? null : takePending(history);
      if (waiting) {
        const answer = said.trim();
        if (NEVER_MIND.test(answer.replace(/[.!?,]+$/, ''))) {
          callbacks.onTextDelta('Okay, leaving it.');
          return;
        }
        // "Open YouTube" instead of an answer: the question is dropped.
        const other = understands(tidyRequest(answer));
        const next = other && ['device', 'open', 'timer', 'alarm', 'search', 'plan', 'call', 'message', 'expense', 'time'].includes(other) && !/^(?:in|at|for|to|on|by|the|a)\b/i.test(answer) && answer.split(/\s+/).length > 2
          ? null
          : await waiting.complete(answer);
        if (typeof next === 'function') {
          await next(callbacks, token);
          return;
        }
        if (next) request = next;
      }
      // "Turn off Wi-Fi and set a timer": one after the other, in one reply.
      const parts = ctx.attachments?.length || ctx.smart ? [request] : splitRequests(tidyRequest(request));
      if (parts.length === 1) {
        await answerOne(request, history, ctx, token, callbacks);
        return;
      }
      const texts: string[] = [];
      for (const part of parts) {
        if (token.cancelled) return;
        let text = '';
        await answerOne(part, history, ctx, token, {
          ...callbacks,
          onTextDelta: t => {
            text = t;
            callbacks.onTextDelta([...texts, t].join('\n'));
          },
        });
        if (text) texts.push(text);
      }
    } catch (e: unknown) {
      if (!token.cancelled) {
        const msg = e instanceof Error ? e.message : String(e);
        callbacks.onTextDelta(`Something went wrong: ${msg}`);
      }
    } finally {
      callbacks.onComplete();
    }
  }

  /** Contacts and apps, to know them by sound in another language. */
  let known: { at: number; people: Promise<string[]>; apps: Promise<string[]> } | null = null;
  const phoneNames = () => {
    if (!known || Date.now() - known.at > 5 * 60000) {
      const list = <T>(get: Promise<T[]>, name: (t: T) => string) => get.then(all => (Array.isArray(all) ? all.map(name) : [])).catch(() => []);
      known = { at: Date.now(), people: list(device.searchContacts('', 5000), c => c.name), apps: list(device.listInstalledApps(), a => a.label) };
    }
    return known;
  };

  /** A message in any language: in Telugu it is answered in Telugu. */
  const runAgentTurn = (asked: string, history: ChatMessage[], ctx: AgentContext, token: AgentCancelToken, callbacks: AgentTurnCallbacks): Promise<void> =>
    inLanguage(runEnglishTurn, { people: () => phoneNames().people, apps: () => phoneNames().apps }, asked, history, ctx, token, callbacks);

  /** One request, from the quickest way to answer it to the slowest. */
  async function answerOne(
    rawPrompt: string,
    history: ChatMessage[],
    ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    // As the user put it, for the model; and tidied, for everything that
    // looks for a command in it ("hey dex can you please open what's app").
    const said = stripWake(rawPrompt);
    let prompt = tidyRequest(rawPrompt);
    // "Don't forget to buy milk when I leave office": before it becomes a to-do.
    const place = ctx.attachments?.length || ctx.skipMeshForward ? null : parsePlace(prompt);
    // "Remember to call the bank", "don't forget to buy milk at 6"
    const toDo = prompt.match(/^(?:remember|(?:do\s+not|don['’]?t)\s+(?:let\s+me\s+)?forget|make\s+sure\s+i(?:\s+remember)?)\s+to\s+(.{3,})$/i);
    if (toDo) prompt = parseWhen(toDo[1]).hadTime ? `remind me to ${toDo[1]}` : `add ${toDo[1].replace(/[.!]+$/, '')} to my to-do list`;
    // ✦ Smart answer: asked for, or "also for hard questions" with a key saved.
    const cloud = { ...DEFAULT_CLOUD, ...(ctx.preferences.cloud ?? {}) };
    const wantsCloud =
      cloud.mode !== 'off' &&
      (!!ctx.smart || (cloud.mode === 'auto' && !!cloud.keyHint && looksHard(prompt)));
    let cbs = callbacks;
    let cloudTried = false;
    // A file Dex found on the phone is only ever read here, also when a smart answer is asked for.
    const staysHere = !!ctx.attachments?.some(a => a.staysHere);
    if (staysHere && ctx.smart) cbs = withNote(callbacks, 'Files found on this phone are never sent out.');
    // A photo of a bill: "add this to my spending", or sent without a word.
    if (ctx.attachments?.length) {
      const asked = asksToAddBill(prompt);
      if ((asked || (!said.trim() && !ctx.smart)) && (await answerBills(ctx.attachments, asked, p => device.readRows(p), kitOf(callbacks, token)))) return;
    }
    // "Remind me before this expires", with a photo of it.
    if (ctx.attachments?.length && asksExpiryOf(prompt) && (await answerExpiryPhoto(ctx.attachments, p => device.readRows(p), kitOf(callbacks, token)))) return;
    if (wantsCloud && ctx.attachments?.length && !staysHere) {
      cloudTried = true;
      const res = await runCloudRoute(said, history, ctx, token, callbacks);
      if (res.answered) return;
      cbs = withNote(callbacks, res.note);
    }
    // "Send this to Ravi", with a photo or document attached.
    if (ctx.attachments?.length) {
      const sending = parseSendFile(prompt);
      if (sending && (await runSendFileRoute(sending, history, ctx, token, callbacks))) return;
    }
    // A photo or document: answer about it (read on the phone).
    if (ctx.attachments?.length) {
      await waitForModel(ctx, token);
      if (token.cancelled) return;
      await runAttachmentRoute(said, history, ctx, token, cbs);
      return;
    }
    // A link: the page is read first, and the question answered from it.
    const page = asksOfLink(prompt);
    if (page) {
      if (!wantsCloud) await waitForModel(ctx, token);
      if (token.cancelled) return;
      await runLinkRoute(page.ask, page.url, history, ctx, token, callbacks);
      return;
    }
    // "When is the meeting?" just after a text about one: from the text.
    if (llm.isLoaded() && stillAbout(prompt, givenBefore(history))) {
      await runLocalLlmMode(said, history, ctx, token, callbacks, { fromText: true });
      return;
    }
    // "Scan a bill": the camera, then what it says to check. Only on the phone in the hand.
    if (!ctx.skipMeshForward && asksToScanBill(prompt)) {
      await scanBill(() => device.scanPaper(), kitOf(callbacks, token));
      return;
    }
    // "Remind me to buy milk when I leave office", "this is my office".
    if (place && (await answerPlace(place, kitOf(callbacks, token)))) {
      return;
    }
    // "My licence expires on 12 March 2027", "when does my passport expire?"
    const expiry = parseExpiry(prompt);
    if (expiry && (await answerExpiry(expiry, kitOf(callbacks, token), ctx.skipMeshForward ? null : () => device.scanPaper()))) {
      return;
    }
    // "I gave Ravi 500, he will return it", "who owes me?", "Ravi paid me back".
    const loan = parseLoan(prompt);
    if (loan && (await answerLoan(loan, kitOf(callbacks, token)))) {
      return;
    }
    // "Remember that…" / "Forget…" work the same with or without a model.
    if (await runMemoryRoute(prompt, ctx, token, callbacks)) {
      return;
    }
    // The time, date or day: the phone knows; no search, no model.
    const timeQ = parseTimeQuestion(prompt);
    if (timeQ) {
      if (timeQ.place) {
        const web = { ...DEFAULT_WEB_SEARCH, ...(ctx.preferences.webSearch ?? {}) };
        const there = web.enabled
          ? await cityOffset(timeQ.place).catch(() => null)
          : null;
        if (there) logOutgoing(`Open-Meteo time zone: ${timeQ.place}`);
        if (token.cancelled) return;
        const plain = there
          ? describeTimeElsewhere(there.name, there.offsetSeconds)
          : `I couldn't find the time in ${timeQ.place}${web.enabled ? '' : ' (web search is off)'}. ${describeTime({ kind: 'time' })}`;
        callbacks.onTextDelta(plain);
        return;
      }
      const plain = describeTime(timeQ);
      callbacks.onTextDelta(plain);
      return;
    }
    // Instant offline calculator & unit conversions (no network, no model wait).
    const instantAnswer = evaluateMathQuestion(prompt) ?? convertUnitsQuestion(prompt);
    if (instantAnswer) {
      callbacks.onTextDelta(instantAnswer);
      return;
    }
    // Instant conversational greetings / thanks / identity (no model wait).
    const greetingReply = answerInstantGreeting(prompt, ctx.preferences.displayName);
    if (greetingReply) {
      callbacks.onTextDelta(greetingReply);
      return;
    }
    const past = parsePastChatIntent(prompt);
    if (past) {
      await waitForModel(ctx, token);
      if (token.cancelled) return;
    }
    if (past && !llm.isLoaded()) {
      if (ctx.temporary) {
        callbacks.onTextDelta('Temporary chats don’t look at your other chats.');
        return;
      }
      await runPastChatsRoute(past.query, past.range?.label ?? null, token, callbacks);
      return;
    }
    if (await runTodoRoute(prompt, ctx, token, callbacks)) {
      return;
    }
    // Scheduled tasks, reminders and "what's on tomorrow" are answered the
    // same reliable way with or without a model.
    if (await runTaskRoute(prompt, ctx, token, callbacks)) {
      return;
    }
    if (await runPlansRoute(prompt, token, callbacks)) {
      return;
    }
    if (isBriefRequest(prompt)) {
      await runBriefRoute(prompt, history, ctx, token, callbacks);
      return;
    }
    if (await tryRunMeshRoute(prompt, ctx, token, callbacks, 'early')) {
      return;
    }
    if (await runScreenControlRoute(prompt, Boolean(ctx.skipMeshForward), token, callbacks)) {
      return;
    }
    if (asksMore(prompt) && (await moreOffered(prompt, token, callbacks))) {
      return;
    }
    // "Send my resume to Ravi": found here, then checked and sent by the user in the other app.
    const sending = parseSendFile(prompt);
    if (sending && (await runSendFileRoute(sending, history, ctx, token, callbacks))) {
      return;
    }
    // "Show my photos from yesterday": the ones on this phone, here in the chat.
    const photos = parsePhotos(prompt);
    if (photos && (!photos.maybe || (await hasPhotoFolder(photos)))) {
      await showPhotos(photoArgs(photos), token, callbacks, Boolean(ctx.skipMeshForward));
      return;
    }
    // "Find my resume pdf": looked up by name in the files on this phone.
    const file = parseFindFile(prompt);
    if (file?.sure && !file.maybeApp) {
      await runFileRoute(file, ctx, token, callbacks);
      return;
    }
    // "What profiles are there in Netflix?": asked from the phone, or here
    // about an app on this phone or the one Dex just opened.
    const asked = parseScreenQuestion(prompt, Boolean(ctx.skipMeshForward));
    if (asked) {
      const recent = lastApp && Date.now() - lastApp.at < LAST_APP_MS ? lastApp.label : undefined;
      const apps = asked.app && !ctx.skipMeshForward ? await device.listInstalledApps().catch(() => []) : [];
      const known = asked.app ? findInstalledApp(asked.app, apps) : null;
      if (ctx.skipMeshForward || known || (!asked.app && recent)) {
        await runChoicesRoute(asked.app ?? (ctx.skipMeshForward ? undefined : recent), token, callbacks);
        return;
      }
    }
    const pick = parsePick(prompt);
    if (pick && (await playOffered(pick, token, callbacks))) {
      return;
    }
    const appSearch = parseAppSearch(prompt);
    // "Distance between Sitapuram Basti and Ramapur", "Ramapur on the map", "where am I".
    const onMap = appSearch || file ? null : parseMapAsk(prompt);
    if (onMap && (onMap.kind !== 'where' || onMap.map) && (await runMapRoute(onMap, prompt, ctx, token, callbacks))) {
      return;
    }
    if (token.cancelled) return;
    if (appSearch) {
      await runAppSearchRoute(appSearch, token, callbacks, Boolean(ctx.skipMeshForward));
      return;
    }
    const tap = parseTapCommand(prompt);
    if (tap) {
      await runTapRoute(tap, token, callbacks);
      return;
    }
    // "What did Amma say?" / "Reply to Amma: …" — straight from notifications.
    const readReq = parseReadRequest(prompt);
    if (readReq) {
      await runReadFromRoute(prompt, history, ctx, readReq.from, token, callbacks);
      return;
    }
    const replyReq = parseReplyRequest(prompt);
    if (replyReq) {
      const to = replyReq.to ?? lastPerson(history);
      if (!to) {
        askBack('Who should I reply to? Say, for example, "reply to Amma: I\'ll call soon".', [], callbacks, a => nameFrom(a, n => `reply to ${n.replace(/^(?:to|reply\s+to)\s+/i, '')}: ${replyReq.body}`));
        return;
      }
      await runReplyRoute(
        to,
        replyReq.body,
        userTextsOf(history, prompt),
        token,
        callbacks,
        !requiresApproval('reply_to_notification', ctx.toolPolicies),
      );
      return;
    }
    // "Send hi to Amma on WhatsApp": read straight from the words, so no
    // model guesses who or which number.
    const cannot = parseCannotSend(prompt);
    if (cannot) {
      runCannotSendRoute(cannot, callbacks);
      return;
    }
    const msgReq = parseMessageRequest(prompt);
    if (msgReq && (await runMessageRoute(msgReq, history, prompt, ctx, token, callbacks))) {
      return;
    }
    // "Call Yugendher sir": the same, for calls.
    const callReq = parseCallRequest(prompt);
    if (callReq) {
      const recipient = callReq.refersBack ? lastPerson(history) : callReq.recipient;
      if (!recipient) {
        askBack('Who should I call?', [], callbacks, a => nameFrom(a, n => `call ${n.replace(/^call\s+/i, '')}`));
        return;
      }
      await draftCall(
        { ...callReq, recipient },
        userTextsOf(history, prompt),
        token,
        callbacks,
        undefined,
        !callReq.refersBack && !requiresApproval('make_call', ctx.toolPolicies),
      );
      return;
    }
    const otpReq = parseOtpIntent(prompt);
    if (otpReq) {
      await runOtpRoute(otpReq.copy, token, callbacks);
      return;
    }
    // "Clear all those expenses": the ones added by hand. Bank SMS ones
    // can't be deleted (they're the bank's messages), only hidden.
    const clearExpenses = parseClearExpenses(prompt);
    if (clearExpenses) {
      const span = clearExpenses.period === 'all' ? null : periodCutoffMs(clearExpenses.period);
      const removed = await ManualExpenses.clear(span?.sinceMs ?? 0, span?.untilMs);
      const when = { all: '', today: ' from today', yesterday: ' from yesterday', week: ' from this week', month: ' from this month' }[
        clearExpenses.period
      ];
      const total = removed.reduce((acc, t) => acc + t.amount, 0);
      callbacks.onTextDelta(
        removed.length
          ? `✓ Cleared ${removed.length} expense${removed.length === 1 ? '' : 's'} you added${when} (${formatMoney(total, '₹')}). Expenses from bank messages stay; tap **Leave out** on any of them in the summary to leave it out.`
          : `There are no expenses you added${when} to clear. Expenses from bank messages can't be deleted, but you can tap **Leave out** on any of them in the summary to leave it out.`,
      );
      return;
    }
    // "Add 30rs for tea": a cash or other expense without a bank SMS.
    const addExpense = parseAddExpense(prompt);
    if (addExpense) {
      const tx = await ManualExpenses.add(addExpense, Date.now() - (addExpense.yesterday ? 86400000 : 0));
      const what = `${formatMoney(tx.amount, tx.currency)}${tx.merchant !== 'Cash' ? ` for ${tx.merchant.toLowerCase()}` : ''}${addExpense.yesterday ? ' yesterday' : ''}`;
      let reply = `✓ Added ${what}`;
      callbacks.onTextDelta(reply);
      // Not an everyday thing: the AI on the phone has a moment to say what it is.
      const own = ownKind(tx, await PaymentChoices.load());
      const kind = (own.ask ? await KindAsker.now(tx.merchant, 5000) : null) ?? own.kind;
      const later = own.ask && KindAsker.finding().includes(itemKey(tx.merchant));
      reply += later
        ? '. Dex is still working out its kind; you can see it in **Money** soon.'
        : kind === 'Other' && tx.merchant !== 'Cash'
          ? ' (Other). You can pick its kind in **Money**.'
          : ` (${kind}).`;
      callbacks.onTextDelta(reply);
      if (token.cancelled) return;
      const res = await executeToolWithTrace('get_expense_summary', { period: 'month' }, callbacks);
      // Saved either way; the SMS side may just need permission.
      if (token.cancelled || !res.ok) return;
      const summary = res.result as ExpenseSummary;
      callbacks.onTextDelta(
        `${reply} ${summary.periodLabel}: **${formatMoney(summary.totalSpent, summary.currency)}** spent.`,
      );
      const sid = nextAgentId('surf_exp');
      callbacks.onA2UIMessages(buildExpenseSummarySurface(sid, summary), sid);
      return;
    }
    const expenseReq = parseExpenseIntent(prompt);
    if (expenseReq) {
      await runExpenseRoute(expenseReq, token, callbacks);
      return;
    }
    const deviceCmd = parseDeviceCommand(prompt, {
      tvBrand: ctx.preferences.mesh?.defaultTvBrand,
      acBrand: ctx.preferences.mesh?.defaultAcBrand,
    });
    if (deviceCmd) {
      await runDeviceCommandRoute(deviceCmd, token, callbacks);
      return;
    }
    const inboxReq = parseInboxOrSmsIntent(prompt);
    if (inboxReq) {
      await runInboxOrSmsRoute(inboxReq, ctx, token, callbacks);
      return;
    }
    // "Open downloads", "open files": the app, or else the files themselves.
    if (file?.maybeApp) {
      const app = parseOpenRequest(prompt);
      if (app && (await openNamedApp(app.query, token, callbacks, false))) return;
      if (!token.cancelled) await runFileRoute(file, ctx, token, callbacks);
      return;
    }
    const quickAction = parseQuickActionIntent(prompt);
    if (quickAction) {
      await runQuickActionRoute(quickAction, token, callbacks);
      return;
    }
    // "Go to Instagram", "start Netflix", "open my photos": if it is an app here.
    const openReq = parseOpenRequest(prompt);
    if (openReq && (await openNamedApp(openReq.query, token, callbacks, false))) {
      return;
    }
    // "Find goa trip in my phone": if a file has that name.
    if (file && (await hasFileNamed(file))) {
      if (!token.cancelled) await runFileRoute(file, ctx, token, callbacks);
      return;
    }
    if (token.cancelled) return;
    // "Where is Sitapuram Basti?": a street or an area here. The rest is for Wikipedia, below.
    if (onMap?.kind === 'where' && !onMap.map && !past && !wantsCloud && !mayBeAboutChat(prompt, history, personalTurns(history))) {
      if (await runMapRoute(onMap, prompt, ctx, token, callbacks)) return;
      if (token.cancelled) return;
    }
    // Everything above is answered at once. From here on the model matters,
    // so a message sent while it loads waits instead of getting a basic reply.
    if (!wantsCloud) {
      await waitForModel(ctx, token);
      if (token.cancelled) return;
    }
    if (wantsCloud && !cloudTried) {
      const res = await runCloudRoute(said, history, ctx, token, callbacks);
      if (res.answered) return;
      // Couldn't reach the cloud: answer on the phone, with a note.
      const local = withNote(callbacks, res.note);
      await waitForModel(ctx, token);
      if (token.cancelled) return;
      if (llm.isLoaded()) {
        await runLocalLlmMode(said, history, ctx, token, local);
      } else {
        await runDirectNativeMode(prompt, ctx, token, local);
      }
      return;
    }
    // Web search for facts and current events, and for nearly everything when 🌐 is on.
    const webSettings: WebSearchSettings = {
      ...DEFAULT_WEB_SEARCH,
      ...(ctx.preferences.webSearch ?? {}),
    };
    // Live prices: Sensex, Nifty, shares, currencies.
    const quoteReq = webSettings.enabled ? parseQuoteRequest(prompt) : null;
    if (quoteReq && (await runQuoteRoute(prompt, history, quoteReq, ctx, token, callbacks))) {
      return;
    }
    // "Will it rain today?": here, unless they name a place.
    if (webSettings.enabled && !past && asksWeather(prompt)) {
      const place = weatherPlace(prompt) ?? briefCity(ctx.preferences);
      if (!place) {
        askBack('Which city are you in?', [], callbacks, a => nameFrom(a, n => `${prompt.replace(/[?.!\s]+$/, '')} in ${n.replace(/^(?:i['’]?m\s+)?(?:in|at|from)\s+/i, '')}`));
        return;
      }
      await runWebRoute(prompt, history, ctx, webSettings, token, callbacks, `weather in ${place}`);
      return;
    }
    // "All of his centuries", after a question about Virat Kohli: with the name in it.
    const ofChat = !!past || mayBeAboutChat(prompt, history, personalTurns(history));
    const online = webSettings.enabled;
    const meant = online && !ofChat ? whoIsMeant(prompt, history) : null;
    if (meant) {
      const current = needsWebSearch(meant.prompt);
      await runWebRoute(meant.prompt, history, ctx, webSettings, token, callbacks, namesUp(current ? meant.prompt : meant.look, meant.who), true, meant.who);
      return;
    }
    if (ctx.forceWebSearch && !online) {
      callbacks.onTextDelta('Web search is turned off. Turn it on in **Phone access › Web search**.');
      return;
    }
    if (online && !past && needsWebSearch(prompt)) {
      await runWebRoute(prompt, history, ctx, webSettings, token, callbacks);
      return;
    }
    // "How tall is Everest?": looked up first, so the answer isn't a guess.
    // Never when it may be about something of the user's in this chat.
    if (online && !ofChat && asksFact(prompt)) {
      await runWebRoute(prompt, history, ctx, webSettings, token, callbacks, factQuery(prompt), true);
      return;
    }
    // "Check for Virat Kohli", "search black holes".
    const what = online && !ofChat ? lookFor(prompt) : null;
    if (what) {
      await runWebRoute(`Tell me about ${what}`, history, ctx, webSettings, token, callbacks, namesUp(what, what), true, what);
      return;
    }
    if (ctx.forceWebSearch && !ofChat && forTheWeb(prompt)) {
      await runWebRoute(prompt, history, ctx, webSettings, token, callbacks, prompt, true);
      return;
    }
    // Needle picks the actions when there's no chat model, or the model is
    // one that calls tools poorly (Gemma, the tiny ones).
    if (Needle.isReady() && (!llm.isLoaded() || weakAtTools(llm.getLoadedModelPath()))) {
      const previousUser = [...history].reverse().find(m => m.role === 'user')?.text ?? null;
      const blockedNow = blockedTools(ctx.preferences, !!ctx.temporary);
      const candidates = selectTools(prompt, previousUser, {
        memory: !!ctx.preferences.memoryEnabled && !ctx.temporary,
        available: name => !!TOOL_SPECS[name] && !blockedNow.has(name),
      });
      const picked = candidates.length ? await pickWithNeedle(prompt, candidates, callbacks) : [];
      if (token.cancelled) return;
      if (picked.length > 0) {
        await runLocalLlmMode(said, history, ctx, token, callbacks, { presetCalls: picked });
        return;
      }
    }
    if (llm.isLoaded()) {
      await runLocalLlmMode(said, history, ctx, token, callbacks);
    } else if (await tryRunMeshRoute(prompt, ctx, token, callbacks, 'fallback')) {
      return;
    } else {
      await runDirectNativeMode(prompt, ctx, token, callbacks);
    }
  }

  async function handleAgentA2UIAction(
    userAction: A2UIUserAction,
    _ctx: AgentContext,
    token: AgentCancelToken,
    callbacks: AgentTurnCallbacks,
  ): Promise<void> {
    const { surfaceId, name, context } = userAction.action;
    approvalDepth += 1;
    try {
      switch (name) {
        case 'draft_reply': {
          const recipient = String(context.recipient ?? 'Contact');
          const channel = String(context.channel ?? 'SMS');
          const phoneNumber = String(context.phoneNumber ?? '');
          const notificationKey = String(context.notificationKey ?? '');
          const suggestedBody = String(context.suggestedBody ?? '');
          const composeId = nextAgentId('surf_reply');

          callbacks.onTextDelta(
            `Drafted a ${channel} reply to ${recipient}. Edit and tap Send Now:`,
          );
          callbacks.onA2UIMessages(
            buildRealMessageDraftSurface(composeId, {
              recipient,
              phoneNumber,
              notificationKey,
              channel,
              body: suggestedBody,
            }),
            composeId,
          );
          return;
        }

        case 'confirm_send_message': {
          const recipient = String(context.recipient ?? '').trim();
          const channel = String(context.channel ?? 'SMS');
          const body = String(context.body ?? '').trim();
          const notificationKey = String(context.notificationKey ?? '').trim();
          let phoneNumber = String(context.phoneNumber ?? '').trim();
          let waSent = false;

          if (!body) {
            callbacks.onTextDelta('Please enter a message before sending.');
            return;
          }

          if (notificationKey && channel !== 'SMS') {
            const res = await executeToolWithTrace(
              'reply_to_notification',
              { key: notificationKey, message: body, recipient, appName: channel },
              callbacks,
            );
            if (!res.ok) {
              callbacks.onTextDelta(res.error ?? 'Could not send reply.');
              return;
            }
          } else {
            // The To field was changed after the number was found: look it up again.
            const resolvedFor = String(context.resolvedFor ?? '').trim();
            if (phoneNumber && resolvedFor && recipient && recipient !== resolvedFor) {
              phoneNumber = '';
            }
            const isTelegramHandle =
              channel === 'Telegram' && /^@[A-Za-z0-9_]{4,}$/.test(recipient);
            if (!phoneNumber && !isTelegramHandle) {
              if (/^[+\d\s()-]{6,}$/.test(recipient)) {
                phoneNumber = recipient;
              } else if (recipient) {
                const matchRes = await executeToolWithTrace(
                  'search_contacts',
                  { query: recipient, limit: 3 },
                  callbacks,
                );
                if (
                  matchRes.ok &&
                  Array.isArray(matchRes.result) &&
                  matchRes.result.length > 0
                ) {
                  phoneNumber = (
                    matchRes.result[0] as { phoneNumber: string }
                  ).phoneNumber;
                }
              }
            }

            if (!phoneNumber && !isTelegramHandle) {
              callbacks.onTextDelta(
                `Could not find a phone number for "${recipient}". Enter a phone number${channel === 'Telegram' ? ' or @username' : ''} in the To field and try again.`,
              );
              return;
            }

            const viaWhatsApp = channel === 'WhatsApp';
            const viaTelegram = channel === 'Telegram';
            const sendTool = viaTelegram
              ? 'send_telegram'
              : viaWhatsApp
                ? 'send_whatsapp'
                : 'send_sms';
            const smsRes = await executeToolWithTrace(
              sendTool,
              {
                phoneNumber: isTelegramHandle ? recipient : phoneNumber,
                message: body,
                contactName: recipient || phoneNumber,
                recipient: recipient || phoneNumber,
              },
              callbacks,
            );
            if (!smsRes.ok) {
              callbacks.onTextDelta(
                smsRes.error ??
                  (viaTelegram
                    ? 'Could not open Telegram.'
                    : viaWhatsApp
                      ? 'Could not open WhatsApp.'
                      : 'Failed to send SMS.'),
              );
              return;
            }
            waSent = viaWhatsApp && !!(smsRes.result as { sent?: boolean } | null)?.sent;
          }

          if (token.cancelled) return;
          // WhatsApp/Telegram opens with the message typed in; Dex presses Send when it can.
          const openedInChatApp =
            (channel === 'WhatsApp' && !notificationKey && !waSent) ||
            (channel === 'Telegram' && !notificationKey);
          callbacks.onA2UIMessages([
            {
              updateDataModel: {
                surfaceId,
                path: '/status',
                value: openedInChatApp ? `Opened in ${channel}` : 'Sent ✓',
              },
            },
            {
              updateComponents: {
                surfaceId,
                rootId: 'root',
                components: [
                  {
                    id: 'root',
                    component: 'Card',
                    tone: 'success',
                    children: ['top_row', 'body_preview'],
                  },
                  {
                    id: 'top_row',
                    component: 'Row',
                    justify: 'between',
                    children: ['title', 'status_badge'],
                  },
                  {
                    id: 'title',
                    component: 'Text',
                    variant: 'title',
                    text: openedInChatApp
                      ? `To ${recipient || phoneNumber} · ${channel}`
                      : `Sent to ${recipient || phoneNumber} · ${channel}`,
                  },
                  {
                    id: 'status_badge',
                    component: 'Badge',
                    label: '@path:/status',
                    tone: 'success',
                  },
                  {
                    id: 'body_preview',
                    component: 'Text',
                    variant: 'body',
                    tone: 'secondary',
                    text: `"${body}"`,
                  },
                ],
              },
            },
          ]);
          callbacks.onTextDelta(
            openedInChatApp
              ? channel === 'Telegram'
                ? `Telegram is open with your message to ${recipient || phoneNumber}. Tap Send there.`
                : `WhatsApp is open with your message to ${recipient || phoneNumber}. Tap Send there.\n\nTo have Dex press Send for you, turn on Screen reader & taps in Phone access & safety.`
              : `Sent to ${recipient || phoneNumber} via ${channel}.`,
          );
          return;
        }

        // Spend Summary: "Leave out" / "Show again" — recount and update the card.
        case 'expense_exclude':
        case 'expense_restore': {
          const period = String(context.period ?? 'month') as ExpensePeriod;
          if (name === 'expense_exclude') {
            const id = String(context.id ?? '');
            if (id) await ExpenseExclusions.exclude(id);
          } else {
            const ids = Array.isArray(context.ids) ? context.ids.map(String) : [];
            await ExpenseExclusions.includeAll(ids);
          }
          const res = await executeToolWithTrace('get_expense_summary', { period }, callbacks);
          if (token.cancelled) return;
          if (!res.ok) {
            callbacks.onTextDelta(`Saved, but I couldn't recount: ${res.error ?? 'unknown error'}.`);
            return;
          }
          const summary = res.result as ExpenseSummary;
          // Same card, new figures (no new card in the chat).
          callbacks.onA2UIMessages(buildExpenseSummarySurface(surfaceId, summary));
          const total = formatMoney(summary.totalSpent, summary.currency);
          callbacks.onTextDelta(
            name === 'expense_exclude'
              ? `Okay, ${String(context.merchant ?? 'that transaction')} (${String(context.amount ?? '')}) isn't counted any more. ${summary.periodLabel}: **${total}** spent.`
              : `Brought them back. ${summary.periodLabel}: **${total}** spent.`,
          );
          return;
        }

        case 'device_send':
        case 'device_get': {
          const sends = name === 'device_send';
          const picks = (context.picks ?? {}) as Record<string, string>;
          const paths = Array.isArray(context.paths) ? (context.paths as string[]) : [picks[String(context.file ?? '')]].filter(Boolean);
          const mesh = _ctx.preferences.mesh;
          const at = await reachDevice(String(context.device ?? ''), mesh);
          if ('why' in at || !paths.length) {
            callbacks.onTextDelta('why' in at ? at.why : 'Pick a file on the card first.');
            return;
          }
          const from = mesh?.deviceName?.trim() || (context.device === PEER ? 'your tablet' : 'your phone');
          const done: PhoneFile[] = [];
          let trouble = '';
          for (const path of paths) {
            const own = path.split('/').pop() ?? 'the file';
            callbacks.onTextDelta(`${sends ? 'Sending' : 'Getting'} ${paths.length > 1 ? `${done.length + 1} of ${paths.length}: ` : ''}**${plainName(own)}**…`);
            try {
              const res = sends ? await DexMesh.sendFile(at.url, at.key, from, path) : await DexMesh.getFile(at.url, at.key, path);
              if (res.status !== 200) trouble = whyNot(res.status, res.error, at.name);
              else done.push({ name: res.name ?? own, path: res.path ?? '', size: res.size ?? 0, modified: Date.now() });
            } catch (e) {
              trouble = meshTrouble(e, at.name);
            }
            // What went over stays over; the card is still there for the rest.
            if (trouble || token.cancelled) break;
          }
          if (done.length) {
            ActivityLog.record({ category: 'messages', toolName: 'send_file', title: done.length > 1 ? `${done.length} files` : done[0].name, detail: sends ? `Sent to ${at.name}` : `Brought from ${at.name}`, outcome: 'approved' });
          }
          if (trouble) {
            callbacks.onTextDelta(done.length ? `${done.length} of ${paths.length} went over. ${trouble}` : trouble);
            return;
          }
          if (sends) callbacks.onA2UIMessages(buildDeviceSentSurface(surfaceId, at.name, done.map(f => f.name)));
          else callbacks.onA2UIMessages(buildFilesSurface(surfaceId, done, done.length).filter(m => 'updateComponents' in m));
          const them = done.length > 1 ? `${done.length} files are` : `**${plainName(done[0].name)}** is`;
          callbacks.onTextDelta(`${them} ${sends ? `on ${at.name} now, in Downloads there` : 'on this device now, in Downloads'}.`);
          return;
        }

        // Access was just turned on: the search it was needed for.
        case 'confirm_send_file': {
          const said = String(context.recipient ?? '').trim();
          const app = String(context.app ?? 'WhatsApp') as SendApp;
          const picks = (context.picks ?? {}) as Record<string, string>;
          const paths = Array.isArray(context.paths) ? (context.paths as string[]) : [picks[String(context.file ?? '')]].filter(Boolean);
          if (!paths.length) {
            callbacks.onTextDelta('Pick a file on the card first.');
            return;
          }
          let to = said;
          let number = said === String(context.resolvedFor ?? '') ? String(context.phoneNumber ?? '').trim() : '';
          const email = said.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0] ?? '';
          // The To field was changed after the number was found: look it up again, and never guess between two people.
          if (app === 'WhatsApp' && !number && said) {
            const who = await resolveRecipient({ name: said, number: looksLikePhoneNumber(said) ? said : '' }, [said], callbacks);
            if (token.cancelled) return;
            if (!who.number || who.matches) {
              callbacks.onTextDelta(who.matches ? `More than one contact is called ${said}. Tap **Choose contact** on the card.` : who.note);
              return;
            }
            to = who.name;
            number = who.number;
          }
          try {
            const opened = await device.sendFiles(paths, { app, number, email });
            const names = paths.map(p => p.split('/').pop() ?? '');
            ActivityLog.record({ category: 'messages', toolName: 'send_file', title: names.length > 1 ? `${names.length} files` : names[0], detail: `Opened in ${opened.app}${to ? ` for ${to}` : ''}`, outcome: 'approved' });
            callbacks.onA2UIMessages(buildSendOpenedSurface(surfaceId, to, opened.app, names));
            callbacks.onTextDelta(
              opened.app === 'WhatsApp' ? `WhatsApp is open with it${to ? ` for ${to}` : ''}. Check the name and the file, then tap Send there.` : `${opened.app} is open with it. ${email ? 'Check it' : `Pick ${to || 'who it is for'}`}, then tap Send there.`,
            );
          } catch (e) {
            callbacks.onTextDelta((e as Error)?.message || 'The file couldn’t be handed over. Try again.');
          }
          return;
        }

        case 'files_allow': {
          callbacks.onA2UIMessages(buildFileAccessOnSurface(surfaceId));
          const args = (context.args ?? {}) as Record<string, unknown>;
          if (args.device) {
            await runDeviceFilesRoute(String(args.device), _ctx, token, callbacks);
            return;
          }
          if (args.send) {
            await runSendFileRoute(args.send as SendFileAsk, [], _ctx, token, callbacks);
            return;
          }
          await (args.photos ? showPhotos : showFiles)(args, token, callbacks);
          return;
        }

        case 'confirm_make_call': {
          const phoneNumber = String(context.phoneNumber ?? '').trim();
          const res = await executeToolWithTrace(
            'make_call',
            {
              phoneNumber,
              contactName: String(context.contactName ?? context.recipient ?? '').trim() ||
                phoneNumber,
            },
            callbacks,
          );
          if (!res.ok) {
            callbacks.onTextDelta(res.error ?? 'Could not place call.');
            return;
          }
          callbacks.onA2UIMessages([
            {
              updateDataModel: {
                surfaceId,
                path: '/status',
                value: 'Calling ✓',
              },
            },
          ]);
          callbacks.onTextDelta(`Calling ${phoneNumber}.`);
          return;
        }

        case 'apply_device_settings': {
          const vol = Number(context.mediaVolume ?? 50);
          const bright = Number(context.brightness ?? 65);
          const torch = Boolean(context.flashlight);
          const hasDnd = context.dnd !== undefined;
          const dnd = Boolean(context.dnd);

          await executeToolWithTrace(
            'set_volume',
            { stream: 'media', percent: vol },
            callbacks,
          );
          await executeToolWithTrace(
            'set_brightness',
            { percent: bright },
            callbacks,
          );
          await executeToolWithTrace(
            'set_flashlight',
            { enabled: torch },
            callbacks,
          );
          if (hasDnd) {
            await executeToolWithTrace(
              'set_dnd',
              { enabled: dnd },
              callbacks,
            );
          }

          callbacks.onTextDelta(
            `Applied settings: Media volume ${vol}%, brightness ${bright}%, flashlight ${torch ? 'on' : 'off'}${hasDnd ? `, Do Not Disturb ${dnd ? 'on' : 'off'}` : ''}.`,
          );
          return;
        }

        case 'start_timer': {
          const durStr = String(context.duration ?? '10m');
          const mins = parseInt(durStr, 10) || 10;
          const label = String(context.label ?? 'Timer');
          const res = await executeToolWithTrace(
            'set_timer',
            { seconds: mins * 60, label },
            callbacks,
          );
          if (!res.ok) {
            callbacks.onTextDelta(res.error ?? 'Could not start timer.');
            return;
          }
          callbacks.onA2UIMessages([
            {
              updateDataModel: {
                surfaceId,
                path: '/status',
                value: `Running · ${durStr}`,
              },
            },
          ]);
          callbacks.onTextDelta(`Started a ${durStr} timer for ${label}.`);
          return;
        }

        case 'copy_text': {
          const text = String(context.text ?? '');
          await executeToolWithTrace('set_clipboard', { text }, callbacks);
          callbacks.onTextDelta('Copied to clipboard.');
          return;
        }

        case 'media_transport': {
          const action = String(context.action ?? 'toggle');
          const res = await executeToolWithTrace(
            'control_media',
            { action },
            callbacks,
          );
          callbacks.onTextDelta(
            res.ok
              ? formatMediaReply(res.result as MediaControlResult)
              : res.error ?? 'Could not control playback.',
          );
          return;
        }

        case 'open_source_app': {
          const appName = String(context.app ?? '');
          const res = await executeToolWithTrace(
            'open_app',
            { query: appName },
            callbacks,
          );
          callbacks.onTextDelta(
            res.ok ? `Opened ${appName}.` : res.error ?? 'Could not open app.',
          );
          return;
        }

        case 'approve_tool': {
          const tool = String(context.tool ?? '');
          const args = (context.args && typeof context.args === 'object' ? context.args : {}) as Record<string, unknown>;
          const res = await executeToolWithTrace(tool, args, callbacks);
          if (!res.ok) {
            callbacks.onTextDelta(`I couldn't do that: ${res.error ?? 'unknown error'}.`);
            return;
          }
          callbacks.onA2UIMessages([{ updateDataModel: { surfaceId, path: '/status', value: 'Done ✓' } }]);
          callbacks.onTextDelta(doneInWords(tool, args, res.result) ?? 'Done.');
          return;
        }

        case 'approve_ui_step': {
          const action = String(context.action ?? 'click');
          const elementIndex = Number(context.elementIndex ?? 1);
          const text = context.text ? String(context.text) : undefined;
          const res = await executeToolWithTrace(
            'perform_ui_action',
            { action, elementIndex, text },
            callbacks,
          );
          if (!res.ok) {
            callbacks.onTextDelta(res.error ?? 'UI action failed.');
            return;
          }
          callbacks.onA2UIMessages([
            {
              updateDataModel: {
                surfaceId,
                path: '/status',
                value: 'Completed ✓',
              },
            },
          ]);
          callbacks.onTextDelta('Executed on-screen action.');
          return;
        }

        case 'confirm_web_search': {
          const query = String(context.query ?? '').trim();
          const original = String(context.prompt ?? query);
          callbacks.onA2UIMessages([
            { updateDataModel: { surfaceId, path: '/status', value: 'Searching' } },
          ]);
          if (!query) {
            callbacks.onTextDelta('There were no words left to search for.');
            return;
          }
          await answerWithWeb(
            original,
            [],
            _ctx,
            { ...DEFAULT_WEB_SEARCH, ...(_ctx.preferences.webSearch ?? {}) },
            query,
            [],
            freshnessFor(original),
            token,
            callbacks,
            asksFact(original),
          );
          callbacks.onA2UIMessages([
            { updateDataModel: { surfaceId, path: '/status', value: 'Searched' } },
          ]);
          return;
        }

        // "Look up" or "Allow location" on a map card: the same question again.
        case 'map_look':
        case 'map_allow': {
          const text = String(context.text ?? '');
          const ask = parseMapAsk(text);
          if (!ask || !(await runMapRoute(ask, text, _ctx, token, callbacks, true))) callbacks.onTextDelta('I couldn’t find that on the map. Try it with the city’s name.');
          return;
        }

        case 'cancel_web_search': {
          callbacks.onA2UIMessages([
            { updateDataModel: { surfaceId, path: '/status', value: 'Not searched' } },
          ]);
          callbacks.onTextDelta('Okay, I didn’t search. Nothing left your phone.');
          return;
        }

        case 'cancel_action': {
          const reason = String(context.reason ?? '');
          const who = String(
            context.recipient ?? context.contactName ?? context.to ?? '',
          ).trim();
          ActivityLog.record(
            reason === 'user_cancelled_call'
              ? {
                  category: 'calls',
                  toolName: 'make_call',
                  title: who ? `Call to ${who}` : 'A phone call',
                  detail: 'You said not now',
                  outcome: 'stopped',
                }
              : reason === 'user_cancelled_ui_step'
              ? {
                  category: 'apps',
                  toolName: 'perform_ui_action',
                  title: 'An on-screen action',
                  detail: 'You stopped it before it ran',
                  outcome: 'stopped',
                }
              : reason === 'user_cancelled_tool'
              ? {
                  category: 'phone',
                  toolName: 'approve_tool',
                  title: 'An action Dex asked about',
                  detail: 'You said no',
                  outcome: 'stopped',
                }
              : {
                  category: 'messages',
                  toolName: 'send_sms',
                  title: who ? `Message to ${who}` : 'A message',
                  detail: 'Not sent',
                  outcome: 'stopped',
                },
          );
          callbacks.onA2UIMessages([
            {
              updateDataModel: {
                surfaceId,
                path: '/status',
                value: 'Cancelled',
              },
            },
          ]);
          callbacks.onTextDelta('Cancelled. Nothing was sent or changed.');
          return;
        }

        default:
          callbacks.onTextDelta(`Completed "${name}".`);
      }
    } finally {
      approvalDepth = Math.max(0, approvalDepth - 1);
      callbacks.onComplete();
    }
  }

  return { runAgentTurn, handleAgentA2UIAction, filesForPeer };
}

const defaultOrchestrator = createAgentOrchestrator({
  llm: llamaEngine,
  device: DeviceAgent,
});

export const runAgentTurn = defaultOrchestrator.runAgentTurn;
export const handleAgentA2UIAction = defaultOrchestrator.handleAgentA2UIAction;
export const filesForPeer = defaultOrchestrator.filesForPeer;

/**
 * The instructions an on-phone chat starts with. Shared with the warm-up after
 * loading, so the model has already read exactly this when the first message comes.
 */
export function chatSystemPrompt(
  preferences: UserPreferences,
  temporary = false,
  nowIso?: string,
): string {
  return buildSystemPrompt(preferences, nowIso, {
    exclude: Array.from(blockedTools(preferences, temporary)),
    toolsInMessages: true,
  });
}

/**
 * Everything before the new question: the instructions and the chat so far.
 * Each question carries only the tools not listed earlier. Built from the chat
 * alone, so it comes out the same every time and the model keeps it in memory.
 */
function chatStart(
  preferences: UserPreferences,
  temporary: boolean,
  window: LlamaMessage[],
  summaryText: string | null,
): {
  messages: LlamaMessage[];
  withTools: (content: string, question: string, previous: string | null) => string;
} {
  const blocked = blockedTools(preferences, temporary);
  const listed = new Set<string>();
  const withTools = (content: string, question: string, previous: string | null) => {
    const fresh = selectTools(question, previous, {
      memory: !!preferences.memoryEnabled && !temporary,
      available: name => !!TOOL_SPECS[name] && !blocked.has(name),
    }).filter(t => !listed.has(t));
    fresh.forEach(t => listed.add(t));
    return toolNote(fresh) + content;
  };
  const system = chatSystemPrompt(preferences, temporary);
  const messages: LlamaMessage[] = [
    {
      role: 'system',
      content: summaryText
        ? `${system}\n\nEarlier in this chat (summary):\n${summaryText}`
        : system,
    },
    ...window.map((m, i) => {
      if (m.role !== 'user') return m;
      // As it was sent then, with the question before it.
      const before = window.slice(0, i).reverse().find(x => x.role === 'user')?.content ?? null;
      return { ...m, content: withTools(stripWake(m.content), m.content, before) };
    }),
  ];
  return { messages, withTools };
}

/**
 * What the model can read before the user has finished asking (see warmUp).
 * Null when the chat is about to be summarized, as it will change anyway.
 */
export function chatWarmUp(
  preferences: UserPreferences,
  temporary: boolean,
  history: ChatMessage[],
  summary: ChatSummary | null | undefined,
  contextLength: number,
): LlamaMessage[] | null {
  const room =
    contextLength -
    REPLY_TOKENS -
    Math.min(700, Math.round(contextLength * 0.12)) -
    estimateTokens(chatSystemPrompt(preferences, temporary)) -
    60;
  const plan = planContext(history, Math.max(0, room), summary);
  if (plan.toSummarize.length > 0) return null;
  return mergeSameRole(
    chatStart(preferences, temporary, plan.window, plan.summary?.text ?? null).messages,
  );
}

/** Memory tools only when memory is on; nothing about other chats in a temporary one. */
function blockedTools(preferences: UserPreferences, temporary: boolean): Set<string> {
  const blocked = new Set<string>();
  if (!preferences.memoryEnabled || temporary) {
    blocked.add('save_memory');
    blocked.add('forget_memory');
  }
  if (temporary) blocked.add('search_past_chats');
  return blocked;
}

/**
 * Chat models that call tools poorly: Gemma (no tool format of its own) and
 * the tiny ones. Needle picks actions for these.
 */
export function weakAtTools(modelPath: string | null): boolean {
  if (!modelPath) return true;
  const name = modelPath.split('/').pop()?.toLowerCase() ?? '';
  // Models in Dex's list say who picks their actions; imported ones go by name.
  const listed = CURATED_GGUF_CATALOG.find(m => m.fileName.toLowerCase() === name);
  if (listed?.actions) return listed.actions === 'needle';
  return /gemma|0\.5b|0\.6b|-1b|_1b|270m|360m|smollm/.test(name);
}
