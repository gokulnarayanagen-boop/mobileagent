/**
 * Questions the phone answers itself, instantly and offline: the time, the
 * date, the day. No search, no model.
 */

export interface TimeQuestion {
  kind: 'time' | 'date' | 'day';
  /** "what time is it in London" → "London" (needs the internet for its time zone). */
  place?: string;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function parseTimeQuestion(prompt: string): TimeQuestion | null {
  const p = prompt.trim().replace(/[?.!]+$/, '');
  const placeMatch = p.match(/\btime\b(?:\s+(?:is\s+it|it\s+is|now|right\s+now))?\s+(?:in|at)\s+([A-Za-z][A-Za-z .'-]{1,40})$/i);
  const asksTime =
    /\bwhat\s+time\s+is\s+it\b/i.test(p) ||
    /\bwhat\s+time\s+it\s+is\b/i.test(p) ||
    /\bwhat(?:'s|\s+is)\s+the\s+time\b/i.test(p) ||
    /\b(?:current|exact|present)\s+time\b/i.test(p) ||
    /\btell\s+me\s+(?:the\s+)?time\b/i.test(p) ||
    /\btime\s+(?:now|right\s+now)\b/i.test(p) ||
    /^(?:the\s+)?time$/i.test(p);
  if (asksTime || placeMatch) {
    const place = placeMatch?.[1]?.replace(/\s+(?:now|right now|currently)$/i, '').trim();
    return place && !/^(?:the|my|this)$/i.test(place) ? { kind: 'time', place } : { kind: 'time' };
  }
  if (
    /\bwhat(?:'s|\s+is)\s+(?:the\s+|today'?s\s+)?date\b/i.test(p) ||
    /\btoday'?s\s+date\b/i.test(p) ||
    /\bwhat\s+date\s+is\s+(?:it|today)\b/i.test(p)
  ) {
    return { kind: 'date' };
  }
  if (/\b(?:what|which)\s+day\s+is\s+(?:it|today)\b/i.test(p) || /^what\s+day\s+is\s+it\b/i.test(p)) {
    return { kind: 'day' };
  }
  return null;
}

function clock(d: Date): string {
  const h = d.getHours();
  return `${h % 12 === 0 ? 12 : h % 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

function longDate(d: Date): string {
  return `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** "It's 12:31 PM on Thursday, 10 December 2026." */
export function describeTime(q: TimeQuestion, now = new Date()): string {
  if (q.kind === 'date') return `Today is ${longDate(now)}.`;
  if (q.kind === 'day') return `It's ${WEEKDAYS[now.getDay()]} today (${now.getDate()} ${MONTHS[now.getMonth()]}).`;
  return `It's **${clock(now)}** on ${longDate(now)}.`;
}

/**
 * The time somewhere else, from its UTC offset: "In London it's 7:01 AM
 * (Thursday), 5 h 30 min behind you."
 */
export function describeTimeElsewhere(place: string, offsetSeconds: number, now = new Date()): string {
  const there = new Date(now.getTime() + (offsetSeconds + now.getTimezoneOffset() * 60) * 1000);
  const diffMin = Math.round(offsetSeconds / 60 + now.getTimezoneOffset());
  const abs = Math.abs(diffMin);
  const gap = abs === 0 ? 'the same time as you' : `${Math.floor(abs / 60)} h${abs % 60 ? ` ${abs % 60} min` : ''} ${diffMin > 0 ? 'ahead of' : 'behind'} you`;
  const sameDay = there.getDate() === now.getDate();
  return `In **${place}** it's **${clock(there)}**${sameDay ? '' : ` on ${WEEKDAYS[there.getDay()]}`}, ${gap}.`;
}
