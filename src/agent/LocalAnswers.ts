/**
 * Questions the phone answers itself, instantly and offline: the time, the
 * date, the day, arithmetic / percentages / bill splits, and unit conversions.
 * No search, no model.
 */

import { clockTimes, digits, parseClock, parseDuration, percents } from './Numbers';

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
  // "What's the time of the meeting", "the date of my flight": of something else, not now.
  if (/\b(?:time|date|day)\s+(?:of|for|to)\s+(?!(?:me|now|today|the\s+day)\b)\S/i.test(p) && !placeMatch) return null;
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

// ---------------------------------------------------------------------------
// Offline Calculator (safe recursive-descent parser — never uses eval)

function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  const rounded = Math.abs(n - Math.round(n)) < 1e-9 ? Math.round(n) : Number(n.toFixed(4));
  return rounded.toLocaleString('en-US', { maximumFractionDigits: 4 });
}

function parseNumberLiteral(s: string): number {
  return Number(s.replace(/,/g, ''));
}

function evalSafeArithmetic(expr: string): number | null {
  const cleaned = expr
    .replace(/,/g, '')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/(\d)\s*[xX]\s*(\d)/g, '$1 * $2')
    .trim();
  if (!cleaned) return null;

  type Tok =
    | { kind: 'num'; val: number }
    | { kind: 'op'; val: string }
    | { kind: 'lparen' }
    | { kind: 'rparen' }
    | { kind: 'fn'; val: 'sqrt' };

  const tokens: Tok[] = [];
  let i = 0;
  while (i < cleaned.length) {
    const ch = cleaned[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (cleaned.slice(i, i + 4).toLowerCase() === 'sqrt' && !/[a-z]/i.test(cleaned[i + 4] ?? '')) {
      tokens.push({ kind: 'fn', val: 'sqrt' });
      i += 4;
      continue;
    }
    if (/\d|\./.test(ch)) {
      let j = i;
      let dots = 0;
      while (j < cleaned.length && /[\d.]/.test(cleaned[j])) {
        if (cleaned[j] === '.') dots += 1;
        j += 1;
      }
      if (dots > 1) return null;
      const val = Number(cleaned.slice(i, j));
      if (!Number.isFinite(val)) return null;
      tokens.push({ kind: 'num', val });
      i = j;
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen' });
      i += 1;
      continue;
    }
    if ('+-*/^%'.includes(ch)) {
      tokens.push({ kind: 'op', val: ch });
      i += 1;
      continue;
    }
    return null;
  }

  let pos = 0;
  function peek(): Tok | undefined {
    return tokens[pos];
  }

  function parseAddSub(): number | null {
    let left = parseMulDiv();
    if (left === null) return null;
    while (peek()?.kind === 'op' && (peek() as { val: string }).val in { '+': 1, '-': 1 }) {
      const op = (tokens[pos++] as { val: string }).val;
      const right = parseMulDiv();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseMulDiv(): number | null {
    let left = parsePow();
    if (left === null) return null;
    while (peek()?.kind === 'op' && ['*', '/', '%'].includes((peek() as { val: string }).val)) {
      const op = (tokens[pos++] as { val: string }).val;
      const right = parsePow();
      if (right === null) return null;
      if ((op === '/' || op === '%') && right === 0) return null;
      left = op === '*' ? left * right : op === '/' ? left / right : left % right;
    }
    return left;
  }

  function parsePow(): number | null {
    const base = parseUnary();
    if (base === null) return null;
    if (peek()?.kind === 'op' && (peek() as { val: string }).val === '^') {
      pos += 1;
      const exp = parsePow();
      if (exp === null) return null;
      return Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number | null {
    const t = peek();
    if (t?.kind === 'op' && (t.val === '+' || t.val === '-')) {
      pos += 1;
      const inner = parseUnary();
      if (inner === null) return null;
      return t.val === '-' ? -inner : inner;
    }
    if (t?.kind === 'fn' && t.val === 'sqrt') {
      pos += 1;
      const arg = parseUnary();
      if (arg === null || arg < 0) return null;
      return Math.sqrt(arg);
    }
    if (t?.kind === 'lparen') {
      pos += 1;
      const inner = parseAddSub();
      if (inner === null || peek()?.kind !== 'rparen') return null;
      pos += 1;
      return inner;
    }
    if (t?.kind === 'num') {
      pos += 1;
      return t.val;
    }
    return null;
  }

  const out = parseAddSub();
  if (out === null || pos !== tokens.length || !Number.isFinite(out)) return null;
  return out;
}

export function evaluateMathQuestion(prompt: string): string | null {
  const raw = percents(prompt)
    .trim()
    .replace(/^[=\s]+/, '')
    .replace(/[?=!\s]+$/, '')
    .replace(/^(?:hey|hi|please|can you|could you)\s+/i, '')
    .replace(/^(?:what(?:['’]s|\s+is|\s+are)|how\s+much\s+(?:is|are)|calculate|compute|solve|work\s+out)\s+/i, '')
    .replace(/\s*(?:rupees|rs\.?)\b/gi, '')
    .trim();
  if (!raw) return null;

  // Guard against ISO dates ("2026-12-10") and phone numbers ("+91 98765 43210")
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(raw)) return null;
  if (/^\+?\d[\d\s()-]{6,}$/.test(raw)) return null;

  // 1. "18% of 2450"
  const pctOf = raw.match(/^([+-]?\d+(?:,\d{3})*(?:\.\d+)?)\s*%\s+of\s+[₹$]?\s*([+-]?\d+(?:,\d{3})*(?:\.\d+)?)$/i);
  if (pctOf) {
    const pct = parseNumberLiteral(pctOf[1]);
    const base = parseNumberLiteral(pctOf[2]);
    const ans = (pct / 100) * base;
    return `**${fmtNum(ans)}** (${fmtNum(pct)}% of ${fmtNum(base)})`;
  }

  // 2. "2450 + 18% [gst/tax/tip]" or "2450 - 15% [off/discount]"
  const addPct = raw.match(
    /^[₹$]?\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s*([+-])\s*(\d+(?:\.\d+)?)\s*%(?:\s*(?:gst|tax|tip|off|discount))?$/i,
  );
  if (addPct) {
    const base = parseNumberLiteral(addPct[1]);
    const sign = addPct[2] === '-' ? -1 : 1;
    const pct = parseNumberLiteral(addPct[3]);
    const delta = (base * pct) / 100;
    const ans = base + sign * delta;
    return `**${fmtNum(ans)}** (${fmtNum(base)} ${sign > 0 ? '+' : '−'} ${fmtNum(pct)}% = ${fmtNum(base)} ${sign > 0 ? '+' : '−'} ${fmtNum(delta)})`;
  }

  // 3. "split 3480 between 4 [people]"
  const split = raw.match(
    /^(?:split|divide)\s+[₹$]?\s*(\d+(?:,\d{3})*(?:\.\d+)?)\s+(?:between|among|into|by)\s+(\d+)(?:\s+(?:people|friends|persons|ways))?$/i,
  );
  if (split) {
    const total = parseNumberLiteral(split[1]);
    const ways = Number(split[2]);
    if (ways > 0) {
      return `**${fmtNum(total / ways)}** each (${fmtNum(total)} ÷ ${ways})`;
    }
  }

  // 4. General arithmetic expression (must contain an explicit math operator or sqrt)
  const wordExpr = raw
    .replace(/\bplus\b/gi, '+')
    .replace(/\bminus\b/gi, '-')
    .replace(/\b(?:times|multiplied\s+by)\b/gi, '*')
    .replace(/\bdivided\s+by\b/gi, '/');
  if (!/[+*/^×÷%]|\bsqrt\b|\d\s*-\s*\d|\d\s*[xX]\s*\d/i.test(wordExpr)) {
    return null;
  }
  const ans = evalSafeArithmetic(wordExpr);
  if (ans === null) return null;
  return `**${fmtNum(ans)}**`;
}

// ---------------------------------------------------------------------------
// Offline Unit Converter

type UnitCategory = 'length' | 'weight' | 'volume' | 'speed' | 'area' | 'temp';

interface UnitDef {
  cat: UnitCategory;
  label: string;
  /** Factor to base SI unit (for linear categories). */
  toBase: number;
}

const UNITS: Record<string, UnitDef> = {
  // Length (base: meter)
  km: { cat: 'length', label: 'km', toBase: 1000 },
  kilometer: { cat: 'length', label: 'km', toBase: 1000 },
  kilometers: { cat: 'length', label: 'km', toBase: 1000 },
  kilometre: { cat: 'length', label: 'km', toBase: 1000 },
  kilometres: { cat: 'length', label: 'km', toBase: 1000 },
  m: { cat: 'length', label: 'm', toBase: 1 },
  meter: { cat: 'length', label: 'm', toBase: 1 },
  meters: { cat: 'length', label: 'm', toBase: 1 },
  metre: { cat: 'length', label: 'm', toBase: 1 },
  metres: { cat: 'length', label: 'm', toBase: 1 },
  cm: { cat: 'length', label: 'cm', toBase: 0.01 },
  centimeter: { cat: 'length', label: 'cm', toBase: 0.01 },
  centimeters: { cat: 'length', label: 'cm', toBase: 0.01 },
  mm: { cat: 'length', label: 'mm', toBase: 0.001 },
  millimeter: { cat: 'length', label: 'mm', toBase: 0.001 },
  millimeters: { cat: 'length', label: 'mm', toBase: 0.001 },
  mi: { cat: 'length', label: 'miles', toBase: 1609.344 },
  mile: { cat: 'length', label: 'miles', toBase: 1609.344 },
  miles: { cat: 'length', label: 'miles', toBase: 1609.344 },
  ft: { cat: 'length', label: 'ft', toBase: 0.3048 },
  foot: { cat: 'length', label: 'ft', toBase: 0.3048 },
  feet: { cat: 'length', label: 'ft', toBase: 0.3048 },
  in: { cat: 'length', label: 'in', toBase: 0.0254 },
  inch: { cat: 'length', label: 'in', toBase: 0.0254 },
  inches: { cat: 'length', label: 'in', toBase: 0.0254 },
  yd: { cat: 'length', label: 'yd', toBase: 0.9144 },
  yard: { cat: 'length', label: 'yd', toBase: 0.9144 },
  yards: { cat: 'length', label: 'yd', toBase: 0.9144 },

  // Weight (base: kg)
  kg: { cat: 'weight', label: 'kg', toBase: 1 },
  kgs: { cat: 'weight', label: 'kg', toBase: 1 },
  kilogram: { cat: 'weight', label: 'kg', toBase: 1 },
  kilograms: { cat: 'weight', label: 'kg', toBase: 1 },
  g: { cat: 'weight', label: 'g', toBase: 0.001 },
  gram: { cat: 'weight', label: 'g', toBase: 0.001 },
  grams: { cat: 'weight', label: 'g', toBase: 0.001 },
  mg: { cat: 'weight', label: 'mg', toBase: 0.000001 },
  lb: { cat: 'weight', label: 'lb', toBase: 0.45359237 },
  lbs: { cat: 'weight', label: 'lb', toBase: 0.45359237 },
  pound: { cat: 'weight', label: 'lb', toBase: 0.45359237 },
  pounds: { cat: 'weight', label: 'lb', toBase: 0.45359237 },
  oz: { cat: 'weight', label: 'oz', toBase: 0.0283495231 },
  ounce: { cat: 'weight', label: 'oz', toBase: 0.0283495231 },
  ounces: { cat: 'weight', label: 'oz', toBase: 0.0283495231 },

  // Volume (base: liter)
  l: { cat: 'volume', label: 'L', toBase: 1 },
  liter: { cat: 'volume', label: 'L', toBase: 1 },
  liters: { cat: 'volume', label: 'L', toBase: 1 },
  litre: { cat: 'volume', label: 'L', toBase: 1 },
  litres: { cat: 'volume', label: 'L', toBase: 1 },
  ml: { cat: 'volume', label: 'mL', toBase: 0.001 },
  milliliter: { cat: 'volume', label: 'mL', toBase: 0.001 },
  milliliters: { cat: 'volume', label: 'mL', toBase: 0.001 },
  gal: { cat: 'volume', label: 'gal', toBase: 3.785411784 },
  gallon: { cat: 'volume', label: 'gal', toBase: 3.785411784 },
  gallons: { cat: 'volume', label: 'gal', toBase: 3.785411784 },

  // Speed (base: m/s)
  'km/h': { cat: 'speed', label: 'km/h', toBase: 1 / 3.6 },
  kmph: { cat: 'speed', label: 'km/h', toBase: 1 / 3.6 },
  kph: { cat: 'speed', label: 'km/h', toBase: 1 / 3.6 },
  mph: { cat: 'speed', label: 'mph', toBase: 0.44704 },
  'm/s': { cat: 'speed', label: 'm/s', toBase: 1 },

  // Area (base: sq m)
  'sq ft': { cat: 'area', label: 'sq ft', toBase: 0.09290304 },
  sqft: { cat: 'area', label: 'sq ft', toBase: 0.09290304 },
  'square feet': { cat: 'area', label: 'sq ft', toBase: 0.09290304 },
  'sq m': { cat: 'area', label: 'sq m', toBase: 1 },
  sqm: { cat: 'area', label: 'sq m', toBase: 1 },
  'square meters': { cat: 'area', label: 'sq m', toBase: 1 },
  acre: { cat: 'area', label: 'acres', toBase: 4046.8564224 },
  acres: { cat: 'area', label: 'acres', toBase: 4046.8564224 },
  hectare: { cat: 'area', label: 'hectares', toBase: 10000 },
  hectares: { cat: 'area', label: 'hectares', toBase: 10000 },

  // Temperature
  c: { cat: 'temp', label: '°C', toBase: 1 },
  celsius: { cat: 'temp', label: '°C', toBase: 1 },
  centigrade: { cat: 'temp', label: '°C', toBase: 1 },
  f: { cat: 'temp', label: '°F', toBase: 1 },
  fahrenheit: { cat: 'temp', label: '°F', toBase: 1 },
  k: { cat: 'temp', label: 'K', toBase: 1 },
  kelvin: { cat: 'temp', label: 'K', toBase: 1 },
};

function normUnit(raw: string): UnitDef | null {
  const key = raw
    .trim()
    .toLowerCase()
    .replace(/^°\s*/, '')
    .replace(/^degrees?\s+/, '')
    .replace(/\s+/g, ' ');
  return UNITS[key] ?? null;
}

function convertTemp(val: number, fromLabel: string, toLabel: string): number {
  let c = val;
  if (fromLabel === '°F') c = ((val - 32) * 5) / 9;
  else if (fromLabel === 'K') c = val - 273.15;

  if (toLabel === '°F') return (c * 9) / 5 + 32;
  if (toLabel === 'K') return c + 273.15;
  return c;
}

export function convertUnitsQuestion(prompt: string): string | null {
  const cleaned = digits(prompt)
    .trim()
    .replace(/[?.!]+$/, '')
    .replace(/^(?:hey|hi|please|can you|could you)\s+/i, '')
    .trim();

  let valStr = '';
  let fromRaw = '';
  let toRaw = '';

  const m1 = cleaned.match(
    /^(?:convert\s+|what(?:'s|\s+is)\s+|how\s+much\s+is\s+)?([+-]?\d+(?:,\d{3})*(?:\.\d+)?)\s*°?\s*([a-zA-Z/ ]{1,20}?)\s+(?:in|to|into|as)\s+°?\s*([a-zA-Z/ ]{1,20})$/i,
  );
  if (m1) {
    valStr = m1[1];
    fromRaw = m1[2];
    toRaw = m1[3];
  } else {
    const m2 = cleaned.match(
      /^how\s+many\s+([a-zA-Z/ ]{1,20}?)\s+(?:are\s+)?in\s+([+-]?\d+(?:,\d{3})*(?:\.\d+)?)\s*°?\s*([a-zA-Z/ ]{1,20})$/i,
    );
    if (m2) {
      toRaw = m2[1];
      valStr = m2[2];
      fromRaw = m2[3];
    }
  }
  if (!valStr) return null;

  const fromU = normUnit(fromRaw);
  const toU = normUnit(toRaw);
  if (!fromU || !toU || fromU.cat !== toU.cat) return null;

  const val = parseNumberLiteral(valStr);
  if (!Number.isFinite(val)) return null;

  const out =
    fromU.cat === 'temp'
      ? convertTemp(val, fromU.label, toU.label)
      : (val * fromU.toBase) / toU.toBase;

  const fmtVal = fmtNum(val);
  const fmtOut = fmtNum(Number(out.toFixed(fromU.cat === 'temp' ? 1 : 4)));
  const spFrom = fromU.label.startsWith('°') ? '' : ' ';
  const spTo = toU.label.startsWith('°') ? '' : ' ';
  return `${fmtVal}${spFrom}${fromU.label} = **${fmtOut}${spTo}${toU.label}**`;
}

// ---------------------------------------------------------------------------
// Instant greetings & deterministic phone action routing (zero LLM wait)

const WAKE_STRIP_RE = /^(?:(?:hey|ok|okay|hi)\s+dex[\s,:.-]+|dex[,:;-]\s+)/i;

function normalizeQuickPrompt(prompt: string): string {
  const trimmed = prompt.trim();
  const stripped = trimmed.replace(WAKE_STRIP_RE, '').trim();
  const base = stripped.length > 0 ? stripped : trimmed;
  return base.replace(/\s+/g, ' ').replace(/[?.!]+$/, '').trim();
}

export function answerInstantGreeting(
  prompt: string,
  displayName?: string,
): string | null {
  const clean = normalizeQuickPrompt(prompt);
  if (!clean) return null;
  const name = displayName?.trim();
  const who = name ? `, ${name}` : '';

  if (
    /^(?:hi+|hello+|heyy*|yo|hiya|namaste)(?:\s+(?:there|dex|buddy|assistant))?$/i.test(clean) ||
    /^(?:hey|ok|okay|hi)\s+dex$/i.test(clean)
  ) {
    return `Hey${who}! How can I help?`;
  }
  if (/^good\s+morning(?:\s+(?:dex|there))?$/i.test(clean)) {
    return `Good morning${who}! How can I help today?`;
  }
  if (/^good\s+afternoon(?:\s+(?:dex|there))?$/i.test(clean)) {
    return `Good afternoon${who}! How can I help?`;
  }
  if (/^good\s+evening(?:\s+(?:dex|there))?$/i.test(clean)) {
    return `Good evening${who}! How can I help?`;
  }
  if (/^good\s+night(?:\s+(?:dex|there))?$/i.test(clean)) {
    return `Good night${who}! Sleep well.`;
  }
  if (/^(?:how\s+are\s+you(?:\s+doing)?|how\s+r\s+u|how'?s\s+it\s+going|what'?s\s+up|sup)$/i.test(clean)) {
    return 'Doing great and ready right on your phone. What do you need?';
  }
  if (/^(?:(?:ok|okay)\s+)?(?:thanks|thank\s+you(?:\s+(?:very|so)\s+much)?|thanks\s+a\s+lot|thx|ty)(?:\s+dex)?$/i.test(clean)) {
    return "You're welcome! Let me know if you need anything else.";
  }
  if (/^(?:bye+|goodbye|see\s+(?:you|ya)(?:\s+later)?|take\s+care)$/i.test(clean)) {
    return 'See you later!';
  }
  if (/^(?:who\s+are\s+you|what(?:'s|\s+is)\s+your\s+name|tell\s+me\s+about\s+yourself)$/i.test(clean)) {
    return "I'm **Dex**, your private on-device assistant. Everything stays right on your phone.";
  }
  if (/^(?:what\s+can\s+you\s+do|show\s+help|help(?:\s+me)?)$/i.test(clean)) {
    return 'I can check messages & SMS, make calls, toggle phone settings (Wi-Fi, Bluetooth, Hotspot, DND, flashlight), set timers, alarms & reminders, read your screen, check battery & expenses, find files, open apps, search the web, and answer questions privately on your phone.';
  }
  return null;
}

export type QuickActionIntent =
  | { kind: 'open_app'; query: string }
  | { kind: 'device_status' }
  | { kind: 'read_screen' }
  | { kind: 'set_timer'; durationLabel: string; seconds: number; label?: string }
  | ({ kind: 'set_alarm'; label: string } & AlarmTime)
  /** Asked for without saying how long, or when: Dex asks, it never guesses. */
  | { kind: 'ask_timer' }
  | { kind: 'ask_alarm'; label?: string }
  | { kind: 'read_clipboard' };

export interface AlarmTime {
  /** 0–23 */
  hour: number;
  minute: number;
  /** Days it repeats on: 1 Sunday … 7 Saturday, the way Android counts them. */
  days?: number[];
  /** Set when it is for a day the clock app can't take a one-time alarm for. */
  laterAt?: number;
}

const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** When an alarm request means, or null when it doesn't say. */
export function resolveAlarm(text: string, now = new Date()): AlarmTime | null {
  const wake = /\bwake\b|\bget\s+me\s+up\b/i.test(text);
  // "in 20 minutes", "after 2 hours"
  const from = text.match(/\b(?:in|after)\s+(.+)$/i);
  const wait = from ? parseDuration(from[1].split(/\b(?:to|for|because|so)\b/i)[0]) : null;
  if (wait && !parseClock(text)) {
    const at = new Date(now.getTime() + wait.seconds * 1000);
    if (at.getSeconds() > 0) at.setMinutes(at.getMinutes() + 1, 0, 0);
    return { hour: at.getHours(), minute: at.getMinutes() };
  }
  const clock = parseClock(text);
  if (!clock) return null;

  const lower = text.toLowerCase();
  let days: number[] | undefined;
  if (/\b(?:every\s?day|daily|each\s+day|everyday)\b/.test(lower) || /\bevery\s+(?:morning|evening|night)\b/.test(lower)) days = [1, 2, 3, 4, 5, 6, 7];
  else if (/\b(?:every\s+weekday|(?:on\s+)?weekdays|monday\s+to\s+friday)\b/.test(lower)) days = [2, 3, 4, 5, 6];
  else if (/\b(?:every\s+weekend|(?:on\s+)?weekends)\b/.test(lower)) days = [1, 7];
  else {
    const each = DAY_NAMES.map((d, i) => (new RegExp(`\\bevery\\b[^.]*\\b${d}s?\\b|\\b${d}s\\b`).test(lower) ? i + 1 : 0)).filter(Boolean);
    if (each.length) days = each;
  }
  const named = DAY_NAMES.findIndex(d => new RegExp(`\\b${d}\\b`).test(lower));
  const ahead = /\bday\s+after\s+tomorrow\b/.test(lower)
    ? 2
    : /\b(?:tomorrow|tmrw|tmr)\b/.test(lower)
      ? 1
      : !days && named >= 0
        ? (named - now.getDay() + 7) % 7 || 7
        : /\b(?:today|tonight)\b/.test(lower) ? 0 : null;

  let hour = clock.hour;
  if (clock.half === 'pm' && hour < 12) hour += 12;
  else if (clock.half === 'am' && hour === 12) hour = 0;
  else if (!clock.half && hour >= 1 && hour <= 12) {
    const am = hour % 12;
    const pm = am + 12;
    // "Wake me at 6" and "alarm for 6 tomorrow" mean the morning.
    if (wake || days || (ahead !== null && ahead > 0)) hour = hour === 12 ? 12 : hour >= 4 ? am : pm;
    else {
      const mins = now.getHours() * 60 + now.getMinutes();
      const gap = (h: number) => (h * 60 + clock.minute - mins + 1440) % 1440 || 1440;
      hour = gap(am) <= gap(pm) ? am : pm;
    }
  }
  const out: AlarmTime = { hour, minute: clock.minute };
  if (days) return { ...out, days };
  if (ahead !== null) {
    const want = new Date(now);
    want.setDate(want.getDate() + ahead);
    want.setHours(hour, clock.minute, 0, 0);
    const next = new Date(now);
    next.setHours(hour, clock.minute, 0, 0);
    if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
    // The clock app rings at the next time the clock shows this, and no later.
    if (want.getTime() > now.getTime() && want.getTime() !== next.getTime()) return { ...out, laterAt: want.getTime() };
  }
  return out;
}

const NON_APP_OPEN_WORD_RE =
  /\b(?:a|an|my|your|this|that|to|for|with|about|from|in|on|at|how|what|why|when|where|settings|setting|file|link|url|website|page|pdf|photo|image|chat|tab|door|window|eyes|mind|account|discussion|conversation|sms|messages|notifications|alarms|timers|hotspot|wifi|wi-fi|bluetooth)\b/i;

const LABEL_NOISE =
  /\b(?:set|start|create|put|make|give|keep|run|add|begin|schedule|fix|please|me|my|an?|the|new|timer|countdown|count\s+down|alarm|for|of|on|at|to|called|named|with|name|label|and|up|wake|in|after|by|from|every|day|daily|everyday|weekdays?|weekends?|today|tomorrow|tonight|morning|evening|afternoon|night|am|pm|o'?clock|early)\b/gi;

/** What the alarm or timer is for: "a 10 minute tea timer" → "Tea". */
function labelFrom(rest: string): string | undefined {
  const words = rest
    .replace(new RegExp(`\\b(?:${DAY_NAMES.join('|')})s?\\b`, 'gi'), ' ')
    .replace(LABEL_NOISE, ' ')
    .replace(/[\d:.,!?%'"-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (words.length < 3 || words.split(' ').length > 5) return undefined;
  return words[0].toUpperCase() + words.slice(1);
}

function parseTimer(clean: string): QuickActionIntent | null {
  const counts = /\b(?:timer|countdown|count\s+down)\b/i.test(clean) || /^time\s+me\b/i.test(clean);
  if (!counts) return null;
  if (/\b(?:show|view|open|see|list|cancel|stop|pause|delete|remove|dismiss|clear|how|what|when|which|timers)\b/i.test(clean)) return null;
  const length = parseDuration(clean);
  if (length && length.seconds <= 24 * 3600) {
    const label = labelFrom(length.rest);
    return { kind: 'set_timer', durationLabel: length.label, seconds: length.seconds, ...(label ? { label } : null) };
  }
  // Only a request for a timer, not a sentence that mentions one.
  return /^(?:set|start|create|put|make|give\s+me|add|run|begin|a|the|new)?\s*(?:up\s+)?(?:a\s+|the\s+|new\s+)*(?:timer|countdown)$/i.test(clean)
    ? { kind: 'ask_timer' }
    : null;
}

function parseAlarm(clean: string, now: Date): QuickActionIntent | null {
  const wakes = /\bwake\s+me\b/i.test(clean) || /^get\s+me\s+up\b/i.test(clean);
  const sets = /\b(?:set|create|add|schedule|put|make|start|keep|fix|need|want|give)\b[^.]*\balarms?\b/i.test(clean) || /^(?:an?\s+|the\s+)?(?:\S+\s+){0,3}?alarm\b/i.test(clean);
  if (!wakes && !sets) return null;
  if (/\balarm\s+(?:volume|sound|tone|clock|app|settings?)\b|\bfalse\s+alarm\b/i.test(clean)) return null;
  if (/\b(?:show|view|see|list|dismiss|stop|cancel|delete|remove|snooze|turn\s+off|switch\s+off|disable|change|edit|what|which|when|did|is|do|my\s+alarms)\b/i.test(clean)) return null;
  const at = resolveAlarm(clean, now);
  const label = labelFrom(clockTimes(clean));
  if (at) return { kind: 'set_alarm', label: label ?? 'Dex', ...at };
  // "Wake me when we get there": not something a clock can do.
  if (wakes && /\bwhen\b|\bonce\b|\bif\b/i.test(clean)) return null;
  return { kind: 'ask_alarm', ...(label ? { label } : null) };
}

export function parseQuickActionIntent(prompt: string, now = new Date()): QuickActionIntent | null {
  const clean = normalizeQuickPrompt(prompt);
  if (!clean) return null;

  const isInfoQuestion =
    /\b(?:how\s+to|how\s+do|how\s+does|why\s+is|why\s+does|explain|what\s+is\s+a|tips|guide|difference\s+between)\b/i.test(
      clean,
    );

  // 1. Read / summarize current screen
  if (
    !isInfoQuestion &&
    !/\b(?:screen\s+rotat|screenshot|screen\s+time|brightness|dim\s+(?:the\s+)?screen)\b/i.test(
      clean,
    ) &&
    /\b(?:read|summarize|summarise|scan|capture|describe|what(?:'s|\s+is)\s+on)\s+(?:my\s+|the\s+)?(?:current\s+)?screen\b/i.test(
      clean,
    )
  ) {
    return { kind: 'read_screen' };
  }

  // 2. Read local clipboard (defer peer/mesh phrases like "from my phone")
  if (
    !isInfoQuestion &&
    !/\bfrom\s+(?:my\s+)?(?:other\s+)?phone\b/i.test(clean) &&
    /\b(?:read|show|check|get|what(?:'s|\s+is)\s+(?:on|in))\s+(?:my\s+|the\s+)?clipboard\b/i.test(
      clean,
    )
  ) {
    return { kind: 'read_clipboard' };
  }

  // 3. Battery & Device Controls
  if (!isInfoQuestion && !/\bbattery\s+saver\b/i.test(clean)) {
    const wantsControls = /\b(?:phone\s+controls?|device\s+controls?|device\s+status|phone\s+status|quick\s+controls?)\b/i.test(
      clean,
    );
    const wantsBattery =
      /^(?:please\s+|can\s+you\s+|could\s+you\s+)?(?:check|show|get|what(?:'s|\s+is)|how\s+much(?:\s+is)?)\s+(?:my\s+)?(?:battery(?:\s+(?:level|percentage|percent|status|left|charge))?|ram|memory|storage)(?:\s+(?:and|&)\s+(?:device|phone)\s+(?:controls?|status))?$/i.test(
        clean,
      ) ||
      /^(?:my\s+)?battery(?:\s+(?:level|percentage|percent|status|left|charge))?$/i.test(clean) ||
      /^(?:how\s+(?:much|full|low)\s+(?:is\s+)?(?:(?:the|my|phone)\s+)*(?:battery|charge)(?:\s+(?:is|do\s+i\s+have|have\s+i\s+got))?(?:\s+(?:left|remaining|now))?|is\s+(?:my|the)\s+(?:phone|battery)\s+(?:charging|low|full|about\s+to\s+die|dying))$/i.test(clean);
    if (wantsControls || wantsBattery) {
      return { kind: 'device_status' };
    }
  }

  if (isInfoQuestion) return null;

  // 4. Countdown timer, 5. Alarm
  const timer = parseTimer(clean);
  if (timer) return timer;
  const alarm = parseAlarm(clean, now);
  if (alarm) return alarm;

  // 6. Open / Launch an installed app
  const openMatch = clean.match(
    /^(?:please\s+|can\s+you\s+|could\s+you\s+)?(?:open|launch)(?:\s+up)?\s+(?:the\s+)?([A-Za-z0-9][A-Za-z0-9 .&'+\-]{0,35}?)(?:\s+app)?$/i,
  );
  if (openMatch) {
    const target = openMatch[1].trim();
    const words = target.split(/\s+/).filter(Boolean);
    const lowerTarget = target.toLowerCase();
    const hasUrlOrDomain = /https?:\/\/|www\.|\.[a-z]{2,4}$/i.test(target);
    const hasStopword =
      lowerTarget !== 'files' && NON_APP_OPEN_WORD_RE.test(target);
    if (target && words.length <= 3 && !hasUrlOrDomain && !hasStopword) {
      return { kind: 'open_app', query: target };
    }
  }

  return null;
}

/**
 * "Open my photos", "start Netflix", "go to Instagram", "open the camera app":
 * maybe an app. Whoever asks checks the name against the apps on the phone,
 * so "open the door" and "start the meeting" are left for others.
 */
export function parseOpenRequest(prompt: string): { query: string } | null {
  const clean = normalizeQuickPrompt(prompt);
  const m = clean.match(
    /^(?:open|launch|start|run|go\s+(?:in)?to|switch\s+to|take\s+me\s+to|play|show(?:\s+me)?|bring\s+up)(?:\s+up)?\s+(?:the\s+|my\s+)?(.{2,40}?)(?:\s+(?:app|application))?(?:\s+(?:on|in)\s+(?:my\s+|the\s+|this\s+)?(?:phone|mobile))?$/i,
  );
  if (!m) return null;
  const query = m[1].trim();
  if (query.split(/\s+/).length > 5 || /https?:|\band\b/i.test(query)) return null;
  return { query };
}
