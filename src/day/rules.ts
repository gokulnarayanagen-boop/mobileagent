/**
 * "When Amma messages and I do not look for 10 minutes, ring loudly."
 * Turns a sentence into a rule the phone can carry out by itself
 * (RulesEngine.kt), and back into words. Nothing here ever sends a message or
 * money: a rule that asks for that is refused.
 */
import { useSyncExternalStore } from 'react';
import { DayNative, type Rule, type RuleThen, type RuleWhen, type RulesState } from '../native/DayNative';
import { midnight, rupees } from './spending';

export type RuleProblem = 'form' | 'when' | 'then' | 'never';

export interface RuleDraft {
  when: RuleWhen;
  then: RuleThen;
  whenSays: string;
  say: string;
}

const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, 'half an': 0.5, half: 0.5 };
const N = '(\\d+|half an|an?|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty)';
const minutesOf = (n: string, unit: string): number => Math.round((NUMBERS[n.toLowerCase()] ?? Number(n)) * (/^h/i.test(unit) ? 60 : 1));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const tidy = (s: string) => s.replace(/[“”"]/g, '').replace(/\s+/g, ' ').replace(/^[\s,.;:]+|[\s,.;:!?]+$/g, '').trim();

/** "amma" → "Amma"; names already written with capitals stay. */
const nameOf = (s: string) => {
  const t = tidy(s).replace(/^(?:my|the)\s+/i, '');
  return t === t.toLowerCase() ? t.replace(/(^|\s)\p{L}/gu, c => c.toUpperCase()) : t;
};
const NOBODY = /^(?:someone|somebody|anyone|anybody|any ?one|everyone|people|i|it|he|she|they|a|an|the|new|any|some|there|phone|my phone|message|messages?|sms|whatsapp|telegram)$/i;

const CLOCK = '(?:at\\s+)?(?:(\\d{1,2})(?:[:.](\\d{2}))?\\s*(a\\.?m\\.?|p\\.?m\\.?|o[\'’]?clock)?|(midnight|noon|midday))(?:\\s+(?:in the|at)\\s+(morning|afternoon|evening|night)|\\s+(tonight))?';
const clockRe = new RegExp(`^${CLOCK}$`, 'i');

/** "10 PM", "7:30 am", "11 at night", "midnight" → minutes since midnight. */
export function clockMinutes(text: string): number | null {
  const m = text.trim().match(clockRe);
  if (!m) return null;
  if (m[4]) return /mid?night/i.test(m[4]) ? 0 : 720;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (h > 24 || min > 59) return null;
  const part = (m[5] ?? m[6] ?? '').toLowerCase();
  if (/^p/i.test(m[3] ?? '') || ((part === 'evening' || part === 'afternoon' || part === 'tonight' || part === 'night') && h >= (part === 'night' ? 5 : 1) && h < 12)) h = (h % 12) + 12;
  else if (/^a/i.test(m[3] ?? '') || part === 'morning' || (part === 'night' && h === 12)) h %= 12;
  return ((h % 24) * 60 + min) % 1440;
}

const two = (n: number) => String(n).padStart(2, '0');
const hhmm = (mins: number) => `${two(Math.floor(mins / 60))}:${two(mins % 60)}`;
/** "22:00" → "10 pm", "07:30" → "7:30 am"; "12 am" is hard to read. */
export function sayClock(at: string): string {
  if (at === '00:00') return 'midnight';
  if (at === '12:00') return 'noon';
  const [h, m] = at.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${two(m)}` : ''} ${h < 12 ? 'am' : 'pm'}`;
}

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
/** "on weekdays", "every Sunday": days, 0 is Sunday; empty for every day. */
function daysIn(text: string): { days: number[]; rest: string } {
  let days: number[] = [];
  let rest = text.replace(/\b(?:on\s+)?(?:every\s+|each\s+)?week ?days?\b|\b(?:on\s+)?working days\b/i, () => ((days = [1, 2, 3, 4, 5]), ' '));
  if (!days.length) rest = rest.replace(/\b(?:on\s+)?(?:every\s+|each\s+)?week ?ends?\b/i, () => ((days = [0, 6]), ' '));
  if (!days.length) {
    rest = rest.replace(/\b(?:on\s+|every\s+|each\s+|and\s+)*(sun|mon|tues|wednes|thurs|fri|satur)days?\b/gi, (_m, d: string) => {
      days.push(DAYS.indexOf(`${d.toLowerCase()}day`));
      return ' ';
    });
  }
  rest = rest.replace(/\b(?:every|each)\s+(?:single\s+)?(day|night|morning|evening)\b|\bdaily\b/gi, (_m, p?: string) => (p && p.toLowerCase() !== 'day' ? ` in the ${p.toLowerCase()} ` : ' '));
  return { days: [...new Set(days)].sort(), rest: rest.replace(/\s+/g, ' ').trim() };
}
const sayDays = (days?: number[]) => {
  if (!days?.length || days.length === 7) return '';
  if (days.join() === '1,2,3,4,5') return ' on weekdays';
  if (days.join() === '0,6') return ' on weekends';
  return ` on ${days.map(d => cap(DAYS[d])).join(' and ')}`;
};

function timeWhen(raw: string): RuleWhen | null {
  const { days, rest } = daysIn(raw.replace(/^(?:it\s+is|it['’]?s|it\s+(?:becomes|gets\s+to|turns)|the\s+time\s+is|time\s+is|clock\s+(?:hits|strikes))\s+/i, ''));
  // "in the night at 10" → "10 at night".
  const swapped = rest.replace(/^(?:in the|at)\s+(morning|afternoon|evening|night)\s+(.+)$/i, '$2 at $1');
  const mins = clockMinutes(swapped);
  return mins === null ? null : { type: 'time', at: hhmm(mins), ...(days.length ? { days } : null) };
}

export function parseWhenPart(raw: string): RuleWhen | null {
  const t = tidy(raw).replace(/^(?:when(?:ever)?|if|once|as soon as|every time|each time)\s+/i, '');
  let m: RegExpMatchArray | null;

  // Someone wrote and I did not look.
  const NOT = "(?:do not|don['’]?t|did not|didn['’]?t|have not|haven['’]?t|have n['’]?t|am not|can not|can['’]?t)";
  const LOOK = '(?:look(?:ing)?|see|seen|read|reply|replied|answer(?:ed)?|check(?:ed)?|open(?:ed)?|respond(?:ed)?|notice(?:d)?)';
  m = t.match(new RegExp(`^(.+?)\\s+(?:messages?|texts?|writes?|pings?|calls?|whatsapps?)(?:\\s+me)?[\\s,]+(?:and|but)?\\s*i\\s+${NOT}\\s+${LOOK}(?:\\s+(?:at\\s+)?(?:it|them|her|him|back|to (?:it|them|her|him)))?(?:\\s*(?:for|in|within|after)\\s+${N}\\s*(m(?:in(?:ute)?s?)?|h(?:ou)?rs?))?$`, 'i'));
  if (m && !NOBODY.test(tidy(m[1]))) return { type: 'unseen', who: nameOf(m[1]), minutes: m[2] ? Math.max(1, minutesOf(m[2], m[3])) : 10 };
  m = t.match(new RegExp(`^i\\s+${NOT}\\s+(?:reply|answer|respond|look|see|read)(?:\\s+(?:to|at))?\\s+(.+?)(?:['’]s\\s+(?:message|text)s?)?(?:\\s+(?:for|in|within|after)\\s+${N}\\s*(m(?:in(?:ute)?s?)?|h(?:ou)?rs?))$`, 'i'));
  if (m && !NOBODY.test(tidy(m[1]))) return { type: 'unseen', who: nameOf(m[1]), minutes: Math.max(1, minutesOf(m[2], m[3])) };

  // Things that happen to the phone.
  if (/\balarm\b.*\b(?:rings?|rung|goes off|stops?|is (?:off|stopped|over)|ends?)\b|^i\s+(?:stop|turn off|switch off|dismiss)\s+(?:my\s+|the\s+)?alarm|^i\s+(?:wake|get) up$/i.test(t)) return { type: 'alarm' };
  if (/\b(?:head ?(?:phones?|sets?)|ear ?(?:phones?|buds?|pods?)|buds|air ?pods)\b/i.test(t) && !/\b(?:unplug|remove|take off|disconnect)/i.test(t)) return { type: 'headphones' };
  if (/\b(?:battery|charge)\b/i.test(t) && /\b(?:below|under|less|low|down|drops?|falls?|reaches|left)\b/i.test(t)) {
    const n = Number(t.match(/(\d{1,2})\s*(?:%|per ?cent)?/)?.[1] ?? 15);
    return { type: 'battery', below: Math.min(95, Math.max(2, n)) };
  }
  if (/\b(?:charg(?:e|es|er|ing)|plug(?:s|ged)?(?: (?:in|it in))?)\b/i.test(t)) {
    const after = t.match(/\b(?:after|past|later than)\s+(.+)$/i)?.[1];
    if (!after) return { type: 'charging' };
    const mins = clockMinutes(after);
    // "After 11": at night, that is what people mean.
    const night = mins !== null && !/[ap]\.?m|morning|noon/i.test(after) && mins >= 7 * 60 && mins < 12 * 60 ? mins + 720 : mins;
    return night === null ? null : { type: 'charging', after: hhmm(night) };
  }
  if (/\b(?:payment|transaction|debit(?:ed)?|spend|spent|pay|paid|money (?:goes|went|is) (?:out|gone|debited)|amount|upi|purchase|₹|rs\.?|rupees)\b/i.test(t) && !/\b(?:message|says?)\b/i.test(t)) {
    const a = t.match(/([\d,]+(?:\.\d+)?)\s*(k\b|thousand|lakhs?|lac)?/i);
    const n = a ? Number(a[1].replace(/,/g, '')) * (/^(?:k|t)/i.test(a[2] ?? '') ? 1000 : a[2] ? 100000 : 1) : 0;
    return { type: 'payment', over: n };
  }

  const time = timeWhen(t);
  if (time) return time;

  // A message, from someone or with a word in it.
  m = t.match(/^(?:(?:i\s+(?:get|receive|have)|there(?:\s+is|['’]s)|i['’]ve got)\s+)?(?:an?\s+|any\s+|some\s+)?(?:new\s+)?(?:messages?|sms|texts?|whatsapp(?: messages?)?|someone|anyone|somebody)(?:\s+(?:comes?|arrives?))?\s+(?:that\s+|which\s+)?(?:says?|has|have|contains?|mentions?|with|includes?|writes?)\s+(?:the\s+word\s+)?(.+)$/i);
  if (m) return { type: 'message', word: tidy(m[1]) };
  m = t.match(/^(?:(?:i\s+(?:get|receive|have)|there(?:\s+is|['’]s))\s+)?(?:an?\s+|any\s+)?(?:new\s+)?(?:messages?|sms|texts?|whatsapp(?: messages?)?)(?:\s+(?:comes?|arrives?)(?:\s+in)?)?\s+(?:from|by)\s+(.+?)(?:\s+(?:that\s+)?(?:says?|with|has|contains?|about)\s+(?:the\s+word\s+)?(.+))?$/i);
  if (m && !NOBODY.test(tidy(m[1]))) return { type: 'message', who: nameOf(m[1]), ...(m[2] ? { word: tidy(m[2]) } : null) };
  m = t.match(/^(.+?)\s+(?:says?|mentions?|writes?|sends?|messages?|texts?)\s+(?:me\s+)?(?:the\s+word\s+)(.+)$|^(.+?)\s+says?\s+(.+)$/i);
  if (m && !NOBODY.test(tidy(m[1] ?? m[3]))) return { type: 'message', who: nameOf(m[1] ?? m[3]), word: tidy(m[2] ?? m[4]) };
  m = t.match(/^(.+?)\s+(?:messages?|texts?|writes?|pings?|whatsapps?|sends?(?: me)?(?: a)? (?:message|text|sms))(?:\s+me)?$/i);
  if (m && !NOBODY.test(tidy(m[1]))) return { type: 'message', who: nameOf(m[1]) };
  return null;
}

const OFF = /\b(?:off|disable|stop|end|remove)\b/i;

export function parseThenPart(raw: string): RuleThen | 'never' | null {
  const t = tidy(raw).replace(/^(?:then|please|just|dex|also)[\s,]+/i, '').replace(/^(?:can you|could you)\s+/i, '');
  let m: RegExpMatchArray | null;
  if (/^(?:send|reply|answer|text|message|whatsapp|pay|transfer|forward|e-?mail|recharge|order|buy|book)\b/i.test(t)) return 'never';
  if (/^call\b/i.test(t) && !/^call (?:me|out)\b/i.test(t)) return 'never';
  if (/\b(?:do not disturb|don['’]?t disturb|dnd|d\.n\.d)\b/i.test(t)) return { type: 'dnd', on: !OFF.test(t) };
  if (/\bask(?: me)?\b.*\b(?:me|mine|i did)\b/i.test(t) && /\b(?:was|is|were|if|whether|it)\b/i.test(t)) return { type: 'ask' };
  if (/\bvibrat/i.test(t)) return { type: 'ringer', mode: OFF.test(t) ? 'normal' : 'vibrate' };
  if (/\b(?:silent|silence|quiet|mute)\b/i.test(t) && !/\bvolume|music|media\b/i.test(t)) return { type: 'ringer', mode: OFF.test(t) ? 'normal' : 'silent' };
  if (/\b(?:normal|ringer on|ring normally|turn (?:the )?(?:ringer|sound) on|sound on)\b/i.test(t)) return { type: 'ringer', mode: 'normal' };
  if (/\bvolume\b|^mute\b/i.test(t)) {
    const n = t.match(/(\d{1,3})\s*(?:%|per ?cent)?/);
    const level = n ? Number(n[1]) : /\b(?:full|max|highest|loudest)\b/i.test(t) ? 100 : /\bhalf\b/i.test(t) ? 50 : /\b(?:mute|zero|off)\b/i.test(t) ? 0 : /\b(?:low|down)\b/i.test(t) ? 20 : 80;
    return { type: 'volume', level: Math.min(100, Math.max(0, level)) };
  }
  if (/^(?:ring|call me|buzz|beep|make (?:a |some )?(?:loud )?(?:noise|sound)|sound (?:an? )?alarm|play (?:a |my )?(?:loud )?(?:ringtone|alarm|sound)|wake me)\b/i.test(t)) return { type: 'ring' };
  if (/\bbrief(?:ing)?\b|\b(?:read|tell|say|give|speak|show)\b.*\b(?:my|the|today['’]?s)\s+(?:morning\s+|whole\s+)?(?:day|plans?|schedule|agenda|update|to-?dos?)\b/i.test(t)) return { type: 'brief' };
  if ((m = t.match(/^(?:play|start playing|put on)\s+(?:some\s+|my\s+)?(.+)$/i))) return { type: 'play', query: tidy(m[1]) };
  if ((m = t.match(/^(?:open|launch|start)\s+(?:the\s+)?(.+?)(?:\s+app)?$/i))) return { type: 'open', app: nameOf(m[1]) };
  if (/^(?:read|speak|say)(?:\s+(?:it|this|that|them|the\s+(?:message|text|sms)))?(?:\s+(?:out|aloud|loud(?:ly)?|out loud))*(?:\s+to\s+me)?$/i.test(t)) return { type: 'read' };
  if ((m = t.match(/^(?:say|speak)\s+(.+)$/i))) return { type: 'say', text: cap(tidy(m[1])) };
  if ((m = t.match(/^(?:tell|remind|notify|alert|warn|nudge|show|let)\s+(?:me|us)(?:\s+know)?(?:\s+(?:to|that|about|it is|it['’]s))?(?:\s+(.+))?$|^(?:notify|alert|remind)$/i))) return { type: 'tell', text: cap(tidy(m[1] ?? '')) };
  return null;
}

/** The part after "When". */
export function sayWhen(w: RuleWhen): string {
  switch (w.type) {
    case 'unseen': return `${w.who} messages and I do not look for ${w.minutes % 60 === 0 ? (w.minutes === 60 ? 'an hour' : `${w.minutes / 60} hours`) : `${w.minutes} ${w.minutes === 1 ? 'minute' : 'minutes'}`}`;
    case 'message': return w.who ? (w.word ? `${w.who} says “${w.word}”` : `${w.who} messages`) : `a message says “${w.word}”`;
    case 'charging': return w.after ? `I charge after ${sayClock(w.after)}` : 'I charge my phone';
    case 'battery': return `the battery is below ${w.below}%`;
    case 'payment': return w.over > 0 ? `a payment is over ${rupees(w.over)}` : 'money goes out';
    case 'alarm': return 'I stop my alarm';
    case 'headphones': return 'I plug in headphones';
    case 'time': return `it is ${sayClock(w.at)}${sayDays(w.days)}`;
  }
}

export function sayThen(t: RuleThen): string {
  switch (t.type) {
    case 'ring': return 'ring loudly';
    case 'dnd': return t.on ? 'turn on Do Not Disturb' : 'turn off Do Not Disturb';
    case 'ringer': return t.mode === 'silent' ? 'turn on silent' : t.mode === 'vibrate' ? 'only vibrate' : 'turn the ringer on';
    case 'volume': return t.level === 0 ? 'mute the sound' : `set the volume to ${t.level}%`;
    case 'ask': return 'ask if it was me';
    case 'brief': return 'read me my day';
    case 'read': return 'read it out';
    case 'say': return `say “${t.text}”`;
    case 'play': return `play ${t.query}`;
    case 'open': return `open ${t.app}`;
    case 'tell': return t.text ? `tell me “${t.text}”` : 'tell me';
  }
}

/** What each action needs to know about, to make sense. */
function fits(w: RuleWhen, t: RuleThen): boolean {
  if (t.type === 'ask') return w.type === 'payment';
  if (t.type === 'read') return w.type === 'unseen' || w.type === 'message' || w.type === 'payment';
  return true;
}

const make = (when: RuleWhen, then: RuleThen): RuleDraft => ({ when, then, whenSays: sayWhen(when), say: sayThen(then) });

/** Every way the sentence can be cut into "when" and "then". */
function* cuts(text: string): Generator<[string, string]> {
  const t = tidy(text).replace(/^(?:hey |ok |okay )?dex[\s,]+/i, '');
  const start = t.match(/^(?:when(?:ever)?|if|once|as soon as|every time|each time)\s+(.+)$/i);
  const body = start ? start[1] : t;
  for (const m of body.matchAll(/\s*,(?!\d)\s*(?:then\s+)?|\s+then\s+/gi)) yield [body.slice(0, m.index), body.slice(m.index! + m[0].length)];
  if (start) {
    // No comma: try the cut before every word.
    for (const m of body.matchAll(/\s+(?:and\s+)?(?=(?:ring|call|turn|switch|put|set|go|make|ask|read|tell|say|play|open|launch|start|remind|notify|alert|warn|let|mute|silence|vibrate|brief|give|wake|send|reply|text|message|pay)\b)/gi)) yield [body.slice(0, m.index), body.slice(m.index! + m[0].length)];
    return;
  }
  // "Ring loudly when Amma messages", "Turn on silent at 10 PM", "Every day at 7 read my day".
  for (const m of t.matchAll(/\s+(?:when(?:ever)?|if|once|as soon as|every time)\s+/gi)) yield [t.slice(m.index! + m[0].length), t.slice(0, m.index)];
  for (const m of t.matchAll(/\s+(?=(?:at\s+(?:\d|noon|midnight)|on\s+(?:week|sun|mon|tue|wed|thu|fri|sat)|every\s|each\s|daily\b))/gi)) yield [t.slice(m.index! + m[0].length), t.slice(0, m.index)];
  for (const m of t.matchAll(/\s+(?=(?:turn|switch|put|set|go|make|ring|read|tell|say|play|open|remind|mute|brief|give|wake|send|pay)\b)/gi)) yield [t.slice(0, m.index), t.slice(m.index! + m[0].length)];
}

export function parseRule(text: string): { rule: RuleDraft; problem?: undefined } | { rule?: undefined; problem: RuleProblem } {
  let problem: RuleProblem = 'form';
  for (const [a, b] of cuts(text)) {
    const when = parseWhenPart(a);
    const then = parseThenPart(b);
    if (when && then === 'never') return { problem: 'never' };
    if (when && then && fits(when, then as RuleThen)) return { rule: make(when, then as RuleThen) };
    if (when && problem !== 'then') problem = 'then';
    else if (then && problem === 'form') problem = 'when';
  }
  return { problem };
}

export function problemText(p: RuleProblem): string {
  if (p === 'never') return 'Dex never sends messages or money by itself. It can ring, tell you, read out, play, open an app, or change the sound.';
  if (p === 'then') return 'Dex can not do that part by itself yet. Try: ring loudly, turn on silent, tell me, play lofi, or open an app.';
  if (p === 'when') return 'Dex can not notice that yet. Try a person, a time, a payment, charging, the battery, headphones or your alarm.';
  return 'Say it like: when it is 10 pm, turn on silent.';
}

const same = (a: Pick<RuleDraft, 'whenSays' | 'say'>, b: Pick<RuleDraft, 'whenSays' | 'say'>) => a.whenSays === b.whenSays && a.say === b.say;

/** Good ones to add that are not there yet. `person`: someone who writes often. */
export function ruleIdeas(have: Rule[], person?: string): RuleDraft[] {
  const all = [
    ...(person ? [make({ type: 'unseen', who: person, minutes: 10 }, { type: 'ring' })] : []),
    make({ type: 'charging', after: '23:00' }, { type: 'dnd', on: true }),
    make({ type: 'payment', over: 2000 }, { type: 'ask' }),
    make({ type: 'alarm' }, { type: 'brief' }),
    make({ type: 'headphones' }, { type: 'play', query: 'lofi' }),
    make({ type: 'battery', below: 15 }, { type: 'tell', text: 'Charge your phone' }),
  ];
  const kinds = new Set(have.map(r => `${r.when.type}:${r.then.type}`));
  return all.filter(d => !have.some(r => same(r, d)) && !kinds.has(`${d.when.type}:${d.then.type}`));
}

const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "Last night, 11:20", "On Sunday, 9:15 am, 3 times in all", "Not needed yet". */
export function ruleLast(r: Rule, last: { at: number; count: number } | undefined, now = Date.now()): string {
  if (!r.on) return 'Off';
  if (!last) return r.id.startsWith('r') && now - Number(r.id.slice(1)) < 3600000 ? 'Just added' : 'Not needed yet';
  const d = new Date(last.at);
  const days = Math.round((midnight(now) - midnight(last.at)) / 86400000);
  const night = days === 1 && d.getHours() >= 19;
  const time = `${d.getHours() % 12 || 12}:${two(d.getMinutes())}${night ? '' : d.getHours() < 12 ? ' am' : ' pm'}`;
  const when = days <= 0 ? 'Today' : night ? 'Last night' : days === 1 ? 'Yesterday' : days < 7 ? `On ${DAY[d.getDay()]}` : `${days} days ago`;
  return `${when}, ${time}${last.count > 1 ? `, ${last.count} times in all` : ''}`;
}

// ---- Kept on the phone, where they are watched ------------------------------

let state: RulesState = { rules: [], history: {}, nudge: {} };
const listeners = new Set<() => void>();
const set = (next: Partial<RulesState>) => {
  state = { ...state, ...next };
  listeners.forEach(l => l());
};

export const RuleStore = {
  get: (): RulesState => state,
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  async load(): Promise<RulesState> {
    set(await DayNative.rules().catch(() => state));
    return state;
  },
  async add(d: RuleDraft): Promise<void> {
    if (state.rules.some(r => same(r, d))) return RuleStore.turn(state.rules.find(r => same(r, d))!.id, true);
    const next = [{ id: `r${Date.now()}`, on: true, ...d }, ...state.rules];
    set({ rules: next });
    await DayNative.saveRules(next);
  },
  async turn(id: string, on: boolean): Promise<void> {
    const next = state.rules.map(r => (r.id === id ? { ...r, on } : r));
    set({ rules: next });
    await DayNative.saveRules(next);
  },
  async remove(id: string): Promise<void> {
    const next = state.rules.filter(r => r.id !== id);
    set({ rules: next });
    await DayNative.saveRules(next);
  },
  async saveNudge(nudge: { on: boolean; who: string[]; minutes: number }): Promise<void> {
    set({ nudge });
    await DayNative.saveNudge(nudge);
  },
  /** For tests. */
  reset(): void {
    state = { rules: [], history: {}, nudge: {} };
  },
};

export const useRules = (): RulesState => useSyncExternalStore(RuleStore.subscribe, RuleStore.get, RuleStore.get);
