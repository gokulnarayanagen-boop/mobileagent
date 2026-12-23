/**
 * What the day screens show, read from the phone and kept fresh while the app
 * is open. Everything here is from the day Dex was installed on: the phone's
 * side never hands over anything older.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { ExpenseExclusions, ManualExpenses } from '../agent/ExpenseExclusions';
import { DayNative } from '../native/DayNative';
import { DeviceAgent, type CapturedNotificationInfo, type SmsMessageInfo } from '../native/DeviceAgent';
import { buildAgenda, PlansStore } from '../plans/PlansStore';
import type { ReminderItem } from '../types/ui';
import { isTodoDone, todosForRange, TodoStore } from '../plans/TodoStore';
import { searchWeather } from '../web/WebSearch';
import { KindAsker } from './askKind';
import { billReminder, findBills, type Bill } from './bills';
import { planLines, type PlanLine } from './dayPlan';
import type { DayFacts } from './headline';
import { loadJson, saveJson } from './keep';
import { ownKind, withKinds } from './ownKinds';
import { NO_CHOICES, PaymentChoices, sortPayments, type ToCheck } from './payments';
import { LoanStore } from './loans';
import { SafeSpend } from './safeSpend';
import { checkScam, isCompany, type ScamHit } from './scam';
import { midnight, spendDays, totalOf, type SpendDay } from './spending';
import { chatApp, splitCount, waitingPeople, type WaitingPerson } from './waiting';
import { takeTaps, widgetDay, WidgetLook } from './widget';

/** A message that looks fake, and why. */
export interface ScamFound {
  id: string;
  from: string;
  app: string;
  text: string;
  at: number;
  hit: ScamHit;
  /** Real messages from the one it pretends to be. */
  before: number;
}

export interface Day {
  /** Read at least once. */
  ready: boolean;
  now: number;
  /** When Dex was installed: nothing before this is read. */
  since: number;
  firstDay: boolean;
  /** money: bank messages are read, and not switched off in What Dex remembers. */
  access: { sms: boolean; chats: boolean; calendar: boolean; money: boolean };
  waiting: WaitingPerson[];
  bills: Bill[];
  plans: PlanLine[];
  /** What Dex does by itself today. */
  jobs: PlanLine[];
  /** Tomorrow's, shown from the evening on. */
  tomorrow: PlanLine[];
  /** The same at any hour, for a widget pulled tall. */
  ahead: PlanLine[];
  /** The last 7 days, today last. */
  week: SpendDay[];
  /** The 7 days before those; null while Dex is too new to know. */
  weekBefore: number | null;
  /** This month, from the 1st to today. */
  month: SpendDay[];
  /** Payments that count only once the user says so, the newest first. */
  check: ToCheck[];
  /** Every payment is asked about, not only the unclear ones. */
  askAll: boolean;
  /** Things written in by hand whose kind the AI is looking up now, by itemKey. */
  finding: string[];
  weather: { temp: number; desc: string; place: string } | null;
  /** From the last week, the newest first. */
  scams: ScamFound[];
}

const EMPTY: Day = {
  ready: false, now: Date.now(), since: 0, firstDay: false, access: { sms: false, chats: false, calendar: false, money: false },
  waiting: [], bills: [], plans: [], jobs: [], tomorrow: [], ahead: [], week: spendDays([], new Set()), weekBefore: null, month: spendDays([], new Set(), 1), check: [], askAll: false, finding: [], weather: null, scams: [],
};

const HANDLED_KEY = 'mobileagent.day.handled.v1';
const HIDDEN_KEY = 'mobileagent.day.hidden.v1';
const TICKS_KEY = 'mobileagent.day.ticks.v1';
const WEATHER_MS = 60 * 60000;

let day: Day = EMPTY;
let handled: Record<string, number> | null = null;
let hidden: string[] | null = null;
/** Calendar events ticked off and bills marked paid: line id → when. */
let ticks: Record<string, number> | null = null;
/** Paid ones too: they stay on their day, ticked. */
let allBills: Bill[] = [];
/** Reminders taken off because the bill was paid, for Undo. */
const paidRings = new Map<string, ReminderItem>();
let city = '';
let weatherAt = 0;
let busy: Promise<void> | null = null;
let again = false;
const listeners = new Set<() => void>();

function set(next: Partial<Day>) {
  day = { ...day, ...next };
  listeners.forEach(l => l());
}

