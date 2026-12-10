/**
 * Scheduled tasks: "every morning at 8, brief me", "at 6 pm summarize my
 * messages". They are reminders with a prompt. When one is due, Android
 * starts the agent in the background (ScheduledTaskService → the headless
 * task below), which answers, saves the answer as a chat and notifies.
 */
import { applyA2UIMessages } from '../a2ui/engine';
import type { A2UISurface } from '../a2ui/types';
import { markdownToPlain } from '../ui/markdown/parse';
import { loadPersistedState } from '../storage/localStore';
import type {
  ChatMessage,
  ChatSession,
  RuntimeConfig,
  ToolCallTrace,
  ToolPolicyItem,
  UserPreferences,
} from '../types/ui';
import { parseReminderRequest, REMINDER_INTENT, type RepeatKind } from './timeParser';

/** Things the agent does (not things the user has to remember to do). */
const TASK_VERB =
  /\b(brief me|give me|tell me|summari[sz]e|check|read (?:me|out)|show me|send me|get me|look up|search(?: for)?|find out|catch me up|update me)\b|\b(?:daily|morning|evening) (?:brief|briefing|summary|update)\b/i;
const REPEAT_CUE = /\b(every|each|daily|weekdays?|weekly)\b/i;
const ONE_OFF_CUE =
  /\b(?:at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?|tonight|tomorrow (?:morning|evening|at)|in\s+\d+\s+(?:min|minute|minutes|hour|hours))\b/i;

export interface ParsedTask {
  /** What the agent runs, e.g. "Brief me". */
  prompt: string;
  /** Shown in Plans and on the notification. */
  title: string;
  dueAt: number;
  repeat: RepeatKind;
  hadTime: boolean;
}

/** "every morning" → "every day in the morning", which the time parser knows. */
function normalize(text: string): string {
  return text
    .replace(/\b(?:every|each)\s+(morning|afternoon|evening)\b/gi, 'every day in the $1')
    .replace(/\b(?:every|each)\s+night\b/gi, 'every day at night');
}

function cleanPrompt(raw: string): string {
  let t = raw
    .replace(/^\s*(?:please|pls|hey|can you|could you)\s+/i, '')
    .replace(/^\s*(?:schedule|set up|create)\s+(?:a\s+)?(?:task\s+)?(?:to\s+)?/i, '')
    .replace(/\b(?:every|each)\b\s*$/i, '')
    .replace(/^\s*(?:and|then|to)\s+/i, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s,.;:-]+$/g, '')
    .replace(/^[\s,.;:-]+/g, '')
    .trim();
  if (/^(?:daily|morning|evening) (?:brief|briefing)$/i.test(t)) t = 'Brief me';
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
}

/**
 * A request to run something later or on repeat, or null. Reminders
 * ("remind me to…") stay reminders.
 */
export function parseTaskRequest(text: string, now = new Date()): ParsedTask | null {
  if (REMINDER_INTENT.test(text)) return null;
  if (!TASK_VERB.test(text)) return null;
  const repeating = REPEAT_CUE.test(text);
  if (!repeating && !ONE_OFF_CUE.test(text)) return null;
  const parsed = parseReminderRequest(normalize(text), now);
  if (!repeating && !parsed.hadTime) return null;
  const prompt = cleanPrompt(parsed.title === 'Reminder' ? '' : parsed.title);
  if (prompt.length < 4) return null;
  return {
    prompt,
    title: prompt.length > 48 ? `${prompt.slice(0, 47).trimEnd()}…` : prompt,
    dueAt: parsed.dueAt,
    repeat: parsed.repeat,
    hadTime: parsed.hadTime,
  };
}

// ------------------------------------------------------------- results

const RESULTS_KEY = 'mobileagent.taskResults.v1';

interface Storage {
  getItem: (k: string) => Promise<string | null>;
  setItem: (k: string, v: string) => Promise<void>;
  removeItem: (k: string) => Promise<void>;
}

function storage(): Storage | null {
  try {
    const mod = require('@react-native-async-storage/async-storage');
    return (mod?.default ?? mod) as Storage;
  } catch {
    return null;
  }
}

/** The app, when it's open: adds the chat straight away. */
let liveSink: ((session: ChatSession) => void) | null = null;

