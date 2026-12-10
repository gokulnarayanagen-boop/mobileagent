import {
  createAgentOrchestrator,
  type AgentContext,
} from '../src/agent/AgentOrchestrator';
import {
  buildSummaryRequest,
  cleanSummary,
  mergeSameRole,
  planContext,
} from '../src/agent/ContextWindow';
import type { LlamaEngineInterface } from '../src/llm/LlamaEngine';
import {
  findMemoryToForget,
  findSimilarMemory,
  MemoryBank,
  normalizeMemoryText,
  parseMemoryIntent,
  parsePastChatIntent,
  parsePastRange,
  searchSessions,
  type MemoryHost,
} from '../src/memory/MemoryBank';
import type { DeviceAgent } from '../src/native/DeviceAgent';
import type {
  ChatMessage,
  ChatSession,
  ChatSummary,
  MemoryItem,
  MemoryNote,
} from '../src/types/ui';

// Thursday 10 Dec 2026, 10:00 local time.
const NOW = new Date(2026, 11, 10, 10, 0).getTime();
const HOUR = 3600000;
const DAY = 24 * HOUR;

function msg(role: 'user' | 'assistant', text: string, at = NOW, id?: string): ChatMessage {
  return { id: id ?? `m_${Math.random().toString(36).slice(2)}`, role, text, timestamp: at };
}

function chat(id: string, title: string, at: number, lines: Array<[string, string]>): ChatSession {
  return {
    id,
    title,
    updatedAt: at,
    group: 'Previous',
    surfaces: {},
    messages: lines.flatMap(([q, a], i) => [
      msg('user', q, at + i * 60000, `${id}_u${i}`),
      msg('assistant', a, at + i * 60000 + 5000, `${id}_a${i}`),
    ]),
  };
}

function makeHost(initial: MemoryItem[] = [], sessions: ChatSession[] = []) {
  const state = { enabled: true, memories: [...initial], sessions, active: 'current' };
  const host: MemoryHost = {
    isEnabled: () => state.enabled,
    list: () => state.memories,
    add: item => {
      state.memories = [item, ...state.memories];
    },
    remove: id => {
      state.memories = state.memories.filter(m => m.id !== id);
    },
    sessions: () => state.sessions,
    activeSessionId: () => state.active,
  };
  return { state, host };
}

function makeContext(overrides: Partial<AgentContext> = {}): AgentContext {
  return {
    preferences: {
      displayName: 'Alex',
      customInstructions: '',
      responseStyle: 'concise',
      memoryEnabled: true,
      memories: [],
      activeRoutineId: 'assistant',
      routines: [],
    },
    runtimeConfig: { contextLength: 4096, threads: 4, temperature: 0.4, gpuOffload: false },
    toolPolicies: [],
    ...overrides,
  };
}

function spyCallbacks() {
  const deltas: string[] = [];
  const notes: MemoryNote[] = [];
  const summaries: ChatSummary[] = [];
  const tools: string[] = [];
  return {
    deltas,
    notes,
    summaries,
    tools,
    callbacks: {
      onToolTraceUpsert: (t: { toolName: string; status: string }) => {
        if (t.status === 'running') tools.push(t.toolName);
      },
      onTextDelta: (text: string) => {
        deltas.push(text);
      },
      onA2UIMessages: () => {},
      onMemoryNote: (n: MemoryNote) => {
        notes.push(n);
      },
      onContextSummary: (s: ChatSummary) => {
        summaries.push(s);
      },
      onComplete: () => {},
    },
  };
}

const noDevice = {} as typeof DeviceAgent;

describe('memory phrases', () => {
  test.each([
    ['Remember that my sister is Priya', { kind: 'save', text: 'my sister is Priya' }],
    ['remember: I am vegetarian', { kind: 'save', text: 'I am vegetarian' }],
    ["Don't forget that I hate onions", { kind: 'save', text: 'I hate onions' }],
    ['Please remember my car is a white Creta.', { kind: 'save', text: 'my car is a white Creta.' }],
    ['forget that I like coffee', { kind: 'forget', query: 'I like coffee' }],
    ['What do you remember about me?', { kind: 'list' }],
    ['show my memories', { kind: 'list' }],
  ])('%s', (input, expected) => {
    expect(parseMemoryIntent(input)).toEqual(expected);
  });

  test.each([
    'Remember to call mom at 5',
    'Remember that trip to Goa?',
    'forget it',
    'note down milk',
    'What is the capital of France?',
  ])('ignores "%s"', input => {
    expect(parseMemoryIntent(input)).toBeNull();
  });

  test('tidies, de-duplicates and finds memories to forget', () => {
    expect(normalizeMemoryText('  “my sister is Priya.”  ')).toBe('My sister is Priya');
    const saved: MemoryItem[] = [
      { id: 'a', text: 'My sister is Priya', createdAt: 0 },
      { id: 'b', text: 'I like filter coffee in the morning', createdAt: 0 },
    ];
    expect(findSimilarMemory('my sister is priya', saved)?.id).toBe('a');
    expect(findSimilarMemory('My brother is Raj', saved)).toBeUndefined();
    expect(findMemoryToForget('coffee', saved)?.id).toBe('b');
    expect(findMemoryToForget('tea', saved)).toBeUndefined();
  });

  test('MemoryBank saves, skips duplicates, respects the switch, forgets and restores', () => {
    const { state, host } = makeHost();
    const detach = MemoryBank.attach(host);
    try {
      const first = MemoryBank.save('my sister is Priya');
      expect(first.status).toBe('saved');
      expect(MemoryBank.save('My sister is Priya.').status).toBe('duplicate');
      expect(state.memories).toHaveLength(1);

      const gone = MemoryBank.forget('sister');
      expect(gone.status).toBe('removed');
      expect(state.memories).toHaveLength(0);
      if (gone.status === 'removed') MemoryBank.restore(gone.item);
      expect(state.memories.map(m => m.text)).toEqual(['My sister is Priya']);

      state.enabled = false;
      expect(MemoryBank.save('I am vegetarian').status).toBe('off');
    } finally {
      detach();
    }
    expect(MemoryBank.isReady()).toBe(false);
  });
});

