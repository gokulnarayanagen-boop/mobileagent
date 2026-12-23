/**
 * Which bank messages count as spending. A clear payment to a shop Dex knows
 * counts by itself; every other one waits until the user says yes or no.
 */
import type { ParsedTransaction } from '../agent/OtpAndExpenses';
import type { SmsMessageInfo } from '../native/DeviceAgent';
import { readCredit, readPayment, type BankCredit, type BankPayment } from './bankSms';
import { itemKey } from './items';
import { loadJson, saveJson } from './keep';
import { guessCategory, shopKey, sureCategory, type ExpenseCategory } from './shops';

/** Why Dex asks. */
export type AskWhy = 'unsure' | 'foreign' | 'several' | 'sender' | 'purpose' | 'account' | 'name' | 'new' | 'all';

export interface ToCheck extends ParsedTransaction {
  why: AskWhy;
  /** What it may have been for; null when nothing in the message says. */
  guess: ExpenseCategory | null;
}

/** What the user said about one payment. */
export interface Choice {
  at: number;
  category?: ExpenseCategory;
  /** In rupees, when the message had it wrong or in dollars. */
  amount?: number;
  shop?: string;
}

export interface Choices {
  /** Payments the user said yes to, by message. */
  yes: Record<string, Choice>;
  /** What each shop is for, as the user picked it. */
  shops: Record<string, ExpenseCategory>;
  /** Ask about every payment from this moment on; 0 for only the unclear ones. */
  askAll: number;
  /** What the user picked for things written in by hand, by itemKey. */
  items: Record<string, ExpenseCategory>;
  /** What the AI on the phone thinks those things are. Bank payments never use it. */
  ai: Record<string, ExpenseCategory>;
}

const KEY = 'mobileagent.day.payments.v1';
export const NO_CHOICES: Choices = { yes: {}, shops: {}, askAll: 0, items: {}, ai: {} };
let choices: Choices | null = null;

const without = <T,>(all: Record<string, T>, key: string): Record<string, T> => Object.fromEntries(Object.entries(all).filter(([k]) => k !== key));
/** The last 500: far more things than anybody writes down. */
const lately = <T,>(all: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(all).slice(-500));

async function save(next: Choices): Promise<void> {
  choices = next;
  await saveJson(KEY, next);
}

export const PaymentChoices = {
  async load(): Promise<Choices> {
    choices ??= { ...NO_CHOICES, ...(await loadJson<Partial<Choices>>(KEY, {})) };
    return choices;
  },

  /** Counts it, and remembers what that shop is for. Gives back the way to undo it. */
  async accept(t: Pick<ParsedTransaction, 'id' | 'merchant'>, said: Omit<Choice, 'at'> = {}): Promise<() => Promise<void>> {
    const now = await PaymentChoices.load();
    const key = shopKey(said.shop ?? t.merchant);
    const before = { yes: now.yes[t.id], shop: now.shops[key] };
    // A year is more than any summary looks back.
    const yes = Object.fromEntries(Object.entries(now.yes).filter(([, c]) => c.at > Date.now() - 400 * 86400000));
    await save({
      ...now,
      yes: { ...yes, [t.id]: { ...before.yes, ...said, at: Date.now() } },
      shops: key && said.category ? { ...now.shops, [key]: said.category } : now.shops,
    });
    return async () => {
      const later = await PaymentChoices.load();
      const back = { ...later, yes: { ...later.yes }, shops: { ...later.shops } };
      if (before.yes) back.yes[t.id] = before.yes;
      else delete back.yes[t.id];
      if (key && said.category) {
        if (before.shop) back.shops[key] = before.shop;
        else delete back.shops[key];
      }
      await save(back);
    };
  },

  async askAll(on: boolean): Promise<void> {
    await save({ ...(await PaymentChoices.load()), askAll: on ? Date.now() : 0 });
  },

  /** What the user picked for a thing written in by hand: the next one gets it too. */
  async pickItem(note: string, category: ExpenseCategory): Promise<void> {
    const key = itemKey(note);
    const now = await PaymentChoices.load();
    if (key) await save({ ...now, items: lately({ ...without(now.items, key), [key]: category }) });
  },

  async aiSays(key: string, category: ExpenseCategory): Promise<void> {
    const now = await PaymentChoices.load();
    await save({ ...now, ai: lately({ ...without(now.ai, key), [key]: category }) });
  },

  /** For tests. */
  reset(): void {
    choices = null;
    read.clear();
  },
};

