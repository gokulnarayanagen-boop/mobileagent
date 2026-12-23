import type { ExpenseCategory } from '../day/shops';
import type { ParsedTransaction } from './OtpAndExpenses';

/**
 * Transactions the user left out (a transfer to themselves, a
 * family member's card, a refund…). Kept on the phone, by SMS id, so they
 * stay out of every later summary until shown again.
 */
const KEY = 'mobileagent.expenses.excluded.v1';

interface Storage {
  getItem: (k: string) => Promise<string | null>;
  setItem: (k: string, v: string) => Promise<void>;
}

function storage(): Storage | null {
  try {
    const mod = require('@react-native-async-storage/async-storage');
    return (mod?.default ?? mod) as Storage;
  } catch {
    return null;
  }
}

let cache: Set<string> | null = null;

async function save(): Promise<void> {
  await storage()?.setItem(KEY, JSON.stringify([...(cache ?? [])])).catch(() => undefined);
}

export const ExpenseExclusions = {
  async load(): Promise<Set<string>> {
    if (cache) return cache;
    try {
      const raw = await storage()?.getItem(KEY);
      cache = new Set(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      cache = new Set();
    }
    return cache;
  },
  async exclude(id: string): Promise<void> {
    (await ExpenseExclusions.load()).add(id);
    await save();
  },
  async excludeAll(ids: string[]): Promise<void> {
    const set = await ExpenseExclusions.load();
    ids.forEach(id => set.add(id));
    await save();
  },
  async include(id: string): Promise<void> {
    (await ExpenseExclusions.load()).delete(id);
    await save();
  },
  async includeAll(ids: string[]): Promise<void> {
    const set = await ExpenseExclusions.load();
    ids.forEach(id => set.delete(id));
    await save();
  },
  /** For tests. */
  reset(): void {
    cache = null;
  },
};

// ---------------------------------------------------------------------------
// Expenses added by hand ("add 30rs for tea"): cash and anything without an SMS.

/** What the kinds were called before December 2026. */
const OLD_NAMES: Record<string, ExpenseCategory> = {
  'Food & Dining': 'Food', 'Transport & Fuel': 'Transport', 'Shopping & Groceries': 'Shopping', 'Bills & Utilities': 'Bills', Transfers: 'Friends & Family',
};

const MANUAL_KEY = 'mobileagent.expenses.manual.v1';
let manualCache: ParsedTransaction[] | null = null;
let manualSeq = 0;

export const ManualExpenses = {
  async list(): Promise<ParsedTransaction[]> {
    if (manualCache) return manualCache;
    try {
      const raw = await storage()?.getItem(MANUAL_KEY);
      manualCache = raw ? (JSON.parse(raw) as ParsedTransaction[]).map(t => ({ ...t, category: OLD_NAMES[t.category] ?? t.category })) : [];
    } catch {
      manualCache = [];
    }
    return manualCache;
  },
  async add(entry: { amount: number; note: string; category: ExpenseCategory }, now = Date.now()): Promise<ParsedTransaction> {
    manualSeq += 1;
    const tx: ParsedTransaction = {
      id: `manual_${now}_${manualSeq}`,
      kind: 'debit',
      amount: entry.amount,
      currency: '₹',
      merchant: entry.note,
      category: entry.category,
      timestamp: now,
    };
    const list = await ManualExpenses.list();
    // Keep a year at most; older ones fall out of every summary anyway.
    manualCache = [tx, ...list].filter(t => now - t.timestamp < 400 * 86400000).slice(0, 2000);
    await storage()?.setItem(MANUAL_KEY, JSON.stringify(manualCache)).catch(() => undefined);
    return tx;
  },
  async setCategory(id: string, category: ExpenseCategory): Promise<void> {
    manualCache = (await ManualExpenses.list()).map(t => (t.id === id ? { ...t, category, picked: true as const } : t));
    await storage()?.setItem(MANUAL_KEY, JSON.stringify(manualCache)).catch(() => undefined);
  },
  /** Removes the hand-added expenses from sinceMs on (all of them by default). */
  async clear(sinceMs = 0, untilMs = Infinity): Promise<ParsedTransaction[]> {
    const list = await ManualExpenses.list();
    const inside = (t: ParsedTransaction) => t.timestamp >= sinceMs && t.timestamp < untilMs;
    const removed = list.filter(inside);
    manualCache = list.filter(t => !inside(t));
    await storage()?.setItem(MANUAL_KEY, JSON.stringify(manualCache)).catch(() => undefined);
    return removed;
  },
  /** For tests. */
  reset(): void {
    manualCache = null;
  },
};
