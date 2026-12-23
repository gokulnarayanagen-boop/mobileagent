/**
 * Smart mode: one question answered by Claude in the cloud, with the user's
 * own API key (kept in the Android keystore). The model only gets the words
 * of the question, the last few messages of this chat and the text of
 * anything attached. It has no tools and can't touch the phone.
 *
 * React Native's fetch can't stream a response body, so the reply arrives
 * in one piece (non-streaming request).
 */
import Anthropic from '@anthropic-ai/sdk';
import { visibleText } from '../agent/ContextWindow';
import { messageTextWithAttachments } from '../attachments/Attachments';
import type { ChatMessage, CloudSettings, UserPreferences } from '../types/ui';

export interface CloudModelOption {
  id: string;
  label: string;
  note: string;
}

export const CLOUD_MODELS: CloudModelOption[] = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', note: 'Most capable. Best for hard questions.' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', note: 'Fast and strong, about half the price.' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5', note: 'Fastest and cheapest.' },
];

export const DEFAULT_CLOUD: CloudSettings = {
  mode: 'off',
  provider: 'anthropic',
  model: 'claude-opus-5-5',
  shareMemories: false,
};

export const CLOUD_KEY_URL = 'https://console.anthropic.com/settings/keys';

export function cloudModelLabel(id: string): string {
  return CLOUD_MODELS.find(m => m.id === id)?.label ?? id;
}

/** Room for the chat so far, in characters (~2.5K tokens). */
const HISTORY_CHARS = 9000;
const MAX_HISTORY_MESSAGES = 12;

/**
 * Questions worth sending to a bigger model in "also for hard questions"
 * mode: long, or asking to explain, write, plan or work something out.
 * Phone commands never count (they're handled on the phone).
 */
