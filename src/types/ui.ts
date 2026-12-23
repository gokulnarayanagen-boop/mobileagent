import type { A2UISurface } from '../a2ui/types';
import type { MeshSettings } from '../mesh/DexMesh';

export type ResponseStyleId = 'concise' | 'natural' | 'executive';

export interface MemoryItem {
  id: string;
  text: string;
  createdAt: number;
}

export interface RoutineItem {
  id: string;
  name: string;
  subtitle: string;
  instructions: string;
  samplePrompt: string;
  builtIn?: boolean;
}

export interface UserPreferences {
  displayName: string;
  customInstructions: string;
  responseStyle: ResponseStyleId;
  memoryEnabled: boolean;
  memories: MemoryItem[];
  activeRoutineId: string;
  routines: RoutineItem[];
  /** Web search (optional so older saved state still loads). */
  webSearch?: WebSearchSettings;
  /** Cloud "smart mode"; the API key itself lives in the Android keystore. */
  cloud?: CloudSettings;
  /** The daily morning brief. */
  brief?: BriefSettings;
  /** The first-open questions were answered or skipped. */
  welcomed?: boolean;
  /** The first minutes of the day screens (what Dex may read) are done. */
  started?: boolean;
  /** Phone and tablet working together over the local network. */
  mesh?: MeshSettings;
  /** The Indian language the user picked ("te"); messages in others work too. */
  language?: string;
}

export interface BriefSettings {
  enabled?: boolean;
  /** "07:30" */
  time?: string;
  city?: string;
  /** The daily task that posts it. */
  taskId?: string;
  /** The evening note, on its own switch. */
  evening?: boolean;
  /** "21:00" */
  eveningTime?: string;
  eveningTaskId?: string;
}

export type WebSearchProvider = 'basic' | 'brave' | 'searxng';

export interface WebSearchSettings {
  enabled: boolean;
  provider: WebSearchProvider;
  /** Base URL of the user's own SearXNG server. */
  searxngUrl?: string;
  /** True once a Brave key is stored in the keystore. */
  braveKeySaved?: boolean;
}

export type CloudProvider = 'anthropic';

export interface CloudSettings {
  /** off · only when asked (✦ in the + sheet) · also for hard questions. */
  mode: 'off' | 'ask' | 'auto';
  provider: CloudProvider;
  /** Claude model id, e.g. claude-opus-5-5. */
  model: string;
  /** Also send the user's name, instructions and memories. Off by default. */
  shareMemories: boolean;
  /** Last 4 characters of the saved key, to show which one is in use. */
  keyHint?: string;
}

/** A web page a reply drew on. */
export interface SourceLink {
  title: string;
  url: string;
  /** Short site name, e.g. "bbc.com". */
  site: string;
}

/** A photo or document sent with a message; text is read on the phone. */
export interface Attachment {
  id: string;
  kind: 'image' | 'pdf' | 'text';
  name: string;
  /** Local copy inside the app's files. */
  path: string;
  /** Text found in it (OCR or the file's own text). */
  text?: string;
  pages?: number;
  width?: number;
  height?: number;
  /** Found on the phone by Dex: it is read here and never sent to Smart answers. */
  staysHere?: boolean;
}

export type ActiveSheet =
  | 'none'
  | 'personalize'
  | 'models'
  | 'access'
  | 'gallery'
  | 'plans'
  | 'money'
  | 'activity'
  | 'voice'
  | 'shortcuts'
  | 'devices';

export type PersonalizeTab = 'profile' | 'routines' | 'memory';

export type ToolCallStatus = 'running' | 'success' | 'error' | 'denied';

export interface ToolCallTrace {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  status: ToolCallStatus;
  durationMs?: number;
  resultSummary?: string;
  resultJson?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: number;
  isStreaming?: boolean;
  /** Wall time the agent took for this reply. */
  durationMs?: number;
  toolCalls?: ToolCallTrace[];
  surfaceIds?: string[];
  followUps?: string[];
  /** "Memory saved / forgotten" notes shown under the reply, with Undo. */
  memoryNotes?: MemoryNote[];
  /** Web pages the reply used (shown as source chips). */
  sources?: SourceLink[];
  /** Photos / documents sent with a user message. */
  attachments?: Attachment[];
  /** Set when a cloud model wrote the reply, e.g. "Claude Sonnet 5.5". */
  cloudModel?: string;
  /** The user edited this message after sending it. */
  edited?: boolean;
  /** What it was in English, when it was said in another language. */
  english?: string;
  /** Its language isn't on the phone yet: offered under the reply. */
  needsLanguage?: string;
}

