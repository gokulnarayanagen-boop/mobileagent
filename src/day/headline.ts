/** The sentence Today opens with, and the same said out loud. */
import type { Bill } from './bills';
import { dayTime, isOver, leftOver, soonTime, type PlanLine } from './dayPlan';
import { midnight, rupees } from './spending';
import { howLong, type WaitingPerson } from './waiting';

export type DayLink = 'people' | 'money' | 'plans';

/** A stretch of the sentence; with `to`, it can be tapped. */
export interface Piece {
  text: string;
  to?: DayLink;
}

export interface DayFacts {
  now: number;
  waiting: WaitingPerson[];
  bills: Bill[];
  /** Today's lines, done ones too. */
  plans: PlanLine[];
  firstDay?: boolean;
  /** Spent yesterday, in rupees. */
  spentYesterday?: number;
  spentToday?: number;
  weather?: { temp: number; desc: string } | null;
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
export const inWords = (n: number): string => WORDS[n] ?? String(n);
export const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export const partOfDay = (now: number): 'morning' | 'afternoon' | 'evening' => {
  const h = new Date(now).getHours();
  return h < 4 ? 'evening' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
};

const short = (name: string): string => name.split(/\s+/)[0];

function whoWaits(f: DayFacts, still = ''): Piece[] {
  const n = f.waiting.length;
  if (n === 0) return [{ text: f.firstDay ? 'no one is waiting yet' : 'no one is waiting' }];
  if (n === 1) return [{ text: short(f.waiting[0].name), to: 'people' }, { text: ` is ${still}waiting` }];
  if (n === 2) return [{ text: `${short(f.waiting[0].name)} and ${short(f.waiting[1].name)}`, to: 'people' }, { text: ` are ${still}waiting` }];
  return [{ text: `${inWords(n)} people`, to: 'people' }, { text: ` are ${still}waiting` }];
}

function billDue(f: DayFacts): Piece[] | null {
  const today = midnight(f.now);
  const b = f.bills.find(x => x.dueDay <= midnight(f.now, 1));
  if (!b) return null;
  const when = b.dueDay === today ? (new Date(f.now).getHours() < 17 ? 'today' : 'tonight') : 'tomorrow';
  return [{ text: 'the ' }, { text: b.name.charAt(0).toLowerCase() + b.name.slice(1), to: 'money' }, { text: ` ${b.ends ? 'ends' : 'is due'} ${when}` }];
}

/** "Gym" inside a sentence, with the user's own capitals kept for names: "dentist", but "Ravi's party". */
export const inSentence = (what: string): string => (/^[A-Z][a-z]+(?:\s[a-z]|$)/.test(what) ? what.charAt(0).toLowerCase() + what.slice(1) : what);

function nextPlan(f: DayFacts): Piece[] | null {
  const timed = f.plans.filter(p => p.timed && !p.done && p.kind !== 'bill');
  const next = timed.find(p => p.at > f.now);
  if (!next) return null;
  const first = !f.plans.some(p => p.timed && p.kind !== 'bill' && p.at <= f.now);
  const kind = next.what.match(/^(?:\w+\s+)?(call|meeting|interview|class|exam|appointment)\b/i)?.[1].toLowerCase();
  const at: Piece = { text: `at ${soonTime(next.at, f.now)}`, to: 'plans' };
  if (kind || next.what.length > 22) return [{ text: `your ${first ? 'first' : 'next'} ${kind ?? 'plan'} is ` }, at];
  return [{ text: `${inSentence(next.what)} is ` }, at];
}

function join(clauses: Piece[][]): Piece[] {
  const out: Piece[] = [];
  clauses.forEach((c, i) => {
    if (i > 0) out.push({ text: i === clauses.length - 1 ? ' and ' : ', ' });
    out.push(...c);
  });
  if (out[0]) out[0] = { ...out[0], text: cap(out[0].text) };
  return [...out, { text: '.' }];
}

/** "Morning. Three people are waiting, the power bill is due tonight and your first call is at 11." */
export function dayHeadline(f: DayFacts): Piece[] {
  const clauses = [whoWaits(f), billDue(f), nextPlan(f)].filter((c): c is Piece[] => !!c);
  const quiet = clauses.length === 1 && f.waiting.length === 0;
  if (quiet) {
    const left = f.plans.filter(p => !p.done && !isOver(p, f.now)).length;
    clauses.push(left ? [{ text: left === 1 ? 'one thing' : `${inWords(left)} things`, to: 'plans' }, { text: ` ${left === 1 ? 'is' : 'are'} left to do` }] : [{ text: 'nothing', to: 'plans' }, { text: ' is planned' }]);
  }
  return [{ text: `${cap(partOfDay(f.now))}. ` }, ...join(clauses)];
}

/** "Good work. No one is waiting, and you finished four of six." */
export function eveningHeadline(f: DayFacts): Piece[] {
  const done = f.plans.filter(p => p.done || isOver(p, f.now)).length;
  const total = done + leftOver(f.plans, f.now).length;
  const clauses: Piece[][] = [whoWaits(f, f.waiting.length ? 'still ' : '')];
  const bill = f.bills.find(b => b.dueDay === midnight(f.now));
  if (bill) clauses.push([{ text: 'the ' }, { text: bill.name.charAt(0).toLowerCase() + bill.name.slice(1), to: 'money' }, { text: ` ${bill.ends ? 'ends' : 'is due'} tonight` }]);
  if (total && !done) clauses.push([{ text: total === 1 ? 'one thing' : `${inWords(total)} things`, to: 'plans' }, { text: total === 1 ? ' is left over' : ' are left over' }]);
  else if (total) clauses.push(done === total ? [{ text: 'you finished ' }, { text: total === 1 ? 'the one thing you planned' : `all ${inWords(total)} things`, to: 'plans' }] : [{ text: 'you finished ' }, { text: `${inWords(done)} of ${inWords(total)}`, to: 'plans' }]);
  const good = f.waiting.length === 0 && done * 2 >= total;
  return [{ text: good ? 'Good work. ' : 'Evening. ' }, ...join(clauses)];
}

export const plainText = (pieces: Piece[]): string => pieces.map(p => p.text).join('');

/** What "Listen" says: the headline, then the details behind it. */
export function spokenDay(f: DayFacts, evening = false): string {
  const parts = [plainText(evening ? eveningHeadline(f) : dayHeadline(f)).replace(/^(Morning|Afternoon|Evening)\./, (_m, w: string) => `Good ${w.toLowerCase()}.`)];
  if (f.weather && !evening) parts.push(`It is ${Math.round(f.weather.temp)} degrees, ${f.weather.desc}.`);
  for (const p of f.waiting.slice(0, 4)) {
    const text = p.says.length > 140 ? `${p.says.slice(0, 137)}…` : p.says;
    parts.push(`${short(p.name)}, on ${p.app === 'SMS' ? 'S M S' : p.app}, ${howLong(p.at, f.now, true)}: ${text}${/[.?!…]$/.test(text) ? '' : '.'}`);
  }
  const list = (name: string, lines: PlanLine[]) => {
    if (lines.length) parts.push(`${name}: ${lines.slice(0, 5).map(p => (p.timed && p.at > f.now ? `${p.what} at ${dayTime(p.at)}` : p.what)).join(', ')}.`);
  };
  const open = f.plans.filter(p => !p.done && p.kind !== 'bill');
  if (evening) {
    list('Left over', leftOver(f.plans, f.now));
    list('Still tonight', open.filter(p => p.timed && p.at > f.now));
  } else {
    list('Your day', open.filter(p => !p.timed || p.at > f.now));
  }
  if (evening && f.spentToday) parts.push(`You spent ${rupees(f.spentToday)} today.`);
  if (!evening && f.spentYesterday) parts.push(`Yesterday you spent ${rupees(f.spentYesterday)}.`);
  return parts.join(' ');
}

/** How long that takes to say, to the nearest five seconds. */
export const speakingSeconds = (text: string): number => Math.max(5, Math.round(text.split(/\s+/).length / 2.6 / 5) * 5);
