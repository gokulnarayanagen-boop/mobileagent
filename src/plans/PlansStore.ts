/**
 * Reminders live in the native store (so alarms fire even when the app is
 * closed); this keeps a synced copy for the UI. Calendar events are read
 * straight from the phone's calendar.
 */
import { useSyncExternalStore } from 'react';
import { noteKind } from '../day/noteKind';
import { DeviceAgent } from '../native/DeviceAgent';
import { PlansNativeApi } from '../native/NativeBridges';
import type { CalendarEventItem, ReminderItem } from '../types/ui';
import { durationLabel, formatTime, type RepeatKind } from './timeParser';

let reminders: ReminderItem[] = [];
const listeners = new Set<() => void>();
let counter = 0;

function emit() {
  listeners.forEach(l => l());
}

function sortItems(list: ReminderItem[]): ReminderItem[] {
  return [...list].sort((a, b) => a.dueAt - b.dueAt);
}

/** The next time of one that repeats, tomorrow at the earliest; null when it does not repeat. */
export function nextDay(r: Pick<ReminderItem, 'dueAt' | 'repeat'>, now = Date.now()): number | null {
  if (r.repeat !== 'daily' && r.repeat !== 'weekly' && r.repeat !== 'weekdays') return null;
  const tomorrow = new Date(now).setHours(24, 0, 0, 0);
  const next = new Date(r.dueAt);
  while (next.getTime() < tomorrow || (r.repeat === 'weekdays' && next.getDay() % 6 === 0)) next.setDate(next.getDate() + (r.repeat === 'weekly' ? 7 : 1));
  return next.getTime();
}

export const PlansStore = {
  all(): ReminderItem[] {
    return reminders;
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  async refresh(): Promise<ReminderItem[]> {
    if (!PlansNativeApi.isAvailable()) return reminders;
    try {
      const list = await PlansNativeApi.listReminders();
      reminders = sortItems(
        list.map(r => ({
          ...r,
          note: r.note || undefined,
          prompt: r.prompt || undefined,
          repeat: (r.repeat as RepeatKind) ?? 'none',
        })),
      );
      emit();
    } catch {
      // keep the cached copy
    }
    return reminders;
  },

  find(id: string): ReminderItem | undefined {
    return reminders.find(r => r.id === id);
  },

  async add(input: {
    title: string;
    dueAt: number;
    note?: string;
    repeat?: RepeatKind;
    sourceSessionId?: string;
    /** Scheduled task: the request to run when it's due. */
    prompt?: string;
  }): Promise<{ item: ReminderItem; exact: boolean }> {
    counter += 1;
    const item: ReminderItem = {
      id: `rem_${Date.now()}_${counter}`,
      title: input.title.trim() || 'Reminder',
      note: input.note,
      dueAt: input.dueAt,
      createdAt: Date.now(),
      repeat: input.repeat ?? 'none',
      sourceSessionId: input.sourceSessionId,
      prompt: input.prompt?.trim() || undefined,
    };
    // Make sure the reminder can show up as a notification.
    const perms = await DeviceAgent.getPermissionStatus().catch(() => null);
    if (perms && !perms.postNotifications) {
      await DeviceAgent.requestRuntimePermissions(['notifications']).catch(
        () => null,
      );
    }
    const res = await PlansNativeApi.scheduleReminder(item);
    reminders = sortItems([...reminders.filter(r => r.id !== item.id), item]);
    emit();
    return { item, exact: res.exact };
  },

  async update(
    id: string,
    patch: Partial<Pick<ReminderItem, 'title' | 'dueAt' | 'repeat' | 'done' | 'note'>>,
  ): Promise<ReminderItem | undefined> {
    const current = reminders.find(r => r.id === id);
    if (!current) return undefined;
    const next: ReminderItem = { ...current, ...patch };
    await PlansNativeApi.scheduleReminder(next);
    reminders = sortItems(reminders.map(r => (r.id === id ? next : r)));
    emit();
    return next;
  },

  /** One that repeats is done for today only: it goes on from its next day. */
  async setDone(id: string, done: boolean) {
    const r = PlansStore.find(id);
    const next = done && r ? nextDay(r) : null;
    return PlansStore.update(id, next ? { dueAt: next } : { done });
  },

  /** Undo: the reminder as it was. */
  async putBack(r: ReminderItem): Promise<void> {
    await PlansNativeApi.scheduleReminder(r);
    reminders = sortItems([...reminders.filter(x => x.id !== r.id), r]);
    emit();
  },

  async remove(id: string) {
    await PlansNativeApi.cancelReminder(id);
    reminders = reminders.filter(r => r.id !== id);
    emit();
  },
};

export function useReminders(): ReminderItem[] {
  return useSyncExternalStore(PlansStore.subscribe, PlansStore.all, PlansStore.all);
}

// ---------------------------------------------------------------- calendar

export async function hasCalendarAccess(): Promise<boolean> {
  const perms = await DeviceAgent.getPermissionStatus().catch(() => null);
  return !!perms?.calendar;
}

export async function requestCalendarAccess(): Promise<boolean> {
  const after = await DeviceAgent.requestRuntimePermissions(['calendar']).catch(
    () => null,
  );
  return !!after?.calendar;
}

export async function getCalendarEvents(
  start: number,
  end: number,
): Promise<CalendarEventItem[]> {
  if (!(await hasCalendarAccess())) return [];
  return PlansNativeApi.getCalendarEvents(start, end).catch(() => []);
}

export interface AgendaItem {
  id: string;
  kind: 'event' | 'reminder';
  title: string;
  at: number;
  timeLabel: string;
  sub: string;
  done?: boolean;
  /** Something Dex does by itself then ("tell me the weather"), not the user. */
  job?: boolean;
}

export async function buildAgenda(
  start: number,
  end: number,
): Promise<{ items: AgendaItem[]; calendarConnected: boolean }> {
  const calendarConnected = await hasCalendarAccess();
  const events = calendarConnected ? await getCalendarEvents(start, end) : [];
  await PlansStore.refresh();
  // Dex's own morning and evening notes are not the user's plans.
  const rems = PlansStore.all().filter(r => r.dueAt >= start && r.dueAt < end && !noteKind(r.prompt));
  const items: AgendaItem[] = [
    ...events.map(e => ({
      id: e.id,
      kind: 'event' as const,
      title: e.title,
      at: e.allDay ? start : e.startAt,
      timeLabel: e.allDay ? 'All day' : formatTime(e.startAt),
      sub: e.allDay ? 'All day' : durationLabel(e.endAt - e.startAt) || 'Event',
    })),
    ...rems.map(r => ({
      id: r.id,
      kind: 'reminder' as const,
      title: r.title,
      at: r.dueAt,
      timeLabel: formatTime(r.dueAt),
      sub: r.prompt ? 'Dex does this' : 'Reminder',
      done: r.done,
      ...(r.prompt ? { job: true } : null),
    })),
  ].sort((a, b) => a.at - b.at);
  return { items, calendarConnected };
}
