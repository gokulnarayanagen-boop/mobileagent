/**
 * Understands everyday time phrases for reminders and calendar questions,
 * without needing an AI model: "remind me to call Mom at 7",
 * "in 20 minutes", "tomorrow morning", "every Monday at 9", "on Friday".
 */

export type RepeatKind = 'none' | 'daily' | 'weekdays' | 'weekly';

export interface ParsedReminder {
  title: string;
  dueAt: number;
  repeat: RepeatKind;
  /** False when no time was given and a default was picked. */
  hadTime: boolean;
}

const WEEKDAYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const WORD_NUMBERS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  ten: 10,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  'forty-five': 45,
};

export const REMINDER_INTENT =
  /\b(remind me|set (?:a |an )?reminder|add (?:a )?reminder|create (?:a )?reminder|reminder (?:to|for|at))\b/i;

export function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function formatTime(ms: number): string {
  const d = new Date(ms);
  let h = d.getHours();
  const m = d.getMinutes();
  const ampm = h >= 12 ? 'PM' : 'AM';
  h %= 12;
  if (h === 0) h = 12;
  return `${h}:${String(m).padStart(2, '0')} ${ampm}`;
}

export function dayLabel(ms: number, now = new Date()): string {
  const day = startOfDay(new Date(ms)).getTime();
  const today = startOfDay(now).getTime();
  const diff = Math.round((day - today) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  const d = new Date(ms);
  return `${WEEKDAY_SHORT[d.getDay()]}, ${d.getDate()} ${MONTH_SHORT[d.getMonth()]}`;
}

export function whenLabel(ms: number, now = new Date()): string {
  return `${dayLabel(ms, now)} · ${formatTime(ms)}`;
}

export function longDayLabel(ms: number): string {
  const d = new Date(ms);
  const months = [
    'JANUARY',
    'FEBRUARY',
    'MARCH',
    'APRIL',
    'MAY',
    'JUNE',
    'JULY',
    'AUGUST',
    'SEPTEMBER',
    'OCTOBER',
    'NOVEMBER',
    'DECEMBER',
  ];
  return `${WEEKDAYS[d.getDay()].toUpperCase()}, ${d.getDate()} ${months[d.getMonth()]}`;
}

export function repeatLabel(r: RepeatKind | undefined): string {
  switch (r) {
    case 'daily':
      return 'Every day';
    case 'weekdays':
      return 'Weekdays';
    case 'weekly':
      return 'Every week';
    default:
      return 'Once';
  }
}

function parseNumberWord(w: string): number | null {
  if (/^\d+$/.test(w)) return parseInt(w, 10);
  return WORD_NUMBERS[w.toLowerCase()] ?? null;
}

interface Extracted {
  text: string;
  dayOffset: number | null;
  weekday: number | null;
  hour: number | null;
  minute: number;
  meridiem: 'am' | 'pm' | null;
  relativeMs: number | null;
  partOfDay: 'morning' | 'afternoon' | 'evening' | 'night' | 'noon' | null;
  repeat: RepeatKind;
}

function extract(input: string): Extracted {
  let text = ` ${input} `;
  const out: Extracted = {
    text: '',
    dayOffset: null,
    weekday: null,
    hour: null,
    minute: 0,
    meridiem: null,
    relativeMs: null,
    partOfDay: null,
    repeat: 'none',
  };
  const cut = (re: RegExp, fn: (m: RegExpMatchArray) => void) => {
    const m = text.match(re);
    if (m) {
      fn(m);
      text = text.replace(re, ' ');
    }
  };

  // Repeats
  cut(/\b(every\s?day|daily|each day)\b/i, () => {
    out.repeat = 'daily';
  });
  cut(/\b(every\s+weekday|on\s+weekdays|weekdays)\b/i, () => {
    out.repeat = 'weekdays';
  });
  cut(
    /\bevery\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i,
    m => {
      out.repeat = 'weekly';
      out.weekday = WEEKDAYS.indexOf(m[1].toLowerCase());
    },
  );
  cut(/\b(every\s+week|weekly)\b/i, () => {
    out.repeat = 'weekly';
  });

  // Relative: in 20 minutes / in an hour / in 2 days / in half an hour
  cut(/\bin\s+half\s+an?\s+hour\b/i, () => {
    out.relativeMs = 30 * 60000;
  });
  cut(
    /\b(?:in|after)\s+(\d+|an?|one|two|three|four|five|six|ten|fifteen|twenty|thirty|forty|forty-five)\s*(min(?:ute)?s?|hours?|hrs?|h|days?)\b/i,
    m => {
      const n = parseNumberWord(m[1]) ?? 1;
      const unit = m[2].toLowerCase();
      const mult = unit.startsWith('d')
        ? 86400000
        : unit.startsWith('h')
        ? 3600000
        : 60000;
      out.relativeMs = n * mult;
    },
  );

  // Day words
  cut(/\b(day after tomorrow)\b/i, () => {
    out.dayOffset = 2;
  });
  cut(/\b(tomorrow|tmrw|tmr)\b/i, () => {
    out.dayOffset = 1;
  });
  cut(/\btonight\b/i, () => {
    out.dayOffset = 0;
    out.partOfDay = 'night';
  });
  cut(/\btoday\b/i, () => {
    out.dayOffset = 0;
  });
  cut(
    /\b(?:on\s+|this\s+|next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i,
    m => {
      out.weekday = WEEKDAYS.indexOf(m[1].toLowerCase());
    },
  );
  cut(/\b(?:this\s+|in\s+the\s+)?(morning|afternoon|evening)\b/i, m => {
    out.partOfDay = m[1].toLowerCase() as Extracted['partOfDay'];
  });
  cut(/\b(?:at\s+)?(noon|midday)\b/i, () => {
    out.partOfDay = 'noon';
  });

  // Clock time: at 7, at 7:30, 7pm, 19:30, 7 p.m.
  cut(
    /\b(?:at|by|around)?\s*(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?=\W)/i,
    m => {
      out.hour = parseInt(m[1], 10);
      out.minute = m[2] ? parseInt(m[2], 10) : 0;
      out.meridiem = m[3].toLowerCase().startsWith('p') ? 'pm' : 'am';
    },
  );
  if (out.hour === null) {
    cut(/\b(?:at|by|around)\s+(\d{1,2})(?:[:.](\d{2}))?\b/i, m => {
      out.hour = parseInt(m[1], 10);
      out.minute = m[2] ? parseInt(m[2], 10) : 0;
    });
  }
  if (out.hour === null) {
    cut(/\b(\d{1,2})[:.](\d{2})\b/, m => {
      out.hour = parseInt(m[1], 10);
      out.minute = parseInt(m[2], 10);
    });
  }

  out.text = text;
  return out;
}

function to24(hour: number, meridiem: 'am' | 'pm' | null): number {
  if (meridiem === 'pm' && hour < 12) return hour + 12;
  if (meridiem === 'am' && hour === 12) return 0;
  return hour;
}

function resolveDue(x: Extracted, now: Date): { dueAt: number; hadTime: boolean } {
  if (x.relativeMs !== null) {
    return { dueAt: now.getTime() + x.relativeMs, hadTime: true };
  }

  let base = startOfDay(now);
  let explicitDay = false;
  if (x.dayOffset !== null) {
    base = addDays(base, x.dayOffset);
    explicitDay = true;
  } else if (x.weekday !== null) {
    let diff = (x.weekday - now.getDay() + 7) % 7;
    if (diff === 0) diff = 7;
    base = addDays(base, diff);
    explicitDay = true;
  }

  let hour: number | null = null;
  let minute = x.minute;
  if (x.hour !== null && x.hour <= 23 && minute <= 59) {
    if (x.meridiem) {
      hour = to24(x.hour, x.meridiem);
    } else if (x.hour >= 13 || x.hour === 0) {
      hour = x.hour;
    } else if (x.partOfDay === 'evening' || x.partOfDay === 'night' || x.partOfDay === 'afternoon') {
      hour = x.hour === 12 ? 12 : x.hour + 12;
    } else if (x.partOfDay === 'morning') {
      hour = x.hour === 12 ? 0 : x.hour;
    } else {
      // "at 7" with no am/pm: the next 7 o'clock that is still ahead.
      const am = new Date(base);
      am.setHours(x.hour === 12 ? 12 : x.hour, minute, 0, 0);
      const pm = new Date(base);
      pm.setHours(x.hour === 12 ? 12 : x.hour + 12, minute, 0, 0);
      if (explicitDay) {
        // On another day, small hours usually mean daytime: 1–6 → PM.
        hour = x.hour <= 6 ? x.hour + 12 : x.hour;
      } else if (am.getTime() > now.getTime()) {
        hour = am.getHours();
      } else if (pm.getTime() > now.getTime()) {
        hour = pm.getHours();
      } else {
        base = addDays(base, 1);
        hour = am.getHours();
      }
    }
  } else if (x.partOfDay) {
    hour =
      x.partOfDay === 'morning'
        ? 9
        : x.partOfDay === 'noon'
        ? 12
        : x.partOfDay === 'afternoon'
        ? 15
        : x.partOfDay === 'evening'
        ? 19
        : 21;
    minute = 0;
  }

  if (hour === null) {
    if (explicitDay) {
      const d = new Date(base);
      d.setHours(9, 0, 0, 0);
      return { dueAt: d.getTime(), hadTime: false };
    }
    // No time at all: an hour from now, on a 5-minute mark.
    const d = new Date(now.getTime() + 3600000);
    d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
    return { dueAt: d.getTime(), hadTime: false };
  }

  const due = new Date(base);
  due.setHours(hour, minute, 0, 0);
  if (!explicitDay && due.getTime() <= now.getTime()) {
    due.setDate(due.getDate() + 1);
  }
  return { dueAt: due.getTime(), hadTime: true };
}

function cleanTitle(raw: string): string {
  let t = raw
    .replace(REMINDER_INTENT, ' ')
    .replace(/^\s*(?:please|pls|can you|could you|hey)\s+/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  t = t
    .replace(/^(?:to|about|for|that|of)\s+/i, '')
    .replace(/\s+(?:at|on|by|in|for|around)\s*$/i, '')
    .replace(/[\s,.;:!?-]+$/g, '')
    .replace(/^[\s,.;:-]+/g, '')
    .trim();
  if (!t) return 'Reminder';
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function parseReminderRequest(
  input: string,
  now = new Date(),
): ParsedReminder {
  const x = extract(input);
  const { dueAt, hadTime } = resolveDue(x, now);
  return {
    title: cleanTitle(x.text),
    dueAt,
    repeat: x.repeat,
    hadTime,
  };
}

/** Parses only the time part, e.g. for "add an event tomorrow at 5". */
export function parseWhen(
  input: string,
  now = new Date(),
): { dueAt: number; hadTime: boolean; rest: string } {
  const x = extract(input);
  const { dueAt, hadTime } = resolveDue(x, now);
  return { dueAt, hadTime, rest: x.text.replace(/\s+/g, ' ').trim() };
}

export type DayRange = { start: number; end: number; label: string; days: number };

/** "today", "tomorrow", "this week", "on friday" → a time range. */
export function parseDayRange(input: string, now = new Date()): DayRange {
  const lower = input.toLowerCase();
  const today = startOfDay(now);
  if (/\b(this|next|coming)\s+week\b|\bweek\b/.test(lower)) {
    return {
      start: today.getTime(),
      end: addDays(today, 7).getTime(),
      label: 'Next 7 days',
      days: 7,
    };
  }
  if (/\bday after tomorrow\b/.test(lower)) {
    const d = addDays(today, 2);
    return { start: d.getTime(), end: addDays(d, 1).getTime(), label: longDayLabel(d.getTime()), days: 1 };
  }
  if (/\b(tomorrow|tmrw|tmr)\b/.test(lower)) {
    const d = addDays(today, 1);
    return { start: d.getTime(), end: addDays(d, 1).getTime(), label: longDayLabel(d.getTime()), days: 1 };
  }
  const wd = WEEKDAYS.findIndex(w => new RegExp(`\\b${w}\\b`).test(lower));
  if (wd >= 0) {
    let diff = (wd - now.getDay() + 7) % 7;
    if (diff === 0 && !/\btoday\b/.test(lower)) diff = 7;
    const d = addDays(today, diff);
    return { start: d.getTime(), end: addDays(d, 1).getTime(), label: longDayLabel(d.getTime()), days: 1 };
  }
  return {
    start: today.getTime(),
    end: addDays(today, 1).getTime(),
    label: longDayLabel(today.getTime()),
    days: 1,
  };
}

export function durationLabel(ms: number): string {
  const mins = Math.round(ms / 60000);
  if (mins <= 0) return '';
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Quick presets used by "Change time" on a reminder card. */
export function presetTime(
  preset: 'plus_hour' | 'evening' | 'tomorrow_morning' | 'plus_10m',
  now = new Date(),
): number {
  const d = new Date(now);
  switch (preset) {
    case 'plus_10m':
      return now.getTime() + 10 * 60000;
    case 'plus_hour': {
      const x = new Date(now.getTime() + 3600000);
      x.setMinutes(Math.ceil(x.getMinutes() / 5) * 5, 0, 0);
      return x.getTime();
    }
    case 'evening':
      d.setHours(19, 0, 0, 0);
      if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
      return d.getTime();
    case 'tomorrow_morning':
    default: {
      const t = addDays(startOfDay(now), 1);
      t.setHours(9, 0, 0, 0);
      return t.getTime();
    }
  }
}
