/** Chat cards for reminders and the day's agenda (Midnight design). */
import type { A2UIComponentNode, A2UIMessage } from '../a2ui/types';
import type { ReminderItem } from '../types/ui';
import type { AgendaItem } from './PlansStore';
import { isTodoDone, type TodoItem } from './TodoStore';
import { dayLabel, formatTime, repeatLabel, startOfDay, whenLabel } from './timeParser';

export type ReminderCardMode = 'set' | 'pick_time' | 'removed' | 'done';

const REPEAT_OPTIONS = ['Once', 'Daily', 'Weekdays', 'Weekly'];

export function repeatFromLabel(label: string): ReminderItem['repeat'] {
  switch (label) {
    case 'Daily':
      return 'daily';
    case 'Weekdays':
      return 'weekdays';
    case 'Weekly':
      return 'weekly';
    default:
      return 'none';
  }
}

function repeatToLabel(r: ReminderItem['repeat']): string {
  switch (r) {
    case 'daily':
      return 'Daily';
    case 'weekdays':
      return 'Weekdays';
    case 'weekly':
      return 'Weekly';
    default:
      return 'Once';
  }
}

export function buildReminderSurface(
  surfaceId: string,
  item: ReminderItem,
  opts: { mode?: ReminderCardMode; exact?: boolean; guessedTime?: boolean } = {},
): A2UIMessage[] {
  const mode = opts.mode ?? 'set';
  const removed = mode === 'removed';
  const when = whenLabel(item.dueAt);
  const subtitle = removed
    ? 'Removed'
    : item.repeat && item.repeat !== 'none'
    ? `${when} · ${repeatLabel(item.repeat)}`
    : when;

  const nodes: A2UIComponentNode[] = [
    {
      id: 'root',
      component: 'Card',
      children: removed
        ? ['head']
        : mode === 'pick_time'
        ? ['head', 'pick_label', 'pick_row', 'pick_row2']
        : opts.guessedTime
        ? ['head', 'guess_note', 'repeat', 'btn_row']
        : ['head', 'repeat', 'btn_row'],
    },
    {
      id: 'head',
      component: 'ListItem',
      icon: 'REMINDER',
      title: item.title,
      subtitle,
      subtitleTone: removed ? 'muted' : 'warning',
      done: removed || mode === 'done',
      badge: removed ? 'Undone' : mode === 'done' ? 'Done' : 'Set',
      badgeTone: removed ? 'muted' : 'success',
    },
    {
      id: 'guess_note',
      component: 'Text',
      variant: 'caption',
      tone: 'muted',
      text: 'No time was given, so I picked one. Change it if you like.',
    },
    {
      id: 'repeat',
      component: 'ChipGroup',
      bindPath: '/repeat',
      options: REPEAT_OPTIONS,
      action: { name: 'reminder_set_repeat', payload: { id: item.id } },
    },
    {
      id: 'btn_row',
      component: 'Row',
      gap: 8,
      children: ['change_btn', 'undo_btn'],
    },
    {
      id: 'change_btn',
      component: 'Button',
      label: 'Change time',
      variant: 'secondary',
      action: { name: 'reminder_change_time', payload: { id: item.id } },
    },
    {
      id: 'undo_btn',
      component: 'Button',
      label: 'Undo',
      variant: 'ghost',
      action: { name: 'reminder_undo', payload: { id: item.id } },
    },
    {
      id: 'pick_label',
      component: 'Text',
      variant: 'eyebrow',
      tone: 'muted',
      text: 'MOVE IT TO',
    },
    {
      id: 'pick_row',
      component: 'Row',
      gap: 8,
      wrap: true,
      children: ['p_10m', 'p_hour', 'p_evening'],
    },
    {
      id: 'pick_row2',
      component: 'Row',
      gap: 8,
      wrap: true,
      children: ['p_morning', 'p_keep'],
    },
    {
      id: 'p_10m',
      component: 'Button',
      label: 'In 10 min',
      variant: 'secondary',
      action: { name: 'reminder_set_time', payload: { id: item.id, preset: 'plus_10m' } },
    },
    {
      id: 'p_hour',
      component: 'Button',
      label: 'In 1 hour',
      variant: 'secondary',
      action: { name: 'reminder_set_time', payload: { id: item.id, preset: 'plus_hour' } },
    },
    {
      id: 'p_evening',
      component: 'Button',
      label: 'This evening',
      variant: 'secondary',
      action: { name: 'reminder_set_time', payload: { id: item.id, preset: 'evening' } },
    },
    {
      id: 'p_morning',
      component: 'Button',
      label: 'Tomorrow 9 AM',
      variant: 'secondary',
      action: {
        name: 'reminder_set_time',
        payload: { id: item.id, preset: 'tomorrow_morning' },
      },
    },
    {
      id: 'p_keep',
      component: 'Button',
      label: 'Keep it',
      variant: 'ghost',
      action: { name: 'reminder_set_time', payload: { id: item.id, preset: 'keep' } },
    },
  ];

  return [
    { createSurface: { surfaceId, rootId: 'root' } },
    {
      updateDataModel: {
        surfaceId,
        path: '/',
        value: { repeat: repeatToLabel(item.repeat), id: item.id },
      },
    },
    { updateComponents: { surfaceId, rootId: 'root', components: nodes } },
  ];
}

