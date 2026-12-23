import { messageTextWithAttachments } from '../attachments/Attachments';
import type { LlamaMessage } from '../llm/LlamaEngine';
import type { ChatMessage, ChatSummary } from '../types/ui';

/**
 * Fits a chat into the model's memory window (2K / 4K / 8K tokens).
 *
 * Newest messages go in whole. When the chat outgrows the window, the older
 * part is squeezed into a short running summary (made by the model itself,
 * stored on the chat), and the newest ~60% of the room is kept verbatim. The
 * summary is only rebuilt when the window fills up again, so long chats cost
 * one extra pass now and then rather than on every turn.
 */

/** Tokens the reply may use (LlamaEngine's n_predict). */
export const REPLY_TOKENS = 640;
/** Room kept for the summary text when the chat has outgrown the window. */
const SUMMARY_RESERVE = 260;
/** Longest single message passed back to the model, in characters. */
const PER_MESSAGE_CHARS = 1800;
/** Don't re-summarize for fewer than this many messages (or ~600 tokens). */
const MIN_BATCH = 6;
const MIN_BATCH_TOKENS = 600;

/** Rough token count: ~3.6 characters per token for Latin text, more for others. */
export function estimateTokens(text: string): number {
  const nonLatin = (text.match(/[^\u0000-ɏ]/g) ?? []).length;
  return Math.ceil((text.length - nonLatin) / 3.6 + nonLatin * 1.1) + 4;
}

/** Keeps the start and end of a long message. */
export function trimForContext(text: string, max = PER_MESSAGE_CHARS): string {
  const t = text.trim();
  if (t.length <= max) return t;
  const head = Math.floor(max * 0.7);
  const tail = max - head - 3;
  return `${t.slice(0, head).trimEnd()} … ${t.slice(-tail).trimStart()}`;
}

export function isSummaryValid(
  summary: ChatSummary | null | undefined,
  history: ChatMessage[],
): summary is ChatSummary {
  return (
    !!summary &&
    !!summary.text &&
    summary.coversCount > 0 &&
    summary.coversCount <= history.length &&
    history[summary.coversCount - 1]?.id === summary.coversUntilId
  );
}

export interface ContextPlan {
  /** Summary to show the model (the stored one, if still valid). */
  summary: ChatSummary | null;
  /** Messages to send after the system prompt, oldest first. */
  window: LlamaMessage[];
  /** Messages to fold into the summary before answering (may be empty). */
  toSummarize: ChatMessage[];
  /** coversCount of the new summary when toSummarize is used. */
  cut: number;
}

/** What the model should re-read of a message: no thinking notes. */
export function visibleText(text: string): string {
  return text.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '').replace(/^[\s\S]*?<\/think>/i, '').trim();
}

