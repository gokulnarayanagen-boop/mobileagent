import type { ChatMessage, ChatSession, MemoryItem } from '../types/ui';

/**
 * Long-term memory, ChatGPT/Claude style, kept entirely on the phone:
 *  - saved facts ("remember that my sister is Priya"), which every chat sees
 *  - search over earlier chats ("what did we talk about yesterday?")
 *
 * The facts live in the app's preferences, so App registers a host that
 * reads and writes them; tools and the chat screen go through this module.
 */
export interface MemoryHost {
  isEnabled(): boolean;
  list(): MemoryItem[];
  add(item: MemoryItem): void;
  remove(id: string): void;
  sessions(): ChatSession[];
  activeSessionId(): string | null;
}

export type SaveResult =
  | { status: 'saved'; item: MemoryItem }
  | { status: 'duplicate'; item: MemoryItem }
  | { status: 'off' }
  | { status: 'empty' };

export type ForgetResult =
  | { status: 'removed'; item: MemoryItem }
  | { status: 'not_found' };

const STOP_WORDS = new Set(
  (
    'a an the and or but if of to in on at for with from by about as is are was were be been ' +
    'am i im me my mine we our us you your yours it its this that these those there here ' +
    'do does did done have has had can could would should will shall may might must ' +
    'what when where which who whom why how all any some no not so just very really ' +
    'please tell say said talk talked chat chatted discuss discussed again remember ' +
    'yesterday today week last earlier before ago time day days thing things ' +
    'monday tuesday wednesday thursday friday saturday sunday morning night ' +
    'recently previously mentioned told asked decide decided other another'
  ).split(' '),
);

const MAX_MEMORY_CHARS = 220;

let host: MemoryHost | null = null;
let idSeq = 0;

function newMemoryId(): string {
  idSeq += 1;
  return `mem_${Date.now()}_${idSeq}`;
}

/** Tidy a fact for storage: one line, no trailing period, capitalised. */
export function normalizeMemoryText(raw: string): string {
  let t = raw.replace(/\s+/g, ' ').trim();
  t = t.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
  t = t.replace(/[.!\s]+$/g, '');
  if (t.length > MAX_MEMORY_CHARS) {
    t = `${t.slice(0, MAX_MEMORY_CHARS - 1).trimEnd()}…`;
  }
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
}

function stem(word: string): string {
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith('ed')) return word.slice(0, -2);
  if (word.length > 4 && word.endsWith('es')) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) {
    return word.slice(0, -1);
  }
  return word;
}

