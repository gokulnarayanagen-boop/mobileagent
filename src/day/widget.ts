/**
 * The home-screen widget's day (WidgetCards.kt says it in words), and what was
 * tapped there: to-dos, calendar ticks, bills and loans are kept on this side.
 */
import { DayNative, type WidgetDay, type WidgetTap } from '../native/DayNative';
import { PlansStore } from '../plans/PlansStore';
import { takesPlace, TodoStore } from '../plans/TodoStore';
import type { Day } from './DayStore';
import type { PlanLine } from './dayPlan';
import { loadJson, saveJson } from './keep';
import { LoanStore, owed, owedLine } from './loans';
import { SafeSpend, safeSpend } from './safeSpend';
import { midnight, rupees } from './spending';

/** What anyone who sees the home screen may read. */
export interface WidgetShow {
  names: boolean;
  money: boolean;
}

const KEY = 'mobileagent.day.widget.v1';
const ALL: WidgetShow = { names: true, money: true };
let show: WidgetShow | null = null;

export const WidgetLook = {
  async load(): Promise<WidgetShow> {
    show ??= { ...ALL, ...(await loadJson<Partial<WidgetShow>>(KEY, {})) };
    return show;
  },
  async save(next: Partial<WidgetShow>): Promise<WidgetShow> {
    show = { ...(await WidgetLook.load()), ...next };
    await saveJson(KEY, show);
    return show;
  },
  /** For tests. */
  reset(): void {
    show = null;
  },
};

const onIt = (p: PlanLine) => ({
  id: p.id, kind: p.kind, at: p.at, timed: p.timed, time: p.time, what: p.what,
  ...(p.kind === 'event' || takesPlace(p.what) ? { passes: true } : null),
  ...(p.reminderId ? { reminderId: p.reminderId } : null),
});

/** Loans and limits are read by now: see `readAll`. */
export function widgetDay(d: Day, extra: { hidden: string[]; gone: WidgetDay['gone']; show: WidgetShow }): Omit<WidgetDay, 'on' | 'taken'> {
  const spent = d.week[d.week.length - 1]?.total ?? 0;
  const safe = safeSpend(SafeSpend.get(), d.month, d.bills, d.now, d.since);
  return {
    sms: d.waiting.filter(p => p.app === 'SMS').map(p => ({ name: p.name, at: p.at })),
    hidden: extra.hidden,
    gone: extra.gone,
    plans: [...d.plans, ...d.ahead].filter(p => !p.done).slice(0, 20).map(onIt),
    money: {
      spent: rupees(spent),
      any: spent > 0,
      ...(safe.limit ? { left: rupees(safe.today), share: spent + safe.today > 0 ? Math.round((100 * spent) / (spent + safe.today)) : 100 } : null),
    },
    // Only what comes up: a loan without a day has its own reminder.
    owed: owed(LoanStore.all())
      .filter(o => o.backBy !== null && o.backBy < midnight(d.now, 4))
      .map(o => ({ who: o.who, dir: o.dir, line: owedLine(o), sum: rupees(o.left), due: o.backBy! })),
    show: extra.show,
  };
}

/** Does in the app's lists what was tapped on the widget. Resolves with the ones to forget there. */
export async function takeTaps(tick: (id: string, done: boolean) => Promise<void>): Promise<string[]> {
  const taps = await DayNative.widgetTaps().catch(() => [] as WidgetTap[]);
  if (!taps.length) return [];
  // Their alarms too: one that is not known yet would be set a second time.
  await Promise.all([TodoStore.load(), PlansStore.refresh().catch(() => undefined)]);
  for (const t of taps) {
    try {
      if (t.act === 'back' && t.who && t.dir) await LoanStore.back(t.who, t.dir, null);
      // A reminder is Android's own: it has been done there.
      else if (t.kind === 'todo') await (t.act === 'done' ? TodoStore.setDone(t.key, true) : t.to ? TodoStore.setTime(t.key, t.to) : undefined);
      else if (t.act === 'done' && (t.kind === 'event' || t.kind === 'bill')) await tick(t.key, true);
    } catch {
      // Asking again would not help: the thing itself is gone.
    }
  }
  return taps.map(t => t.id);
}
