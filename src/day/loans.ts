/**
 * Who owes whom: "I gave Ravi 500, he will return it on Friday". Kept on this
 * phone, not counted as spending, with a reminder on the day it is due back.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { digits } from '../agent/Numbers';
import { PlansStore } from '../plans/PlansStore';
import { loadJson, saveJson } from './keep';
import { dayWords, saidDay } from './onDay';
import { midnight, rupees } from './spending';

/** lent: they owe you. borrowed: you owe them. */
export type LoanDir = 'lent' | 'borrowed';

export interface Loan {
  id: string;
  dir: LoanDir;
  /** "Ravi", "Your brother". */
  who: string;
  amount: number;
  /** Still to come back: less than `amount` once part of it has. */
  left: number;
  at: number;
  /** The day they said, if they did. */
  backBy: number | null;
  reminderId?: string;
  doneAt?: number;
}

export type LoanAsk =
  | { kind: 'add'; dir: LoanDir; who: string | null; amount: number | null; backBy: number | null; yesterday?: true }
  /** "I gave Ravi 500": a gift, a payment or a loan. */
  | { kind: 'which'; who: string; amount: number; what?: string }
  /** `sure` is false for "Ravi gave me 500": only when Ravi owes something. */
  | { kind: 'back'; dir: LoanDir; who: string; amount: number | null; sure: boolean }
  | { kind: 'list'; dir: LoanDir | null; who: string | null }
  | { kind: 'remove'; who: string | null };

// ------------------------------------------------------------------ reading

const NOBODY = /^(?:me|you|it|that|this|there|here|him|her|them|someone|somebody|anyone|anybody|everyone|everybody|people|who|whom|he|she|they|we|us|i|my|the|a|an|money|cash|some|all|back|bank|atm|wallet|account|savings|home|office|shop|store|work|not|never|also|still|just|only|will|has|have|had|is|are|was|and|or|for|to|from|on|in|at|by|of|if|when|what|how|why|dex)$/i;
const KIN = /^(?:friend|brother|sister|bro|sis|dad|mom|mum|father|mother|uncle|aunt(?:y|ie)?|cousin|boss|colleague|roommate|room\s?mate|neighbou?r|wife|husband|son|daughter|landlord|manager|maid|driver|tailor|cook|bestie|best\s+friend|in-?laws?|office\s+friend|college\s+friend|nephew|niece|grand(?:pa|ma|father|mother))$/i;

const N = String.raw`[\p{L}][\p{L}\p{M}.'’-]*`;
const WHO = String.raw`((?!(?:i|we)\b)(?:my\s+)?${N}(?:\s+${N}){0,2}?)`;
const SUM = String.raw`((?:₹|rs\.?|inr)?\s*\d{1,8}(?:\.\d{1,2})?\s*(?:k\b|lakhs?\b|lacs?\b|thousand\b)?\s*(?:₹|rs\b\.?|inr\b|rupees?\b|bucks\b|/-)?)`;
/** What may follow the name or the amount, and is not a part of it. */
const END = String.raw`(?=$|\s*[,.;:!?-]|\s+(?:he|she|they|and|who|which|for|on|by|as|today|yesterday|until|till|will|to|in|next|tomorrow|tonight|this|with|it|back|that|because|last|cash|before|after|at|from|loan|but|now|via|through|since|just|\d))`;
const SELF = String.raw`^(?:(?:please\s+)?(?:remember|note|save|add|record|log|write)(?:\s+(?:down|this|that|it))*\s*[:,-]?\s+)?`;
const I = String.raw`(?:i|we)(?:\s*['’]ve|\s+have|\s+had)?\s+(?:just\s+|also\s+|already\s+)?`;
const re = (body: string) => new RegExp(body, 'iu');

const LOAN_WORD = /\b(?:loan(?:ed)?|lent|lend|borrow(?:ed)?|debt|udh?aa?r|owes?|appu|karz|returnable|temporar(?:y|ily))\b/i;
const COMES_BACK = re(
  String.raw`\b(?:will|['’]ll|wil|going\s+to|gonna|has\s+to|have\s+to|needs?\s+to|should|must|supposed\s+to|promised\s+to|said|says|agreed\s+to|to\s+be)\b.{0,24}?\b(?:return(?:ed)?|repay|repaid|refund|give|pay|send|settle|transfer)\b|\b(?:give|pay|send|return)\s*(?:it|me|that|the\s+money)?\s*back\b|\breturn(?:s|ing)?\s+(?:it|by|on|in|next|tomorrow|within)\b|^\s*[,-]?\s*back\s+(?:by|on|in|next|tomorrow|within)\b`,
);