/** Meaningful words of a text, lowercased and roughly stemmed. */
export function keywords(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[’']/g, '')
    .split(/[^a-z0-9ऀ-෿]+/)
    .filter(w => w.length >= 3 || /^\d+$/.test(w))
    .filter(w => !STOP_WORDS.has(w))
    .map(stem);
  return Array.from(new Set(words));
}

function overlap(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setB = new Set(b);
  const shared = a.filter(w => setB.has(w)).length;
  return shared / Math.min(a.length, b.length);
}

/** A saved memory that says the same thing as `text`, if any. */
export function findSimilarMemory(
  text: string,
  memories: MemoryItem[],
): MemoryItem | undefined {
  const norm = normalizeMemoryText(text).toLowerCase();
  const words = keywords(text);
  return memories.find(m => {
    if (m.text.toLowerCase() === norm) return true;
    const mWords = keywords(m.text);
    return (
      words.length > 0 &&
      Math.abs(mWords.length - words.length) <= 1 &&
      overlap(words, mWords) >= 0.85
    );
  });
}

/** The saved memory that best matches a "forget …" request. */
export function findMemoryToForget(
  query: string,
  memories: MemoryItem[],
): MemoryItem | undefined {
  const words = keywords(query);
  if (words.length === 0) return undefined;
  let best: { item: MemoryItem; score: number } | undefined;
  for (const m of memories) {
    const mWords = new Set(keywords(m.text));
    const hits = words.filter(w => mWords.has(w)).length;
    const score = hits / words.length;
    if (hits > 0 && (!best || score > best.score)) best = { item: m, score };
  }
  return best && best.score >= 0.5 ? best.item : undefined;
}

// ---------------------------------------------------------------------------
// Phrases that are about memory, understood without an AI model

export type MemoryIntent =
  | { kind: 'save'; text: string }
  | { kind: 'forget'; query: string }
  | { kind: 'list' };

export function parseMemoryIntent(prompt: string): MemoryIntent | null {
  const p = prompt.trim();
  if (
    /^(?:what|which things?)\s+do\s+you\s+(?:remember|know)\s+about\s+me\b/i.test(p) ||
    /^(?:show|list)\s+(?:me\s+)?(?:my\s+|your\s+|saved\s+)*memor(?:y|ies)\b/i.test(p) ||
    /^what(?:'s| is| have you)\s+(?:in\s+)?(?:your\s+)?(?:memory|saved|remembered)\b/i.test(p)
  ) {
    return { kind: 'list' };
  }
  // A question ("remember that trip?") is not an instruction to save.
  if (/\?\s*$/.test(p)) return null;
  const save = p.match(
    /^(?:hey[, ]+)?(?:please[, ]+)?(?:can you\s+|could you\s+)?(?:remember|don'?t forget|do not forget|keep in mind)(?:\s+(?:that|this))?\s*[:,-]?\s+(?!to\b)(.{3,})$/i,
  );
  // "Remember this": what "this" is, only the chat knows.
  if (save && !/^(?:(?:it|this|that)(?:\s+for\s+(?:me|later))?|for\s+(?:me|later))[.!]*$/i.test(save[1].trim())) {
    return { kind: 'save', text: save[1] };
  }
  const forget = p.match(
    /^(?:please[, ]+)?(?:forget|stop remembering|delete the memory|remove the memory)(?:\s+(?:that|about))?\s*[:,-]?\s+(.{3,})$/i,
  );
  if (forget && !/^(it|that|this|everything)$/i.test(forget[1].trim())) {
    return { kind: 'forget', query: forget[1] };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Searching earlier chats

export interface PastRange {
  start: number;
  end: number;
  label: string;
}

function dayStart(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

const WEEKDAY_NAMES = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];

/** A time window in the past named in the text ("yesterday", "last week"…). */
export function parsePastRange(text: string, now = Date.now()): PastRange | null {
  const lower = text.toLowerCase();
  const today = dayStart(now);
  const DAY = 86400000;
  const shift = (days: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() + days);
    return d.getTime();
  };
  if (/\btoday\b|\bthis morning\b|\bearlier today\b/.test(lower)) {
    return { start: today, end: now + 1, label: 'today' };
  }
  if (/\byesterday\b|\blast night\b/.test(lower)) {
    return { start: shift(-1), end: today, label: 'yesterday' };
  }
  const ago = lower.match(/\b(\d+|two|three|four|five|six)\s+days?\s+ago\b/);
  if (ago) {
    const n = Number(ago[1]) || ['two', 'three', 'four', 'five', 'six'].indexOf(ago[1]) + 2;
    const start = shift(-n);
    return { start, end: start + DAY, label: `${n} days ago` };
  }
  if (/\blast week\b/.test(lower)) {
    return { start: shift(-14), end: shift(-7) + DAY, label: 'last week' };
  }
  if (/\bthis week\b|\bpast (?:few|couple of) days\b|\brecently\b/.test(lower)) {
    return { start: shift(-6), end: now + 1, label: 'this week' };
  }
  const wd = WEEKDAY_NAMES.findIndex(w => new RegExp(`\\b(?:on |last )?${w}\\b`).test(lower));
  if (wd >= 0) {
    let diff = (new Date(now).getDay() - wd + 7) % 7;
    if (diff === 0) diff = 7;
    const start = shift(-diff);
    return {
      start,
      end: start + DAY,
      label: `on ${WEEKDAY_NAMES[wd].charAt(0).toUpperCase()}${WEEKDAY_NAMES[wd].slice(1)}`,
    };
  }
  return null;
}

export interface PastChatHit {
  sessionId: string;
  title: string;
  when: string;
  updatedAt: number;
  snippets: string[];
}

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** Text around the first matching word, so the snippet shows why it matched. */
function excerpt(text: string, words: string[], max = 160): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const lower = flat.toLowerCase();
  let at = -1;
  for (const w of words) {
    const i = lower.indexOf(w);
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  if (at < 0) return clip(flat, max);
  const start = Math.max(0, at - 50);
  const piece = flat.slice(start, start + max - 2).trim();
  return `${start > 0 ? '…' : ''}${piece}…`;
}

export function whenLabelForChat(t: number, now = Date.now()): string {
  const d = new Date(t);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const days = Math.round((dayStart(now) - dayStart(t)) / 86400000);
  if (days <= 0) return `Today · ${time}`;
  if (days === 1) return `Yesterday · ${time}`;
  if (days < 7) {
    const name = WEEKDAY_NAMES[d.getDay()];
    return `${name.charAt(0).toUpperCase()}${name.slice(1)} · ${time}`;
  }
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

function messagesInRange(messages: ChatMessage[], range: PastRange | null) {
  const inRange = range
    ? messages.filter(m => m.timestamp >= range.start && m.timestamp < range.end)
    : messages;
  // Search what was said, not a reasoning model's thinking notes.
  return inRange.map(m =>
    m.text.includes('think>')
      ? { ...m, text: m.text.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '').replace(/^[\s\S]*?<\/think>/i, '').trim() }
      : m,
  );
}

/**
 * Find earlier chats by keywords and/or a time window. Ranks chats by how
 * many query words they contain, and returns the matching lines.
 */
export function searchSessions(
  sessions: ChatSession[],
  opts: { query?: string; range?: PastRange | null; excludeId?: string | null; limit?: number; now?: number },
): PastChatHit[] {
  const words = keywords(opts.query ?? '');
  const range = opts.range ?? null;
  const limit = opts.limit ?? 3;
  const now = opts.now ?? Date.now();
  const hits: Array<PastChatHit & { score: number }> = [];

  for (const s of sessions) {
    if (s.id === opts.excludeId || s.messages.length === 0) continue;
    const inRange = messagesInRange(s.messages, range).filter(m => m.text.trim());
    if (inRange.length === 0) continue;

    if (words.length === 0) {
      // Time-only question: describe what the chat was about.
      const firstUser = inRange.find(m => m.role === 'user');
      const lastReply = [...inRange].reverse().find(m => m.role === 'assistant');
      hits.push({
        sessionId: s.id,
        title: s.title,
        when: whenLabelForChat(inRange[inRange.length - 1].timestamp, now),
        updatedAt: inRange[inRange.length - 1].timestamp,
        snippets: [
          firstUser ? `You: ${clip(firstUser.text, 140)}` : '',
          lastReply ? `Me: ${clip(lastReply.text, 160)}` : '',
        ].filter(Boolean),
        score: 0,
      });
      continue;
    }

    const titleWords = new Set(keywords(s.title));
    let score = words.filter(w => titleWords.has(w)).length * 1.5;
    const scored = inRange.map((m, i) => {
      const mw = new Set(keywords(m.text));
      return { m, i, hits: words.filter(w => mw.has(w)).length };
    });
    const matched = scored.filter(x => x.hits > 0).sort((a, b) => b.hits - a.hits);
    if (matched.length === 0 && score === 0) continue;
    const covered = new Set<string>();
    for (const x of scored) {
      keywords(x.m.text).forEach(w => {
        if (words.includes(w)) covered.add(w);
      });
    }
    score += covered.size * 2 + Math.min(matched.length, 4) * 0.25;

    const snippets: string[] = [];
    for (const x of matched.slice(0, 2)) {
      const who = x.m.role === 'user' ? 'You' : 'Me';
      snippets.push(`${who}: ${excerpt(x.m.text, words)}`);
      // Pair a matching question with the answer that followed it.
      const next = inRange[x.i + 1];
      if (x.m.role === 'user' && next?.role === 'assistant' && snippets.length < 3) {
        snippets.push(`Me: ${clip(next.text, 160)}`);
      }
    }
    if (snippets.length === 0) {
      const firstUser = inRange.find(m => m.role === 'user');
      if (firstUser) snippets.push(`You: ${clip(firstUser.text, 140)}`);
    }
    hits.push({
      sessionId: s.id,
      title: s.title,
      when: whenLabelForChat(s.updatedAt, now),
      updatedAt: s.updatedAt,
      snippets: snippets.slice(0, 3),
      score,
    });
  }

  return hits
    .sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt)
    .slice(0, limit)
    .map(({ score: _score, ...rest }) => rest);
}

/**
 * Pulls "what did we say about X yesterday" apart. Only fires on a clear look
 * back at other chats, so "I asked you to make it shorter" stays in this chat.
 */
export function parsePastChatIntent(
  prompt: string,
  now = Date.now(),
): { query: string; range: PastRange | null } | null {
  const p = prompt.trim();
  const range = parsePastRange(p, now);
  const backRef =
    range !== null ||
    /\b(?:before|earlier|last time|previously|ago|(?:an)?other chat|old chat)\b/i.test(p);
  const aboutChats =
    /\b(?:search|find|look (?:up|through)|check)\s+(?:my\s+|our\s+)?(?:old\s+|past\s+|previous\s+|earlier\s+)?(?:chats?|conversations?|chat history)\b/i.test(p) ||
    /\b(?:last|previous|earlier|old|past|other|another)\s+(?:chat|conversation)s?\b/i.test(p);
  const together = /\bwe\s+(?:talk(?:ed)?|chat(?:ted)?|discuss(?:ed)?|spoke|decided?|planned)\b/i.test(p);
  const iTold = /\bi\s+(?:told you|said|asked(?: you)?|mentioned|shared)\b/i.test(p);
  if (!(aboutChats || ((together || iTold) && backRef))) return null;

  const query = p
    .replace(/\b(?:search|find|look up|look through|check)\s+(?:my\s+|our\s+)?(?:old\s+|past\s+|previous\s+|earlier\s+)?(?:chats?|conversations?|chat history)\s*(?:for|about)?/gi, ' ')
    .replace(/\b(?:today|yesterday|this morning|last night|this week|last week|recently|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d+\s+days?|two days|three days)\b/gi, ' ')
    .replace(/\b(?:what|when|which|did|do|does|have|has|we|you|and|i|me|talk(?:ed)?|chat(?:ted)?|discuss(?:ed)?|spoke|decided?|planned|said|asked|told|mentioned|shared|about|regarding|on|the|in|our|a|an|last|previous|earlier|past|old|other|another|chats?|conversations?|time|ago|before|previously|was|were|is|it|that|again|remind)\b/gi, ' ')
    .replace(/[?.!,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { query, range };
}

/** Plain-text answer listing past chats (Basic mode, and tool output). */
export function describePastChats(
  hits: PastChatHit[],
  query: string,
  rangeLabel: string | null,
): string {
  if (hits.length === 0) {
    const what = query ? `about “${query}”` : '';
    const when = rangeLabel ?? 'in your earlier chats';
    return `I couldn’t find anything ${what} ${when}.`.replace(/\s+/g, ' ').replace(' .', '.');
  }
  const head = query
    ? `Here’s what I found about “${query}”${rangeLabel ? ` ${rangeLabel}` : ''}:`
    : `${rangeLabel ? `${rangeLabel.charAt(0).toUpperCase()}${rangeLabel.slice(1)}` : 'Recently'} we talked about:`;
  const body = hits
    .map(h => `• **${h.title}** (${h.when})\n${h.snippets.map(s => `   ${s}`).join('\n')}`)
    .join('\n\n');
  return `${head}\n\n${body}`;
}

// ---------------------------------------------------------------------------

export const MemoryBank = {
  attach(next: MemoryHost): () => void {
    host = next;
    return () => {
      if (host === next) host = null;
    };
  },

  isReady(): boolean {
    return host !== null;
  },

  list(): MemoryItem[] {
    return host?.list() ?? [];
  },

  save(raw: string): SaveResult {
    if (!host) return { status: 'off' };
    if (!host.isEnabled()) return { status: 'off' };
    const text = normalizeMemoryText(raw);
    if (text.length < 3) return { status: 'empty' };
    const existing = findSimilarMemory(text, host.list());
    if (existing) return { status: 'duplicate', item: existing };
    const item: MemoryItem = { id: newMemoryId(), text, createdAt: Date.now() };
    host.add(item);
    return { status: 'saved', item };
  },

  forget(query: string): ForgetResult {
    if (!host) return { status: 'not_found' };
    const match = findMemoryToForget(query, host.list());
    if (!match) return { status: 'not_found' };
    host.remove(match.id);
    return { status: 'removed', item: match };
  },

  /** Undo for "Memory saved". */
  remove(id: string): void {
    host?.remove(id);
  },

  /** Undo for "Forgot …": put the same memory back. */
  restore(item: MemoryItem): void {
    if (!host) return;
    if (host.list().some(m => m.id === item.id)) return;
    host.add(item);
  },

  searchChats(query: string, rangeText?: string, now = Date.now()) {
    const range = rangeText ? parsePastRange(rangeText, now) : parsePastRange(query, now);
    const sessions = host?.sessions() ?? [];
    const hits = searchSessions(sessions, {
      query,
      range,
      excludeId: host?.activeSessionId() ?? null,
      now,
    });
    return { range, hits };
  },
};
