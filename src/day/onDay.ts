/** A day said in words, also months or years away: "on Friday", "in 2 months", "12 March 2027", "12/03/27". */
import { digits } from '../agent/Numbers';
import { midnight } from './spending';

const MON = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEK = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WEEKDAY = '(sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?';
const LEAD = String.raw`\b(?:(?:by|on|before|till|until|from|in|this|is|expires?|due)\s+)*(?:the\s+)?`;

export interface SaidDay {
  /** Midnight of that day. */
  day: number;
  /** The words without it. */
  rest: string;
  /** "March 2027": only the month was said, so it is that month's last day. */
  month?: boolean;
}

/** That many months on, on the same date or the month's last one: 31 January + 1 → 28 February. */
export function addMonths(day: number, months: number): number {
  const d = new Date(day);
  const last = new Date(d.getFullYear(), d.getMonth() + months + 1, 0).getDate();
  return new Date(d.getFullYear(), d.getMonth() + months, Math.min(d.getDate(), last)).getTime();
}

const yearOf = (y: string | undefined): number | null => (y ? Number(y.length === 2 ? `20${y}` : y) : null);

function dated(d: number, month: number, year: number | null, now: number): number | null {
  if (d < 1 || d > 31 || month < 0 || month > 11) return null;
  const at = new Date(year ?? new Date(now).getFullYear(), month, d);
  if (at.getDate() !== d) return null;
  // Without a year: the next one to come.
  if (year === null && at.getTime() < midnight(now)) at.setFullYear(at.getFullYear() + 1);
  return at.getTime();
}

const monthOf = (word: string): number => MONTHS.indexOf(word.slice(0, 3).toLowerCase());

