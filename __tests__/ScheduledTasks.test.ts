jest.mock('@react-native-async-storage/async-storage', () => {
  const store: Record<string, string> = {};
  return {
    getItem: jest.fn(async (k: string) => store[k] ?? null),
    setItem: jest.fn(async (k: string, v: string) => {
      store[k] = v;
    }),
    removeItem: jest.fn(async (k: string) => {
      delete store[k];
    }),
  };
});

import { parseTaskRequest, runScheduledTask, TaskResults } from '../src/plans/ScheduledTasks';

const now = new Date(2026, 11, 10, 6, 30); // Thu 06:30

describe('parseTaskRequest', () => {
  it('reads a daily brief', () => {
    const t = parseTaskRequest('every morning at 8 brief me', now)!;
    expect(t.prompt).toBe('Brief me');
    expect(t.repeat).toBe('daily');
    const d = new Date(t.dueAt);
    expect([d.getDate(), d.getHours(), d.getMinutes()]).toEqual([10, 8, 0]);
  });

  it('reads a one-off task', () => {
    const t = parseTaskRequest('Summarize my messages at 6 pm', now)!;
    expect(t.prompt).toBe('Summarize my messages');
    expect(t.repeat).toBe('none');
    expect(new Date(t.dueAt).getHours()).toBe(18);
  });

  it('reads weekday tasks', () => {
    const t = parseTaskRequest('Every weekday at 9am check my battery', now)!;
    expect(t.repeat).toBe('weekdays');
    expect(t.prompt).toBe('Check my battery');
  });

  it('leaves reminders and plain questions alone', () => {
    expect(parseTaskRequest('remind me to call mom every day at 8', now)).toBeNull();
    expect(parseTaskRequest("what's on tomorrow at 5", now)).toBeNull();
    expect(parseTaskRequest('brief me', now)).toBeNull();
    expect(parseTaskRequest('summarize my messages', now)).toBeNull();
  });
});

describe('runScheduledTask', () => {
  const defaults = {
    preferences: {
      displayName: '',
      customInstructions: '',
      responseStyle: 'natural' as const,
      memoryEnabled: true,
      memories: [],
      activeRoutineId: 'assistant',
      routines: [],
    },
    runtimeConfig: { contextLength: 4096 as const, threads: 4 as const, temperature: 0.2, gpuOffload: false },
    toolPolicies: [],
  };

  it('saves the answer as a chat and notifies', async () => {
    const posted: string[][] = [];
    await runScheduledTask(
      { id: 'rem_1', title: 'Brief me', prompt: 'Brief me' },
      {
        defaults,
        postResult: async (id, title, body, sessionId) => {
          posted.push([id, title, body, sessionId]);
        },
        runAgentTurn: async (_p, _h, _c, _t, cb) => {
          cb.onToolTraceUpsert({ id: 't1', toolName: 'get_device_status', args: {}, status: 'success' });
          cb.onTextDelta('Battery is at **80%**.');
          cb.onComplete();
        },
      },
    );
    const pending = await TaskResults.takePending();
    expect(pending).toHaveLength(1);
    expect(pending[0].title).toBe('Brief me');
    expect(pending[0].messages.map(m => m.role)).toEqual(['user', 'assistant']);
    expect(pending[0].messages[1].toolCalls).toHaveLength(1);
    expect(posted[0][0]).toBe('rem_1');
    expect(posted[0][2]).toBe('Battery is at 80%.');
    expect(posted[0][3]).toBe(pending[0].id);
    expect(await TaskResults.takePending()).toHaveLength(0);
  });

  it('hands the chat straight to the open app', async () => {
    const got: string[] = [];
    const detach = TaskResults.attach(s => got.push(s.title));
    await runScheduledTask(
      { id: 'x', title: 'News', prompt: 'Tell me the news' },
      {
        defaults,
        postResult: async () => undefined,
        runAgentTurn: async (_p, _h, _c, _t, cb) => cb.onTextDelta('ok'),
      },
    );
    detach();
    expect(got).toEqual(['News']);
    expect(await TaskResults.takePending()).toHaveLength(0);
  });
});
