/**
 * Backup & restore: everything the user made in the app, in one JSON file
 * they keep (Drive, Downloads, another phone). Keys and passwords never go in
 * the file: they stay in the Android keystore of this phone.
 *
 * Restore merges instead of replacing, so nothing on the phone is lost:
 * chats are added by id, memories are de-duplicated, routines are added,
 * and reminders still to come are scheduled again.
 */
import { markdownToPlain } from '../ui/markdown/parse';
import { normalizeMemoryText } from '../memory/MemoryBank';
import type { Expiry } from '../day/expiries';
import { isOpen, type Loan } from '../day/loans';
import type { TodoItem } from '../plans/TodoStore';
import type {
  ChatSession,
  MemoryItem,
  ReminderItem,
  RoutineItem,
  RuntimeConfig,
  ToolPolicyItem,
  UserPreferences,
  VoiceSettings,
} from '../types/ui';

export const BACKUP_FORMAT = 'mobileagent-backup';
export const BACKUP_VERSION = 1;

export interface BackupData {
  sessions: ChatSession[];
  preferences: UserPreferences;
  runtimeConfig?: RuntimeConfig;
  toolPolicies?: ToolPolicyItem[];
  voiceSettings?: Partial<VoiceSettings>;
  reminders?: ReminderItem[];
  /** Open to-dos. */
  todos?: TodoItem[];
  /** Money still owed, either way. */
  loans?: Loan[];
  /** When papers and warranties run out. */
  expiries?: Expiry[];
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: number;
  data: BackupData;
}

/** Remove the "a key is saved" markers: the keys themselves never leave. */
function withoutSecretMarkers(p: UserPreferences): UserPreferences {
  const out: UserPreferences = { ...p };
  if (p.webSearch) {
    out.webSearch = { ...p.webSearch, braveKeySaved: false };
  }
  if (p.cloud) {
    out.cloud = { ...p.cloud };
    delete out.cloud.keyHint;
  }
  return out;
}