function sum(said: string | undefined): number | null {
  if (!said) return null;
  const m = said.toLowerCase().match(/(\d+(?:\.\d+)?)\s*(k|lakhs?|lacs?|thousand)?/);
  if (!m) return null;
  const n = Number(m[1]) * (!m[2] ? 1 : /^l/.test(m[2]) ? 100000 : 1000);
  return n > 0 && n < 1e9 ? Math.round(n * 100) / 100 : null;
}

const marked = (said: string | undefined): boolean => /₹|rs|inr|rupee|bucks|\/-|\dk|\sk\b|lakh|lac|thousand/i.test(said ?? '');

/** "my friend Ravi" → "Ravi"; "my brother" → "Your brother"; null for "him" or "the shop". */
export function whoName(said: string): string | null {
  const words = said.trim().replace(/[.,'’-]+$/, '').split(/\s+/);
  const mine = /^my$/i.test(words[0]);
  if (mine) words.shift();
  if (words.length > 1 && (mine || /^(?:mr|mrs|ms)\.?$/i.test(words[0])) && KIN.test(words[0])) {
    words.shift();
  }
  if (!words.length || words.some(w => NOBODY.test(w))) return null;
  const name = words.map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
  if (KIN.test(words.join(' '))) return mine ? `Your ${words.join(' ').toLowerCase()}` : name;
  return name;
}

/** Null when it is not about money lent, borrowed or given back. */
export function parseLoan(prompt: string, now = Date.now()): LoanAsk | null {
  const p = digits(prompt)
    .replace(/(\d),(?=\d{2,3}(?!\d))/g, '$1')
    .replace(/[“”"]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[?.!\s]+$/, '');
  if (!p || p.length > 200) return null;

  const listed = readList(p);
  if (listed) return listed;
  const removed = readRemove(p);
  if (removed) return removed;

  const yesterday = /\byesterday\b/i.test(p) ? ({ yesterday: true } as const) : null;
  const backBy = (tail: string): number | null => {
    const d = saidDay(tail.replace(/\b(?:today|yesterday)\b/gi, ' '), now);
    return d && d.day >= midnight(now) ? d.day : null;
  };
  const add = (dir: LoanDir, who: string, amount: string | undefined, tail: string): LoanAsk | null => {
    const name = whoName(who);
    const n = sum(amount);
    if (n === null || (!name && !/^(?:him|her|them|someone|somebody|people)$/i.test(who.trim()))) return null;
    return { kind: 'add', dir, who: name, amount: n, backBy: backBy(tail), ...yesterday };
  };
  const tailOf = (m: RegExpMatchArray) => p.slice((m.index ?? 0) + m[0].length);

  // ---- Given back. Before the rest: "Ravi gave me back 500" is not a new loan.
  const back = readBack(p);
  if (back) return back;

  // ---- They owe you.
  let m =
    p.match(re(`${SELF}${WHO}\\s+(?:still\\s+)?owes\\s+(?:me|us)\\s+${SUM}${END}`)) ??
    p.match(re(`${SELF}${WHO}\\s+(?:has\\s+to|have\\s+to|needs\\s+to|should|must|will)\\s+(?:give|return|pay|repay|send)\\s+(?:me|us)\\s+(?:back\\s+)?${SUM}${END}`)) ??
    p.match(re(`${SELF}${WHO}\\s+(?:has\\s+)?(?:just\\s+)?borrowed\\s+${SUM}${END}(?:\\s+from\\s+(?:me|us)\\b)?`)) ??
    p.match(re(`${SELF}${WHO}\\s+(?:has\\s+)?(?:just\\s+)?took\\s+${SUM}\\s+from\\s+(?:me|us)\\b`));
  if (m) return add('lent', m[1], m[2], tailOf(m));

  const GAVE = '(gave|given|lent|loaned|sent|transferred|paid)';
  const direct = p.match(re(`${SELF}(?:${I})?${GAVE}\\s+(?!back\\b)${WHO}\\s+(?:cash\\s+|a\\s+loan\\s+of\\s+|a\\s+sum\\s+of\\s+)?${SUM}${END}`));
  const toWho = p.match(re(`${SELF}(?:${I})?${GAVE}\\s+(?:a\\s+loan\\s+of\\s+)?${SUM}\\s+(?:cash\\s+|as\\s+(?:a\\s+)?loan\\s+)?to\\s+${WHO}${END}`));
  m = direct ?? toWho;
  if (m) {
    const [who, amount] = direct ? [m[2], m[3]] : [m[3], m[2]];
    const tail = tailOf(m);
    const strong = /^(?:lent|loaned)$/i.test(m[1]) || LOAN_WORD.test(p) || COMES_BACK.test(tail);
    if (strong) return add('lent', who, amount, tail);
    // "I gave 500 to Ravi" stays spending, as before. "I gave Ravi 500" could be either.
    const name = whoName(who);
    const n = sum(amount);
    // "for lunch" says what it was for, not whether it comes back.
    const what = tail.match(/^\s*for\s+(?:the\s+|a\s+|an\s+|some\s+|his\s+|her\s+|their\s+)?(?!\d)([\p{L}\p{M}'’-]+(?:\s+[\p{L}\p{M}'’-]+){0,2}?)\s*(?:today|yesterday|now|just\s+now)?$/iu)?.[1];
    const whole = !!what || /^\s*(?:cash|today|yesterday|now|just\s+now)*\s*$/i.test(tail);
    if (direct && name && n && (n >= 10 || marked(amount)) && whole && /^(?:gave|given|sent|transferred)$/i.test(m[1])) return { kind: 'which', who: name, amount: n, ...(what ? { what } : null) };
    return null;
  }

  // ---- You owe them.
  m = p.match(re(`${SELF}(?:i|we)\\s+(?:still\\s+)?owe\\s+${WHO}\\s+${SUM}${END}`)) ?? p.match(re(`${SELF}(?:i|we)\\s+(?:still\\s+)?(?:have\\s+to|need\\s+to|must|should)\\s+(?:return|repay)\\s+${WHO}\\s+${SUM}${END}`));
  if (m) return add('borrowed', m[1], m[2], tailOf(m));
  m =
    p.match(re(`${SELF}(?:i|we)\\s+(?:still\\s+)?owe\\s+${SUM}\\s+to\\s+${WHO}${END}`)) ??
    p.match(re(`${SELF}(?:i|we)\\s+(?:still\\s+)?(?:have\\s+to|need\\s+to|must|should)\\s+(?:return|repay|give\\s+back|pay\\s+back)\\s+${SUM}\\s+to\\s+${WHO}${END}`)) ??
    p.match(re(`${SELF}(?:${I})?(?:borrowed|took\\s+a\\s+loan\\s+of|took)\\s+${SUM}\\s+(?:cash\\s+|as\\s+(?:a\\s+)?loan\\s+)?from\\s+${WHO}${END}`));
  if (m) return add('borrowed', m[2], m[1], tailOf(m));
  m = p.match(re(`${SELF}${WHO}\\s+(?:has\\s+)?(?:just\\s+)?(lent|loaned|gave|sent)\\s+(?:me|us)\\s+${SUM}${END}`));
  if (m) {
    const tail = tailOf(m);
    if (/^(?:lent|loaned)$/i.test(m[2]) || LOAN_WORD.test(p) || COMES_BACK.test(tail)) return add('borrowed', m[1], m[3], tail);
    // "Ravi gave me 500": what they owed, if they did.
    const name = whoName(m[1]);
    const n = sum(m[3]);
    return name && n ? { kind: 'back', dir: 'lent', who: name, amount: n, sure: false } : null;
  }

  // ---- Something is missing: ask for it.
  m = p.match(re(`${SELF}(?:${I})(?:lent|loaned)\\s+${SUM}$`));
  if (m) return { kind: 'add', dir: 'lent', who: null, amount: sum(m[1]), backBy: null, ...yesterday };
  m = p.match(re(`${SELF}(?:${I})borrowed\\s+${SUM}$`));
  if (m) return { kind: 'add', dir: 'borrowed', who: null, amount: sum(m[1]), backBy: null, ...yesterday };
  m = p.match(re(`${SELF}(?:${I})(?:lent|loaned)\\s+(?:some\\s+)?(?:money|cash)\\s+to\\s+${WHO}$`)) ?? p.match(re(`${SELF}(?:${I})(?:lent|loaned)\\s+${WHO}\\s+(?:some\\s+)?(?:money|cash)$`)) ?? p.match(re(`${SELF}${WHO}\\s+owes\\s+me\\s+(?:some\\s+)?(?:money|cash)$`));
  if (m && whoName(m[1])) return { kind: 'add', dir: 'lent', who: whoName(m[1]), amount: null, backBy: null, ...yesterday };
  m = p.match(re(`${SELF}(?:${I})borrowed\\s+(?:some\\s+)?(?:money|cash)\\s+from\\s+${WHO}$`)) ?? p.match(re(`${SELF}(?:i|we)\\s+owe\\s+${WHO}\\s+(?:some\\s+)?(?:money|cash)$`));
  if (m && whoName(m[1])) return { kind: 'add', dir: 'borrowed', who: whoName(m[1]), amount: null, backBy: null, ...yesterday };
  return null;
}

const THE = String.raw`(?:(?:the|my|his|her|their|our|all|all\s+the|all\s+my|full|whole|entire|remaining|rest\s+of\s+the)\s+)*`;
const MONEY_WORD = String.raw`(?:money|cash|amount|loan|debt|dues?|it|everything|all|that|full)`;

function readBack(p: string): LoanAsk | null {
  const done = (dir: LoanDir, who: string, amount: string | undefined, sure = true): LoanAsk | null => {
    const name = whoName(who);
    return name ? { kind: 'back', dir, who: name, amount: sum(amount), sure } : null;
  };
  const END_BACK = String.raw`(?:\s+(?:today|yesterday|now|just\s+now|in\s+(?:full|cash)|by\s+(?:cash|upi|gpay|phonepe)))*$`;
  // "Ravi returned 300", "Ravi paid me back", "Ravi gave my money back".
  let m =
    p.match(re(`^${WHO}\\s+(?:has\\s+|have\\s+)?(?:just\\s+)?(?:returned|repaid|cleared|settled)(?:\\s+(?:me|us))?(?:\\s+${THE}(?:${SUM}|${MONEY_WORD}))?(?:\\s+(?:back|to\\s+me|to\\s+us|he\\s+owed(?:\\s+me)?|she\\s+owed(?:\\s+me)?))*${END_BACK}`)) ??
    p.match(re(`^${WHO}\\s+(?:has\\s+|have\\s+)?(?:just\\s+)?(?:paid|gave|given|sent|transferred)(?:\\s+(?:me|us))?\\s+(?:back\\s+)${THE}(?:${SUM}|${MONEY_WORD})${END_BACK}`)) ??
    p.match(re(`^${WHO}\\s+(?:has\\s+|have\\s+)?(?:just\\s+)?(?:paid|gave|given|sent|transferred)(?:\\s+(?:me|us))?(?:\\s+${THE}(?:${SUM}|${MONEY_WORD}))?\\s+back(?:\\s+to\\s+(?:me|us))?${END_BACK}`));
  if (m) return done('lent', m[1], m[2]);
  m = p.match(re(`^(?:${I})?(?:got|received|collected|recovered)\\s+(?:back\\s+)?${THE}(?:${SUM}|${MONEY_WORD})\\s+(back\\s+)?from\\s+${WHO}(\\s+back)?${END_BACK}`));
  if (m) return done('lent', m[3], m[1], /\bback\b|\b(?:collected|recovered)\b|\bmy\b|\bloan\b/i.test(p));
  // "Ravi paid me 500", "Ravi paid 500": when Ravi owes something.
  m = p.match(re(`^${WHO}\\s+(?:has\\s+)?(?:just\\s+)?paid(?:\\s+(?:me|us))?\\s+${SUM}${END_BACK}`)) ?? p.match(re(`^${WHO}\\s+(?:has\\s+)?(?:just\\s+)?paid\\s+(?:me|us)()${END_BACK}`));
  if (m && whoName(m[1])) return done('lent', m[1], m[2], false);

  // "I paid Ravi back", "I returned 200 to Ravi".
  m =
    p.match(re(`^(?:${I})?(?:returned|repaid)\\s+${THE}(?:${SUM}|${MONEY_WORD})\\s+(?:back\\s+)?to\\s+()${WHO}${END_BACK}`)) ??
    p.match(re(`^(?:${I})?(?:paid|gave|sent)\\s+back\\s+${THE}(?:${SUM}|${MONEY_WORD})\\s+to\\s+()${WHO}${END_BACK}`)) ??
    p.match(re(`^(?:${I})?(?:paid|gave|sent)\\s+${THE}(?:${SUM}|${MONEY_WORD})\\s+back\\s+to\\s+()${WHO}${END_BACK}`));
  if (m) return done('borrowed', m[3], m[1]);
  m =
    p.match(re(`^(?:${I})(?:returned|repaid|cleared|settled(?:\\s+with)?)\\s+${WHO}(?:\\s*['’]s)?(?:\\s+${THE}(?:${SUM}|${MONEY_WORD}))?(?:\\s+back)?${END_BACK}`)) ??
    p.match(re(`^(?:${I})(?:paid|gave|sent)\\s+back\\s+${WHO}(?:\\s+${THE}(?:${SUM}|${MONEY_WORD}))?${END_BACK}`)) ??
    p.match(re(`^(?:${I})(?:paid|gave|sent)\\s+${WHO}\\s+${THE}(?:${SUM}|${MONEY_WORD})\\s+back${END_BACK}`)) ??
    p.match(re(`^(?:${I})(?:paid|gave|sent)\\s+${WHO}\\s+back(?:\\s+${THE}(?:${SUM}|${MONEY_WORD}))?${END_BACK}`));
  if (m) return done('borrowed', m[1], m[2]);
  // "I paid Ravi 200", "I paid 200 to Ravi": when you owe Ravi something.
  m = p.match(re(`^(?:${I})paid\\s+${WHO}\\s+${SUM}${END_BACK}`));
  if (m) return done('borrowed', m[1], m[2], false);
  m = p.match(re(`^(?:${I})(?:paid|gave|sent)\\s+${SUM}\\s+to\\s+${WHO}${END_BACK}`));
  if (m) return done('borrowed', m[2], m[1], false);
  return null;
}

function readList(p: string): LoanAsk | null {
  const list = (dir: LoanDir | null, who?: string): LoanAsk | null => {
    const name = who ? whoName(who) : null;
    return who && !name ? { kind: 'list', dir, who: null } : { kind: 'list', dir, who: name };
  };
  if (
    /^(?:(?:show|tell|list|check)(?:\s+me)?\s+)?(?:who(?:\s+all)?|which\s+people|people\s+who|everyone\s+who)\s+(?:still\s+)?(?:owes?|(?:has|have)\s+to\s+(?:pay|give|return|repay))\s+(?:me|us)\b(?:\s+(?:back|money|cash|now|what|how\s+much|and\s+how\s+much|anything))*$/i.test(p) ||
    /^(?:who\s+(?:all\s+)?(?:borrowed|took)\s+(?:money|cash)\s+from\s+me|(?:who(?:m)?|who\s+all)\s+(?:did|have)\s+i\s+(?:lend|lent|give|given)\s+(?:money|cash|a\s+loan)(?:\s+to)?|how\s+much\s+(?:money\s+)?(?:do\s+(?:people|others|they|friends)\s+owe\s+me|am\s+i\s+owed|is\s+owed\s+to\s+me|(?:have|did)\s+i\s+(?:lent|lend)(?:\s+(?:out|people))?))$/i.test(p)
  ) return list('lent');
  if (
    /^(?:(?:show|tell|list|check)(?:\s+me)?\s+)?(?:who(?:m)?(?:\s+all)?|how\s+much(?:\s+money)?|what(?:\s+all)?)\s+(?:do|did)\s+i\s+(?:still\s+)?owe(?:\s+(?:money|to|people|anyone|others|in\s+all|in\s+total|now|altogether))*$/i.test(p) ||
    /^(?:do\s+i\s+owe\s+(?:anyone|anybody|someone|people)(?:\s+(?:money|anything))?|(?:who(?:m)?\s+(?:did|have)\s+i\s+borrow(?:ed)?\s+(?:money\s+)?from)|who(?:m)?\s+(?:do|should)\s+i\s+(?:have\s+to\s+)?(?:pay|repay)\s+back)$/i.test(p)
  ) return list('borrowed');
  if (/^(?:(?:show|list|check|open|see|what\s+are|tell\s+me)\s+)?(?:me\s+)?(?:(?:all|my|the|pending|open)\s+)*(?:loans?|debts?|udh?aa?r|money\s+(?:lent|owed|i\s+lent)|pending\s+money|owed\s+money|iou'?s?)(?:\s+(?:list|given|and\s+debts))*$/i.test(p) && !/^(?:a\s+)?loan$/i.test(p)) return list(null);
  let m =
    p.match(re(`^(?:how\\s+much(?:\\s+money)?|what)\\s+(?:does|do|did|is)\\s+${WHO}\\s+(?:still\\s+)?(?:owe|owes|owing|have\\s+to\\s+(?:pay|give|return))(?:\\s+(?:me|us))?(?:\\s+(?:now|back|in\\s+all|in\\s+total))?$`)) ??
    p.match(re(`^(?:does|do)\\s+${WHO}\\s+(?:still\\s+)?owe\\s+(?:me|us)(?:\\s+(?:anything|money|any\\s+money|something|cash))?$`)) ??
    p.match(re(`^(?:did|has|have)\\s+${WHO}\\s+(?:return(?:ed)?|repa(?:y|id)|pa(?:y|id)|give|given|sen[dt])\\s+(?:me\\s+)?(?:back\\s+)?(?:(?:my|the)\\s+)?(?:money|cash|loan|it|amount)?\\s*(?:back|to\\s+me|yet)*$`));
  if (m && whoName(m[1]) && /\b(?:owe|owes|owing|return|returned|repay|repaid|back|loan|money|have\s+to)\b/i.test(p)) return list('lent', m[1]);
  m =
    p.match(re(`^(?:how\\s+much(?:\\s+money)?|what)\\s+(?:do|did)\\s+i\\s+(?:still\\s+)?(?:owe|have\\s+to\\s+(?:pay|return|give)(?:\\s+back)?)\\s+(?:to\\s+)?${WHO}(?:\\s+(?:now|back))?$`)) ??
    p.match(re(`^do\\s+i\\s+(?:still\\s+)?owe\\s+${WHO}(?:\\s+(?:anything|money|any\\s+money|something|cash))?$`));
  if (m && whoName(m[1])) return list('borrowed', m[1]);
  return null;
}

function readRemove(p: string): LoanAsk | null {
  const m =
    p.match(re(`^(?:delete|remove|clear|forget|cancel)\\s+(?:the\\s+|my\\s+)?(?:loan|debt|udh?aa?r)\\s+(?:of|from|to|for|with|given\\s+to)\\s+${WHO}$`)) ??
    p.match(re(`^(?:delete|remove|clear|forget|cancel)\\s+(?:what\\s+)?${WHO}\\s+owes(?:\\s+me)?$`)) ??
    p.match(re(`^(?:delete|remove|clear|forget|cancel)\\s+${WHO}(?:\\s*['’]s)?\\s+(?:loan|debt|udh?aa?r)$`)) ??
    p.match(re(`^${WHO}\\s+(?:does\\s*n['’]?o?t|does\\s+not|do\\s*n['’]?t|no\\s+longer)\\s+owes?\\s+me(?:\\s+(?:anything|money|any\\s+money|any\\s?more|now))*$`)) ??
    p.match(re(`^i\\s+(?:do\\s*n['’]?o?t|do\\s+not|no\\s+longer)\\s+owe\\s+${WHO}(?:\\s+(?:anything|money|any\\s+money|any\\s?more|now))*$`));
  if (m) return whoName(m[1]) ? { kind: 'remove', who: whoName(m[1]) } : null;
  return /^(?:delete|remove|clear|forget)\s+(?:all\s+)?(?:the\s+|my\s+)?(?:loans|debts|loans\s+list)$/i.test(p) ? { kind: 'remove', who: null } : null;
}

// ------------------------------------------------------------------ keeping

const KEY = 'mobileagent.day.loans.v1';
const HOUR = 3600000;
let loans: Loan[] = [];
let loaded: Promise<Loan[]> | null = null;
let seq = 0;
const listeners = new Set<() => void>();

async function keep(next: Loan[]): Promise<void> {
  loans = next;
  listeners.forEach(l => l());
  await saveJson(KEY, loans);
}

const key = (name: string) => name.toLowerCase().replace(/^your\s+/, '').replace(/[.'’]/g, '').trim();

/** Ten in the morning of that day; later the same day when ten has gone. */
export function ringAt(backBy: number | null, now = Date.now()): number {
  if (backBy === null) return midnight(now, 7) + 10 * HOUR;
  const ten = backBy + 10 * HOUR;
  if (ten > now) return ten;
  return backBy + 19 * HOUR > now ? backBy + 19 * HOUR : now + HOUR;
}

export const ringTitle = (l: Pick<Loan, 'dir' | 'who' | 'left'>): string =>
  l.dir === 'lent' ? `Ask ${midName(l.who)} for ${rupees(l.left)} back` : `Give ${midName(l.who)} ${rupees(l.left)} back`;

/** Inside a sentence: "your brother", "Ravi". */
export const midName = (who: string): string => who.replace(/^Your /, 'your ');

export const isOpen = (l: Loan): boolean => !l.doneAt;

export const LoanStore = {
  all: (): Loan[] => loans,
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  load(): Promise<Loan[]> {
    loaded ??= loadJson<Loan[]>(KEY, []).then(kept => {
      loans = Array.isArray(kept) ? kept : [];
      listeners.forEach(l => l());
      return loans;
    });
    return loaded;
  },

  /** Still owed, the oldest first. */
  open: (dir?: LoanDir): Loan[] => loans.filter(l => isOpen(l) && (!dir || l.dir === dir)).sort((a, b) => a.at - b.at),

  /** The people a name can mean: "Ravi" is Ravi Kumar too, unless there is one called just Ravi. */
  named(who: string, dir?: LoanDir): string[] {
    const want = key(who);
    const names = [...new Set(LoanStore.open(dir).map(l => l.who))];
    const same = names.filter(n => key(n) === want);
    if (same.length) return same;
    const words = want.split(' ');
    return names.filter(n => {
      const has = key(n).split(' ');
      return words.every(w => has.includes(w)) || has.every(w => words.includes(w));
    });
  },

  async add(input: { dir: LoanDir; who: string; amount: number; backBy: number | null; at?: number }, now = Date.now()): Promise<Loan> {
    await LoanStore.load();
    seq += 1;
    const loan: Loan = { id: `loan_${now}_${seq}`, dir: input.dir, who: input.who, amount: input.amount, left: input.amount, at: input.at ?? now, backBy: input.backBy };
    const ring = await PlansStore.add({ title: ringTitle(loan), dueAt: ringAt(loan.backBy, now) }).catch(() => null);
    if (ring) loan.reminderId = ring.item.id;
    await keep([...loans, loan].slice(-500));
    return loan;
  },

  /** Money came back: from the oldest on. Tells what is still open, and what was too much. */
  async back(who: string, dir: LoanDir, amount: number | null): Promise<{ paid: number; left: number; extra: number }> {
    await LoanStore.load();
    let rest = amount ?? Infinity;
    let paid = 0;
    const next: Loan[] = [];
    const order = LoanStore.open(dir).filter(l => l.who === who);
    const changed = new Map<string, Loan>();
    for (const l of order) {
      if (rest <= 0) break;
      const part = Math.min(rest, l.left);
      rest -= part;
      paid += part;
      const left = Math.round((l.left - part) * 100) / 100;
      changed.set(l.id, { ...l, left, ...(left <= 0 ? { doneAt: Date.now() } : null) });
    }
    for (const l of loans) next.push(changed.get(l.id) ?? l);
    await keep(next);
    for (const l of changed.values()) await ringAgain(l);
    return { paid, left: LoanStore.open(dir).filter(l => l.who === who).reduce((s, l) => s + l.left, 0), extra: amount === null ? 0 : Math.max(0, Math.round(rest * 100) / 100) };
  },

  async setDone(id: string, done: boolean): Promise<void> {
    await LoanStore.load();
    const next = loans.map(l => (l.id !== id ? l : done ? { ...l, left: 0, doneAt: Date.now() } : { ...l, left: l.left || l.amount, doneAt: undefined }));
    await keep(next);
    const l = next.find(x => x.id === id);
    if (l) await ringAgain(l);
  },

  /** Undo of "Got it back": as it was. */
  async putBack(loan: Loan): Promise<void> {
    await LoanStore.load();
    const was = { ...loan, doneAt: undefined };
    await keep(loans.some(l => l.id === loan.id) ? loans.map(l => (l.id === loan.id ? was : l)) : [...loans, was]);
    await ringAgain(was);
  },

  async remove(ids: string[]): Promise<void> {
    await LoanStore.load();
    const gone = loans.filter(l => ids.includes(l.id));
    await keep(loans.filter(l => !ids.includes(l.id)));
    for (const l of gone) if (l.reminderId) await PlansStore.remove(l.reminderId).catch(() => undefined);
  },

  /** From a backup: the ones not here yet. */
  async merge(list: unknown): Promise<void> {
    await LoanStore.load();
    const good = (Array.isArray(list) ? list : []).filter((l): l is Loan => !!l && typeof l.id === 'string' && typeof l.who === 'string' && typeof l.left === 'number' && (l.dir === 'lent' || l.dir === 'borrowed'));
    const fresh = good.filter(l => !loans.some(x => x.id === l.id));
    if (fresh.length) await keep([...loans, ...fresh]);
  },

  /** For tests. */
  reset(): void {
    loans = [];
    loaded = null;
  },
};

/** The reminder says what is left; none once it is all back. */
async function ringAgain(l: Loan): Promise<void> {
  const ring = l.reminderId ? PlansStore.find(l.reminderId) : undefined;
  if (!isOpen(l)) {
    if (l.reminderId) await PlansStore.remove(l.reminderId).catch(() => undefined);
    return;
  }
  if (ring) {
    await PlansStore.update(ring.id, { title: ringTitle(l) }).catch(() => undefined);
    return;
  }
  const again = await PlansStore.add({ title: ringTitle(l), dueAt: ringAt(l.backBy) }).catch(() => null);
  if (again) {
    const reminderId = again.item.id;
    await keep(loans.map(x => (x.id === l.id ? { ...x, reminderId } : x)));
  }
}

export function useLoans(): Loan[] {
  useEffect(() => {
    LoanStore.load();
  }, []);
  return useSyncExternalStore(LoanStore.subscribe, LoanStore.all, LoanStore.all);
}

// ------------------------------------------------------------------ saying

export interface Owed {
  who: string;
  dir: LoanDir;
  left: number;
  loans: Loan[];
  /** The first day something was promised back. */
  backBy: number | null;
}

/** One line for each person, the largest first. */
export function owed(list: Loan[], dir?: LoanDir | null): Owed[] {
  const by = new Map<string, Owed>();
  for (const l of list.filter(x => isOpen(x) && (!dir || x.dir === dir))) {
    const id = `${l.dir} ${key(l.who)}`;
    const o = by.get(id) ?? { who: l.who, dir: l.dir, left: 0, loans: [], backBy: null };
    o.left = Math.round((o.left + l.left) * 100) / 100;
    o.loans.push(l);
    if (l.backBy !== null) o.backBy = o.backBy === null ? l.backBy : Math.min(o.backBy, l.backBy);
    by.set(id, o);
  }
  return [...by.values()].sort((a, b) => (a.dir === b.dir ? b.left - a.left : a.dir === 'lent' ? -1 : 1));
}

/** "back tomorrow", "was due on Friday 18 December", "since 3 December". */
export function owedWhen(o: Pick<Owed, 'backBy' | 'loans'>, now = Date.now()): string {
  if (o.backBy !== null) {
    if (o.backBy >= midnight(now)) return `due back ${/^(?:today|tomorrow)$/.test(dayWords(o.backBy, now)) ? '' : 'on '}${dayWords(o.backBy, now)}`;
    return `was due back ${dayWords(o.backBy, now) === 'yesterday' ? '' : 'on '}${dayWords(o.backBy, now)}`;
  }
  const first = Math.min(...o.loans.map(l => l.at));
  return `since ${dayWords(midnight(first), now)}`;
}

/** "Ravi owes you ₹500", "You owe your brother ₹200". */
export const owedLine = (o: Pick<Owed, 'who' | 'dir' | 'left'>, bold = false): string => {
  const sumText = bold ? `**${rupees(o.left)}**` : rupees(o.left);
  return o.dir === 'lent' ? `${o.who} owes you ${sumText}` : `You owe ${midName(o.who)} ${sumText}`;
};
