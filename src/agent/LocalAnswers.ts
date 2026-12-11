/**
 * Questions the phone answers itself, instantly and offline: the time, the
 * date, the day, arithmetic / percentages / bill splits, and unit conversions.
 * No search, no model.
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
  const raw = prompt
    .trim()
    .replace(/^[=\s]+/, '')
    .replace(/[?=!\s]+$/, '')
    .replace(/^(?:hey|hi|please|can you|could you)\s+/i, '')
    .replace(/^(?:what(?:'s|\s+is)|how\s+much\s+is|calculate|compute|solve)\s+/i, '')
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
  const cleaned = prompt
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
    return 'I can check messages & SMS, make calls, toggle phone settings (Wi-Fi, Bluetooth, Hotspot, DND, flashlight), set timers, alarms & reminders, read your screen, check battery & expenses, open apps, search the web, and answer questions privately on your phone.';
  }
  return null;
}

export type QuickActionIntent =
  | { kind: 'open_app'; query: string }
  | { kind: 'device_status' }
  | { kind: 'read_screen' }
  | { kind: 'set_timer'; durationLabel: string; seconds: number }
  | { kind: 'set_alarm'; hour: number; minute: number; label: string }
  | { kind: 'read_clipboard' };

const NON_APP_OPEN_WORD_RE =
  /\b(?:a|an|my|your|this|that|to|for|with|about|from|in|on|at|how|what|why|when|where|settings|setting|file|link|url|website|page|pdf|photo|image|chat|tab|door|window|eyes|mind|account|discussion|conversation|sms|messages|notifications|alarms|timers|hotspot|wifi|wi-fi|bluetooth)\b/i;

function formatTimerDuration(val: number, rawUnit: string): { label: string; seconds: number } {
  const u = rawUnit.toLowerCase();
  if (u.startsWith('h')) {
    return { label: `${val}h`, seconds: val * 3600 };
  }
  if (u.startsWith('s')) {
    return { label: `${val}s`, seconds: val };
  }
  return { label: `${val}m`, seconds: val * 60 };
}

export function parseQuickActionIntent(prompt: string): QuickActionIntent | null {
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
      /^(?:my\s+)?battery(?:\s+(?:level|percentage|percent|status|left|charge))?$/i.test(clean);
    if (wantsControls || wantsBattery) {
      return { kind: 'device_status' };
    }
  }

  if (isInfoQuestion) return null;

  // 4. Countdown timer
  const timerSetMatch = clean.match(
    /^(?:please\s+|can\s+you\s+|could\s+you\s+)?(?:set|start|create|put)\s+(?:a\s+)?(?:(\d+)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes|s|sec|secs|second|seconds)\s+)?timer(?:\s+(?:for\s+)?(\d+)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes|s|sec|secs|second|seconds))?$/i,
  );
  if (timerSetMatch) {
    const rawNum = timerSetMatch[1] ?? timerSetMatch[3];
    const rawUnit = timerSetMatch[2] ?? timerSetMatch[4] ?? 'm';
    const val = rawNum ? Number(rawNum) : 15;
    if (Number.isFinite(val) && val > 0 && val <= 720) {
      const { label, seconds } = formatTimerDuration(val, rawUnit);
      return { kind: 'set_timer', durationLabel: label, seconds };
    }
  }
  const timerShortMatch =
    clean.match(
      /^(?:a\s+)?(\d+)[\s-]*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes|s|sec|secs|second|seconds)\s+timer$/i,
    ) ??
    clean.match(
      /^timer\s+(?:for\s+)?(\d+)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes|s|sec|secs|second|seconds)$/i,
    );
  if (timerShortMatch) {
    const val = Number(timerShortMatch[1]);
    if (Number.isFinite(val) && val > 0 && val <= 720) {
      const { label, seconds } = formatTimerDuration(val, timerShortMatch[2]);
      return { kind: 'set_timer', durationLabel: label, seconds };
    }
  }

  // 5. Alarm
  if (
    /\b(?:set|create|add|schedule)\s+(?:an?\s+)?alarm\b/i.test(clean) ||
    /\bwake\s+me\s+up\s+at\b/i.test(clean)
  ) {
    const timeMatch = clean.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
    let hour = timeMatch ? Number(timeMatch[1]) : 7;
    const minute = timeMatch && timeMatch[2] ? Number(timeMatch[2]) : 0;
    const ampm = timeMatch?.[3]?.toLowerCase();
    if (ampm === 'pm' && hour < 12) hour += 12;
    if (ampm === 'am' && hour === 12) hour = 0;
    if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
      return { kind: 'set_alarm', hour, minute, label: 'Dex' };
    }
  }

  // 6. Open / Launch an installed app
  const openMatch = clean.match(
    /^(?:please\s+|can\s+you\s+|could\s+you\s+)?(?:open|launch)\s+(?:the\s+)?([A-Za-z0-9][A-Za-z0-9 .&'+\-]{0,35}?)(?:\s+app)?$/i,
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
