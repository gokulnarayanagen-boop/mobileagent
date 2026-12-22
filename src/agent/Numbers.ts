/**
 * Numbers, lengths of time and clock times the way people say them:
 * "forty percent", "two hundred rupees", "half an hour", "one hour thirty",
 * "half past six", "6.30 am", "five forty five in the evening".
 *
 * Speech is written down in many ways, so every request reader goes through
 * here instead of each one knowing a few of them.
 */

const SMALL: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const SCALES: Record<string, number> = {
  hundred: 100, thousand: 1000, lakh: 100000, lakhs: 100000, lac: 100000, crore: 10000000, crores: 10000000,
};

const NUMBER_WORD = [...Object.keys(SMALL), ...Object.keys(TENS), ...Object.keys(SCALES)].join('|');
const RUN_RE = new RegExp(
  `\\b(?:(?:\\d+(?:\\.\\d+)?|an?)\\s+(?=(?:${Object.keys(SCALES).join('|')})\\b))?(?:${NUMBER_WORD})(?:(?:[\\s-]+|\\s+and\\s+)(?:${NUMBER_WORD}))*\\b`,
  'gi',
);
/** A lone "one" is a word ("the first one") unless something to count follows. */
const COUNTED =
  /^[\s-]*(?:%|per\s?cent|percent|(?:and\s+a\s+half\s+)?(?:h|hr|hour|m|min|minute|s|sec|second|day|week|month|year)s?\b|a\.?m\b|p\.?m\b|o['’]?\s?clock|rupees?|rs\b|₹|lakh|crore)/i;
const COUNTS = /(?:\b(?:at|by|for|around|about|to|number|option|video|page|room|platform)|[+\-*/×÷=]|\b(?:plus|minus|times|by|into|over))\s*$/i;

function readRun(run: string): string {
  const words = run.toLowerCase().split(/[\s-]+/).filter(w => w && w !== 'and');
  const out: number[] = [];
  let total = 0;
  let group: number | null = null;
  let afterScale = false;
  const flush = () => {
    if (group !== null || total > 0) out.push(total + (group ?? 0));
    total = 0;
    group = null;
    afterScale = false;
  };
  for (const w of words) {
    if (/^\d/.test(w)) {
      flush();
      group = Number(w);
    } else if (w === 'a' || w === 'an') {
      flush();
      group = 1;
    } else if (w in SMALL) {
      const n = SMALL[w];
      const tens: number = group === null ? 0 : group % 100;
      if (group !== null && n > 0 && n < 10 && tens >= 20 && tens % 10 === 0) group += n;
      else if (group !== null && afterScale && tens === 0) group += n;
      else {
        flush();
        group = n;
      }
      afterScale = false;
    } else if (w in TENS) {
      if (group !== null && afterScale && group % 100 === 0) group += TENS[w];
      else {
        flush();
        group = TENS[w];
      }
      afterScale = false;
    } else {
      const scale = SCALES[w];
      if (scale === 100) group = (group ?? 1) * 100;
      else {
        total += (group || 1) * scale;
        group = 0;
      }
      afterScale = true;
    }
  }
  flush();
  return out.map(n => String(Number(n.toFixed(4)))).join(' ');
}

/** "forty percent" → "40 percent", "three thousand six hundred" → "3600", "six thirty" → "6 30". */
export function digits(text: string): string {
  return text.replace(RUN_RE, (run: string, offset: number, all: string) => {
    if (/^(?:one|an?|hundred|thousand|lakhs?|lac|crores?)$/i.test(run)) {
      const after = all.slice(offset + run.length);
      const before = all.slice(0, offset);
      if (!/^one$/i.test(run)) return run;
      if (!COUNTED.test(after) && !(COUNTS.test(before) && !/^\s+(?:of|more|by|thing|person|day)\b/i.test(after))) return run;
    }
    return readRun(run);
  });
}

/** "forty percent", "40 per cent" → "40%". */
export function percents(text: string): string {
  return digits(text)
    .replace(/(\d)\s*(?:per\s?cent|percentage)\b/gi, '$1%')
    // "the volume to 40" is often heard as "the volume 240%".
    .replace(/\b(volume|brightness|sound)\s+2(\d{2})\s*%/gi, '$1 to $2%')
    .replace(/\b(volume|brightness|sound)\s+2(\d0)$/gi, '$1 to $2');
}

// ---------------------------------------------------------------- lengths of time

const UNIT = '(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)';
const PART_RE = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*-?\\s*${UNIT}\\b`, 'gi');

/** Every way of saying a length of time, as "90 minutes". */
function plainLengths(text: string): string {
  return digits(
    text
      .replace(/\b([a-z]+|\d+)\s+and\s+(?:a\s+)?half\s+(hour|minute|second)s?\b/gi, (m, n: string, u: string) => {
        const whole = /^an?$/i.test(n) ? '1' : digits(`${n} ${u}s`).split(' ')[0];
        return /^\d+$/.test(whole) ? `${whole}.5 ${u}` : m;
      })
      .replace(/\bhalf\s*-?\s*(?:an?\s+)?(hour|minute)s?\b/gi, (_m, u: string) => (/^h/i.test(u) ? '30 minutes' : '30 seconds'))
      .replace(/\b(?:a\s+)?quarter\s+(?:of\s+)?an?\s+hour\b/gi, '15 minutes')
      .replace(/\ba\s+(?:couple|couple\s+of)\s+(?:of\s+)?(minutes|hours|seconds)\b/gi, '2 $1')
      .replace(/\ban?\s+(hour|minute|second)\s+and\s+(?:a\s+)?half\b/gi, '1.5 $1')
      .replace(/\ban?\s+(hour|minute|second)\b(?!\s+hand)/gi, '1 $1'),
  )
    .replace(/(\d+)\s+(hour|minute|second)s?\s+and\s+(?:a\s+)?half\b/gi, '$1.5 $2')
    // "one hour thirty" = an hour and thirty minutes.
    .replace(/(\d+)\s*(?:hours?|hrs?|h)\s+(?:and\s+)?(\d{1,2})(?!\s*[\d:.%]|\s*(?:h|hr|hour|m|min|minute|s|sec|second|am|pm|a\.m|p\.m)s?\b)/gi, '$1 hour $2 minutes');
}

export interface Duration {
  seconds: number;
  /** "1h 30m", "15m", "45s". */
  label: string;
  /** "1 hour 30 minutes": for sentences and reading aloud. */
  words: string;
  /** What is left of the text once the length is taken out. */
  rest: string;
}

export function durationWords(seconds: number): { label: string; words: string } {
  const total = Math.max(1, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const say = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  return {
    label: [h && `${h}h`, m && `${m}m`, s && `${s}s`].filter(Boolean).join(' '),
    words: [h && say(h, 'hour'), m && say(m, 'minute'), s && say(s, 'second')].filter(Boolean).join(' '),
  };
}

/** The length of time in a request, however it was said; null when there is none. */
export function parseDuration(text: string): Duration | null {
  const plain = plainLengths(text);
  let seconds = 0;
  let found = false;
  const rest = plain.replace(PART_RE, (_m, n: string, unit: string) => {
    const u = unit.toLowerCase();
    seconds += Number(n) * (u.startsWith('h') ? 3600 : u.startsWith('m') ? 60 : 1);
    found = true;
    return ' ';
  });
  if (!found || seconds < 1 || seconds > 48 * 3600) return null;
  return {
    seconds: Math.round(seconds),
    ...durationWords(seconds),
    rest: rest.replace(/\s+/g, ' ').trim(),
  };
}

// ---------------------------------------------------------------- clock times

const HOUR = '(1[0-2]|0?[1-9])';
/** Words that come right before a clock time. */
const BEFORE = '(?:at|by|for|around|about|before|after|till|until|from|to|up|alarm|morning|evening|afternoon|night|tonight|today|tomorrow|@)';
const HALF_OF_DAY = '(?:a\\.?\\s?m\\b\\.?|p\\.?\\s?m\\b\\.?|in\\s+the\\s+(?:early\\s+)?(?:morning|afternoon|evening|night)|at\\s+night|o[\'’]?\\s?clock)';

const two = (n: number | string) => String(n).padStart(2, '0');

/** Every way of saying a clock time, as "6:30" or "6:30 pm". Other text is left alone. */
export function clockTimes(text: string): string {
  let t = ` ${text} `
    .replace(/\b([a-z]+)\s+(?:oh|o)\s+(one|two|three|four|five|six|seven|eight|nine)\b/gi, (m, h: string, x: string) =>
      h.toLowerCase() in SMALL ? `${SMALL[h.toLowerCase()]}:0${SMALL[x.toLowerCase()]}` : m,
    );
  // Number words only where they tell the time, so "call the two plumbers" stays as said.
  const clockWord = `(?:${Object.keys(SMALL).join('|')}|${Object.keys(TENS).join('|')})`;
  const run = `${clockWord}(?:[\\s-]+${clockWord}){0,2}`;
  t = t
    .replace(new RegExp(`\\b((?:half|quarter|${run}|\\d{1,2})(?:\\s+minutes?)?\\s+(?:past|to)\\s+)(${run})\\b`, 'gi'), (_m, a: string, b: string) => `${digits(`${a}`)}${digits(b)}`.replace(/\bone\b/gi, '1'))
    .replace(new RegExp(`\\b(${BEFORE}\\s+)(${run})(?!\\s*(?:%|per\\s?cent|percent|rupees?|rs\\b|people|days?|weeks?|months?|hundred|thousand|lakhs?))\\b`, 'gi'), (_m, a: string, b: string) => `${a}${digits(b).replace(/^one$/i, '1')}`)
    .replace(new RegExp(`\\b(${run})(\\s*${HALF_OF_DAY})`, 'gi'), (_m, a: string, b: string) => `${digits(a).replace(/^one$/i, '1')}${b}`);

  t = t
    // "half past 6", "quarter to 7", "10 past 9"
    .replace(new RegExp(`\\bhalf\\s+past\\s+${HOUR}\\b`, 'gi'), (_m, h: string) => `${h}:30`)
    .replace(new RegExp(`\\b(?:a\\s+)?quarter\\s+past\\s+${HOUR}\\b`, 'gi'), (_m, h: string) => `${h}:15`)
    .replace(new RegExp(`\\b(?:a\\s+)?quarter\\s+to\\s+${HOUR}\\b`, 'gi'), (_m, h: string) => `${Number(h) === 1 ? 12 : Number(h) - 1}:45`)
    .replace(new RegExp(`\\b(5|10|20|25)(?:\\s+minutes?)?\\s+past\\s+${HOUR}\\b`, 'gi'), (_m, m: string, h: string) => `${h}:${two(m)}`)
    .replace(
      new RegExp(`\\b((?:at|by|for|around|before)\\s+)(5|10|20|25)(?:\\s+minutes?)?\\s+to\\s+${HOUR}\\b`, 'gi'),
      (_m, lead: string, m: string, h: string) => `${lead}${Number(h) === 1 ? 12 : Number(h) - 1}:${two(60 - Number(m))}`,
    )
    // "7 o'clock"
    .replace(new RegExp(`\\b${HOUR}\\s*o['’]?\\s?clock\\b`, 'gi'), (_m, h: string) => `${h}:00`)
    // "6.30 am", "6 30 am", "at 6.30", "at 6 30", "alarm for 5 45"
    .replace(new RegExp(`\\b(\\d{1,2})(?:[.\\s]|\\s?[:.]\\s?)([0-5]\\d)(?=\\s*${HALF_OF_DAY})`, 'gi'), '$1:$2')
    .replace(new RegExp(`\\b(${BEFORE}\\s+)(\\d{1,2})(?:\\s?[.:]\\s?|\\s)([0-5]\\d)\\b(?!\\s*(?:%|per\\s?cent|percent|rupees?|rs\\b|min|minute|people|km|kg))`, 'gi'), '$1$2:$3')
    // "630 am", "at 1130"
    .replace(new RegExp(`\\b${HOUR}([0-5]\\d)(?=\\s*(?:a\\.?m|p\\.?m|in\\s+the\\s))`, 'gi'), '$1:$2')
    .replace(new RegExp(`\\b((?:at|by|alarm\\s+for)\\s+)${HOUR}([0-5]\\d)\\b(?!\\s*(?:%|rupees?|rs\\b|km|kg))`, 'gi'), '$1$2:$3')
    // "6:30 in the morning", "9 at night"
    .replace(/\b(\d{1,2}(?::\d{2})?)\s+(?:in\s+the\s+|early\s+)?(?:early\s+)?morning\b/gi, '$1 am')
    .replace(/\b(\d{1,2}(?::\d{2})?)\s+(?:in\s+the\s+)?(?:afternoon|evening)\b/gi, '$1 pm')
    .replace(/\b(\d{1,2})(:\d{2})?\s+(?:in\s+the\s+|at\s+)night\b/gi, (_m, h: string, m = '') => {
      const n = Number(h);
      return `${h}${m} ${n === 12 || n <= 4 ? 'am' : 'pm'}`;
    })
    .replace(/(\d)\s*a\.?\s?m\b\.?/gi, '$1 am')
    .replace(/(\d)\s*p\.?\s?m\b\.?/gi, '$1 pm')
    .replace(/\bmidnight\b/gi, '12 am');
  return t.replace(/\s+/g, ' ').trim();
}

export interface ClockTime {
  /** As said: 1–12, or 0–23 when said that way. */
  hour: number;
  minute: number;
  half: 'am' | 'pm' | null;
}

/** The clock time in a request; null when none was said. */
export function parseClock(text: string): ClockTime | null {
  const t = clockTimes(text);
  const m =
    t.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i) ??
    t.match(/\b(\d{1,2}):(\d{2})\b/) ??
    t.match(new RegExp(`\\b(?:at|by|for|around|about|up|alarm|morning|evening|afternoon|night|tonight|tomorrow|today)\\s+(\\d{1,2})\\b(?!\\s*(?:[%\\d]|h|hr|hour|m|min|minute|s|sec|second|day|week|month)s?\\b)`, 'i')) ??
    t.match(/^(\d{1,2})$/);
  if (!m) return /\b(?:noon|midday)\b/i.test(t) ? { hour: 12, minute: 0, half: 'pm' } : null;
  const hour = Number(m[1]);
  const minute = m[2] ? Number(m[2]) : 0;
  const said = m[3]?.toLowerCase() as 'am' | 'pm' | undefined;
  if (hour > 23 || minute > 59) return null;
  if (said) return { hour, minute, half: hour > 12 ? null : said };
  const part = /\bmorning\b/i.test(t)
    ? 'am'
    : /\b(?:evening|afternoon)\b/i.test(t)
      ? 'pm'
      : /\b(?:to)?night\b/i.test(t)
        ? hour === 12 || hour <= 4 ? 'am' : 'pm'
        : null;
  return { hour, minute, half: hour > 12 || hour === 0 ? null : part };
}

/** "6:30 PM" */
export function clockLabel(hour24: number, minute: number): string {
  const h = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${h}:${two(minute)} ${hour24 < 12 ? 'AM' : 'PM'}`;
}