export function looksHard(prompt: string): boolean {
  const t = prompt.trim();
  if (t.length < 12) return false;
  // Links are read on the phone; the cloud model can't open them.
  if (/https?:\/\//i.test(t)) return false;
  if (
    /^(?:call|text|message|send|open|turn|set|remind|play|stop|cancel|delete|show my|what'?s on|read my|check my)\b/i.test(t)
  ) {
    return false;
  }
  if (t.length > 260) return true;
  return /\b(explain|why does|why do|why is|how does|how do i|compare|pros and cons|plan (?:a|my)|write (?:a|an|me)|draft (?:a|an)|essay|code|debug|algorithm|prove|derive|calculate|step by step|analy[sz]e|translate|summari[sz]e this|strategy|recommend)\b/i.test(
    t,
  );
}

export interface CloudRequest {
  question: string;
  history: ChatMessage[];
  preferences: UserPreferences;
  settings: CloudSettings;
  /** Text found in files attached to this message. */
  attachmentText?: string;
  nowIso?: string;
}

/** System prompt and messages exactly as they will leave the phone. */
/** Tools that read or act on the phone's own data. */
const PERSONAL_TOOLS = new Set([
  'get_recent_notifications',
  'read_sms',
  'search_contacts',
  'send_sms',
  'send_whatsapp',
  'reply_to_notification',
  'make_call',
  'read_screen_text',
  'get_ui_elements',
  'perform_ui_action',
  'get_calendar_events',
  'search_past_chats',
  'save_memory',
  'forget_memory',
  'morning_brief',
  'create_reminder',
  'list_reminders',
  'get_device_status',
  'set_hotspot',
  'set_ringer_mode',
  'set_dnd',
  'set_auto_rotate',
  'control_media',
  'set_wifi',
  'set_bluetooth',
  'open_system_setting',
  'pause_accessibility',
  'navigate_to',
  'search_maps',
  'play_media_query',
  'get_now_playing',
  'send_email',
  'send_telegram',
  'save_contact',
  'delete_calendar_event',
  'open_clock',
  'get_latest_otp',
  'dismiss_notifications',
  'get_expense_summary',
  'find_files',
  'find_photos',
  // What the user's other device answered: its codes, clipboard and screen.
  'dex_mesh',
  'control_ir_appliance',
  'ring_phone',
  'list_installed_apps',
]);

export const isPersonalTool = (name: string): boolean => PERSONAL_TOOLS.has(name);

/** Indexes of messages from turns that used phone data (the reply and the question before it). */
export function personalTurns(history: ChatMessage[]): Set<number> {
  const out = new Set<number>();
  // After a file Dex found on the phone, the chat may go on about what is in it.
  let file = false;
  history.forEach((m, i) => {
    if (m.role === 'user' && m.attachments?.some(a => a.staysHere)) file = true;
    if (file) {
      // What was asked and answered there already is all that may go again.
      const answer = m.role === 'user' ? history[i + 1] : m;
      if (!answer?.cloudModel) out.add(i);
    }
    if (m.role !== 'assistant') return;
    const touched =
      (m.toolCalls ?? []).some(t => PERSONAL_TOOLS.has(t.toolName)) || (m.surfaceIds?.length ?? 0) > 0;
    if (!touched) return;
    out.add(i);
    if (i > 0 && history[i - 1].role === 'user') out.add(i - 1);
  });
  return out;
}

/** Phone numbers and email addresses never go to the cloud. */
export function redactContactDetails(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]')
    .replace(/(?:\+?\d[\d\s().-]{7,}\d)/g, m => (m.replace(/\D/g, '').length >= 8 ? '[number]' : m));
}

export function buildCloudRequest(req: CloudRequest): {
  system: string;
  messages: Anthropic.Beta.BetaMessageParam[];
} {
  const lines = [
    'You are the "smart mode" of Dex, a private assistant app on an Android phone.',
    'You only get the question and recent chat; you cannot see or act on the phone, so never claim to have done anything on it.',
    'Answer directly. Keep it short unless the question needs depth. Use Markdown lists, tables and code blocks only when they help on a small screen.',
    `Current time: ${req.nowIso ?? new Date().toISOString()}.`,
  ];
  const p = req.preferences;
  if (req.settings.shareMemories) {
    if (p.displayName.trim()) lines.push(`The user's name is ${p.displayName.trim()}.`);
    if (p.customInstructions.trim()) {
      lines.push(`How the user wants replies: ${p.customInstructions.trim()}`);
    }
    if (p.memoryEnabled && p.memories.length) {
      lines.push(
        'Things the user asked to remember:',
        ...p.memories.slice(0, 30).map(m => `- ${m.text}`),
      );
    }
  }

  // Newest messages first until the room is used, then back in order.
  // Turns that touched the phone's own data (messages, contacts, calendar…)
  // stay on the phone, question and answer both.
  const privateTurns = personalTurns(req.history);
  const picked: Anthropic.Beta.BetaMessageParam[] = [];
  let used = 0;
  for (let i = req.history.length - 1; i >= 0 && picked.length < MAX_HISTORY_MESSAGES; i -= 1) {
    const m = req.history[i];
    if (privateTurns.has(i)) continue;
    const text = redactContactDetails(
      messageTextWithAttachments(visibleText(m.text), m.attachments),
    ).trim();
    if (!text) continue;
    const clipped = text.length > 2000 ? `${text.slice(0, 2000)}…` : text;
    if (used + clipped.length > HISTORY_CHARS) break;
    used += clipped.length;
    picked.unshift({ role: m.role, content: clipped });
  }
  while (picked.length && picked[0].role !== 'user') picked.shift();

  const asked = redactContactDetails(req.question);
  const question = req.attachmentText ? `${req.attachmentText}\n\n${asked}` : asked;
  return {
    system: lines.join('\n'),
    messages: [...picked, { role: 'user', content: question }],
  };
}

export interface CloudAnswer {
  text: string;
  model: string;
  /** Another model finished the answer after a refusal. */
  fallbackUsed: boolean;
}

export class CloudError extends Error {
  constructor(
    message: string,
    /** Worth answering on the phone instead. */
    readonly fallBackLocally: boolean,
  ) {
    super(message);
  }
}

function friendlyError(e: unknown): CloudError {
  if (e instanceof Anthropic.AuthenticationError) {
    return new CloudError('Anthropic didn’t accept the API key. Check it in Models › Smart mode.', true);
  }
  if (e instanceof Anthropic.PermissionDeniedError) {
    return new CloudError('This API key can’t use that model. Pick another model in Models › Smart mode.', true);
  }
  if (e instanceof Anthropic.RateLimitError) {
    return new CloudError('Too many requests on this key right now. Try again in a minute.', true);
  }
  if (e instanceof Anthropic.BadRequestError) {
    return new CloudError(`Anthropic couldn’t take this request: ${e.message}`, true);
  }
  if (e instanceof Anthropic.APIConnectionTimeoutError) {
    return new CloudError('Claude took too long to answer.', true);
  }
  if (e instanceof Anthropic.APIConnectionError) {
    return new CloudError('Couldn’t reach Anthropic. Check the internet connection.', true);
  }
  if (e instanceof Anthropic.APIError) {
    if (e.status === 529) {
      return new CloudError('Claude is overloaded at the moment. Try again shortly.', true);
    }
    return new CloudError(`Anthropic returned an error (${e.status ?? 'unknown'}).`, true);
  }
  return new CloudError(e instanceof Error ? e.message : String(e), true);
}

/** Sends the request and returns Claude's answer. */
export async function askClaude(
  apiKey: string,
  req: CloudRequest,
  signal?: AbortSignal,
): Promise<CloudAnswer> {
  const client = new Anthropic({ apiKey, maxRetries: 2 });
  const { system, messages } = buildCloudRequest(req);
  const model = req.settings.model || DEFAULT_CLOUD.model;
  // Refusal fallbacks: on a policy decline the API reruns on a fallback
  // model. Claude Haiku 5.5 has no server-side fallback.
  const withFallback = model !== 'claude-haiku-5-5';
  let response: Anthropic.Beta.BetaMessage;
  try {
    response = await client.beta.messages.create(
      {
        model,
        max_tokens: 16000,
        system,
        messages,
        output_config: { effort: 'medium' },
        ...(withFallback
          ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }
          : null),
      },
      { signal, timeout: 300_000 },
    );
  } catch (e) {
    throw friendlyError(e);
  }

  if (response.stop_reason === 'refusal') {
    throw new CloudError('Claude declined to answer this one.', false);
  }
  const text = response.content
    .map(b => (b.type === 'text' ? b.text : ''))
    .join('')
    .trim();
  const fallbackUsed = response.content.some(b => b.type === 'fallback');
  return {
    text:
      response.stop_reason === 'max_tokens'
        ? `${text}\n\n_(The answer was cut off because it got too long.)_`
        : text,
    model: response.model,
    fallbackUsed,
  };
}