async function marks(): Promise<{ handled: Record<string, number>; hidden: string[]; ticks: Record<string, number> }> {
  handled ??= await loadJson<Record<string, number>>(HANDLED_KEY, {});
  if (!hidden) {
    hidden = await loadJson<string[]>(HIDDEN_KEY, []);
    // Whoever is hidden is never remembered either.
    if (hidden.length) DayNative.changeMemory({ hidden }).catch(() => undefined);
  }
  ticks ??= await loadJson<Record<string, number>>(TICKS_KEY, {});
  return { handled, hidden, ticks };
}

/** The same sender, however the number is written (as in ScamGuard.kt). */
export function senderKey(from: string): string {
  const digits = from.replace(/\D/g, '');
  if (!/\p{L}/u.test(from) && digits.length >= 10) return digits.slice(-10);
  return from.toLowerCase().normalize('NFD').replace(/\p{Mn}+/gu, '').trim();
}

const checked = new Map<string, ScamHit | null>();
/** Everything from the last week that looks fake, less the senders the user has settled. */
export function findScams(sms: SmsMessageInfo[], notices: CapturedNotificationInfo[], money: SmsMessageInfo[], settled: string[], now = Date.now()): ScamFound[] {
  if (checked.size > 3000) checked.clear();
  const done = new Set(settled);
  const all = [
    ...sms.filter(m => m.isInbox).map(m => ({ from: m.contactName || m.address, known: !!m.contactName, app: 'SMS', text: m.body, at: m.timestamp })),
    ...notices.flatMap(n => {
      const app = chatApp(n.packageName);
      const from = splitCount(n.title).name;
      return app && !n.isGroup ? [{ from, known: !from.startsWith('~') && /\p{L}/u.test(from), app, text: n.text, at: n.timestamp }] : [];
    }),
  ];
  const real = money.filter(m => isCompany(m.address) && /\b(?:a\/c|acct|account|debited|credited|bank|card)\b/i.test(m.body)).length;
  const out: ScamFound[] = [];
  for (const m of all) {
    if (now - m.at > 7 * 86400000 || done.has(senderKey(m.from))) continue;
    const id = `${m.app}:${m.from}:${m.at}`;
    let hit = checked.get(id);
    if (hit === undefined) {
      hit = checkScam(m.from, m.known, m.text);
      checked.set(id, hit);
    }
    if (hit) out.push({ id, from: m.from, app: m.app, text: m.text, at: m.at, hit, before: hit.pretends === 'your bank' ? real : 0 });
  }
  return out.sort((a, b) => b.at - a.at);
}

/** Written to the home-screen widget only when something in it changed. */
let onWidget = '';
async function tellWidget(d: Day, gone: Array<{ name: string; at: number }>, taken: string[]): Promise<void> {
  const next = widgetDay(d, { hidden: hidden ?? [], gone, show: await WidgetLook.load() });
  const key = `${midnight(d.now)}${JSON.stringify(next)}`;
  if (key === onWidget && !taken.length) return;
  onWidget = key;
  await DayNative.saveWidget({ on: d.now, ...next, ...(taken.length ? { taken } : null) }).catch(() => undefined);
}

/** Calendar events have no "done" of their own: Dex keeps the tick. */
const ticked = (lines: PlanLine[]): PlanLine[] => lines.map(l => (ticks?.[l.id] ? { ...l, done: true } : l));
const recent = (m: Record<string, number>, days: number) => Object.fromEntries(Object.entries(m).filter(([, at]) => at > Date.now() - days * 86400000));