export const TaskResults = {
  attach(sink: (session: ChatSession) => void): () => void {
    liveSink = sink;
    return () => {
      if (liveSink === sink) liveSink = null;
    };
  },

  async deliver(session: ChatSession): Promise<void> {
    if (liveSink) {
      liveSink(session);
      return;
    }
    const s = storage();
    if (!s) return;
    const raw = await s.getItem(RESULTS_KEY).catch(() => null);
    let list: ChatSession[] = [];
    try {
      list = raw ? (JSON.parse(raw) as ChatSession[]) : [];
    } catch {
      list = [];
    }
    list.push(session);
    await s.setItem(RESULTS_KEY, JSON.stringify(list.slice(-30))).catch(() => undefined);
  },

  /** Answers that arrived while the app was closed (oldest first). */
  async takePending(): Promise<ChatSession[]> {
    const s = storage();
    if (!s) return [];
    const raw = await s.getItem(RESULTS_KEY).catch(() => null);
    if (!raw) return [];
    await s.removeItem(RESULTS_KEY).catch(() => undefined);
    try {
      const list = JSON.parse(raw) as ChatSession[];
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  },
};

// ------------------------------------------------------------- headless run

export interface TaskRunData {
  id?: string;
  title?: string;
  prompt?: string;
  firedAt?: number;
}

/** Pieces the runner needs; injected so it can be tested. */
export interface TaskRunDeps {
  runAgentTurn: (
    prompt: string,
    history: ChatMessage[],
    ctx: {
      preferences: UserPreferences;
      runtimeConfig: RuntimeConfig;
      toolPolicies: ToolPolicyItem[];
    },
    token: { cancelled: boolean },
    callbacks: {
      onToolTraceUpsert: (t: ToolCallTrace) => void;
      onTextDelta: (text: string) => void;
      onA2UIMessages: (msgs: Parameters<typeof applyA2UIMessages>[1], attach?: string) => void;
      onFollowUps?: (chips: string[]) => void;
      onSources?: (s: NonNullable<ChatMessage['sources']>) => void;
      onComplete: () => void;
    },
  ) => Promise<void>;
  postResult: (id: string, title: string, body: string, sessionId: string) => Promise<unknown>;
  defaults: {
    preferences: UserPreferences;
    runtimeConfig: RuntimeConfig;
    toolPolicies: ToolPolicyItem[];
  };
}

let seq = 0;

export async function runScheduledTask(data: TaskRunData, deps: TaskRunDeps): Promise<void> {
  const prompt = (data.prompt ?? '').trim();
  if (!prompt) return;
  const title = (data.title ?? '').trim() || prompt;
  const saved = await loadPersistedState().catch(() => null);
  const ctx = {
    preferences: { ...deps.defaults.preferences, ...(saved?.preferences ?? {}) },
    runtimeConfig: saved?.runtimeConfig ?? deps.defaults.runtimeConfig,
    toolPolicies: saved?.toolPolicies ?? deps.defaults.toolPolicies,
  };

  const started = Date.now();
  seq += 1;
  const assistant: ChatMessage = {
    id: `task_a_${started}_${seq}`,
    role: 'assistant',
    text: '',
    timestamp: started,
    toolCalls: [],
    surfaceIds: [],
  };
  let surfaces: Record<string, A2UISurface> = {};
  await deps.runAgentTurn(
    prompt,
    [],
    ctx,
    { cancelled: false },
    {
      onToolTraceUpsert: t => {
        const list = assistant.toolCalls ?? [];
        const i = list.findIndex(x => x.id === t.id);
        assistant.toolCalls = i >= 0 ? list.map(x => (x.id === t.id ? t : x)) : [...list, t];
      },
      onTextDelta: text => {
        assistant.text = text;
      },
      onA2UIMessages: (msgs, attach) => {
        surfaces = applyA2UIMessages(surfaces, msgs);
        if (attach && !(assistant.surfaceIds ?? []).includes(attach)) {
          assistant.surfaceIds = [...(assistant.surfaceIds ?? []), attach];
        }
      },
      onFollowUps: chips => {
        assistant.followUps = chips;
      },
      onSources: sources => {
        assistant.sources = sources;
      },
      onComplete: () => undefined,
    },
  );
  assistant.durationMs = Date.now() - started;

  const session: ChatSession = {
    id: `task_${started}_${seq}`,
    title,
    updatedAt: Date.now(),
    group: 'Today',
    messages: [
      { id: `task_u_${started}_${seq}`, role: 'user', text: prompt, timestamp: started },
      assistant,
    ],
    surfaces,
  };
  await TaskResults.deliver(session);

  const plain = markdownToPlain(assistant.text).replace(/\n{2,}/g, '\n').trim();
  const body = plain
    ? plain.length > 700
      ? `${plain.slice(0, 699).trimEnd()}…`
      : plain
    : 'Done. Tap to see the answer.';
  await deps.postResult(data.id ?? session.id, title, body, session.id).catch(() => undefined);
}
