import type { CapturedNotificationInfo, SmsMessageInfo } from '../native/DeviceAgent';
import { digits } from './Numbers';

// ---------------------------------------------------------------------------
// 1. Instant OTP Extractor

export interface OtpCandidateInput {
  source: 'notification' | 'sms';
  sender: string;
  text: string;
  timestamp: number;
}

export interface ExtractedOtp {
  code: string;
  sender: string;
  source: 'notification' | 'sms';
  timestamp: number;
  ageMinutes: number;
}

const OTP_KEYWORD_RE =
  /\b(?:otp|verification\s+code|security\s+code|login\s+code|auth(?:entication)?\s+code|one[-\s]?time\s+(?:password|code|pin)|passcode|secret\s+code|confirm(?:ation)?\s+code|code\s+is|use\s+code)\b/i;

export function parseOtpIntent(prompt: string): { copy: boolean } | null {
  const p = prompt.trim().replace(/[?.!]+$/, '').replace(/\s+/g, ' ');
  if (!p || p.split(' ').length > 12) return null;
  const otp = /\b(?:otps?|one[-\s]?time\s+(?:password|code|pin)|(?:verification|login|security|sign[-\s]?in|auth(?:entication)?)\s+code)\b/i;
  if (/\b(?:what\s+is\s+an?\s+|explain|define|meaning|full\s+form|why|how|never|nobody|scam|safe|share|send|forward|remind|asked|asking)\b/i.test(p) && !/^send\s+me\b/i.test(p)) {
    return null;
  }
  const asks =
    /^(?:(?:show|tell|get|give|read|send|copy|check|find|see|fetch|paste|any|the|my|last|latest|recent|new|what(?:'s|\s+is|\s+was)?|whats|is\s+there|did\s+i\s+get|have\s+i\s+got|do\s+i\s+have|where(?:'s|\s+is))\b)/i;
  if ((otp.test(p) && (asks.test(p) || /^\S+(?:\s\S+){0,3}\s+(?:otp|code)$/i.test(p) || /^(?:otp|one[-\s]?time)/i.test(p))) || /^(?:what(?:'s|\s+is)|whats|copy|read(?:\s+me)?|tell\s+me|show\s+me|get)\s+(?:the|my)\s+(?:latest\s+|last\s+)?code$/i.test(p)) {
    return { copy: !/\bdon'?t\s+copy\b/i.test(p) };
  }
  return null;
}

function findOtpCodeInText(raw: string): string | null {
  if (!OTP_KEYWORD_RE.test(raw)) return null;

  // Strip currency amounts, masked account/card tails ("XX1234", "ending 4321", "A/c *1234"),
  // dates, times, and long phone/reference numbers so we don't mistake Rs. 1500 for an OTP.
  const scrubbed = raw
    .replace(/(?:₹|rs\.?|inr|usd|\$)\s*\d+(?:,\d{3})*(?:\.\d+)?/gi, ' ')
    .replace(/\b\d+(?:,\d{3})+(?:\.\d+)?\b/g, ' ')
    .replace(/(?:xx+|\*\*+|ending(?:\s+with|\s+in)?|a\/c\s*[*x]*|card\s*[*x]*)\s*\d{3,6}/gi, ' ')
    .replace(/\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/g, ' ')
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, ' ')
    .replace(/\b\d{9,}\b/g, ' ');

  // Prefer codes right next to "OTP" / "code" ("OTP is 482910", "482910 is your OTP")
  const directAfter = scrubbed.match(
    /\b(?:otp|code|passcode|pin)\b(?:\s+(?:is|for\s+\w+\s+is|:|-))?\s*\b(\d{4,8})\b/i,
  );
  if (directAfter) return directAfter[1];

  const directBefore = scrubbed.match(
    /\b(\d{4,8})\b\s+(?:is\s+(?:your|the)\s+)?(?:otp|verification\s+code|security\s+code|login\s+code|passcode|one[-\s]?time)/i,
  );
  if (directBefore) return directBefore[1];

  // Fallback: 6-digit code first, then 4–8 digit code (excluding likely calendar years 2020–2035)
  const six = scrubbed.match(/\b(\d{6})\b/);
  if (six) return six[1];

  const all = [...scrubbed.matchAll(/\b(\d{4,8})\b/g)].map(m => m[1]);
  const nonYear = all.find(c => !(c.length === 4 && Number(c) >= 2020 && Number(c) <= 2035));
  return nonYear ?? null;
}

export function extractLatestOtp(
  items: OtpCandidateInput[],
  nowMs = Date.now(),
): ExtractedOtp | null {
  const sorted = [...items].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  for (const item of sorted) {
    const code = findOtpCodeInText(item.text);
    if (code) {
      const ageMinutes = item.timestamp
        ? Math.max(0, Math.round((nowMs - item.timestamp) / 60000))
        : 0;
      return {
        code,
        sender: item.sender || (item.source === 'sms' ? 'SMS' : 'Notification'),
        source: item.source,
        timestamp: item.timestamp,
        ageMinutes,
      };
    }
  }
  return null;
}

export function mergeOtpSources(
  notifications: CapturedNotificationInfo[],
  smsList: SmsMessageInfo[],
): OtpCandidateInput[] {
  const out: OtpCandidateInput[] = [];
  for (const n of notifications) {
    out.push({
      source: 'notification',
      sender: n.title && n.title !== n.appName ? `${n.title} (${n.appName})` : n.appName,
      text: `${n.title ?? ''} ${n.text ?? ''}`.trim(),
      timestamp: n.timestamp,
    });
  }
  for (const s of smsList) {
    if (!s.isInbox) continue;
    out.push({
      source: 'sms',
      sender: s.contactName || s.address || 'SMS',
      text: s.body,
      timestamp: s.timestamp,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 2. Private On-Device SMS / UPI Expense Tracker

export type ExpensePeriod = 'today' | 'yesterday' | 'week' | 'month';

export type ExpenseCategory =
  | 'Food & Dining'
  | 'Transport & Fuel'
  | 'Shopping & Groceries'
  | 'Bills & Utilities'
  | 'Transfers'
  | 'Other';

export interface ParsedTransaction {
  id: string;
  kind: 'debit' | 'credit';
  amount: number;
  currency: string;
  merchant: string;
  category: ExpenseCategory;
  timestamp: number;
}

export interface ExpenseSummary {
  period: ExpensePeriod;
  periodLabel: string;
  currency: string;
  totalSpent: number;
  totalCredited: number;
  debitCount: number;
  creditCount: number;
  byCategory: Array<{ category: ExpenseCategory; amount: number; pct: number }>;
  recent: ParsedTransaction[];
  /** Transactions marked "Not mine" in this period: left out of every figure. */
  hidden: ParsedTransaction[];
}

export interface ExpenseQuestion {
  period: ExpensePeriod;
  /** "on food": that kind first. */
  category?: ExpenseCategory;
}

/** "Tell me my total expenses today", "what did I spend yesterday", "how much on food this week". */
export function parseExpenseIntent(prompt: string): ExpenseQuestion | null {
  const p = prompt.trim().toLowerCase().replace(/[?.!]+$/, '').replace(/\s+/g, ' ');
  if (!p || p.split(' ').length > 16) return null;
  // Advice, reminders and lessons about money are not "what did I spend".
  if (
    /\b(?:how\s+to|how\s+(?:do|can|should)\s+i|should\s+i|tips?|advice|save|reduce|cut|avoid|manage|plan|remind|explain|meaning|difference|ratio|account|write|template|excel|sheet|app|apps|why|average|people|country|government|india\s+spend|delete|clear|remove|add|log|record)\b/.test(p) &&
    !/\bhow\s+do\s+my\s+(?:expenses|spending)\b/.test(p)
  ) {
    return null;
  }
  const things = /\b(?:expenses?|expenditures?|spend(?:ing|ings|s)?|spent|transactions?|kharcha)\b/;
  if (!things.test(p)) return null;
  const mine =
    // "how much did I spend", "what have I spent", "how much I spent today"
    /\b(?:how\s+much|what(?:\s+all)?|where)\b.*\b(?:i|i've|we)\b.*\b(?:spen[dt]|spending)\b/.test(p) ||
    /\b(?:how\s+much)\s+(?:money\s+)?(?:is\s+|was\s+)?(?:spent|spend)\b/.test(p) ||
    /\b(?:my|our|total|overall|today'?s|yesterday'?s|this\s+(?:week|month)'?s|weekly|monthly|daily|recent|latest|last|all|bank|upi)\s+(?:\S+\s+){0,2}(?:expenses?|expenditures?|spend(?:ing|ings|s)?|transactions?|kharcha)\b/.test(p) ||
    /^(?:show|tell|give|check|get|see|list|what(?:'s|\s+is|\s+are|\s+were|\s+was)?|whats|view|track|summari[sz]e|read)\b.*\b(?:expenses?|expenditures?|spend(?:ing|ings|s)?|transactions?|kharcha)\b/.test(p) ||
    /^(?:expenses?|spending|spends?|transactions?|kharcha)(?:\s+(?:summary|report|tracker|today|yesterday|this|last|of|for|in|on)\b.*)?$/.test(p) ||
    /\b(?:expenses?|spending|spends?)\s+(?:summary|report|today|yesterday|this\s+(?:week|month))\b/.test(p);
  if (!mine) return null;
  const period: ExpensePeriod = /\byesterday\b/.test(p)
    ? 'yesterday'
    : /\b(?:today|tonight|daily)\b/.test(p)
      ? 'today'
      : /\b(?:week|weekly|7\s*days|seven\s+days)\b/.test(p)
        ? 'week'
        : 'month';
  const on = p.match(/\b(?:on|for|at)\s+(?!(?:today|yesterday|this|last|the\s+(?:week|month)|my\s+(?:phone|card))\b)([a-z][a-z &]{2,24}?)(?:\s+(?:today|yesterday|this|last|in|so)\b.*)?$/)?.[1];
  const category = on ? classifyMerchant(on, on) : 'Other';
  return category !== 'Other' ? { period, category } : { period };
}

export function periodCutoffMs(period: ExpensePeriod, now = new Date()): {
  sinceMs: number;
  /** Where the period stops; not set when it runs up to now. */
  untilMs?: number;
  label: string;
} {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  if (period === 'today') return { sinceMs: midnight.getTime(), label: 'Today' };
  if (period === 'yesterday') {
    const from = new Date(midnight);
    from.setDate(from.getDate() - 1);
    return { sinceMs: from.getTime(), untilMs: midnight.getTime(), label: 'Yesterday' };
  }
  if (period === 'week') {
    return { sinceMs: now.getTime() - 7 * 86400_000, label: 'Last 7 days' };
  }
  return { sinceMs: now.getTime() - 30 * 86400_000, label: 'Last 30 days' };
}

const PROMO_OR_FAILED_RE =
  /\b(?:pre[-\s]?approved|eligible\s+for|apply\s+now|get\s+(?:a\s+)?loan|offer|cashback\s+up\s+to|failed|declined|reversed|unsuccessful|could\s+not\s+be\s+processed|minimum\s+amount\s+due|total\s+amount\s+due|bill\s+generated|statement\s+is\s+ready)\b/i;

const DEBIT_RE =
  /\b(?:debited|spent|paid|sent|withdrawn|purchase(?:\s+of)?|charged|txn\s+of|deducted|dr\.?\s+(?:from|for)|payment\s+of)\b/i;

const CREDIT_RE =
  /\b(?:credited|received|refund(?:ed)?|deposited|cr\.?\s+to)\b/i;

const AMOUNT_PATTERNS: Array<{ re: RegExp; defaultCurrency: string }> = [
  {
    re: /(?:₹|rs\.?|inr)\s*(\d+(?:,\d{2,3})*(?:\.\d{1,2})?)/i,
    defaultCurrency: '₹',
  },
  {
    re: /(\d+(?:,\d{2,3})*(?:\.\d{1,2})?)\s*(?:inr|rs\.?)\b/i,
    defaultCurrency: '₹',
  },
  {
    re: /(?:usd|\$)\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/i,
    defaultCurrency: '$',
  },
];

export function classifyMerchant(merchant: string, body: string): ExpenseCategory {
  const s = `${merchant} ${body}`.toLowerCase();
  if (
    /\b(?:swiggy|zomato|dominos|pizza|kfc|mcdonald|starbucks|cafe|coffee|restaurant|bakery|biryani|eatclub|magicpin|dining|tea|chai|snacks?|lunch|dinner|breakfast|juice|food|meals?|tiffin|hotel)\b/.test(
      s,
    )
  ) {
    return 'Food & Dining';
  }
  if (
    /\b(?:uber|ola|rapido|metro|irctc|redbus|indigo|air\s*india|makemytrip|goibibo|petrol|diesel|fuel|shell|hpcl|bpcl|indian\s*oil|fastag|toll|parking|auto|bus|cab|taxi|train|ticket)\b/.test(
      s,
    )
  ) {
    return 'Transport & Fuel';
  }
  if (
    /\b(?:amazon|flipkart|myntra|ajio|meesho|nykaa|zepto|blinkit|instamart|bigbasket|dmart|reliance\s+smart|jiomart|supermarket|grocery|groceries|vegetables|veggies|fruits|milk|decathlon|apple|croma)\b/.test(
      s,
    )
  ) {
    return 'Shopping & Groceries';
  }
  if (
    /\b(?:airtel|jio|vi\b|vodafone|bsnl|act\s+fibernet|electricity|bescom|tneb|mahadiscom|water\s+bill|gas|indane|bharatgas|netflix|spotify|youtube|google\s+play|icloud|prime|hotstar|recharge|broadband|insurance|lic)\b/.test(
      s,
    )
  ) {
    return 'Bills & Utilities';
  }
  if (/\b(?:upi|imps|neft|rtgs|trf|transfer)\b/.test(s) && merchant !== 'Purchase') {
    return 'Transfers';
  }
  return 'Other';
}

function extractMerchant(body: string, fallbackSender: string): string {
  const patterns = [
    /\b(?:paid\s+to|sent\s+to|trf\s+to|transfer(?:red)?\s+to|at|towards|to\s+vpa|vpa)\s+([A-Za-z0-9@._&' -]{2,32}?)(?=\s+(?:on|ref|upi|txn|via|from|avl|bal|using|dated|\()|[.,;]|$)/i,
    /\bto\s+([A-Z][A-Za-z0-9&' .-]{2,28}?)(?=\s+(?:on|ref|upi|txn|via|avl|bal)|[.,;]|$)/,
    /\bfrom\s+([A-Za-z0-9@._&' -]{2,28}?)(?=\s+(?:on|ref|upi|txn|via|avl|bal)|[.,;]|$)/i,
  ];
  for (const re of patterns) {
    const m = body.match(re);
    if (m?.[1]) {
      const cleaned = m[1]
        .replace(/@[a-z0-9]+$/i, '')
        .replace(/\b(?:a\/c|acct|account|xx+\d+|upi|ref)\b.*/i, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (cleaned.length >= 2 && !/^(?:your|a\/c|ac|bank|card)$/i.test(cleaned)) {
        return cleaned;
      }
    }
  }
  const cleanSender = fallbackSender.replace(/^[A-Z]{2}-/i, '').trim();
  return cleanSender || 'Purchase';
}

export function parseExpenseTransactions(
  messages: SmsMessageInfo[],
): ParsedTransaction[] {
  const txns: ParsedTransaction[] = [];
  for (const m of messages) {
    if (!m.isInbox) continue;
    const body = (m.body ?? '').replace(/\s+/g, ' ').trim();
    if (!body) continue;
    // Skip pure OTP messages that aren't completed debits/credits
    if (OTP_KEYWORD_RE.test(body) && !/\bdebited\b|\bcredited\b/i.test(body)) continue;
    if (PROMO_OR_FAILED_RE.test(body)) continue;

    const isDebit = DEBIT_RE.test(body);
    const isCredit = CREDIT_RE.test(body);
    if (!isDebit && !isCredit) continue;

    // When a message mentions both ("debited from A/c ... credited to Swiggy"),
    // whichever comes first is the user's own account action.
    let kind: 'debit' | 'credit' = isDebit ? 'debit' : 'credit';
    if (isDebit && isCredit) {
      const dIdx = body.search(DEBIT_RE);
      const cIdx = body.search(CREDIT_RE);
      kind = cIdx >= 0 && cIdx < dIdx ? 'credit' : 'debit';
    }

    let amount = NaN;
    let currency = '₹';
    for (const p of AMOUNT_PATTERNS) {
      const hit = body.match(p.re);
      if (hit?.[1]) {
        amount = Number(hit[1].replace(/,/g, ''));
        currency = p.defaultCurrency;
        break;
      }
    }
    if (!Number.isFinite(amount) || amount <= 0) continue;

    const merchant = extractMerchant(body, m.address);
    const category =
      kind === 'debit' ? classifyMerchant(merchant, body) : 'Transfers';

    txns.push({
      id: m.id || `tx_${m.timestamp}_${txns.length}`,
      kind,
      amount,
      currency,
      merchant,
      category,
      timestamp: m.timestamp,
    });
  }
  return txns.sort((a, b) => b.timestamp - a.timestamp);
}

export function summarizeExpenses(
  messages: SmsMessageInfo[],
  period: ExpensePeriod = 'month',
  now = new Date(),
  excluded: ReadonlySet<string> = new Set(),
  /** Expenses the user added by hand ("add 30rs for tea"). */
  manual: ParsedTransaction[] = [],
): ExpenseSummary {
  const { sinceMs, untilMs, label } = periodCutoffMs(period, now);
  const inside = (t: number) => t >= sinceMs && (untilMs === undefined || t < untilMs);
  const filtered = messages.filter(m => (m.timestamp ? inside(m.timestamp) : untilMs === undefined));
  const all = [
    ...parseExpenseTransactions(filtered),
    ...manual.filter(t => inside(t.timestamp)),
  ].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  const hidden = all.filter(t => excluded.has(t.id));
  const txns = all.filter(t => !excluded.has(t.id));
  const debits = txns.filter(t => t.kind === 'debit');
  const credits = txns.filter(t => t.kind === 'credit');
  const currency = txns[0]?.currency ?? '₹';

  const totalSpent = Number(debits.reduce((acc, t) => acc + t.amount, 0).toFixed(2));
  const totalCredited = Number(credits.reduce((acc, t) => acc + t.amount, 0).toFixed(2));

  const catTotals = new Map<ExpenseCategory, number>();
  for (const d of debits) {
    catTotals.set(d.category, (catTotals.get(d.category) ?? 0) + d.amount);
  }
  const byCategory = [...catTotals.entries()]
    .map(([category, amount]) => ({
      category,
      amount: Number(amount.toFixed(2)),
      pct: totalSpent > 0 ? Math.round((amount / totalSpent) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  return {
    period,
    periodLabel: label,
    currency,
    totalSpent,
    totalCredited,
    debitCount: debits.length,
    creditCount: credits.length,
    byCategory,
    recent: txns.slice(0, 6),
    hidden,
  };
}

export function formatMoney(amount: number, currency = '₹'): string {
  const locale = currency === '₹' ? 'en-IN' : 'en-US';
  return `${currency}${amount.toLocaleString(locale, {
    maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
  })}`;
}

// ---------------------------------------------------------------------------
// 3. Adding an expense by hand ("add 30rs expense", "spent 200 on petrol")

export interface AddExpenseRequest {
  amount: number;
  note: string;
  category: ExpenseCategory;
  /** "… yesterday": counted on that day. */
  yesterday?: boolean;
}

const MONEY = String.raw`(?:₹|rs\.?|inr)?\s*(\d{1,7}(?:\.\d{1,2})?)\s*(?:₹|rs\.?|inr|rupees?|bucks|\/-)?`;

export function parseAddExpense(prompt: string): AddExpenseRequest | null {
  const said = digits(prompt)
    .trim()
    .replace(/[?!]+$/, '')
    .replace(/\.$/, '')
    .replace(/(\d),(?=\d{2,3}\b)/g, '$1') // 1,200 → 1200
    .replace(/\s+/g, ' ')
    .replace(/\s+(?:to|in|into|on)\s+(?:my\s+|the\s+)?(?:expenses?|spending|expense\s+(?:list|tracker))$/i, ' expense');
  const yesterday = /\s+yesterday\b/i.test(said);
  const p = said.replace(/\s+yesterday\b/i, '').replace(/^yesterday\s+/i, '');
  if (!p || /^(?:how|what|show|did|do|list)\b/i.test(p)) return null;
  const patterns = [
    // "add 30rs expense", "add ₹30 for tea", "log 120 for lunch", "add expense 50 auto"
    new RegExp(`^(?:please\\s+)?(?:add|log|record|note|put)\\s+(?:an?\\s+)?(?:expense\\s+(?:of\\s+)?)?${MONEY}(?:\\s+(?:expense|spend|spent))?(?:\\s+(?:for|on|at|towards)\\s+(.+?)|\\s+([a-z][a-z &'-]{1,40}?))?(?:\\s+(?:expense|today|in cash|cash))?$`, 'i'),
    // "spent 200 on petrol", "I paid 50 rupees for parking"
    new RegExp(`^(?:i\\s+)?(?:spent|paid|gave)\\s+${MONEY}(?:\\s+(?:on|for|at|to)\\s+(.+?))?(?:\\s+(?:today|in cash|cash))?$`, 'i'),
  ];
  for (const re of patterns) {
    const m = p.match(re);
    if (!m) continue;
    const amount = Number(m[1]);
    if (!Number.isFinite(amount) || amount <= 0) return null;
    const note = (m[2] ?? m[3] ?? '').replace(/\b(?:expense|spend|spent)\b/gi, '').trim();
    const category = note ? classifyMerchant(note, note) : 'Other';
    // "Add 2 more chairs" has a number too: it takes a money word, or a thing people buy.
    const money = /₹|\b(?:rs|inr|rupees?|bucks|expense|spend|spent|paid|gave)\b|\d\s*(?:rs|\/-)|\d\s+(?:for|on|at|towards)\s/i.test(p);
    if (!money && category === 'Other') return null;
    return {
      amount,
      note: note ? note[0].toUpperCase() + note.slice(1) : 'Cash',
      category,
      ...(yesterday ? { yesterday: true } : null),
    };
  }
  return null;
}

/** "Clear all those expenses", "delete the expenses I added today". */
export function parseClearExpenses(prompt: string): { period: ExpensePeriod | 'all' } | null {
  const p = prompt.trim().toLowerCase().replace(/[?!.]+$/, '');
  if (!/\b(?:clear|delete|remove|reset|erase|wipe|undo)\b/.test(p)) return null;
  if (!/\bexpenses?\b|\bspends?\b|\bspending\b/.test(p)) return null;
  if (/\byesterday\b/.test(p)) return { period: 'yesterday' };
  if (/\btoday\b/.test(p)) return { period: 'today' };
  if (/\b(?:this\s+)?week\b/.test(p)) return { period: 'week' };
  if (/\b(?:this\s+)?month\b/.test(p)) return { period: 'month' };
  return { period: 'all' };
}
