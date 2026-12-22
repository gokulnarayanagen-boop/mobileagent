/** A day as lines: calendar events, reminders, to-dos and bills, in the order they come. */
import type { AgendaItem } from '../plans/PlansStore';
import type { TodoItem } from '../plans/TodoStore';
import { rupees, midnight } from './spending';
import type { Bill } from './bills';

export interface PlanLine {
  id: string;
  kind: 'event' | 'reminder' | 'todo' | 'bill';
  /** "11:00", "All day", "Tonight", "Any time". */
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
}

/** "11:00", "3:30": the order of the day says whether it is morning. */
export function clock(at: number): string {
  const d = new Date(at);
  return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** "11", "10:30": as people say it. */
export const saidTime = (at: number): string => clock(at).replace(/:00$/, '');

/** "6 pm", "9:30 am": where nothing around it says which half of the day. */
export const dayTime = (at: number): string => `${saidTime(at)} ${new Date(at).getHours() < 12 ? 'am' : 'pm'}`;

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
        time: allDay ? 'All day' : clock(a.at),
        what: a.title,
        from: a.kind === 'event' ? (allDay || !a.sub || a.sub === 'Event' ? 'Calendar' : `Calendar, ${a.sub}`) : 'Reminder',
        at: allDay ? day : a.at,
        timed: !allDay,
        done: !!a.done,
        ...(a.kind === 'reminder' ? { reminderId: a.id } : null),
      };
    });
  // Oldest first among those without a time.
  for (const t of [...input.todos].sort((a, b) => a.createdAt - b.createdAt)) {
    const timed = !!t.dueAt && t.dueAt >= day && t.dueAt < next;
    lines.push({
      id: t.id, kind: 'todo', time: timed ? clock(t.dueAt!) : 'Any time', what: t.text, from: todoFrom(t, day, now),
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
