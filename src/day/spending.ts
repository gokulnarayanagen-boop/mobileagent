/** What was spent each day, from bank and UPI messages and what was added by hand. */
import type { ExpenseCategory, ParsedTransaction } from '../agent/OtpAndExpenses';

export interface SpendDay {
  /** Midnight at its start. */
  day: number;
  total: number;
  items: ParsedTransaction[];
  /** Marked "Not mine": shown crossed out, never counted. */
  left: ParsedTransaction[];
}

export const midnight = (t: number, plusDays = 0): number => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + plusDays);
  return d.getTime();
};

const round = (n: number) => Math.round(n * 100) / 100;

/** The last `count` days, oldest first, today last. */
export function spendDays(all: ParsedTransaction[], excluded: ReadonlySet<string>, count = 7, now = Date.now()): SpendDay[] {
  const spent = all.filter(t => t.kind === 'debit' && t.currency === '₹');
  return Array.from({ length: count }, (_, i) => {
    const day = midnight(now, i - count + 1);
    const next = midnight(now, i - count + 2);
    const inside = spent.filter(t => t.timestamp >= day && t.timestamp < next).sort((a, b) => b.timestamp - a.timestamp);
    const items = inside.filter(t => !excluded.has(t.id));
    return { day, items, left: inside.filter(t => excluded.has(t.id)), total: round(items.reduce((sum, t) => sum + t.amount, 0)) };
  });
}

export const totalOf = (days: SpendDay[]): number => round(days.reduce((sum, d) => sum + d.total, 0));

const SHORT: Record<ExpenseCategory, string> = {
  'Food & Dining': 'Food',
  'Transport & Fuel': 'Transport',
  'Shopping & Groceries': 'Shopping',
  'Bills & Utilities': 'Bills',
  Transfers: 'Sent to people',
  Other: 'Other',
};

/** The biggest kinds of spending first. */
export function spendTypes(days: SpendDay[], most = 4): Array<{ name: string; total: number }> {
  const sums = new Map<string, number>();
  for (const t of days.flatMap(d => d.items)) sums.set(SHORT[t.category], (sums.get(SHORT[t.category]) ?? 0) + t.amount);
  return [...sums].map(([name, total]) => ({ name, total: round(total) })).sort((a, b) => b.total - a.total).slice(0, most);
}

/** Rupees without paise when large: ₹640, ₹3,180, ₹72.50. */
export function rupees(n: number): string {
  const whole = n % 1 === 0 || n >= 1000;
  const [int, paise] = (whole ? String(Math.round(n)) : n.toFixed(2)).split('.');
  // Indian grouping, by hand: not every phone's engine knows en-IN.
  const last = int.slice(-3);
  const rest = int.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `₹${rest ? `${rest},` : ''}${last}${paise ? `.${paise}` : ''}`;
}

/** "AMAZON", "swiggy instamart" from a bank's message, the way people write it. */
export function shopName(merchant: string): string {
  const name = merchant.replace(/[_*]+/g, ' ').replace(/\s+/g, ' ').replace(/[\s.,-]+$/, '').trim();
  if (!name) return 'Payment';
  const shouting = name === name.toUpperCase();
  return name
    .split(' ')
    .map(w => {
      // KFC, LIC, SBI stay as they are; so does McDonald's.
      if (shouting ? w.length <= 3 && !/^(?:AND|THE|OF|FOR|NEW|SRI|BIG|RED)$/.test(w) : w !== w.toLowerCase()) return w;
      const low = w.toLowerCase();
      return low.charAt(0).toUpperCase() + low.slice(1);
    })
    .join(' ');
}
