/** The night diary: the nights talked about, a line for each, and the plans heard in it. */
import { splitIntoTodos, type TodoDraft } from '../plans/voiceTodos';
import type { MemoryItem } from '../native/DayNative';
import { inWords } from './headline';
import { midnight } from './spending';

/** An entry belongs to the evening it is about: one in the morning still counts as last night. */
export const nightOf = (at: number): number => midnight(at - 4 * 3600000);

export interface Night {
  day: number;
  name: string;
  done: boolean;
  today: boolean;
}

const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The last seven nights, tonight last. */
export function lastNights(entries: Array<Pick<MemoryItem, 'at'>>, now = Date.now()): Night[] {
  const tonight = nightOf(now);
  const had = new Set(entries.map(e => nightOf(e.at)));
  return Array.from({ length: 7 }, (_, i) => {
    const day = midnight(tonight, i - 6);
    return { day, name: WEEK[new Date(day).getDay()], done: had.has(day), today: day === tonight };
  });
}

/** "Five of the last six nights". Counted from the first night, so a new diary is not "one of seven". */
export function nightsLine(entries: Array<Pick<MemoryItem, 'at'>>, now = Date.now()): string {
  if (!entries.length) return 'Your first night';
  const nights = lastNights(entries, now);
  const first = Math.min(...entries.map(e => nightOf(e.at)));
  const tonight = nights[6].done;
  const count = nights.filter(n => n.day >= first && (n.done || !n.today));
  const done = count.filter(n => n.done).length;
  if (count.length < 2) return tonight ? 'Your first night is in' : 'One night so far';
  if (done === 0) return 'It has been a while';
  return done === count.length ? `All of the last ${inWords(count.length)} nights` : `${cap(inWords(done))} of the last ${inWords(count.length)} nights`;
}

const GOOD = /\b(?:good|great|nice|happy|fun|well|lovely|amazing|proud|love[ds]?|enjoy(?:ed)?|calm|glad|won|excited|best|peaceful|laugh(?:ed)?)\b/gi;
const HARD = /\b(?:bad|hard|tired|sad|angry|stress(?:ed|ful)?|worried|worry|upset|difficult|sick|ill|lonely|boring|bored|fight|fought|cry|cried|anxious|nervous|failed|worst|late|skipped|exhausted|headache)\b/gi;
const NOT_GOOD = /\b(?:not|never|wasn['’]?t|isn['’]?t|didn['’]?t)\s+(?:a\s+|very\s+|so\s+|that\s+|go\s+)*(?:good|great|nice|happy|fun|well|enjoy)\b/gi;

/** A plain first line for the page, from the words alone. */
export function moodLine(text: string): string {
  const turned = (text.match(NOT_GOOD) ?? []).length;
  const good = (text.match(GOOD) ?? []).length - turned;
  const hard = (text.match(HARD) ?? []).length + turned;
  if (!good && !hard) return 'One more day, in your words.';
  if (!hard) return 'A good day.';
  if (!good) return 'A hard day. It is over now.';
  return good >= hard ? 'A good day, mostly.' : 'A hard day, with good in it.';
}

/** Asks the model on the phone for the line on top. */
export function titlePrompt(text: string): Array<{ role: 'system' | 'user'; content: string }> {
  return [
    { role: 'system', content: 'You title a page of someone\'s private diary. Write one warm, plain title of at most nine words, said to them ("you"), like: A good day. You kept your word to Ravi. Use only what they said. No quotes, no advice, no emoji.' },
    { role: 'user', content: text.slice(0, 1500) },
  ];
}

/** The model's line, or null when it is not usable as a title. */
export function cleanTitle(raw: string): string | null {
  const t = raw.split('\n').map(s => s.trim()).find(Boolean)?.replace(/^(?:title|line)\s*:\s*/i, '').replace(/^["“'*\s]+|["”'*\s]+$/g, '') ?? '';
  const words = t.split(/\s+/).filter(Boolean).length;
  if (words < 2 || words > 14 || /\b(?:I['’]m|I am|as an ai|sorry|cannot)\b/i.test(t)) return null;
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

const WANTS =
  /\b(?:i|we)\s+(?:really\s+|also\s+|still\s+)?(?:want to|need to|have to|should|must|will|plan to|am going to|gotta|got to)\s+|\b(?:i['’]ll|i['’]m going to|don['’]?t (?:let me )?forget to|do not forget to|remind me to|remember to)\s+/i;
/** Wishes about oneself, not something to do on a day. */
const WISH = /^(?:be|feel|stop being|think|worry|sleep|try to be|relax|go to sleep|sleep now)\b/i;
const VAGUE = /\s+(?:more often|sometime|some ?day|one day|soon|again|at some point|a bit more|more)$/i;

/** Things said in the diary that sound like a plan: "I want to ask the dentist about a night guard". */
export function heardPlans(text: string, at = Date.now()): TodoDraft[] {
  const tomorrow = midnight(nightOf(at), 1);
  const out: TodoDraft[] = [];
  for (const raw of text.split(/(?<=[.?!])\s+|\n+/)) {
    const m = raw.match(WANTS);
    if (!m) continue;
    const said = raw.slice(m.index! + m[0].length).replace(/[.?!\s]+$/, '').replace(VAGUE, '');
    if (WISH.test(said) || said.split(/\s+/).length < 2) continue;
    // Words before it can carry the day: "Tomorrow I need to…".
    const day = raw.slice(0, m.index).match(/\b(?:tomorrow|on \w+day|this \w+day|next \w+day)\b/i)?.[0];
    const [first] = splitIntoTodos(`${said}${day ? ` ${day}` : ''}`, new Date(at), tomorrow);
    if (first && !out.some(t => t.text.toLowerCase() === first.text.toLowerCase())) out.push(first);
  }
  return out.slice(0, 4);
}

/** The first thing said, short enough for one line. */
export function firstLine(text: string, most = 90): string {
  const s = text.split(/(?<=[.?!])\s+|\n+/).map(x => x.trim()).find(x => x.split(/\s+/).length > 2) ?? text.trim();
  return s.length <= most ? s : `${s.slice(0, most).replace(/\s+\S*$/, '')}…`;
}

/** What was said around this time, a week and a month before. */
export function lookBack(entries: MemoryItem[], from: number): Array<{ name: string; entries: MemoryItem[] }> {
  const day = nightOf(from);
  const near = (ago: number, slack: number) =>
    entries.filter(e => Math.abs(Math.round((day - nightOf(e.at)) / 86400000) - ago) <= slack).sort((a, b) => a.at - b.at).slice(0, 2);
  return [{ name: 'A month ago', entries: near(30, 3) }, { name: 'A week ago', entries: near(7, 1) }].filter(g => g.entries.length);
}