export interface MemoryNote {
  kind: 'saved' | 'forgot';
  item: MemoryItem;
  undone?: boolean;
}

/**
 * Older messages of a long chat squeezed into a few lines so the model can
 * still see them. Covers history[0 .. coversCount).
 */
export interface ChatSummary {
  text: string;
  coversCount: number;
  /** Id of the last message covered, to notice when history was edited. */
  coversUntilId: string;
}

export interface ChatSession {
  id: string;
  title: string;
  updatedAt: number;
  group: 'Today' | 'Previous';
  pinned?: boolean;
  messages: ChatMessage[];
  surfaces: Record<string, A2UISurface>;
  contextSummary?: ChatSummary;
  /** Temporary chat: never saved, no memory, not in history. */
  temporary?: boolean;
}

export type ModelInstallStatus =
  | 'available'
  | 'downloading'
  | 'installed'
  | 'loaded';

export interface ModelItem {
  id: string;
  name: string;
  fileName?: string;
  localPath?: string;
  family: string;
  quant: string;
  sizeGb: number;
  minRamGb: number;
  description: string;
  recommended?: boolean;
  status: ModelInstallStatus;
  downloadProgress: number; // 0..1
  customUrl?: string;
  /** Photo understanding add-on (vision projector). */
  vision?: {
    fileName: string;
    url: string;
    sizeGb: number;
    /** Set once the file is on the phone. */
    path?: string;
    /** 0..1 while downloading. */
    progress?: number;
  };
}

export interface ProactiveSummary {
  /** Drives the card's icon and tint on the home screen. */
  kind?: 'ready' | 'messages' | 'device' | 'plans';
  title: string;
  timeLabel?: string;
  lines: string[];
  actionLabel: string;
  actionPrompt: string;
  /** Optional second button, e.g. "Set up alerts" → opens a sheet. */
  secondaryLabel?: string;
  secondarySheet?: ActiveSheet;
  secondaryPrompt?: string;
}

export interface RuntimeConfig {
  contextLength: 2048 | 4096 | 8192;
  threads: 2 | 4 | 6 | 8;
  temperature: number;
  gpuOffload: boolean;
}

export interface PermissionItem {
  id: string;
  title: string;
  subtitle: string;
  kind: 'runtime' | 'system_service';
  enabled: boolean;
  capabilities: string[];
}

export interface ToolPolicyItem {
  name: string;
  label: string;
  category: string;
  requireApproval: boolean;
}

// ---------------------------------------------------------------------------
// Voice (feature 5)

export type VoiceEngineId = 'whisper_base' | 'whisper_small' | 'system';

export interface VoiceSettings {
  engine: VoiceEngineId;
  /** BCP-47 tag such as 'en-IN', or 'auto' to let Whisper detect it. */
  language: string;
  mixedLanguages: boolean;
  sendOnPause: boolean;
  readRepliesAloud: boolean;
  speakWhen: 'voice' | 'always';
  /** 0.5 – 2.0, 1 = normal. */
  speechRate: number;
  /** Android TTS voice name; undefined = phone default. */
  voiceName?: string;
}

// ---------------------------------------------------------------------------
// Activity log (feature 4)

export type ActivityOutcome = 'approved' | 'automatic' | 'stopped' | 'failed';

export interface ActivityUndo {
  tool:
    | 'set_volume'
    | 'set_brightness'
    | 'set_flashlight'
    | 'set_hotspot'
    | 'set_dnd'
    | 'set_ringer_mode'
    | 'set_auto_rotate'
    | 'cancel_reminder';
  args: Record<string, unknown>;
  label: string;
}

export type ActivityCategory = 'messages' | 'calls' | 'phone' | 'apps' | 'plans';

export interface ActivityEntry {
  id: string;
  at: number;
  category: ActivityCategory;
  toolName: string;
  title: string;
  detail?: string;
  outcome: ActivityOutcome;
  undo?: ActivityUndo;
  undone?: boolean;
}

// ---------------------------------------------------------------------------
// Plans: reminders + calendar (feature 2)

export interface ReminderItem {
  id: string;
  title: string;
  note?: string;
  dueAt: number;
  createdAt: number;
  done?: boolean;
  /** Set when the reminder came from a chat message. */
  sourceSessionId?: string;
  repeat?: 'none' | 'daily' | 'weekdays' | 'weekly';
  /** Scheduled task: at dueAt, run this request and notify with the answer. */
  prompt?: string;
}

export interface CalendarEventItem {
  id: string;
  title: string;
  startAt: number;
  endAt: number;
  allDay: boolean;
  location?: string;
  calendarName?: string;
}