interface Reading {
  out: BankPayment | null;
  in: BankCredit | null;
}

/** The same message always reads the same: once is enough. */
const read = new Map<string, Reading>();
function reading(m: SmsMessageInfo): Reading {
  const key = `${m.id}:${m.timestamp}`;
  let r = read.get(key);
  if (!r) {
    const body = (m.body ?? '').replace(/\s+/g, ' ').trim();
    // A bank is not in the contacts, and does not write from a ten-digit number.
    const person = !!m.contactName || (!/\p{L}/u.test(m.address ?? '') && (m.address ?? '').replace(/\D/g, '').length >= 10);
    const out = person || !/\p{Nd}/u.test(body) ? null : readPayment(body, m.address ?? '', m.timestamp);
    r = { out, in: out || person ? null : readCredit(body, m.address ?? '') };
    if (read.size > 4000) read.clear();
    read.set(key, r);
  }
  return r;
}

function whyAsk(p: BankPayment, category: ExpenseCategory | null, all: boolean): AskWhy | null {
  if (!p.sure) return 'unsure';
  if (p.foreign) return 'foreign';
  if (p.several) return 'several';
  if (!p.bank) return 'sender';
  if (p.unclear) return 'purpose';
  if (!p.traced) return 'account';
  if (!shopKey(p.shop)) return 'name';
  if (!category) return 'new';
  return all ? 'all' : null;
}

export interface SortedPayments {
  /** In the totals, unless marked as left out. */
  counted: ParsedTransaction[];
  /** Waiting for a yes or no, the newest first. */
  toCheck: ToCheck[];
  /** The user said no before it ever counted. */
  rejected: ParsedTransaction[];
}

export function sortPayments(messages: SmsMessageInfo[], said: Choices = NO_CHOICES, excluded: ReadonlySet<string> = new Set()): SortedPayments {
  const out: SortedPayments = { counted: [], toCheck: [], rejected: [] };
  /** One payment told twice (by the bank and by UPI) is one payment. */
  const groups = new Map<string, ToCheck[]>();
  const clear = new Set<string>();
  for (const m of messages) {
    if (!m.isInbox) continue;
    const r = reading(m);
    const id = m.id || `sms_${m.timestamp}`;
    if (r.in) {
      out.counted.push({ id, kind: 'credit', amount: r.in.amount, currency: '₹', merchant: r.in.from, category: 'Other', timestamp: m.timestamp });
      continue;
    }
    const p = r.out;
    if (!p) continue;
    const mine = said.yes[id];
    const shop = mine?.shop ?? p.shop;
    const known = mine?.category ?? said.shops[shopKey(shop)] ?? null;
    const guess = known ?? guessCategory(shop, p.person);
    const why = whyAsk(p, known ?? sureCategory(shop), said.askAll > 0 && m.timestamp >= said.askAll);
    if (mine || !why) clear.add(id);
    const t: ToCheck = {
      id,
      kind: 'debit',
      amount: mine?.amount ?? p.amount,
      currency: p.foreign && mine?.amount === undefined ? (p.foreign === 'mixed' ? '' : p.foreign) : '₹',
      merchant: shop,
      category: guess ?? 'Other',
      timestamp: m.timestamp,
      sms: { from: m.address, text: m.body },
      why: why ?? 'all',
      guess,
    };
    const key = p.same ?? id;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  for (const same of groups.values()) {
    same.sort((a, b) => a.timestamp - b.timestamp);
    const { why, guess, ...t } = same.find(x => said.yes[x.id] || excluded.has(x.id)) ?? same.find(x => clear.has(x.id)) ?? same[0];
    if (clear.has(t.id)) out.counted.push(t);
    else if (excluded.has(t.id)) out.rejected.push(t);
    else out.toCheck.push({ ...t, why, guess });
  }
  const newest = (a: ParsedTransaction, b: ParsedTransaction) => b.timestamp - a.timestamp;
  out.counted.sort(newest);
  out.toCheck.sort(newest);
  out.rejected.sort(newest);
  return out;
}