describe('past chats', () => {
  test('reads time words looking back', () => {
    const y = parsePastRange('what did we talk about yesterday', NOW)!;
    expect(y.label).toBe('yesterday');
    expect(y.end - y.start).toBe(DAY);
    expect(new Date(parsePastRange('on monday', NOW)!.start).getDay()).toBe(1);
    expect(new Date(parsePastRange('on monday', NOW)!.start).getDate()).toBe(7);
    expect(parsePastRange('3 days ago', NOW)!.label).toBe('3 days ago');
    expect(parsePastRange('last week', NOW)!.label).toBe('last week');
    expect(parsePastRange('the goa trip', NOW)).toBeNull();
  });

  test('spots questions about earlier chats, not this one', () => {
    expect(parsePastChatIntent('What did we talk about yesterday?', NOW)).toEqual({
      query: '',
      range: expect.objectContaining({ label: 'yesterday' }),
    });
    expect(parsePastChatIntent('Did we discuss the Goa trip last week?', NOW)?.query).toBe(
      'Goa trip',
    );
    expect(parsePastChatIntent('search my chats for pasta recipe', NOW)?.query).toBe(
      'pasta recipe',
    );
    expect(parsePastChatIntent('I asked you to make it shorter', NOW)).toBeNull();
    expect(parsePastChatIntent('what did we decide about the budget?', NOW)).toBeNull();
    expect(parsePastChatIntent('what did we decide about the budget before?', NOW)).not.toBeNull();
  });

  test('ranks matching chats and skips the open one', () => {
    const sessions = [
      chat('goa', 'Goa trip plan', NOW - 8 * DAY, [
        ['Plan a 3 day Goa trip in January', 'Day 1: Baga beach, Day 2: Old Goa churches…'],
        ['What about the budget for Goa?', 'Around ₹25,000 for two including stay.'],
      ]),
      chat('pasta', 'Pasta recipe', NOW - DAY, [
        ['Give me a quick pasta recipe', 'Boil penne, toss with garlic, chilli and olive oil.'],
      ]),
      chat('current', 'This chat', NOW, [['goa again', 'sure']]),
    ];
    const hits = searchSessions(sessions, { query: 'goa budget', excludeId: 'current', now: NOW });
    expect(hits[0].sessionId).toBe('goa');
    expect(hits.map(h => h.sessionId)).not.toContain('current');
    expect(hits[0].snippets.join(' ')).toContain('budget');

    const range = parsePastRange('yesterday', NOW);
    const byDay = searchSessions(sessions, { range, excludeId: 'current', now: NOW });
    expect(byDay.map(h => h.title)).toEqual(['Pasta recipe']);
    expect(byDay[0].snippets[0]).toContain('pasta recipe');
  });
});