/** Notes above a reply ("Not checked online…") and source numbers are for the reader; the model would copy them. */
const spokenPart = (m: ChatMessage): string => {
  if (m.role !== 'assistant') return visibleText(m.text);
  const text = visibleText(m.text).replace(/^_[^_\n]+_\n\n(?=\S)/, '');
  return m.sources?.length ? text.replace(/[ \t]*\[\d{1,2}\](?!\()/g, '') : text;
};

/** A message as the model re-reads it: words plus the text of its attachments. */
export function modelText(m: ChatMessage): string {
  return messageTextWithAttachments(spokenPart(m), m.attachments);
}

function asLlama(m: ChatMessage, max = PER_MESSAGE_CHARS): LlamaMessage {
  return { role: m.role, content: trimForContext(modelText(m), max) };
}

export function planContext(
  history: ChatMessage[],
  budgetTokens: number,
  stored?: ChatSummary | null,
): ContextPlan {
  const summary = isSummaryValid(stored, history) ? stored : null;
  const start = summary ? summary.coversCount : 0;
  const hasText = (m: ChatMessage) => modelText(m).length > 0;
  const cost = (m: ChatMessage) => estimateTokens(trimForContext(modelText(m)));

  const tail = history.slice(start).filter(hasText);
  const summaryCost = summary ? estimateTokens(summary.text) + 16 : 0;
  const tailCost = tail.reduce((n, m) => n + cost(m), 0);
  if (tailCost + summaryCost <= budgetTokens) {
    return { summary, window: tail.map(m => asLlama(m)), toSummarize: [], cut: start };
  }

  // Outgrown: keep the newest messages in ~60% of the room.
  const keepBudget = Math.max(0, Math.floor((budgetTokens - SUMMARY_RESERVE) * 0.6));
  let cut = history.length;
  let used = 0;
  for (let i = history.length - 1; i >= start; i -= 1) {
    if (!hasText(history[i])) {
      continue;
    }
    const c = cost(history[i]);
    if (used + c > keepBudget) break;
    used += c;
    cut = i;
  }
  // Start the kept part on a question, so roles alternate cleanly.
  while (cut < history.length && history[cut].role !== 'user') cut += 1;

  let window = history.slice(cut).filter(hasText).map(m => asLlama(m));
  if (window.length === 0) {
    // Tiny window (2K): always keep the last exchange, shortened.
    const lastUser = history.map(m => m.role).lastIndexOf('user');
    if (lastUser >= start) {
      cut = lastUser;
      window = history.slice(lastUser).filter(hasText).map(m => asLlama(m, 280));
    }
  }

  const pending = history.slice(start, cut).filter(hasText);
  const pendingTokens = pending.reduce((n, m) => n + cost(m), 0);
  const worthIt =
    pending.length > 0 &&
    (pending.length >= MIN_BATCH || pendingTokens >= MIN_BATCH_TOKENS || !summary);
  return {
    summary,
    window,
    toSummarize: worthIt ? pending : [],
    cut: worthIt ? cut : start,
  };
}

/** Asks the model to fold new messages into the running summary. */
export function buildSummaryRequest(
  previous: string | null,
  messages: ChatMessage[],
  maxInputTokens: number,
): LlamaMessage[] {
  const roomTokens = Math.max(400, maxInputTokens - estimateTokens(previous ?? '') - 120);
  const perLine = Math.max(
    120,
    Math.min(700, Math.floor((roomTokens * 3.4) / Math.max(1, messages.length))),
  );
  const lines = messages.map(
    m => `${m.role === 'user' ? 'User' : 'Assistant'}: ${trimForContext(modelText(m), perLine)}`,
  );
  // If it still doesn't fit, the oldest lines go first.
  while (lines.length > 1 && estimateTokens(lines.join('\n')) > roomTokens) {
    lines.shift();
  }
  return [
    {
      role: 'system',
      content:
        'You keep short notes of a conversation so it can continue later. Reply with plain bullet points only.',
    },
    {
      role: 'user',
      content: `${previous ? `Notes so far:\n${previous}\n\n` : ''}New part of the conversation:\n${lines.join(
        '\n',
      )}\n\nWrite the updated notes as at most 6 short bullet points. Keep names, numbers, dates, decisions and what the user wants. No intro.`,
    },
  ];
}

/** Cleans the model's summary; '' if it is unusable. */
export function cleanSummary(raw: string): string {
  const t = raw
    .replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '')
    .replace(/<\/?[a-z_]+>/gi, '')
    .trim();
  if (t.length < 12) return '';
  return t.length > 900 ? `${t.slice(0, 899).trimEnd()}…` : t;
}

/** Summary without a model: the user's earlier questions, newest kept. */
export function fallbackSummary(previous: string | null, messages: ChatMessage[]): string {
  const asks = messages
    .filter(m => m.role === 'user' && m.text.trim())
    .map(m => {
      const t = m.text.replace(/\s+/g, ' ').trim();
      return `- User asked: ${t.length > 90 ? `${t.slice(0, 89)}…` : t}`;
    });
  const all = [previous ?? '', ...asks].filter(Boolean).join('\n');
  return all.length > 900 ? `…${all.slice(-899)}` : all;
}

/** Joins back-to-back messages from the same side; some chat templates require turns to alternate. */
export function mergeSameRole(messages: LlamaMessage[]): LlamaMessage[] {
  const out: LlamaMessage[] = [];
  for (const m of messages) {
    const last = out[out.length - 1];
    if (last && last.role === m.role && m.role !== 'system') {
      last.content = `${last.content}\n\n${m.content}`;
      if (m.images?.length) last.images = [...(last.images ?? []), ...m.images];
    } else {
      out.push({ ...m });
    }
  }
  return out;
}
