/**
 * Asking what the phone has seen: "What did Ravi say about Friday?" becomes
 * words to look for (MemoryStore.kt finds them), and what was found becomes a
 * short answer with the words marked.
 */
import type { MemoryItem } from '../native/DayNative';
import { dateName } from './bills';
import { midnight } from './spending';

const SKIP = new Set(
  (
    'a an and are about am any all at be been but by can could did do does find for from get give got had has have he her him his how i in is it its ' +
    'last look me message messages month mine much my of on or our out please said say saw search see sent she show tell text texts that the their them there they this ' +
    'to today told us was we week were what when where which who whom whose why will with word words year yesterday you your send wrote write written ask asked ' +
    'dex remember place many old ever something anything someone chat chats ago day days time'
  ).split(' '),
);

/** Words that mean the same in messages. */
const ALSO: Record<string, string[]> = {
  wifi: ['wi', 'wifi', 'password'], password: ['password', 'passcode', 'pwd'], pay: ['paid', 'debited', 'sent', 'pay'], paid: ['paid', 'debited', 'sent', 'pay'], rent: ['rent'],
  meet: ['meet', 'meeting'], meeting: ['meeting', 'meet', 'call'], phone: ['phone', 'number', 'mobile'], address: ['address', 'location'], doctor: ['doctor', 'dr', 'clinic', 'hospital'],
  mum: ['amma', 'mom', 'mum'], mom: ['amma', 'mom', 'mum'], dad: ['appa', 'nanna', 'dad'],
};

export interface Asked {
  /** Every word to look for, the user's own first. */
  words: string[];
  /** Only the user's own words that matter: these get marked. */
  own: string[];
  from: number;
  to: number;
}

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** "yesterday", "last week", "in November": when to look. Days of the week stay words: they are usually what the message is about. */
function range(text: string, now: number): { from: number; to: number; rest: string } {
  const today = midnight(now);
  const cut = (re: RegExp) => text.replace(re, ' ');
  let m: RegExpMatchArray | null;
  if (/\btoday\b/i.test(text)) return { from: today, to: now + 60000, rest: cut(/\btoday\b/gi) };
  if (/\byesterday\b/i.test(text)) return { from: midnight(now, -1), to: today, rest: cut(/\byesterday\b/gi) };
  if (/\bthis week\b/i.test(text)) return { from: midnight(now, -6), to: now + 60000, rest: cut(/\bthis week\b/gi) };
  if (/\blast week\b/i.test(text)) return { from: midnight(now, -14), to: midnight(now, -5), rest: cut(/\blast week\b/gi) };
  const d = new Date(now);
  if (/\bthis month\b/i.test(text)) return { from: new Date(d.getFullYear(), d.getMonth(), 1).getTime(), to: now + 60000, rest: cut(/\bthis month\b/gi) };
  if (/\blast month\b/i.test(text)) return { from: new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime(), to: new Date(d.getFullYear(), d.getMonth(), 1).getTime(), rest: cut(/\blast month\b/gi) };
  if (/\blast year\b/i.test(text)) return { from: new Date(d.getFullYear() - 1, 0, 1).getTime(), to: new Date(d.getFullYear(), 0, 1).getTime(), rest: cut(/\blast year\b/gi) };
  m = text.match(/\b(\d{1,3}) (day|week|month)s? ago\b/i);
  if (m) {
    const days = Number(m[1]) * (/^d/i.test(m[2]) ? 1 : /^w/i.test(m[2]) ? 7 : 30);
    const slack = days < 7 ? 0 : days < 30 ? 3 : 12;
    return { from: midnight(now, -days - slack), to: midnight(now, -days + slack + 1), rest: text.replace(m[0], ' ') };
  }
  return { from: 0, to: now + 60000, rest: text };
}

