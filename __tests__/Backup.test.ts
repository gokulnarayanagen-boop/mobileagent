import {
  backupFileName,
  buildBackup,
  chatToText,
  mergeBackup,
  nextOccurrence,
  parseBackup,
  remindersToRestore,
} from '../src/storage/Backup';
import type { ChatSession, ReminderItem, UserPreferences } from '../src/types/ui';

const prefs = (over: Partial<UserPreferences> = {}): UserPreferences => ({
  displayName: 'Gokul',
  customInstructions: '',
  responseStyle: 'natural',
  memoryEnabled: true,
  memories: [{ id: 'm1', text: 'I like filter coffee', createdAt: 1 }],
  activeRoutineId: 'assistant',
  routines: [{ id: 'assistant', name: 'Assistant', subtitle: '', instructions: '', samplePrompt: '', builtIn: true }],
  ...over,
});

const chat = (id: string, updatedAt: number, texts: string[] = ['hi', 'hello']): ChatSession => ({
  id,
  title: `Chat ${id}`,
  updatedAt,
  group: 'Previous',
  surfaces: {},
  messages: texts.map((t, i) => ({
    id: `${id}_${i}`,
    role: i % 2 === 0 ? 'user' : 'assistant',
    text: t,
    timestamp: updatedAt - 1000 + i,
  })),
});

describe('Backup', () => {
  it('leaves out temporary and empty chats and the key markers', () => {
    const b = buildBackup({
      sessions: [chat('a', 10), { ...chat('t', 11), temporary: true }, chat('e', 12, [])],
      preferences: prefs({
        webSearch: { enabled: true, provider: 'brave', braveKeySaved: true },
        cloud: { mode: 'ask', provider: 'anthropic', model: 'x', shareMemories: false, keyHint: 'abcd' },
      }),
    });
    expect(b.data.sessions.map(s => s.id)).toEqual(['a']);
    expect(b.data.preferences.webSearch?.braveKeySaved).toBe(false);
    expect(b.data.preferences.cloud?.keyHint).toBeUndefined();
    expect(JSON.stringify(b)).not.toContain('abcd');
  });

  it('names the file by date', () => {
    expect(backupFileName(new Date(2026, 11, 3).getTime())).toBe('mobileagent-backup-2026-12-03.json');
  });

  it('rejects files that are not backups', () => {
    expect(parseBackup('not json').ok).toBe(false);
    expect(parseBackup('{"format":"other"}').ok).toBe(false);
    const future = JSON.stringify({ format: 'mobileagent-backup', version: 99, data: { sessions: [], preferences: {} } });
    const r = parseBackup(future);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/newer version/);
  });

  it('round-trips through JSON', () => {
    const b = buildBackup({ sessions: [chat('a', 10)], preferences: prefs() });
    const r = parseBackup(JSON.stringify(b));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.backup.data.sessions[0].messages).toHaveLength(2);
  });

  it('merges without losing anything', () => {
    const backup = buildBackup({
      sessions: [chat('a', 50, ['hi', 'hello', 'more', 'yes']), chat('b', 20)],
      preferences: prefs({
        displayName: 'Old name',
        memories: [
          { id: 'm1', text: 'i like filter coffee.', createdAt: 1 },
          { id: 'm2', text: 'My sister is Priya', createdAt: 2 },
        ],
        routines: [
          { id: 'assistant', name: 'Assistant', subtitle: '', instructions: '', samplePrompt: '', builtIn: true },
          { id: 'r_custom', name: 'Study', subtitle: '', instructions: 'quiz me', samplePrompt: '' },
        ],
      }),
    });
    const merged = mergeBackup(
      { sessions: [chat('a', 40), chat('c', 30)], preferences: prefs() },
      backup,
    );
    expect(merged.sessions.map(s => s.id)).toEqual(['a', 'c', 'b']);
    expect(merged.sessions[0].messages).toHaveLength(4);
    expect(merged.preferences.displayName).toBe('Gokul');
    expect(merged.preferences.memories.map(m => m.text)).toEqual([
      'I like filter coffee',
      'My sister is Priya',
    ]);
    expect(merged.preferences.routines.map(r => r.id)).toEqual(['assistant', 'r_custom']);
    expect(merged.summary).toEqual({ chats: 2, memories: 1, routines: 1 });
  });

  it('keeps this phone’s key markers on restore', () => {
    const backup = buildBackup({
      sessions: [],
      preferences: prefs({ webSearch: { enabled: true, provider: 'brave', braveKeySaved: true } }),
    });
    const merged = mergeBackup(
      { sessions: [], preferences: prefs({ webSearch: { enabled: true, provider: 'basic', braveKeySaved: true } }) },
      backup,
    );
    expect(merged.preferences.webSearch).toEqual({ enabled: true, provider: 'brave', braveKeySaved: true });
  });

  it('moves repeating reminders forward and drops past one-offs', () => {
    const now = new Date(2026, 11, 10, 12, 0).getTime(); // Thu
    const base: ReminderItem = { id: 'r', title: 'Pills', dueAt: new Date(2026, 11, 1, 9, 0).getTime(), createdAt: 0 };
    expect(nextOccurrence({ ...base, repeat: 'none' }, now)).toBeNull();
    expect(new Date(nextOccurrence({ ...base, repeat: 'daily' }, now)!).getDate()).toBe(11);
    expect(new Date(nextOccurrence({ ...base, repeat: 'weekly' }, now)!).getDate()).toBe(15);
    const fri = new Date(2026, 11, 11, 13, 0).getTime();
    const next = new Date(nextOccurrence({ ...base, repeat: 'weekdays' }, fri)!);
    expect(next.getDay()).toBe(1); // Monday
    const future = { ...base, dueAt: now + 3600_000 };
    expect(nextOccurrence(future, now)).toBe(future.dueAt);
  });

  it('skips reminders that already exist', () => {
    const now = Date.now();
    const r: ReminderItem = { id: 'r', title: 'Call mom', dueAt: now + 3600_000, createdAt: 0 };
    const backup = buildBackup({ sessions: [], preferences: prefs(), reminders: [r] });
    expect(remindersToRestore(backup, [], now)).toHaveLength(1);
    expect(remindersToRestore(backup, [{ ...r, id: 'other' }], now)).toHaveLength(0);
  });

  it('shares a chat as plain words', () => {
    const s = chat('a', 10, ['What is **this**?', '<think>hmm</think>It is a **test** [1].']);
    s.messages[1].sources = [{ title: 'T', url: 'https://example.com', site: 'example.com' }];
    const text = chatToText(s, { userName: 'Gokul' });
    expect(text).toContain('Gokul:\nWhat is **this**?');
    expect(text).toContain('MobileAgent:\nIt is a test');
    expect(text).not.toContain('hmm');
    expect(text).toContain('Sources: https://example.com');
  });
});
