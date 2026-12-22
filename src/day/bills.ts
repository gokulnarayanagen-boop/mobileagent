/** Bills and dues found in messages: "Rs.1,240 due on 22-Dec". Nothing is guessed: no date, no bill. */
import type { SmsMessageInfo } from '../native/DeviceAgent';
import { midnight, rupees } from './spending';

export interface Bill {
  id: string;
  /** "Power bill", "Phone recharge". */
  name: string;
  amount?: number;
  /** Midnight of the day it is due. */
  dueDay: number;
  /** A plan that runs out, not money owed. */
  ends: boolean;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const KINDS: Array<[RegExp, string]> = [
  [/\bcredit card\b|\bcard (?:ending|xx|no|statement)|\btotal (?:amount )?due\b.*\bmin/i, 'Credit card bill'],
  [/\belectric|\bpower\b|bescom|tneb|tangedco|tsspdcl|tgspdcl|apspdcl|apepdcl|msedcl|mahadiscom|discom|bses|kseb|\bunits\b/i, 'Power bill'],
  [/\bbroadband|\bfib(?:er|re)|internet|act\b.*\b(?:bill|plan)|hathway|jiofiber|xstream/i, 'Internet bill'],
  [/\bpostpaid/i, 'Phone bill'],
  [/\b(?:recharge|prepaid|validity|pack|data plan)\b|\bplan\b.*\b(?:expir|ends?|valid)/i, 'Phone recharge'],
  [/\bwater\b/i, 'Water bill'],
  [/\b(?:lpg|gas)\b/i, 'Gas bill'],
  [/\binsurance|premium|\blic\b|policy/i, 'Insurance'],
  [/\bemi\b|\bloan\b|instal?ment/i, 'Loan payment'],
  [/\bschool|college|tuition|\bfees?\b/i, 'Fees'],
  [/\brent\b/i, 'Rent'],
  [/\b(?:dth|tata play|tatasky|sun direct|dish ?tv|airtel digital)\b/i, 'TV recharge'],
  [/\bnetflix|hotstar|prime|spotify|subscription|membership\b/i, 'Subscription'],
];

const DATE = String.raw`(\d{1,2})(?:st|nd|rd|th)?[\s/.-]+(\d{1,2}|jan\w*|feb\w*|mar\w*|apr\w*|may|jun\w*|jul\w*|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*)(?:[\s/.,'-]+(\d{4}|\d{2}))?`;
const DUE = new RegExp(
  String.raw`\b(?:due(?:\s+date)?|pay(?:able)?\s+(?:by|before)|last\s+date|pay\s+(?:it\s+)?(?:on\s+or\s+)?before|to\s+be\s+(?:debited|deducted)|will\s+be\s+(?:debited|deducted|auto-?debited)|auto-?pay)\b[^.\n]{0,40}?(?:\b(?:on|by|is|before|date)\b|[:-])?\s*` + DATE,
  'i',
);
const ENDS = new RegExp(String.raw`\b(?:expir(?:es|y|ing|e)|valid(?:ity)?|ends?|renew)\b[^.\n]{0,40}?\s*` + DATE, 'i');
const SOON = /\b(?:due|expir(?:es|ing|e)|ends?|pay(?:able)?(?:\s+by)?)\b[^.\n]{0,30}?\b(today|tonight|tomorrow)\b/i;
const PAID = /\b(?:payment (?:of|received|successful)|received (?:your )?payment|paid successfully|thank you for (?:your |the )?pay|has been (?:paid|received)|bill paid|recharge(?:d)? (?:is )?(?:successful|done)|successfully (?:paid|recharged))\b/i;
const NOT_OWED = /\b(?:pre-?approved|offer|% off|cashback|win\b|lottery|congratulations|apply now|voucher|otp)\b/i;

function money(text: string): number | undefined {
  // "Total due Rs 12,400, minimum due Rs 620": the total counts.
  const m =
    text.match(/\b(?:total(?:\s+amount)?(?:\s+due)?|bill(?:\s+amount)?|amount(?:\s+due)?)\b[^₹\d]{0,20}(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/i) ??
    text.match(/(?:₹|\brs\.?|\binr)\s*([\d,]+(?:\.\d{1,2})?)/i);
  const n = m ? Number(m[1].replace(/,/g, '')) : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function dateFrom(m: RegExpMatchArray, sent: number): number | null {
  const d = Number(m[1]);
  const word = m[2].toLowerCase();
  const month = /^\d/.test(word) ? Number(word) - 1 : MONTHS.indexOf(word.slice(0, 3));
  if (d < 1 || d > 31 || month < 0 || month > 11) return null;
  const said = new Date(sent);
  let year = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : said.getFullYear();
  // "Due 5 Jan", sent in December.
  if (!m[3] && new Date(year, month, d).getTime() < sent - 60 * 86400000) year += 1;
  const at = new Date(year, month, d);
  return at.getMonth() === month ? at.getTime() : null;
}

/** Bills still to pay, the soonest first. `ahead`: how many days to look forward. */
export function findBills(messages: SmsMessageInfo[], now = Date.now(), ahead = 31): Bill[] {
  const bills = new Map<string, Bill & { sent: number }>();
  const paid = new Map<string, number>();
  for (const m of [...messages].sort((a, b) => a.timestamp - b.timestamp)) {
    const text = (m.body ?? '').replace(/\s+/g, ' ');
    if (!m.isInbox || !text) continue;
    const name = KINDS.find(([re]) => re.test(text))?.[1];
    if (PAID.test(text) && !/\bdue (?:on|date|by)\b/i.test(text)) {
      if (name) paid.set(name, m.timestamp);
      continue;
    }
    if (NOT_OWED.test(text)) continue;
    const due = text.match(DUE);
    const ends = due ? null : text.match(ENDS);
    const soon = due || ends ? null : text.match(SOON);
    if (!name && !due) continue;
    const day = due ? dateFrom(due, m.timestamp) : ends ? dateFrom(ends, m.timestamp) : soon ? midnight(m.timestamp, /tomorrow/i.test(soon[1]) ? 1 : 0) : null;
    if (day === null) continue;
    const amount = money(text);
    // Without a known kind it has to be clear that money is owed.
    if (!name && !amount) continue;
    const isEnd = !due && (/\b(?:expir|valid|ends?|renew)/i.test(text) || name === 'Phone recharge');
    const key = `${name ?? 'Bill'}:${day}`;
    bills.set(key, { id: m.id || key, name: name ?? 'Bill', amount, dueDay: day, ends: isEnd, sent: m.timestamp });
  }
  const today = midnight(now);
  return [...bills.values()]
    .filter(b => b.dueDay >= today && b.dueDay <= midnight(now, ahead) && !((paid.get(b.name) ?? 0) > b.sent))
    .sort((a, b) => a.dueDay - b.dueDay)
    .map(({ sent: _sent, ...b }) => b);
}

const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const dayName = (day: number): string => WEEK[new Date(day).getDay()];
export const dateName = (day: number, weekday = true): string => {
  const d = new Date(day);
  return `${weekday ? `${WEEK[d.getDay()]} ` : ''}${d.getDate()} ${MONTH[d.getMonth()]}`;
};

/** What its reminder is called: "Pay the power bill, ₹1,240". */
export const billReminder = (b: Bill): string => `Pay the ${b.name.charAt(0).toLowerCase()}${b.name.slice(1)}${b.amount ? `, ${rupees(b.amount)}` : ''}`;

/** "Due tonight", "Due tomorrow", "Ends Sunday 27 December". */
export function dueLabel(b: Bill, now = Date.now()): string {
  const word = b.ends ? 'Ends' : 'Due';
  const days = Math.round((b.dueDay - midnight(now)) / 86400000);
  if (days <= 0) return `${word} ${new Date(now).getHours() < 17 ? 'today' : 'tonight'}`;
  if (days === 1) return `${word} tomorrow`;
  return `${word} ${dateName(b.dueDay)}`;
}
