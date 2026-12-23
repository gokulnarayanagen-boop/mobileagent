/** What someone types into the Money box: "noodles 50", "50 for tea", "2 coffee 80, auto 60". Everything there is money. */
import { digits } from '../agent/Numbers';

export interface Typed {
  amount: number;
  /** What it was for; empty when they did not say. */
  note: string;
  /** Given to somebody: "500 to Ravi". */
  toSomeone: boolean;
}

const UNIT =
  /^\s?(?:kgs?|kilos?|g|gms?|grams?|l|lt?rs?|lit(?:er|re)s?|ml|mg|pcs?|pieces?|packs?|packets?|pkts?|plates?|cups?|glass(?:es)?|bottles?|dozens?|nos?|days?|months?|weeks?|years?|kms?|hours?|hrs?|mins?|minutes?|gb|mb|inch(?:es)?|people|persons?|am|pm)\b/i;

interface Found {
  at: number;
  end: number;
  amount: number;
  /** ₹, rs, /-: money for sure. */
  marked: boolean;
}

/** The numbers that can be an amount: not "2 kg", "5star" or "1st". */
function numbers(text: string): Found[] {
  const out: Found[] = [];
  const re = /(₹\s?|\b(?:rs|inr)\b\.?\s?)?(\d{1,7}(?:\.\d{1,2})?)(\s?k\b)?(\s?(?:₹|(?:rs|inr|rupees?|bucks)\b\.?)|\s?\/-)?/gi;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const before = text[m.index - 1] ?? ' ';
    const end = m.index + m[0].length;
    const marked = !!(m[1] || m[4]);
    if (!marked && (/[\p{L}\d.]/u.test(before) || (!m[3] && /^[\p{L}%\d]/u.test(text.slice(end))) || (!m[3] && UNIT.test(text.slice(end))))) continue;
    const amount = Number(m[2]) * (m[3] ? 1000 : 1);
    if (amount > 0) out.push({ at: m.index, end, amount, marked });
  }
  return out;
}

const VERB = /^(?:i\s+|we\s+)?(?:just\s+)?(?:please\s+)?(?:add|log|record|note|put|spent|spend|paid|pay|gave|give|given|bought|buy|got|get|ordered|took|sent|lent|had|ate)\b\s*(?:back\s+)?/i;
const JOIN = /^(?:for|on|at|to|in|of|towards|is|was|cost|costs|worth|an?|the|some)\s+/i;
const GIVEN = /^(?:i\s+|we\s+)?(?:just\s+)?(?:gave|sent|lent|paid\s+back)\b|(?:^|\s)to\s/i;

/** One thing and its amount; null when it has no amount. */
function one(piece: string): Typed | null {
  const text = piece.trim();
  const found = numbers(text);
  const last = found[found.length - 1];
  if (!last) return null;
  const lead = text.slice(0, found[0].at).replace(VERB, '').trim() === '';
  const hit =
    [...found].reverse().find(f => f.marked) ??
    // "50 for dolo 650", then "2 coffee 80", then "50 noodles". "3 samosas" says how many, not how much.
    (lead && /^\s*(?:for|on|to|at|towards)\s/i.test(text.slice(found[0].end)) ? found[0] : undefined) ??
    (!/\p{L}/u.test(text.slice(last.end)) ? last : undefined) ??
    (lead ? (found[0].amount >= 10 ? found[0] : undefined) : last);
  if (!hit) return null;
  const said = `${text.slice(0, hit.at)} ${text.slice(hit.end)}`.replace(/\s+/g, ' ').trim();
  let note = said
    .replace(VERB, '')
    .replace(/\b(?:expenses?|spend|spent|today|(?:in |by )?cash|(?:by |via |through |on |using )?(?:upi|gpay|google pay|phonepe|paytm))\b/gi, ' ')
    .replace(/[^\p{L}\p{M}\p{N}]+$/u, '')
    .replace(/^[^\p{L}\p{M}\p{N}]+/u, '')
    .replace(/\s+/g, ' ');
  while (JOIN.test(note)) note = note.replace(JOIN, '');
  note = note.replace(/\s+(?:for|on|at|to|in|of|is|was|cost|costs|cost me|worth)$/i, '').trim();
  // Only a number: how much, but nothing that says it is money.
  if (!note && !hit.marked && said === '') return null;
  return { amount: hit.amount, note, toSomeone: !!note && GIVEN.test(said) };
}

const every = (pieces: string[]): Typed[] | null => {
  const read = pieces.filter(p => p.trim()).map(one);
  return read.length > 1 && read.every(r => r && r.note) ? (read as Typed[]) : null;
};

/** "Noodles 50, coke 40 and auto 60" is three; "tea and samosa 30" is one. Empty when no amount is found. */
export function readTyped(text: string): { items: Typed[]; yesterday: boolean } {
  const yesterday = /\byesterday\b/i.test(text);
  const said = digits(text)
    .replace(/\byesterday\b/gi, ' ')
    .replace(/(\d),(?=\d{2,3}(?!\d))/g, '$1') // 1,200 → 1200
    .replace(/[?!]+\s*$/, '')
    .trim();
  const byComma = said.split(/[,;\n]+/);
  const pieces = byComma.length > 1 && every(byComma) ? byComma : [said.replace(/\s*\n\s*/g, ', ')];
  const items = pieces.flatMap(p => every(p.split(/\s+(?:and|plus)\s+|\s*[&+]\s*/i)) ?? [one(p)]).filter((t): t is Typed => t !== null);
  return { items, yesterday };
}
