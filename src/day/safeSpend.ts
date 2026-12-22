/** Safe to spend today: the month's limit, less what is gone and the bills to come, over the days left. */
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { Bill } from './bills';
import type { Day } from './DayStore';
import { loadJson, saveJson } from './keep';
import { midnight, totalOf, type SpendDay } from './spending';

const KEY = 'mobileagent.day.limit.v1';
export const LIMIT_STEP = 500;

export interface SafeToday {
  /** The month's limit; 0 when none is set. */
  limit: number;
  /** What can still go out today. */
  today: number;
  /** What each day from today got, before today's spending. */
  perDay: number;
  /** What tomorrow and the days after get. */
  after: number;
  spent: number;
  spentToday: number;
  billsTotal: number;
  /** Limit less spent and bills: can be below zero. */
  left: number;
  /** Today included. */
  daysLeft: number;
}

export function safeSpend(limit: number, month: SpendDay[], bills: Bill[], now = Date.now()): SafeToday {
  const d = new Date(now);
  const lastDate = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const daysLeft = lastDate - d.getDate() + 1;
  const end = midnight(now, daysLeft);
  const spent = totalOf(month);
  const spentToday = month[month.length - 1]?.total ?? 0;
  const billsTotal = bills.filter(b => b.dueDay < end).reduce((sum, b) => sum + (b.amount ?? 0), 0);
  const left = limit - spent - billsTotal;
  const perDay = Math.max(0, (left + spentToday) / daysLeft);
  return {
    limit, spent, spentToday, billsTotal, left, daysLeft, perDay,
    today: limit ? Math.max(0, Math.floor(perDay - spentToday)) : 0,
    after: daysLeft > 1 ? Math.max(0, Math.floor((perDay >= spentToday ? perDay : left / (daysLeft - 1)))) : 0,
  };
}

/** The rest of the month after buying something for `price` today. */
export function afterBuying(s: SafeToday, price: number): { perDay: number; over: number } {
  const left = s.left - price;
  return { perDay: s.daysLeft > 1 ? Math.max(0, Math.floor(left / (s.daysLeft - 1))) : Math.max(0, Math.floor(left)), over: Math.max(0, Math.round(-left)) };
}

/** A first limit to start from: this month's pace, to the next 500. */
export function firstLimit(month: SpendDay[], bills: Bill[], now = Date.now()): number {
  const d = new Date(now);
  const days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const pace = (totalOf(month) / Math.max(1, d.getDate())) * days + bills.reduce((sum, b) => sum + (b.amount ?? 0), 0);
  return Math.max(5000, Math.ceil(pace / LIMIT_STEP) * LIMIT_STEP);
}

let limit = 0;
let loaded = false;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach(l => l());

export const SafeSpend = {
  get: (): number => limit,
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  async load(): Promise<number> {
    if (loaded) return limit;
    loaded = true;
    const saved = await loadJson<number>(KEY, 0);
    limit = Number.isFinite(saved) && saved > 0 ? saved : 0;
    tell();
    return limit;
  },
  async set(next: number): Promise<void> {
    loaded = true;
    limit = Math.max(0, Math.round(next));
    tell();
    await saveJson(KEY, limit);
  },
  /** For tests. */
  reset(): void {
    limit = 0;
    loaded = false;
  },
};

export function useSafeSpend(data: Pick<Day, 'month' | 'bills' | 'now'>): SafeToday {
  const value = useSyncExternalStore(SafeSpend.subscribe, SafeSpend.get, SafeSpend.get);
  useEffect(() => {
    SafeSpend.load();
  }, []);
  return useMemo(() => safeSpend(value, data.month, data.bills, data.now), [value, data.month, data.bills, data.now]);
}
