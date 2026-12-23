/**
 * What runs out, and when: licence, passport, insurance, warranties. Kept on
 * this phone, with reminders well before the day.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { digits } from '../agent/Numbers';
import { PlansStore } from '../plans/PlansStore';
import { loadJson, saveJson } from './keep';
import { addMonths, dayWords, fullDates, howFar, saidDay } from './onDay';
import { midnight } from './spending';

export interface Expiry {
  id: string;
  /** "Driving licence", "Fridge warranty". */
  name: string;
  /** Midnight of the last day it is good. */
  day: number;
  at: number;
  reminderIds: string[];
}

export type ExpiryAsk =
  | { kind: 'add'; name: string; day: number | null; /** Only the month was said. */ month?: true; renewed?: true }
  | { kind: 'when'; name: string }
  | { kind: 'list' }
  | { kind: 'remove'; name: string }
  | { kind: 'scan'; name: string };

// ------------------------------------------------------------------ reading

const PAPER = String.raw`(?:driving\s+)?licen[cs]e|\bdl\b|passport|visa|insurance|policy|warranty|guarantee|\brc\b|registration|\bpuc\b|pollution|certificate|permit|\bid\s*card|membership|subscription|contract|agreement|lease|fitness|fastag|gas\s+booking|domain|coupon|voucher|gift\s+card|pass\b|\bcard\b|medicine|tablets?|extinguisher`;
const PAPER_RE = new RegExp(PAPER, 'i');
/** Gone in minutes, or not the user's thing. */
const NOT_KEPT = /\b(?:otp|code|session|password|link|offer|sale|token|timer|alarm|meeting|class|movie|match|show|exam|lease\s+car|recharge|plan|pack)\b/i;
const RUNS_OUT = String.raw`(?:will\s+|is\s+going\s+to\s+|gets?\s+)?(?:expir(?:es|e|ing|y)|ends?|runs?\s+out|laps(?:es|e)|(?:has|have|needs?)\s+to\s+be\s+renewed|(?:is\s+)?(?:up|due)\s+for\s+renewal|(?:is\s+)?(?:good|valid)|validity)`;