export function buildBackup(input: BackupData, now = Date.now()): BackupFile {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now,
    data: {
      sessions: input.sessions
        .filter(s => !s.temporary && s.messages.length > 0)
        .map(s => ({
          ...s,
          messages: s.messages.map(m => ({ ...m, isStreaming: false })),
        })),
      preferences: withoutSecretMarkers(input.preferences),
      runtimeConfig: input.runtimeConfig,
      toolPolicies: input.toolPolicies,
      voiceSettings: input.voiceSettings,
      reminders: (input.reminders ?? []).filter(r => !r.done),
      todos: (input.todos ?? []).filter(t => !t.doneAt),
      loans: (input.loans ?? []).filter(isOpen),
      expiries: input.expiries ?? [],
    },
  };
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function backupFileName(now = Date.now()): string {
  const d = new Date(now);
  return `dex-backup-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
}

export type ParseBackupResult =
  | { ok: true; backup: BackupFile }
  | { ok: false; error: string };

export function parseBackup(text: string): ParseBackupResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'This file isn’t a Dex backup.' };
  }
  const file = raw as Partial<BackupFile> | null;
  if (!file || typeof file !== 'object' || file.format !== BACKUP_FORMAT) {
    return { ok: false, error: 'This file isn’t a Dex backup.' };
  }
  if (typeof file.version !== 'number' || file.version > BACKUP_VERSION) {
    return {
      ok: false,
      error: 'This backup comes from a newer version of Dex. Update the app first.',
    };
  }
  const data = file.data as Partial<BackupData> | undefined;
  if (!data || !Array.isArray(data.sessions) || !data.preferences) {
    return { ok: false, error: 'This backup is damaged and can’t be read.' };
  }
  const sessions = data.sessions.filter(
    (s): s is ChatSession =>
      !!s && typeof s.id === 'string' && Array.isArray(s.messages),
  );
  return {
    ok: true,
    backup: {
      format: BACKUP_FORMAT,
      version: file.version,
      exportedAt: typeof file.exportedAt === 'number' ? file.exportedAt : 0,
      data: {
        ...data,
        sessions: sessions.map(s => ({
          ...s,
          title: typeof s.title === 'string' ? s.title : 'Chat',
          updatedAt: typeof s.updatedAt === 'number' ? s.updatedAt : 0,
          group: s.group === 'Today' ? 'Today' : 'Previous',
          surfaces: s.surfaces ?? {},
          messages: s.messages
            .filter(m => m && typeof m.text === 'string')
            .map(m => ({ ...m, isStreaming: false })),
          temporary: false,
        })),
        preferences: data.preferences as UserPreferences,
        reminders: Array.isArray(data.reminders) ? data.reminders : [],
      },
    },
  };
}

export interface RestoreSummary {
  chats: number;
  memories: number;
  routines: number;
}

export interface MergedState {
  sessions: ChatSession[];
  preferences: UserPreferences;
  summary: RestoreSummary;
}

function mergeMemories(
  current: MemoryItem[],
  incoming: MemoryItem[] | undefined,
): { list: MemoryItem[]; added: number } {
  const keyOf = (t: string) => normalizeMemoryText(t).toLowerCase();
  const seen = new Set(current.map(m => keyOf(m.text)));
  const ids = new Set(current.map(m => m.id));
  const list = [...current];
  let added = 0;
  for (const m of incoming ?? []) {
    if (!m || typeof m.text !== 'string' || !m.text.trim()) continue;
    const key = keyOf(m.text);
    if (seen.has(key)) continue;
    seen.add(key);
    const id = ids.has(m.id) ? `${m.id}_r` : m.id;
    ids.add(id);
    list.push({ id, text: m.text, createdAt: m.createdAt ?? Date.now() });
    added += 1;
  }
  return { list, added };
}

function mergeRoutines(
  current: RoutineItem[],
  incoming: RoutineItem[] | undefined,
): { list: RoutineItem[]; added: number } {
  const ids = new Set(current.map(r => r.id));
  const list = [...current];
  let added = 0;
  for (const r of incoming ?? []) {
    if (!r || r.builtIn || ids.has(r.id)) continue;
    ids.add(r.id);
    list.push(r);
    added += 1;
  }
  return { list, added };
}

/**
 * Merge a backup into what's on the phone. Same-id chats keep the newer copy;
 * the phone's own key markers are kept, since keys don't travel.
 */
export function mergeBackup(
  current: { sessions: ChatSession[]; preferences: UserPreferences },
  backup: BackupFile,
): MergedState {
  const byId = new Map(current.sessions.map(s => [s.id, s]));
  let chats = 0;
  for (const s of backup.data.sessions) {
    const mine = byId.get(s.id);
    if (!mine) {
      byId.set(s.id, s);
      chats += 1;
    } else if (s.updatedAt > mine.updatedAt && s.messages.length >= mine.messages.length) {
      byId.set(s.id, { ...s, pinned: mine.pinned ?? s.pinned });
      chats += 1;
    }
  }
  const sessions = [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt);

  const cur = current.preferences;
  const inc = backup.data.preferences;
  const memories = mergeMemories(cur.memories, inc.memories);
  const routines = mergeRoutines(cur.routines, inc.routines);

  const preferences: UserPreferences = {
    ...cur,
    displayName: cur.displayName?.trim() ? cur.displayName : inc.displayName ?? '',
    customInstructions: cur.customInstructions?.trim()
      ? cur.customInstructions
      : inc.customInstructions ?? '',
    memories: memories.list,
    routines: routines.list,
    webSearch: inc.webSearch
      ? {
          ...inc.webSearch,
          braveKeySaved: cur.webSearch?.braveKeySaved ?? false,
        }
      : cur.webSearch,
    cloud: inc.cloud
      ? { ...inc.cloud, keyHint: cur.cloud?.keyHint }
      : cur.cloud,
  };

  return {
    sessions,
    preferences,
    summary: { chats, memories: memories.added, routines: routines.added },
  };
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * When a restored reminder should next ring, or null if it's in the past and
 * doesn't repeat.
 */
export function nextOccurrence(r: ReminderItem, now = Date.now()): number | null {
  if (r.done) return null;
  if (r.dueAt > now) return r.dueAt;
  const repeat = r.repeat ?? 'none';
  if (repeat === 'none') return null;
  let t = r.dueAt;
  const step = repeat === 'weekly' ? 7 * DAY : DAY;
  // Jump close to now first so a years-old reminder doesn't loop for long.
  const behind = Math.floor((now - t) / step);
  t += behind * step;
  let guard = 0;
  while ((t <= now || (repeat === 'weekdays' && isWeekend(t))) && guard < 20) {
    t += step;
    guard += 1;
  }
  return t;
}

function isWeekend(t: number): boolean {
  const day = new Date(t).getDay();
  return day === 0 || day === 6;
}

/** Reminders from a backup that should be scheduled again on this phone. */
export function remindersToRestore(
  backup: BackupFile,
  existing: ReminderItem[],
  now = Date.now(),
): Array<ReminderItem & { dueAt: number }> {
  const out: Array<ReminderItem & { dueAt: number }> = [];
  for (const r of backup.data.reminders ?? []) {
    if (!r || typeof r.title !== 'string' || typeof r.dueAt !== 'number') continue;
    const next = nextOccurrence(r, now);
    if (next == null) continue;
    const dup = existing.some(
      e => e.title === r.title && Math.abs(e.dueAt - next) < 60_000,
    );
    if (dup) continue;
    out.push({ ...r, dueAt: next });
  }
  return out;
}

function stamp(t: number): string {
  const d = new Date(t);
  const h = d.getHours();
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${hh}:${pad(d.getMinutes())} ${h < 12 ? 'am' : 'pm'}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * A chat as plain text for the share sheet: the words only, no thinking,
 * no tool details.
 */
export function chatToText(
  session: ChatSession,
  opts: { userName?: string } = {},
): string {
  const me = opts.userName?.trim() || 'Me';
  const lines: string[] = [session.title || 'Chat'];
  const first = session.messages[0]?.timestamp ?? session.updatedAt;
  lines.push(stamp(first), '');
  for (const m of session.messages) {
    let body =
      m.role === 'assistant'
        ? markdownToPlain(m.text).trim()
        : m.text.trim();
    if (m.role === 'user' && m.attachments?.length) {
      const names = m.attachments.map(a => a.name).join(', ');
      body = body ? `${body}\n[Attached: ${names}]` : `[Attached: ${names}]`;
    }
    if (!body) continue;
    lines.push(`${m.role === 'user' ? me : 'Dex'}:`, body);
    if (m.sources?.length) {
      lines.push('Sources: ' + m.sources.map(s => s.url).join(' '));
    }
    lines.push('');
  }
  return lines.join('\n').trim() + '\n';
}
