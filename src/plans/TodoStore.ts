/**
 * The day's to-do list. Kept only on this phone. A to-do with a time also has
 * a reminder in PlansStore (`reminderId`), so it rings like any other.
 * Whatever isn't done carries over to the next day by itself.
 */
import { useSyncExternalStore } from 'react';
import { PlansStore } from './PlansStore';
import { startOfDay } from './timeParser';
import type { TodoDraft } from './voiceTodos';

export interface TodoItem {
  id: string;
  text: string;
  /** Midnight of the day it was meant for. */
  day: number;
  createdAt: number;
  doneAt?: number;
  dueAt?: number;
  reminderId?: string;
  fromVoice?: boolean;
}

const KEY = 'mobileagent.todos.v1';
const KEEP_DONE_MS = 30 * 86400000;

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

let items: TodoItem[] = [];
let loading: Promise<void> | null = null;
let seq = 0;
const listeners = new Set<() => void>();

function set(next: TodoItem[]): Promise<void> {
  items = next;
  listeners.forEach(l => l());
  return (
    storage()
      ?.setItem(KEY, JSON.stringify(items))
      .catch(() => undefined) ?? Promise.resolve()
  );
}

function valid(t: unknown): t is TodoItem {
  const x = t as TodoItem | null;
  return !!x && typeof x.id === 'string' && typeof x.text === 'string' && typeof x.day === 'number';
}