export function buildAgendaSurface(
  surfaceId: string,
  label: string,
  items: AgendaItem[],
  opts: { calendarConnected: boolean; multiDay?: boolean },
): A2UIMessage[] {
  const nodes: A2UIComponentNode[] = [];
  const childIds: string[] = ['top'];
  nodes.push(
    {
      id: 'top',
      component: 'Row',
      justify: 'between',
      children: ['day', 'count'],
    },
    { id: 'day', component: 'Text', variant: 'eyebrow', tone: 'muted', text: label },
    {
      id: 'count',
      component: 'Text',
      variant: 'caption',
      tone: 'accent',
      text: items.length === 1 ? '1 item' : `${items.length} items`,
    },
  );

  if (items.length === 0) {
    childIds.push('empty');
    nodes.push({
      id: 'empty',
      component: 'Text',
      variant: 'body',
      tone: 'secondary',
      text: opts.calendarConnected
        ? 'Nothing planned. Enjoy the free time.'
        : 'No reminders. Connect your calendar to see events here too.',
    });
  }

  items.slice(0, 8).forEach((it, i) => {
    if (i > 0) {
      childIds.push(`div_${i}`);
      nodes.push({ id: `div_${i}`, component: 'Divider' });
    }
    const id = `it_${i}`;
    childIds.push(id);
    nodes.push({
      id,
      component: 'ListItem',
      time: opts.multiDay
        ? `${new Date(it.at).toLocaleDateString('en-GB', { weekday: 'short' })} ${it.timeLabel}`
        : it.timeLabel,
      timeSub: it.kind === 'reminder' ? 'Reminder' : it.sub,
      icon: it.kind === 'reminder' ? 'REMINDER' : 'CALENDAR',
      title: it.title,
      subtitle: it.kind === 'reminder' ? 'Reminder' : 'Calendar',
      subtitleTone: 'muted',
      done: !!it.done,
    });
  });

  childIds.push('btns');
  nodes.push(
    {
      id: 'btns',
      component: 'Row',
      gap: 8,
      children: opts.calendarConnected
        ? ['open_btn', 'add_btn']
        : ['open_btn', 'connect_btn'],
    },
    {
      id: 'open_btn',
      component: 'Button',
      label: 'Open Plans',
      variant: 'primary',
      action: { name: 'open_sheet', payload: { sheet: 'plans' } },
    },
    {
      id: 'add_btn',
      component: 'Button',
      label: 'Add reminder',
      variant: 'secondary',
      action: { name: 'open_sheet', payload: { sheet: 'plans', add: true } },
    },
    {
      id: 'connect_btn',
      component: 'Button',
      label: 'Connect calendar',
      variant: 'secondary',
      action: { name: 'connect_calendar', payload: {} },
    },
  );

  nodes.unshift({ id: 'root', component: 'Card', children: childIds });

  return [
    { createSurface: { surfaceId, rootId: 'root' } },
    { updateDataModel: { surfaceId, path: '/', value: {} } },
    { updateComponents: { surfaceId, rootId: 'root', components: nodes } },
  ];
}

/** "Today, 3:00 PM", "From yesterday": the small line under a to-do. */
export function todoSub(t: TodoItem, now = new Date()): string {
  const today = startOfDay(now).getTime();
  if (isTodoDone(t)) return 'Done';
  if (t.day < today) {
    const days = Math.round((today - t.day) / 86400000);
    return days === 1 ? 'Left from yesterday' : `Left from ${days} days ago`;
  }
  const day = t.day > today ? dayLabel(t.day, now) : '';
  if (t.dueAt) return `${day ? `${day} · r` : 'R'}eminds you at ${formatTime(t.dueAt)}`;
  return day;
}

export function buildTodoSurface(surfaceId: string, label: string, todos: TodoItem[]): A2UIMessage[] {
  const open = todos.filter(t => !isTodoDone(t)).length;
  const shown = todos.slice(0, 10);
  const nodes: A2UIComponentNode[] = [
    {
      id: 'root',
      component: 'Card',
      children: ['top', ...shown.flatMap((_, i) => (i ? [`div_${i}`, `t_${i}`] : [`t_${i}`])), 'open_btn'],
    },
    { id: 'top', component: 'Row', justify: 'between', children: ['label', 'count'] },
    { id: 'label', component: 'Text', variant: 'eyebrow', tone: 'muted', text: label },
    {
      id: 'count',
      component: 'Text',
      variant: 'caption',
      tone: 'accent',
      text: open ? `${open} left` : 'All done',
    },
    {
      id: 'open_btn',
      component: 'Button',
      label: todos.length > shown.length ? `See all ${todos.length} in Plans` : 'Open Plans',
      variant: 'secondary',
      action: { name: 'open_sheet', payload: { sheet: 'plans' } },
    },
  ];
  shown.forEach((t, i) => {
    if (i) nodes.push({ id: `div_${i}`, component: 'Divider' });
    nodes.push({
      id: `t_${i}`,
      component: 'ListItem',
      icon: t.dueAt ? 'REMINDER' : 'TODO',
      title: t.text,
      subtitle: todoSub(t) || 'To-do',
      subtitleTone: 'muted',
      done: isTodoDone(t),
    });
  });
  return [
    { createSurface: { surfaceId, rootId: 'root' } },
    { updateDataModel: { surfaceId, path: '/', value: {} } },
    { updateComponents: { surfaceId, rootId: 'root', components: nodes } },
  ];
}