/** "my driving license" → "Driving licence". */
export function expiryName(said: string): string {
  let n = said
    .replace(/[“”"]/g, '')
    .replace(/\b(?:the\s+)?(?:expiry|expiration|expiring|validity|renewal)(?:\s+(?:date|day))?\b/gi, ' ')
    .replace(/^(?:\s*(?:and|that|please|hey|add|save|note|remember|keep|record|set|put|store|also)\b[\s,:]*)+/i, '')
    .replace(/^\s*(?:my|the|our|a|an|this)\s+/i, '')
    .replace(/\s+(?:is|are|was|will|has|have|on|at|by|till|until|upto|to|for|of|in|from|date)$/i, '')
    .replace(/[\s,.:;-]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  // "the warranty of my fridge" → "fridge warranty"
  const of = n.match(/^(warranty|guarantee|insurance|passport|licen[cs]e|visa|policy|certificate)\s+(?:of|for|on)\s+(?:my\s+|the\s+|our\s+)?(.+)$/i);
  if (of) n = `${of[2]} ${of[1]}`;
  n = n.replace(/\blicense\b/gi, 'licence').replace(/^(?:dl|licence)$/i, 'driving licence').replace(/^rc$/i, 'vehicle RC').replace(/^puc$/i, 'PUC certificate');
  return n ? n[0].toUpperCase() + n.slice(1) : '';
}

/** Null when it is not about something that runs out. */
export function parseExpiry(prompt: string, now = Date.now()): ExpiryAsk | null {
  const p = digits(prompt).replace(/\s+/g, ' ').trim().replace(/[?.!\s]+$/, '');
  if (!p || p.length > 160) return null;

  // ---- Asked about.
  if (
    /^(?:(?:show|list|see|check|open|tell\s+me|what\s+are)\s+)?(?:me\s+)?(?:(?:all|my|the|upcoming|saved)\s+)*(?:expir(?:y|ies|ations?)|expiry\s+dates?|expiration\s+dates?|warrant(?:y|ies)|documents?\s+expiry)(?:\s+(?:dates?|list|reminders?))*$/i.test(p) ||
    /^(?:what|which|is|does)\b.{0,40}?\b(?:expir(?:es?|ing)|end(?:s|ing)|run(?:s|ning)\s+out|(?:has|have)\s+to\s+be\s+renewed|(?:up|due)\s+for\s+renewal)(?:\s+(?:soon|next|this\s+(?:week|month|year)|next\s+(?:week|month|year)|first|now))?$/i.test(p) && /^(?:what(?:\s+(?:all|is|are|things?|documents?|papers?|else))*|which(?:\s+(?:documents?|papers?|things?|of\s+my\s+\w+))?|is\s+anything|does\s+anything)\s+(?:(?:will|is|are)\s+)?(?:expir|end|run|ha[sv]e?|up|due)/i.test(p)
  ) return { kind: 'list' };
  const when =
    p.match(/^when\s+(?:does|do|will|is|are|did)\s+(.{2,50}?)\s+(?:expir(?:e|ing|y|es)|end(?:ing)?|run(?:ning)?\s+out|lapse|(?:up|due)\s+for\s+renewal|due|(?:to\s+be\s+)?renewed|need\s+(?:to\s+be\s+renewed|renewal))$/i) ??
    p.match(/^(?:what(?:['’]?s|\s+is)|when(?:['’]?s|\s+is)|tell\s+me|show(?:\s+me)?|check)\s+(.{2,50}?)\s+(?:expiry|expiration|validity|renewal)(?:\s+(?:date|day))?$/i) ??
    p.match(/^(?:what(?:['’]?s|\s+is)|when(?:['’]?s|\s+is)|tell\s+me|show(?:\s+me)?|check)\s+(?:the\s+)?(?:expiry|expiration|validity|renewal)(?:\s+(?:date|day))?\s+(?:of|for)\s+(.{2,50})$/i) ??
    p.match(/^(?:is|are)\s+(.{2,50}?)\s+(?:still\s+)?(?:valid|expired|in\s+warranty|under\s+warranty)(?:\s+(?:now|still|or\s+not))?$/i) ??
    p.match(/^(?:until|till)\s+when\s+is\s+(.{2,50}?)\s+valid$/i);
  if (when) {
    const name = expiryName(/warranty$/i.test(p) && !/warranty/i.test(when[1]) ? `${when[1]} warranty` : when[1]);
    return name && !NOT_KEPT.test(name) && !/^(?:it|this|that|he|she|there)$/i.test(name) ? { kind: 'when', name } : null;
  }
  const gone = p.match(/^(?:delete|remove|clear|forget|cancel)\s+(.{2,50}?)\s+(?:expiry|expiration|renewal)(?:\s+(?:date|reminders?))*$/i) ?? p.match(/^(?:delete|remove|clear|forget|cancel)\s+(?:the\s+)?(?:expiry|expiration)(?:\s+(?:date|reminders?))*\s+(?:of|for)\s+(.{2,50})$/i);
  if (gone) return expiryName(gone[1]) ? { kind: 'remove', name: expiryName(gone[1]) } : null;
  const scan =
    p.match(new RegExp(String.raw`^(?:scan|read|take\s+(?:a\s+)?(?:photo|picture)\s+of)\s+(.{0,30}?(?:${PAPER}).{0,12})$`, 'i')) ??
    p.match(/^(?:scan|read|take\s+(?:a\s+)?(?:photo|picture)\s+of)\s+(?:the\s+|an?\s+)?expiry(?:\s+date)?(?:\s+(?:of|on)\s+(.{2,40}))?$/i);
  if (scan) {
    const name = expiryName((scan[1] ?? '').replace(/\s+(?:and|to)\s+.*$/i, ''));
    return !/\bqr\b|visiting|business\s+card/i.test(p) ? { kind: 'scan', name } : null;
  }
  if (/^(?:what|when|which|who|how|why|where|is|are|does|do|did|can|could|should|will|would)\b/i.test(p) || NOT_KEPT.test(p)) return null;

  // ---- Told.
  const lead = String.raw`^(?:(?:please\s+)?(?:remember|note|save|add|record|keep|set)(?:\s+(?:that|down))*\s+)?(?:remind\s+me\s+(?:before|when|that)\s+)?`;
  const add = (name: string, said: string, more: { renewed?: true } = {}): ExpiryAsk | null => {
    const n = expiryName(name);
    const d = saidDay(said, now);
    if (!n || n.length > 45 || /^(?:it|this|that|he|she|they|we|i|you|there)\b/i.test(n)) return null;
    if (!d) return PAPER_RE.test(n) && !said.trim() ? { kind: 'add', name: n, day: null, ...more } : null;
    return d.day >= midnight(now) && d.rest.split(' ').filter(Boolean).length <= 5 ? { kind: 'add', name: n, day: d.day, ...(d.month ? { month: true as const } : null), ...more } : null;
  };
  let m = p.match(/^(?:i\s+(?:have\s+)?(?:just\s+)?|we\s+)?renewed\s+(.{2,45}?)(?:[\s,]+(?:till|until|upto|up\s+to|to|for|and\s+it\s+is\s+(?:now\s+)?valid\s+(?:till|until|for))\s+(.+))?$/i);
  if (m) return add(m[1].replace(/\s+(?:today|now|yesterday)$/i, ''), m[2] ?? '', { renewed: true });
  // "I bought a fridge today with 2 years warranty", "bought a phone, 1 year warranty"
  m = p.match(/^(?:i\s+|we\s+)?(?:just\s+)?(?:bought|got|purchased|ordered)\s+(?:an?\s+|the\s+|my\s+|new\s+)*(.{2,30}?)(?:\s+(?:today|now))?[\s,]+(?:with|and\s+it\s+has|it\s+has|has|having)?\s*(?:an?\s+)?(\d+|an?)[\s-]+(years?|months?|yrs?)\s+(?:of\s+)?(?:warranty|guarantee)$/i);
  if (m) return { kind: 'add', name: expiryName(`${m[1]} warranty`), day: addMonths(midnight(now), (Number(m[2]) || 1) * (/^m/i.test(m[3]) ? 1 : 12)) };
  // "My licence expires on 12 March 2027", "car insurance is valid till March 2027", "fridge warranty is for 2 years"
  m = p.match(new RegExp(String.raw`${lead}(.{2,45}?)\s+${RUNS_OUT}(?:\s+date)?\b\s*(?:is|are|:|-)?\s*(.*)$`, 'i'));
  if (m && (m[2] || PAPER_RE.test(m[1]))) {
    const got = add(m[1], m[2]);
    // "The match ends on Friday": only what is a paper, or really "expires".
    if (got && (PAPER_RE.test(m[1]) || /\bexpir|\bvalid|\brenew/i.test(p))) return got;
  }
  m = p.match(new RegExp(String.raw`${lead}((?:.{0,35}?\b)?(?:${PAPER})(?:\s+(?:of|for)\s+(?:my\s+|the\s+)?[\p{L} ]{2,25}?)?)\s*(?:\b(?:is|are|till|until|upto|up\s+to|for|by|:|-)\s*)+(.+)$`, 'iu'));
  if (m && /\b(?:is|till|until|upto|up\s+to|for|expiry)\b|[:-]/i.test(p)) {
    const d = saidDay(m[2], now);
    // Nothing else may be in it: "my passport is in the drawer for 2 years".
    if (d && !d.rest.replace(/\b(?:till|until|from|now|today|valid|only|years?|on|the)\b/gi, '').trim()) return add(m[1], m[2]);
  }
  return null;
}

/** The box on the page: a name and a day, "licence 12 March 2027". */
export function expiryTyped(text: string, now = Date.now()): { name: string; day: number } | null {
  const said = parseExpiry(text, now);
  if (said?.kind === 'add' && said.day !== null) return { name: said.name, day: said.day };
  const d = saidDay(text, now);
  const name = d ? expiryName(d.rest.replace(/\b(?:expires?|expiry|expiring|valid|till|until|upto|ends?|on|is|by)\b/gi, ' ')) : '';
  return d && name && d.day >= midnight(now) ? { name, day: d.day } : null;
}

const KINDS: Array<[RegExp, string]> = [
  [/\bpassport\b|republic of india.*\bP<|^P<IND/ims, 'Passport'],
  [/\bdriving\s+licen[cs]e|\blicen[cs]e\s+to\s+drive|\bDL\s*No/i, 'Driving licence'],
  [/\bpollution|\bpuc\b|emission/i, 'PUC certificate'],
  [/\bvisa\b(?!.{0,20}(?:card|debit|credit))/i, 'Visa'],
  [/\b(?:motor|vehicle|two\s*wheeler|bike|car|private\s+car)\b[\s\S]{0,200}\b(?:insurance|policy)\b/i, 'Vehicle insurance'],
  [/\b(?:health|mediclaim)\b[\s\S]{0,200}\b(?:insurance|policy)\b/i, 'Health insurance'],
  [/\binsurance\b|\bpolicy\s*(?:no|number|period)\b/i, 'Insurance'],
  [/\bcertificate\s+of\s+registration|registration\s+certificate|\bregn/i, 'Vehicle RC'],
  [/\bwarranty\b|\bguarantee\b/i, 'Warranty'],
  [/\b(?:debit|credit)\s*card|valid\s*thru/i, 'Bank card'],
  [/\b(?:tab(?:let)?s?|capsules?|syrup|mfg|batch)\b/i, 'Medicine'],
];

/** The expiry date on a photo of a card, policy or packet; the text line by line. */
export function readExpiryOn(text: string, now = Date.now()): { name: string; day: number | null; sure: boolean } {
  const lines = text.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const name = KINDS.find(([re]) => re.test(text))?.[1] ?? '';
  const today = midnight(now);
  // "2 year warranty" on a bill: counted from its date.
  const w = text.match(/\b(\d{1,2})\s*[- ]?\s*(years?|yrs?|months?)\s*(?:of\s+)?(?:\w+\s+){0,3}(?:warranty|guarantee)\b/i) ?? text.match(/\b(?:warranty|guarantee)\b[^\d\n]{0,25}(\d{1,2})\s*(years?|yrs?|months?)\b/i);
  if (w) {
    const bought = lines.flatMap(fullDates).filter(d => d <= today && d > addMonths(today, -60));
    const from = bought.length ? Math.max(...bought) : today;
    const day = addMonths(from, Number(w[1]) * (/^m/i.test(w[2]) ? 1 : 12));
    if (day >= today) return { name: name || 'Warranty', day, sure: bought.length > 0 };
  }
  const label = /\b(?:exp(?:iry|ires?|iration|\.)?\b|valid(?:ity)?|use\s+(?:by|before)|best\s+before|renew(?:al)?|(?:policy|cover(?:age)?)\s+(?:end|to|period)|period\s+of\s+insurance|to\s+(?:midnight|date)|doe\b|valid\s*(?:till|until|upto|up\s+to|thru|to)|\(nt\)|\(tr\))/i;
  const near: number[] = [];
  lines.forEach((l, i) => {
    if (!label.test(l)) return;
    // Headings on one line, the dates under them.
    near.push(...fullDates(l), ...(lines[i + 1] ? fullDates(lines[i + 1]) : []), ...(lines[i + 2] && !fullDates(l).length ? fullDates(lines[i + 2]) : []));
    // "VALID THRU 08/29", "EXP 08/2027"
    const mm = l.match(/(?<![\d/.-])(0?[1-9]|1[0-2])\s?[/.-]\s?(20\d{2}|[2-4]\d)(?![\d/.-])/) ?? (/thru|exp/i.test(l) ? lines[i + 1]?.match(/(?<![\d/.-])(0?[1-9]|1[0-2])\s?[/.-]\s?(20\d{2}|[2-4]\d)(?![\d/.-])/) : null);
    if (mm) near.push(new Date(Number(mm[2].length === 2 ? `20${mm[2]}` : mm[2]), Number(mm[1]), 0).getTime());
  });
  // Issue and expiry often stand side by side: the later one.
  const good = near.filter(d => d < addMonths(today, 12 * 50));
  if (good.length) return { name, day: Math.max(...good), sure: true };
  const ahead = lines.flatMap(fullDates).filter(d => d > today && d < addMonths(today, 12 * 50));
  return { name, day: ahead.length ? Math.max(...ahead) : null, sure: false };
}

/** With a photo or PDF: "remind me before this expires", "save the expiry date", "when does this expire". */
export const asksExpiryOf = (prompt: string): boolean =>
  /\bexpir(?:es?|y|ing|ation|ed)\b|\bvalid(?:ity)?\s+(?:till|until|date)|\bwarranty\b.{0,20}\b(?:remind|save|note|add|end|till)|\b(?:remind|save|note|add)\b.{0,30}\b(?:warranty|renew(?:al)?|validity)\b|\bstill\s+valid\b/i.test(prompt) && !/\btranslate|summar/i.test(prompt);

// ------------------------------------------------------------------ keeping

const KEY = 'mobileagent.day.expiries.v1';
let items: Expiry[] = [];
let loaded: Promise<Expiry[]> | null = null;
let seq = 0;
const listeners = new Set<() => void>();

async function keep(next: Expiry[]): Promise<void> {
  items = [...next].sort((a, b) => a.day - b.day);
  listeners.forEach(l => l());
  await saveJson(KEY, items);
}

/** How many days before the day to ring. Many countries want six months left on a passport. */
export function daysBefore(name: string, left: number): number[] {
  const all = /\bpassport|\bvisa\b/i.test(name) ? [180, 30, 7] : left <= 14 ? [2, 0] : [30, 7, 1];
  const fits = all.filter(d => d < left || (d === 0 && left === 0));
  return fits.length ? fits : [0];
}

export function ringsFor(name: string, day: number, now = Date.now()): Array<{ dueAt: number; title: string }> {
  const left = Math.round((day - midnight(now)) / 86400000);
  const verb = /warranty|guarantee|membership|subscription|contract|agreement|lease/i.test(name) ? 'ends' : 'expires';
  return daysBefore(name, left)
    .map(d => {
      const on = midnight(day, -d) + 10 * 3600000;
      const dueAt = on > now ? on : now + 3600000;
      const from = dueAt;
      return { dueAt, title: `${name} ${verb} ${/^(?:today|tomorrow)$/.test(howFar(day, from)) ? howFar(day, from) : `${howFar(day, from)}, on ${dayWords(day, from)}`}` };
    })
    .filter((r, i, list) => list.findIndex(x => Math.abs(x.dueAt - r.dueAt) < 3600000) === i);
}

const plain = (n: string) => n.toLowerCase().replace(/['’]s\b/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Words that name the thing itself, for "when does my insurance expire" → "Car insurance". */
const words = (n: string) => plain(n).split(' ').filter(w => w && !/^(?:my|the|our|a|of|for|card|date)$/.test(w));

export const ExpiryStore = {
  all: (): Expiry[] => items,
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  load(): Promise<Expiry[]> {
    loaded ??= loadJson<Expiry[]>(KEY, []).then(kept => {
      items = Array.isArray(kept) ? kept : [];
      listeners.forEach(l => l());
      return items;
    });
    return loaded;
  },

  /** The ones a name can mean: exactly that, or every word said is in it. */
  named(name: string): Expiry[] {
    const same = items.filter(x => plain(x.name) === plain(name));
    if (same.length) return same;
    const want = words(name);
    return want.length ? items.filter(x => want.every(w => words(x.name).includes(w))) : [];
  },

  /** Saved, or changed when there is one with that name already. */
  async save(name: string, day: number, now = Date.now()): Promise<{ item: Expiry; before: Expiry | null; rings: number[] }> {
    await ExpiryStore.load();
    const before = items.find(x => plain(x.name) === plain(name)) ?? null;
    if (before) await dropRings(before);
    const rings: number[] = [];
    const reminderIds: string[] = [];
    for (const r of ringsFor(before?.name ?? name, day, now)) {
      const made = await PlansStore.add(r).catch(() => null);
      if (!made) continue;
      reminderIds.push(made.item.id);
      rings.push(r.dueAt);
    }
    seq += 1;
    const item: Expiry = { id: before?.id ?? `exp_${now}_${seq}`, name: before?.name ?? name, day, at: now, reminderIds };
    await keep([...items.filter(x => x.id !== item.id), item]);
    return { item, before, rings };
  },

  async remove(id: string): Promise<void> {
    await ExpiryStore.load();
    const hit = items.find(x => x.id === id);
    if (!hit) return;
    await keep(items.filter(x => x.id !== id));
    await dropRings(hit);
  },

  /** From a backup: the ones not here yet, with new reminders (the backup has the old ones too). */
  async merge(list: unknown): Promise<void> {
    await ExpiryStore.load();
    for (const x of Array.isArray(list) ? (list as Expiry[]) : []) {
      if (!x || typeof x.name !== 'string' || typeof x.day !== 'number' || items.some(i => plain(i.name) === plain(x.name))) continue;
      const titles = new Set(ringsFor(x.name, x.day).map(r => r.title));
      // Its reminders came back with the other reminders: found again by their words.
      const mine = PlansStore.all().filter(r => titles.has(r.title)).map(r => r.id);
      if (mine.length) await keep([...items, { ...x, reminderIds: mine }]);
      else await ExpiryStore.save(x.name, x.day);
    }
  },

  /** For tests. */
  reset(): void {
    items = [];
    loaded = null;
  },
};

async function dropRings(x: Expiry): Promise<void> {
  for (const id of x.reminderIds) await PlansStore.remove(id).catch(() => undefined);
}

export function useExpiries(): Expiry[] {
  useEffect(() => {
    ExpiryStore.load();
  }, []);
  return useSyncExternalStore(ExpiryStore.subscribe, ExpiryStore.all, ExpiryStore.all);
}

/** "12 March 2027, in 3 months"; "Expired 2 days ago". */
export function expiryLine(x: Pick<Expiry, 'day'>, now = Date.now()): string {
  if (x.day < midnight(now)) return `Ran out ${howFar(x.day, now)}, on ${dayWords(x.day, now)}`;
  const far = howFar(x.day, now);
  const on = dayWords(x.day, now);
  return far === on ? on[0].toUpperCase() + on.slice(1) : `${on}, ${far}`;
}