async function readAll(): Promise<void> {
  // First what was tapped on the widget, so the lists below have it. A bill waits until the bills are read.
  const paid: string[] = [];
  const taken = await takeTaps(async (id, done) => (id.startsWith('bill_') ? void paid.push(id) : DayStore.tick(id, done))).catch(() => [] as string[]);
  const kept = await marks();
  const now = Date.now();
  const today = midnight(now);
  const tomorrow = midnight(now, 1);
  const quiet = <T,>(p: Promise<T>, none: T) => p.catch(() => none);
  const [perms, keep, settled] = await Promise.all([
    quiet(DeviceAgent.getPermissionStatus(), null),
    quiet(DayNative.memory(), null),
    quiet(DayNative.scam(), { on: true, quiet: [], trusted: [] }),
  ]);
  const chats = () => (DayNative.available ? DayNative.waiting() : DeviceAgent.getRecentNotifications(undefined, 100));
  const [since, notices, talk, money, agenda, , excluded, manual, said] = await Promise.all([
    quiet(DeviceAgent.readingSince(), 0),
    perms?.notificationListener ? quiet(chats(), []) : [],
    perms?.smsRead ? quiet(DeviceAgent.readSms(100), []) : [],
    // "Bank messages" can be turned off in What Dex remembers.
    perms?.smsRead && keep?.bank !== false ? quiet(DeviceAgent.readSmsSince(midnight(now, -35), 1500), []) : [],
    quiet(buildAgenda(today, tomorrow), { items: [], calendarConnected: false }),
    quiet(TodoStore.load(), undefined),
    quiet(ExpenseExclusions.load(), new Set<string>()),
    quiet(ManualExpenses.list(), []),
    quiet(PaymentChoices.load(), NO_CHOICES),
    // The widget shows these.
    quiet(LoanStore.load(), []),
    quiet(SafeSpend.load(), 0),
  ]);
  allBills = findBills(money, now);
  for (const id of paid) await DayStore.tick(id, true);
  const bills = allBills.filter(b => !ticks?.[`bill_${b.id}`]);
  const next = (await quiet(buildAgenda(tomorrow, midnight(now, 2)), { items: [], calendarConnected: false })).items;
  const ahead = planLines({ agenda: next, todos: [], bills }, tomorrow, now).filter(l => !l.job);
  const payments = sortPayments(money, said, excluded);
  const spent = [...payments.counted, ...payments.rejected, ...withKinds(manual, said)];
  KindAsker.look(manual.filter(t => t.timestamp >= midnight(now, -35) && !excluded.has(t.id) && ownKind(t, said).ask).map(t => t.merchant));
  const lines = ticked(planLines({ agenda: agenda.items, todos: todosForRange(TodoStore.all(), today, tomorrow, now), bills: allBills, isDone: isTodoDone }, today, now));
  const fortnight = spendDays(spent, excluded, 14, now);
  const waiting = waitingPeople(notices, talk, { now, handled: kept.handled, hidden: kept.hidden });
  const gone = waitingPeople(notices, talk, { now, hidden: kept.hidden }).filter(p => !waiting.some(w => w.id === p.id)).map(p => ({ name: p.name, at: p.at }));
  set({
    ready: true,
    now,
    since,
    firstDay: since > 0 && midnight(since) === today,
    access: { sms: !!perms?.smsRead, chats: !!perms?.notificationListener, calendar: agenda.calendarConnected, money: !!perms?.smsRead && keep?.bank !== false },
    waiting,
    bills,
    plans: lines.filter(l => !l.job),
    jobs: lines.filter(l => l.job),
    tomorrow: new Date(now).getHours() >= 17 ? ahead : ahead.filter(l => l.kind === 'bill'),
    ahead,
    week: fortnight.slice(7),
    // A week Dex did not see in full would make this one look like a splurge.
    weekBefore: since > 0 && since <= midnight(now, -13) ? totalOf(fortnight.slice(0, 7)) : null,
    month: spendDays(spent, excluded, new Date(now).getDate(), now),
    check: payments.toCheck,
    askAll: said.askAll > 0,
    finding: KindAsker.finding(),
    scams: settled.on ? findScams(talk, notices, money, [...settled.quiet, ...settled.trusted], now) : [],
  });
  await tellWidget(day, gone, taken);
}

async function readWeather(): Promise<void> {
  if (!city || Date.now() - weatherAt < WEATHER_MS) return;
  weatherAt = Date.now();
  const w = (await searchWeather(city).catch(() => null))?.weather;
  if (w) set({ weather: { temp: w.temp, desc: w.desc, place: w.place } });
  // Offline: try again in a few minutes.
  else weatherAt = Date.now() - WEATHER_MS + 5 * 60000;
}