describe('context window', () => {
  const longChat = (pairs: number, size = 900) =>
    Array.from({ length: pairs }).flatMap((_, i) => [
      msg('user', `Question ${i} ${'q'.repeat(size / 3)}`, NOW + i, `u${i}`),
      msg('assistant', `Answer ${i} ${'a'.repeat(size)}`, NOW + i, `a${i}`),
    ]);

  test('sends the whole chat when it fits', () => {
    const plan = planContext(longChat(3, 100), 2000);
    expect(plan.window).toHaveLength(6);
    expect(plan.toSummarize).toHaveLength(0);
  });

  test('folds older messages into a summary when the chat outgrows the window', () => {
    const history = longChat(12);
    const plan = planContext(history, 1800);
    expect(plan.toSummarize.length).toBeGreaterThan(0);
    expect(plan.window[0].role).toBe('user');
    expect(plan.window.length + plan.toSummarize.length).toBe(history.length);
    expect(plan.window[plan.window.length - 1].content).toContain('Answer 11');
  });

  test('reuses a stored summary until the window fills again', () => {
    const history = longChat(12);
    const stored: ChatSummary = { text: '- Talked about q', coversCount: 18, coversUntilId: 'a8' };
    const plan = planContext(history, 1800, stored);
    expect(plan.summary).toBe(stored);
    expect(plan.toSummarize).toHaveLength(0);
    expect(plan.window[0].content).toContain('Question 9');

    const edited = planContext(history.slice(0, 10), 1800, stored);
    expect(edited.summary).toBeNull();
  });

  test('a tiny window still keeps the last exchange', () => {
    const plan = planContext(longChat(4), 20);
    expect(plan.window.map(m => m.role)).toEqual(['user', 'assistant']);
    expect(plan.window[1].content.length).toBeLessThanOrEqual(280);
  });

  test('helpers', () => {
    expect(cleanSummary('<think>hmm</think>\n- Planning a Goa trip for two')).toBe(
      '- Planning a Goa trip for two',
    );
    expect(cleanSummary('ok')).toBe('');
    expect(
      mergeSameRole([
        { role: 'system', content: 's' },
        { role: 'user', content: 'a' },
        { role: 'user', content: 'b' },
      ]),
    ).toEqual([
      { role: 'system', content: 's' },
      { role: 'user', content: 'a\n\nb' },
    ]);
    const req = buildSummaryRequest('- old', longChat(2, 50), 1500);
    expect(req[1].content).toContain('Notes so far:\n- old');
    expect(req[1].content).toContain('User: Question 0');
  });
});

describe('agent turns', () => {
  const basicLlm: LlamaEngineInterface = {
    loadModel: jest.fn(),
    unloadModel: jest.fn(),
    isLoaded: () => false,
    getLoadedModelPath: () => null,
    generate: jest.fn(),
    stop: jest.fn(),
  };

  test('"Remember that…" saves without a model and offers Undo', async () => {
    const { state, host } = makeHost();
    const detach = MemoryBank.attach(host);
    const spy = spyCallbacks();
    const agent = createAgentOrchestrator({ llm: basicLlm, device: noDevice });
    await agent.runAgentTurn(
      'Remember that my sister is Priya',
      [],
      makeContext(),
      { cancelled: false },
      spy.callbacks,
    );
    detach();
    expect(state.memories.map(m => m.text)).toEqual(['My sister is Priya']);
    expect(spy.notes).toEqual([{ kind: 'saved', item: state.memories[0] }]);
    expect(spy.deltas[spy.deltas.length - 1]).toContain('remember');
  });

  test('"What did we talk about yesterday?" lists chats without a model', async () => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    yesterday.setHours(19, 0, 0, 0);
    const { host } = makeHost(
      [],
      [chat('pasta', 'Pasta recipe', yesterday.getTime(), [['Quick pasta recipe?', 'Penne with garlic.']])],
    );
    const detach = MemoryBank.attach(host);
    const spy = spyCallbacks();
    const agent = createAgentOrchestrator({ llm: basicLlm, device: noDevice });
    await agent.runAgentTurn(
      'What did we talk about yesterday?',
      [],
      makeContext(),
      { cancelled: false },
      spy.callbacks,
    );
    detach();
    expect(spy.tools).toEqual(['search_past_chats']);
    const reply = spy.deltas[spy.deltas.length - 1];
    expect(reply).toContain('Yesterday we talked about');
    expect(reply).toContain('Pasta recipe');
  });

  test('with a model, a long chat is summarized first and the summary is stored', async () => {
    const calls: Array<{ maxTokens?: number; system: string }> = [];
    const llm: LlamaEngineInterface = {
      ...basicLlm,
      isLoaded: () => true,
      generate: jest.fn(async (messages, _cfg, _onToken, opts) => {
        calls.push({ maxTokens: opts?.maxTokens, system: messages[0].content });
        return opts?.maxTokens
          ? { text: '- User is planning a Goa trip', content: '- User is planning a Goa trip', nativeToolCalls: [] }
          : { text: 'Sure.', content: 'Sure.', nativeToolCalls: [] };
      }),
    };
    const history = Array.from({ length: 14 }).flatMap((_, i) => [
      msg('user', `Goa question ${i} ${'x'.repeat(400)}`, NOW, `u${i}`),
      msg('assistant', `Goa answer ${i} ${'y'.repeat(900)}`, NOW, `a${i}`),
    ]);
    const spy = spyCallbacks();
    const agent = createAgentOrchestrator({ llm, device: noDevice });
    await agent.runAgentTurn('And the hotels?', history, makeContext(), { cancelled: false }, spy.callbacks);

    expect(calls[0].maxTokens).toBe(220);
    expect(spy.summaries).toHaveLength(1);
    expect(spy.summaries[0].text).toBe('- User is planning a Goa trip');
    expect(spy.summaries[0].coversUntilId).toBe(history[spy.summaries[0].coversCount - 1].id);
    expect(calls[1].system).toContain('Earlier in this chat (summary):\n- User is planning a Goa trip');
    expect(spy.tools).toContain('summarize_chat');
    expect(spy.deltas[spy.deltas.length - 1]).toBe('Sure.');
  });
});
