/** A day as lines: calendar events, reminders, to-dos and bills, in the order they come. */
import type { AgendaItem } from '../plans/PlansStore';
import { takesPlace, type TodoItem } from '../plans/TodoStore';
import { rupees, midnight } from './spending';
import type { Bill } from './bills';

export interface PlanLine {
  id: string;
  kind: 'event' | 'reminder' | 'todo' | 'bill';
  /** "11 am", "All day", "Tonight", "Any time". */
  time: string;
  what: string;
  /** Where it came from: "Calendar, 30 minutes", "Left from yesterday". */
  from: string;
  /** For order; untimed ones come last. */
  at: number;
  timed: boolean;
  done: boolean;
  todoId?: string;
  reminderId?: string;
  /** Dex does this by itself: nothing for the user to do. */
  job?: boolean;
}

/** "11:00", "3:30". */
export function clock(at: number): string {
  const d = new Date(at);
  return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** "11", "10:30": as people say it. */
export const saidTime = (at: number): string => clock(at).replace(/:00$/, '');

/** "6 pm", "9:30 am". */
export const dayTime = (at: number): string => `${saidTime(at)} ${new Date(at).getHours() < 12 ? 'am' : 'pm'}`;

/** When to wake for the first thing of the morning: two hours before it, between 5:30 and 8. Null when it needs no alarm. */
export function wakeFor(at: number): number | null {
  const h = new Date(at).getHours();
  if (h < 6 || h >= 12) return null;
  return Math.min(Math.max(at - 2 * 3600000, midnight(at) + 5.5 * 3600000), midnight(at) + 8 * 3600000);
}

/** "11" for later this morning, but "8:30 pm" when it could be taken for the wrong half of the day. */
export function soonTime(at: number, now: number): string {
  const half = (t: number) => (new Date(t).getHours() < 12 ? 0 : 1);
  const onClock = (t: number) => (new Date(t).getHours() % 12) * 60 + new Date(t).getMinutes();
  return at - now > 8 * 3600000 || (half(at) !== half(now) && onClock(at) > onClock(now)) ? dayTime(at) : saidTime(at);
}

/** A calendar event or a meeting whose time has come: nobody has to tick those. */
export const isOver = (p: PlanLine, now: number): boolean => p.timed && p.at < now && (p.kind === 'event' || takesPlace(p.what));

/** What was not done today: to-dos and reminders, without those still to come tonight. */
export const leftOver = (plans: PlanLine[], now: number): PlanLine[] =>
  plans.filter(p => (p.kind === 'todo' || p.kind === 'reminder') && !p.done && !isOver(p, now) && !(p.timed && p.at > now));

function todoFrom(t: TodoItem, day: number, now: number): string {
  const today = midnight(now);
  if (day === today && t.day < today) return t.day === midnight(now, -1) ? 'Left from yesterday' : 'Left from before';
  const said = t.fromVoice ? 'You said this' : 'You added this';
  if (t.createdAt >= today) return said;
  if (t.createdAt >= midnight(now, -1)) return `${said} ${new Date(t.createdAt).getHours() >= 18 ? 'last night' : 'yesterday'}`;
  return said;
}

export function planLines(
  input: { agenda: AgendaItem[]; todos: TodoItem[]; bills: Bill[]; isDone?: (t: TodoItem) => boolean },
  day: number,
  now = Date.now(),
): PlanLine[] {
  const next = midnight(day, 1);
  const isDone = input.isDone ?? (t => !!t.doneAt);
  const withReminder = new Set(input.todos.map(t => t.reminderId).filter(Boolean));
  const lines: PlanLine[] = input.agenda
    // A to-do with a time also has a reminder: show it once.
    .filter(a => !withReminder.has(a.id))
    .map(a => {
      const allDay = a.timeLabel === 'All day';
      return {
        id: a.id,
        kind: a.kind,
        time: allDay ? 'All day' : dayTime(a.at),
        what: a.title,
        from: a.kind === 'event' ? (allDay || !a.sub || a.sub === 'Event' ? 'Calendar' : `Calendar, ${a.sub}`) : a.job ? 'Dex does this' : 'Reminder',
        at: allDay ? day : a.at,
        timed: !allDay,
        done: !!a.done,
        ...(a.kind === 'reminder' ? { reminderId: a.id } : null),
        ...(a.job ? { job: true } : null),
      };
    });
  // Oldest first among those without a time.
  for (const t of [...input.todos].sort((a, b) => a.createdAt - b.createdAt)) {
    const timed = !!t.dueAt && t.dueAt >= day && t.dueAt < next;
    lines.push({
      id: t.id, kind: 'todo', time: timed ? dayTime(t.dueAt!) : 'Any time', what: t.text, from: todoFrom(t, day, now),
      at: timed ? t.dueAt! : next, timed, done: isDone(t), todoId: t.id, reminderId: t.reminderId,
    });
  }
  for (const b of input.bills) {
    if (b.dueDay !== day) continue;
    // By the evening: nobody pays a bill at midnight.
    lines.push({ id: `bill_${b.id}`, kind: 'bill', time: day === midnight(now) ? 'Tonight' : 'By night', what: `${b.name}${b.amount ? `, ${rupees(b.amount)}` : ''}`, from: 'Found in your SMS', at: day + 21 * 3600000, timed: true, done: false });
  }
  return lines.sort((a, b) => a.at - b.at);
}