const TAKES_PLACE =
  /^(?:(?!(?:book|cancel|schedule|fix|plan|arrange|prepare|confirm|move|set|get|ask|call|skip)\b)[\p{L}'’]+\s+)?(?:meeting|appointment|interview|exam|class|wedding|party|function)\b|^(?:lunch|dinner|breakfast|flight|movie|match)\b/iu;

/** "Meeting with Priya", "Doctor appointment": over once its time has come. "Call the bank" is not. */
export const takesPlace = (text: string): boolean => TAKES_PLACE.test(text.trim());

/** Done here, ticked on its reminder, or a meeting that has taken place. */
export function isTodoDone(t: TodoItem): boolean {
  return !!t.doneAt || (!!t.reminderId && !!PlansStore.find(t.reminderId)?.done) || (!!t.dueAt && t.dueAt < Date.now() && takesPlace(t.text));
}

/**
 * What to show for a day. Today also has everything left over from before,
 * and what was finished today.
 */
export function todosForRange(list: TodoItem[], start: number, end: number, now = Date.now()): TodoItem[] {
  const today = startOfDay(new Date(now)).getTime();
  const isToday = start === today;
  return list
    .filter(t => {
      const done = isTodoDone(t);
      if (isToday) {
        if (!done) return t.day < end;
        return t.doneAt ? t.doneAt >= today : t.day >= today && t.day < end;
      }
      return t.day >= start && t.day < end;
    })
    .sort(
      (a, b) =>
        Number(isTodoDone(a)) - Number(isTodoDone(b)) ||
        (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity) ||
        a.createdAt - b.createdAt ||
        0,
    );
}

export const TodoStore = {
  all(): TodoItem[] {
    return items;
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  load(): Promise<void> {
    if (!loading) {
      loading = (async () => {
        try {
          const raw = await storage()?.getItem(KEY);
          const saved: unknown = raw ? JSON.parse(raw) : [];
          const cutoff = Date.now() - KEEP_DONE_MS;
          items = Array.isArray(saved) ? saved.filter(valid).filter(t => !t.doneAt || t.doneAt > cutoff) : [];
        } catch {
          items = [];
        }
        listeners.forEach(l => l());
      })();
    }
    return loading;
  },

  async today(now = Date.now()): Promise<TodoItem[]> {
    await Promise.all([TodoStore.load(), PlansStore.refresh()]);
    const start = startOfDay(new Date(now));
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return todosForRange(items, start.getTime(), end.getTime(), now);
  },

  async addAll(drafts: TodoDraft[], opts: { fromVoice?: boolean } = {}): Promise<TodoItem[]> {
    await TodoStore.load();
    const now = Date.now();
    const added: TodoItem[] = [];
    for (const d of drafts) {
      seq += 1;
      let reminderId: string | undefined;
      if (d.dueAt && d.dueAt > now) {
        try {
          const { item } = await PlansStore.add({ title: d.text, dueAt: d.dueAt, repeat: d.repeat });
          reminderId = item.id;
        } catch {
          // Still worth keeping as a to-do, just without the alarm.
        }
      }
      added.push({
        id: `todo_${now}_${seq}`,
        text: d.text,
        day: d.day,
        createdAt: now,
        dueAt: d.dueAt,
        reminderId,
        ...(opts.fromVoice ? { fromVoice: true } : {}),
      });
    }
    await set([...items, ...added]);
    return added;
  },

  async setDone(id: string, done: boolean): Promise<void> {
    const t = items.find(x => x.id === id);
    if (!t) return;
    await set(items.map(x => (x.id === id ? { ...x, doneAt: done ? Date.now() : undefined } : x)));
    if (t.reminderId) await PlansStore.setDone(t.reminderId, done).catch(() => undefined);
  },

  async rename(id: string, text: string): Promise<void> {
    const clean = text.replace(/\s+/g, ' ').trim();
    const t = items.find(x => x.id === id);
    if (!t || clean === t.text) return;
    if (!clean) {
      await TodoStore.remove([id]);
      return;
    }
    await set(items.map(x => (x.id === id ? { ...x, text: clean } : x)));
    if (t.reminderId) await PlansStore.update(t.reminderId, { title: clean }).catch(() => undefined);
  },

  async remove(ids: string[]): Promise<void> {
    const gone = items.filter(t => ids.includes(t.id));
    await set(items.filter(t => !ids.includes(t.id)));
    for (const t of gone) {
      if (t.reminderId) await PlansStore.remove(t.reminderId).catch(() => undefined);
    }
  },

  /** To another day, without its alarm: that was for the old time. */
  async move(id: string, day: number): Promise<void> {
    const t = items.find(x => x.id === id);
    if (!t) return;
    await set(items.map(x => (x.id === id ? { ...x, day, dueAt: undefined, reminderId: undefined } : x)));
    if (t.reminderId) await PlansStore.remove(t.reminderId).catch(() => undefined);
  },

  /** To another time today, with its alarm. One that repeats keeps its own hour: this day gets an alarm of its own. */
  async setTime(id: string, at: number): Promise<void> {
    const t = items.find(x => x.id === id);
    if (!t) return;
    await PlansStore.refresh().catch(() => undefined);
    const old = t.reminderId ? PlansStore.find(t.reminderId) : undefined;
    // The widget may have made that one already.
    const own = old && (old.repeat ?? 'none') !== 'none' ? PlansStore.find(`${old.id}_later`) : old;
    const ring = own ? await PlansStore.update(own.id, { dueAt: at, done: false }).catch(() => undefined) : undefined;
    const reminderId = ring?.id ?? (await PlansStore.add({ title: t.text, dueAt: at }).catch(() => null))?.item.id;
    await set(items.map(x => (x.id === id ? { ...x, dueAt: at, day: startOfDay(new Date(at)).getTime(), reminderId } : x)));
  },

  /** Undo: the to-do as it was. Its alarm is set again if its time is still to come. */
  async putBack(t: TodoItem): Promise<void> {
    let reminderId: string | undefined;
    if (t.dueAt && t.dueAt > Date.now() && !t.doneAt) {
      reminderId = (await PlansStore.add({ title: t.text, dueAt: t.dueAt }).catch(() => null))?.item.id;
    }
    await set([...items.filter(x => x.id !== t.id), { ...t, reminderId }]);
  },

  /** The open to-do that best matches what was said ("the bank call"). */
  findOpen(title: string): TodoItem | undefined {
    const norm = (s: string) =>
      (s.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).filter(w => !['the', 'a', 'my', 'to'].includes(w));
    const want = norm(title);
    if (!want.length) return undefined;
    return items
      .filter(t => !isTodoDone(t))
      .map(t => {
        const have = new Set(norm(t.text));
        return { t, score: want.filter(w => have.has(w)).length / want.length };
      })
      .filter(x => x.score >= 0.6)
      .sort((a, b) => b.score - a.score)[0]?.t;
  },

  /** From a backup: adds the open ones that aren't here yet. */
  async restore(list: unknown): Promise<void> {
    if (!Array.isArray(list)) return;
    await TodoStore.load();
    const have = new Set(items.flatMap(t => [t.id, t.text.toLowerCase()]));
    const fresh = list
      .filter(valid)
      .filter(t => !t.doneAt && !have.has(t.id) && !have.has(t.text.toLowerCase()))
      // Reminders are restored on their own, under new ids.
      .map(t => ({ ...t, reminderId: undefined }));
    if (fresh.length) await set([...items, ...fresh]);
  },

  /** For tests. */
  reset(): void {
    items = [];
    loading = null;
  },
};

export function useTodos(): TodoItem[] {
  return useSyncExternalStore(TodoStore.subscribe, TodoStore.all, TodoStore.all);
}