/** The first day said in the text; null when there is none. */
export function saidDay(input: string, now = Date.now()): SaidDay | null {
  const text = digits(input).replace(/\s+/g, ' ');
  const today = midnight(now);
  /** A full date that is not in the calendar, like 31 February, is no day at all. */
  const wrong = 'wrong';
  const tries: Array<[RegExp, (m: RegExpMatchArray) => number | null | typeof wrong, boolean?]> = [
    [/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/, m => dated(Number(m[3]), Number(m[2]) - 1, Number(m[1]), now)],
    // Day first, as in India; 03/25/2027 can only be the other way round.
    [/\b(\d{1,2})\s?[/.-]\s?(\d{1,2})\s?[/.-]\s?(20\d{2}|\d{2})\b/, m => dated(Number(m[1]), Number(m[2]) - 1, yearOf(m[3]), now) ?? dated(Number(m[2]), Number(m[1]) - 1, yearOf(m[3]), now)],
    [new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+(?:of\s+)?(${MON})\b(?:[\s,'’-]+(20\d{2}|\d{2}(?!\d|\s?(?:am|pm|:))))?`, 'i'), m => dated(Number(m[1]), monthOf(m[2]), yearOf(m[3]), now) ?? wrong],
    [new RegExp(String.raw`\b(${MON})\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\b(?!:)(?:,?\s+(20\d{2}))?`, 'i'), m => dated(Number(m[2]), monthOf(m[1]), yearOf(m[3]), now)],
    [new RegExp(String.raw`\b(${MON})[\s,'’/-]+(20\d{2})\b`, 'i'), m => new Date(Number(m[2]), monthOf(m[1]) + 1, 0).getTime(), true],
    [/\b(0?[1-9]|1[0-2])\s?\/\s?(20\d{2})\b/, m => new Date(Number(m[2]), Number(m[1]), 0).getTime(), true],
    [/\b(?:(?:in|after|within|another)\s+)?(\d{1,2})\s+and\s+(?:a\s+)?half\s+years?\b(?!\s+(?:ago|old|back))/i, m => addMonths(today, Number(m[1]) * 12 + 6)],
    [/\b(?:(?:in|after|within|another)\s+)?(\d{1,3}|an?|a couple of|a few|half an?)\s+(days?|weeks?|months?|years?|yrs?)(?:\s+and\s+(a\s+half|(\d{1,2})\s+months?))?(?:\s*['’]?\s*(?:time|from\s+(?:now|today)|later))?\b(?!\s+(?:ago|old|back|before))/i, m => {
      const half = /^half/i.test(m[1]);
      const n = half ? 0.5 : /^\d/.test(m[1]) ? Number(m[1]) : /couple/i.test(m[1]) ? 2 : /few/i.test(m[1]) ? 3 : 1;
      const more = m[3] ? (m[4] ? Number(m[4]) : 6) : 0;
      if (/^d/i.test(m[2])) return midnight(today, n);
      if (/^w/i.test(m[2])) return midnight(today, Math.round(n * 7));
      return /^m/i.test(m[2]) ? (half ? midnight(today, 15) : addMonths(today, n)) : addMonths(today, Math.round(n * 12) + more);
    }],
    [/\b(?:the\s+)?day\s+after\s+tomorrow\b/i, () => midnight(today, 2)],
    [/\b(?:tomorrow|tmrw|tmr)(?:\s+(?:morning|afternoon|evening|night))?\b/i, () => midnight(today, 1)],
    [/\b(?:today|tonight|this\s+evening)\b/i, () => today],
    [new RegExp(String.raw`${LEAD}(?:next\s+)?${WEEKDAY}\b(?:\s+(?:morning|afternoon|evening|night))?`, 'i'), m => {
      const gap = (WEEK.indexOf(m[1].slice(0, 3).toLowerCase()) - new Date(now).getDay() + 7) % 7 || 7;
      return midnight(today, gap);
    }],
    [/\b(?:this\s+|the\s+)?weekend\b/i, () => midnight(today, (6 - new Date(now).getDay() + 7) % 7)],
    [/\b(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\b(?:\s+(?:of\s+)?(this|next)\s+month)?/i, m => {
      const from = m[2]?.toLowerCase() === 'next' ? addMonths(today - (new Date(now).getDate() - 1) * 86400000 + 43200000, 1) : now;
      const d = new Date(from);
      const at = new Date(d.getFullYear(), d.getMonth(), Number(m[1]));
      if (at.getDate() !== Number(m[1])) return null;
      return at.getTime() < today ? addMonths(at.getTime(), 1) : at.getTime();
    }],
    [/\bnext\s+week\b/i, () => midnight(today, 7)],
    [/\b(?:the\s+)?(?:end\s+of\s+(?:the\s+|this\s+)?month|month\s?-?\s?end)\b/i, () => new Date(new Date(now).getFullYear(), new Date(now).getMonth() + 1, 0).getTime()],
    [/\b(?:the\s+)?end\s+of\s+(?:the\s+|this\s+)?year\b/i, () => new Date(new Date(now).getFullYear(), 11, 31).getTime()],
    [/\bnext\s+month\b/i, () => addMonths(today, 1)],
    [/\bnext\s+year\b/i, () => addMonths(today, 12)],
  ];
  for (const [re, read, month] of tries) {
    const m = text.match(re);
    const day = m ? read(m) : null;
    if (day === wrong) return null;
    if (m === null || day === null || Number.isNaN(day)) continue;
    const at = m.index ?? 0;
    const before = text.slice(0, at).replace(/\s*\b(?:by|on|before|till|until|from|in|this|the)\s*$/i, ' ');
    const rest = `${before} ${text.slice(at + m[0].length)}`.replace(/\s+/g, ' ').trim();
    return { day, rest, ...(month ? { month: true } : null) };
  }
  return null;
}

/** Only a date written in full, with its year: what stands on a bill or a card. */
export function fullDate(text: string): number | null {
  const at = (d: string, month: number, y: string): number | null => dated(Number(d), month, yearOf(y), 0);
  const word = text.match(new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?[\s./-]*(${MON})[\s.,'’/-]*(20\d{2}|\d{2})\b`, 'i'));
  if (word) return at(word[1], monthOf(word[2]), word[3]);
  const back = text.match(new RegExp(String.raw`\b(${MON})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b`, 'i'));
  if (back) return at(back[2], monthOf(back[1]), back[3]);
  const iso = text.match(/\b(20\d{2})\s?[-/.]\s?(\d{1,2})\s?[-/.]\s?(\d{1,2})(?!\d)/);
  if (iso) return at(iso[3], Number(iso[2]) - 1, iso[1]);
  const n = text.match(/(?<![\d/.-])(\d{1,2})\s?([-/.])\s?(\d{1,2})\s?\2\s?(20\d{2}|\d{2})(?![\d/-]|\.\d)/);
  return n ? at(n[1], Number(n[3]) - 1, n[4]) ?? at(n[3], Number(n[1]) - 1, n[4]) : null;
}

/** Every full date in a line: "12/03/2017  11/03/2027". */
export function fullDates(line: string): number[] {
  const out: number[] = [];
  const one = new RegExp(String.raw`\b\d{1,2}(?:st|nd|rd|th)?[\s./-]*(?:${MON})[\s.,'’/-]*(?:20\d{2}|\d{2})\b|\b(?:${MON})\s+\d{1,2}(?:st|nd|rd|th)?,?\s+20\d{2}\b|(?<![\d/.-])\d{1,4}\s?[-/.]\s?\d{1,2}\s?[-/.]\s?\d{2,4}(?![\d/-])`, 'gi');
  for (const m of line.matchAll(one)) {
    const d = fullDate(m[0]);
    if (d !== null) out.push(d);
  }
  return out;
}

const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "12 March 2027". */
export const longDate = (day: number): string => `${new Date(day).getDate()} ${MONTH[new Date(day).getMonth()]} ${new Date(day).getFullYear()}`;

/** "today", "tomorrow", "Friday 25 December", "12 March 2027". */
export function dayWords(day: number, now = Date.now()): string {
  const days = Math.round((midnight(day) - midnight(now)) / 86400000);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  const d = new Date(day);
  const date = `${d.getDate()} ${MONTH[d.getMonth()]}`;
  if (days > 0 && days < 14) return `${LONG[d.getDay()]} ${date}`;
  return d.getFullYear() === new Date(now).getFullYear() && Math.abs(days) < 300 ? date : `${date} ${d.getFullYear()}`;
}

/** "in 12 days", "in 3 weeks", "in 5 months", "2 days ago". */
export function howFar(day: number, now = Date.now()): string {
  const days = Math.round((midnight(day) - midnight(now)) / 86400000);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  const n = Math.abs(days);
  const [count, unit] = n < 21 ? [n, 'day'] : n < 60 ? [Math.round(n / 7), 'week'] : n < 720 ? [Math.round(n / 30.4), 'month'] : [Math.round(n / 365), 'year'];
  const said = `${count} ${unit}${count === 1 ? '' : 's'}`;
  return days > 0 ? `in ${said}` : `${said} ago`;
}