export const DayStore = {
  get: (): Day => day,
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  /** Reads the phone again. Calls that overlap share one reading. */
  refresh(): Promise<void> {
    if (busy) {
      again = true;
      return busy;
    }
    busy = (async () => {
      do {
        again = false;
        await readAll().catch(() => undefined);
      } while (again);
      busy = null;
    })();
    readWeather().catch(() => undefined);
    return busy;
  },

  /** The city for the weather line; empty for none. */
  setCity(next: string | null): void {
    const name = next?.trim() ?? '';
    if (name === city) return;
    city = name;
    weatherAt = 0;
    if (!name) set({ weather: null });
    readWeather().catch(() => undefined);
  },

  /** Answered: they come back only when they write again. */
  async answered(p: WaitingPerson): Promise<void> {
    handled = { ...(handled ?? {}), [p.id]: Date.now() };
    set({ waiting: day.waiting.filter(w => w.id !== p.id) });
    await saveJson(HANDLED_KEY, recent(handled, 14));
  },

  async notAnswered(p: WaitingPerson): Promise<void> {
    handled = { ...(handled ?? {}) };
    delete handled[p.id];
    await saveJson(HANDLED_KEY, handled);
    await DayStore.refresh();
  },

  /** Never list this person as waiting. */
  async hide(name: string): Promise<void> {
    hidden = [...new Set([...(hidden ?? []), name])];
    await saveJson(HIDDEN_KEY, hidden);
    DayNative.changeMemory({ hidden }).catch(() => undefined);
    await DayStore.refresh();
  },
  async unhide(name: string): Promise<void> {
    hidden = (hidden ?? []).filter(h => h !== name);
    await saveJson(HIDDEN_KEY, hidden);
    DayNative.changeMemory({ hidden }).catch(() => undefined);
    await DayStore.refresh();
  },
  hiddenNames: async (): Promise<string[]> => (await marks()).hidden,

  /** "Hide this sender" and "It is real": both take it off the list. */
  async settleScam(s: ScamFound, as: 'quiet' | 'trusted', on: boolean): Promise<void> {
    await DayNative.markScam(s.from, as, on);
    await DayStore.refresh();
  },

  /** A calendar event done, or a bill paid (id "bill_…"). */
  async tick(id: string, done: boolean): Promise<void> {
    ticks = { ...(await marks()).ticks };
    if (done) ticks[id] = Date.now();
    else delete ticks[id];
    set({
      plans: day.plans.map(l => (l.id === id ? { ...l, done } : l)),
      ...(done ? { bills: day.bills.filter(b => `bill_${b.id}` !== id) } : null),
    });
    await saveJson(TICKS_KEY, recent(ticks, 60));
    const bill = allBills.find(b => `bill_${b.id}` === id);
    if (bill && done) {
      // Paid: nothing left to remind about.
      const title = billReminder(bill);
      const ring = PlansStore.all().find(r => !r.done && r.title === title);
      if (ring) {
        paidRings.set(id, ring);
        await PlansStore.remove(ring.id).catch(() => undefined);
      }
    } else if (paidRings.has(id)) {
      await PlansStore.putBack(paidRings.get(id)!).catch(() => undefined);
      paidRings.delete(id);
    }
    if (!done) await DayStore.refresh();
  },

  /** Any day's lines. */
  async linesFor(which: number): Promise<PlanLine[]> {
    await marks();
    const now = Date.now();
    const next = midnight(which, 1);
    const [agenda] = await Promise.all([
      buildAgenda(which, next).catch(() => ({ items: [], calendarConnected: false })),
      TodoStore.load().catch(() => undefined),
    ]);
    return ticked(planLines({ agenda: agenda.items, todos: todosForRange(TodoStore.all(), which, next, now), bills: allBills, isDone: isTodoDone }, which, now));
  },

  facts(): DayFacts {
    const days = day.week;
    return {
      now: day.now, waiting: day.waiting, bills: day.bills, plans: day.plans, firstDay: day.firstDay, weather: day.weather,
      spentYesterday: days[days.length - 2]?.total, spentToday: days[days.length - 1]?.total,
    };
  },

  /** For tests. */
  reset(): void {
    day = EMPTY;
    handled = null;
    hidden = null;
    ticks = null;
    allBills = [];
    city = '';
    weatherAt = 0;
    onWidget = '';
    WidgetLook.reset();
    checked.clear();
    PaymentChoices.reset();
    KindAsker.reset();
  },
};

/** The day, read again on opening, on coming back, when plans change, and every half minute. */
export function useDay(active = true): Day {
  const value = useSyncExternalStore(DayStore.subscribe, DayStore.get, DayStore.get);
  useEffect(() => {
    if (!active) return;
    const go = () => {
      if (AppState.currentState !== 'background') DayStore.refresh();
    };
    go();
    const timer = setInterval(go, 30000);
    // A message comes in several alerts: look once, when they have settled.
    let soon: ReturnType<typeof setTimeout> | null = null;
    const offPhone = DayNative.onChange(() => {
      if (soon) clearTimeout(soon);
      soon = setTimeout(go, 400);
    });
    // On leaving too: the widget is what shows next, with a limit or a loan set a moment ago.
    const sub = AppState.addEventListener('change', s => (s === 'active' ? go() : s === 'background' ? void DayStore.refresh() : undefined));
    const offTodos = TodoStore.subscribe(go);
    const offKinds = KindAsker.onChange(go);
    let last = PlansStore.all();
    // Reading the plans tells its listeners too: only real changes count.
    const offPlans = PlansStore.subscribe(() => {
      const next = PlansStore.all();
      const same = next.length === last.length && next.every((r, i) => r.id === last[i].id && r.dueAt === last[i].dueAt && r.done === last[i].done && r.title === last[i].title);
      last = next;
      if (!same) go();
    });
    return () => {
      clearInterval(timer);
      if (soon) clearTimeout(soon);
      offPhone();
      sub.remove();
      offTodos();
      offKinds();
      offPlans();
    };
  }, [active]);
  return value;
}