export function understand(question: string, now = Date.now()): Asked {
  const { from, to, rest } = range(question, now);
  const own: string[] = [];
  for (const raw of rest.toLowerCase().replace(/wi-?fi/g, 'wifi').replace(/['’]s\b/g, '').match(/[\p{L}\p{M}\p{N}₹]+/gu) ?? []) {
    if ((raw.length > 1 || /\d/.test(raw)) && !SKIP.has(raw) && !own.includes(raw)) own.push(raw);
  }
  const words = [...own];
  for (const w of own) for (const x of ALSO[w] ?? []) if (!words.includes(x)) words.push(x);
  // "fridays" → "friday", "messages" → "message": the store matches where words start.
  for (const w of own) if (/[^s]s$/.test(w) && w.length > 4 && !words.includes(w.slice(0, -1))) words.push(w.slice(0, -1));
  // "Friday" also finds "Fri".
  for (const w of own) if (DAYS.includes(w)) words.push(w.slice(0, 3));
  return { words: words.slice(0, 14), own, from, to };
}

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{Mn}+/gu, '');

/** Keeps what answers the question: hits with the most of the user's own words. */
export function bestHits(items: MemoryItem[], asked: Asked, most = 6): MemoryItem[] {
  const count = (m: MemoryItem) => {
    const t = ` ${fold(`${m.who} ${m.kind === 'chat' ? m.extra : ''} ${m.body}`).replace(/wi-?fi/g, 'wifi').replace(/[^\p{L}\p{N}₹]+/gu, ' ')} `;
    const one = (w: string) => [w, ...(ALSO[w] ?? []), ...(w.length > 4 && w.endsWith('s') ? [w.slice(0, -1)] : [])].some(x => t.includes(` ${fold(x)}`));
    return asked.own.filter(one).length;
  };
  const scored = items.map(m => ({ m, n: count(m) }));
  const top = Math.max(0, ...scored.map(s => s.n));
  if (!top) return items.slice(0, most);
  return scored.filter(s => s.n === top || (top > 2 && s.n >= top - 1)).sort((a, b) => b.n - a.n || b.m.at - a.m.at).slice(0, most).map(s => s.m);
}

/** The text cut into plain and marked parts; long texts are shown around the first mark. */
export function marked(text: string, words: string[], most = 220): Array<{ text: string; on: boolean }> {
  const t = text.replace(/\s+/g, ' ').trim();
  const usable = words.filter(w => w.length > 1 || /\d/.test(w)).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = usable.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${usable.join('|')})[\\p{L}\\p{N}]*`, 'giu') : null;
  const first = re ? t.search(re) : -1;
  let from = 0;
  if (t.length > most && first > most * 0.6) from = t.lastIndexOf(' ', first - 60) + 1;
  let body = t.slice(from, from + most);
  if (from + most < t.length) body = `${body.replace(/\s+\S*$/, '')}…`;
  if (from > 0) body = `…${body}`;
  if (!re) return [{ text: body, on: false }];
  const out: Array<{ text: string; on: boolean }> = [];
  let at = 0;
  for (const m of body.matchAll(re)) {
    if (m.index! > at) out.push({ text: body.slice(at, m.index), on: false });
    out.push({ text: m[0], on: true });
    at = m.index! + m[0].length;
  }
  if (at < body.length) out.push({ text: body.slice(at), on: false });
  return out;
}

/** "Ravi, SMS"; "Ravi in Office, WhatsApp"; "Screenshot, 7:14 pm". */
export function hitFrom(m: MemoryItem): string {
  const d = new Date(m.at);
  const time = `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'am' : 'pm'}`;
  if (m.kind === 'shot') return `Screenshot, ${time}`;
  if (m.kind === 'diary') return `Your diary, ${time}`;
  const who = m.mine ? `You to ${m.who}` : m.kind === 'chat' && m.extra && m.extra !== m.who ? `${m.who} in ${m.extra}` : m.who;
  return `${who}, ${m.app}`;
}

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const shortDay = (at: number, now = Date.now()): string => {
  if (at >= midnight(now)) return 'Today';
  const d = new Date(at);
  return `${d.getDate()} ${MONTH[d.getMonth()]}`;
};

/** The password, code or number in what was found, if that is what was asked. */
export function copyable(question: string, hits: MemoryItem[]): { what: string; value: string } | null {
  const q = question.toLowerCase();
  for (const h of hits) {
    if (/pass(?:word|code)|\bpwd\b|wi-?fi/.test(q)) {
      const m = h.body.match(/\b(?:password|passcode|pwd|pass)\b\s*(?:is|:|-|=)?\s*\n?\s*([^\s,;]{4,40})/i);
      if (m && !/^(?:is|for|the|was|and|to|share|show)$/i.test(m[1])) return { what: 'password', value: m[1].replace(/[.,]$/, '') };
    }
    if (/\b(?:number|phone|mobile|contact|call)\b/.test(q)) {
      const m = h.body.match(/(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/);
      if (m) return { what: 'number', value: m[0].replace(/[\s-]/g, '') };
    }
    if (/\baccount\b|\bifsc\b|\bupi id\b|\bcode\b|\bpnr\b|\border\b|\btracking\b/.test(q)) {
      const m = h.body.match(/\b(?=[A-Z0-9]*\d)[A-Z0-9]{6,18}\b/);
      if (m) return { what: 'code', value: m[0] };
    }
  }
  return null;
}

/** The answer when no model is loaded, and the one shown until it has written its own. */
export function plainAnswer(question: string, hits: MemoryItem[], since: number, from: number): string {
  if (!hits.length) {
    if (from && since && from < since) return `Dex can not see that far. It only reads messages from ${dateName(midnight(since), false)}, when you installed it.`;
    return 'Dex has not seen anything about that.';
  }
  const copy = copyable(question, hits);
  if (copy) return `It is ${copy.value}.`;
  const h = hits[0];
  const day = shortDay(h.at);
  if (/^\s*when\b/i.test(question)) return `${day === 'Today' ? 'Today' : `On ${day}`}.`;
  const who = h.kind === 'shot' ? 'In a screenshot' : h.kind === 'diary' ? 'In your diary' : h.mine ? `You told ${h.who}` : h.who;
  const said = h.body.replace(/\s+/g, ' ').trim();
  return `${who}: “${said.length > 90 ? `${said.slice(0, 88).replace(/\s+\S*$/, '')}…` : said}”`;
}

/** Asks the model on the phone to answer from what was found, and only from that. */
export function answerPrompt(question: string, hits: MemoryItem[], now = Date.now()): Array<{ role: 'system' | 'user'; content: string }> {
  const lines = hits.slice(0, 6).map((h, i) => `${i + 1}. ${dateName(midnight(h.at))}, ${hitFrom(h)}: ${h.body.replace(/\s+/g, ' ').slice(0, 400)}`);
  return [
    { role: 'system', content: `Answer the question in one or two short sentences, using only the messages below. Say who and when if it matters. If they do not answer it, reply exactly: NOT FOUND. Today is ${dateName(midnight(now))}.` },
    { role: 'user', content: `Messages:\n${lines.join('\n')}\n\nQuestion: ${question}` },
  ];
}

/** The model's answer, or null when it can not be trusted: every number in it has to be in what was found. */
export function checkedAnswer(raw: string, question: string, hits: MemoryItem[], now = Date.now()): string | null {
  // Quotes around the whole answer go; those around what somebody said stay.
  const t = raw.replace(/\s+/g, ' ').trim().replace(/^["“]([^"“”]*)["”]$/, '$1').replace(/"([^"]*)"/g, '“$1”').trim();
  if (!t || /not found|not (?:mentioned|in the messages)|\bas an ai\b|i (?:can(?:not|['’]t)|do(?:n['’]t| not) (?:know|have))/i.test(t) || t.length > 260) return null;
  const known = `${question} ${hits.map(h => `${h.who} ${h.body} ${dateName(midnight(h.at))} ${hitFrom(h)}`).join(' ')} ${dateName(midnight(now))}`.replace(/,(?=\d)/g, '');
  const numbers = t.replace(/,(?=\d)/g, '').match(/\d+/g) ?? [];
  if (numbers.some(n => !known.includes(n))) return null;
  return t;
}

/** Things worth asking, from who has written lately. */
export function questionsToTry(names: string[]): string[] {
  const [a, b] = names.map(n => n.split(/\s+/)[0]);
  return [
    ...(a ? [`What did ${a} say?`] : []),
    'When did I pay last?',
    ...(b ? [`What did ${b} ask me?`] : []),
    'What is the Wi-Fi password?',
  ].slice(0, 3);
}
