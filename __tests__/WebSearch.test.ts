import {
  createAgentOrchestrator,
  type AgentContext,
} from '../src/agent/AgentOrchestrator';
import type { LlamaEngineInterface } from '../src/llm/LlamaEngine';
import type { DeviceAgent } from '../src/native/DeviceAgent';
import type { SourceLink } from '../src/types/ui';
import {
  buildSearchQuery,
  describeResults,
  freshnessFor,
  looksLikePerson,
  nameCandidates,
  needsWebSearch,
  parseBrave,
  parseDuckInstant,
  parseSearxng,
  parseWikipedia,
  personalNames,
  resultsForModel,
  sanitizeQuery,
} from '../src/web/WebSearch';

describe('when to search (safeguard 5)', () => {
  test.each([
    'What is the price of iPhone 16 in India today?',
    'latest news about ISRO',
    'who won the match yesterday',
    'search the web for best budget phones',
    "what's the weather in Chennai",
    'gold rate today',
  ])('searches for "%s"', p => expect(needsWebSearch(p)).toBe(true));

  test.each([
    "what's on my calendar today",
    'summarize my latest messages',
    'set a timer for 10 minutes',
    'check my battery',
    'write a poem about rain',
    'remind me to check the score at 8',
  ])('stays on the phone for "%s"', p => expect(needsWebSearch(p)).toBe(false));

  test('search words and freshness', () => {
    expect(buildSearchQuery('Hey, can you tell me what is the price of iPhone 16 in India today?')).toBe(
      'price of iPhone 16 in India today',
    );
    expect(buildSearchQuery('who won the IPL final')).toBe('who won the IPL final');
    expect(freshnessFor('score of the match today')).toBe('day');
    expect(freshnessFor('latest news on rupee')).toBe('week');
    expect(freshnessFor('capital of Peru')).toBeNull();
  });
});

describe('personal details stay on the phone (safeguard 3)', () => {
  test('removes emails, long numbers and names, keeps years and scores', () => {
    const names = personalNames({
      displayName: 'Gokul',
      memories: [{ id: '1', text: 'My sister is Priya and she lives in Pune', createdAt: 0 }],
    });
    expect(names).toEqual(['Gokul', 'Priya', 'Pune']);
    const r = sanitizeQuery(
      'cardiologist near Priya’s house call 98765 43210 mail gokul@example.com 2026 score 2-1',
      names,
    );
    expect(r.query).toBe('cardiologist near house call mail 2026 score 2-1');
    expect(r.removed).toEqual(['gokul@example.com', '98765 43210', 'Priya’s']);
  });

  test('contact names: people yes, businesses no', () => {
    expect(nameCandidates('Is Ravi free for Jio recharge plans')).toEqual(['Ravi', 'Jio']);
    expect(looksLikePerson('Ravi Kumar', 'Ravi')).toBe(true);
    expect(looksLikePerson('Jio Care', 'Jio')).toBe(false);
  });
});

describe('result parsing', () => {
  test('Brave, SearXNG, DuckDuckGo instant answers, Wikipedia', () => {
    const brave = parseBrave({
      web: {
        results: [
          { title: 'iPhone 16 – <strong>Price</strong>', url: 'https://www.apple.com/in/iphone-16/', description: 'From ₹79,900', age: '2 days ago' },
        ],
      },
    });
    expect(brave[0]).toEqual({
      title: 'iPhone 16 – Price',
      url: 'https://www.apple.com/in/iphone-16/',
      snippet: 'From ₹79,900',
      site: 'apple.com',
      age: '2 days ago',
    });
    expect(parseSearxng({ results: [{ title: 'A', url: 'https://a.org/x', content: 'aa' }] })[0].site).toBe('a.org');
    const ddg = parseDuckInstant({
      Heading: 'Lima',
      AbstractText: 'Lima is the capital of Peru.',
      AbstractURL: 'https://en.wikipedia.org/wiki/Lima',
      Answer: '',
    });
    expect(ddg.results[0].snippet).toBe('Lima is the capital of Peru.');
    expect(ddg.answer).toBeUndefined();
    expect(
      parseWikipedia({ query: { search: [{ title: 'Peru', snippet: 'country in <span>South America</span>' }] } })[0],
    ).toEqual({
      title: 'Peru',
      url: 'https://en.wikipedia.org/wiki/Peru',
      snippet: 'country in South America',
      site: 'en.wikipedia.org',
      age: undefined,
    });
  });

  test('model notes are numbered for citations; Basic mode lists them', () => {
    const outcome = {
      query: 'capital of peru',
      removed: [],
      provider: 'basic' as const,
      results: [{ title: 'Lima', url: 'https://x.org', snippet: 'Lima is the capital.', site: 'x.org' }],
    };
    expect(resultsForModel(outcome)).toContain('[1] Lima (x.org)\nLima is the capital.');
    expect(describeResults(outcome)).toContain('1. **Lima** — Lima is the capital. [1]');
    expect(describeResults({ ...outcome, results: [] })).toContain('add a Brave Search key');
  });
});

describe('agent turns with web search', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  const llm: LlamaEngineInterface = {
    loadModel: jest.fn(),
    unloadModel: jest.fn(),
    isLoaded: () => false,
    getLoadedModelPath: () => null,
    generate: jest.fn(),
    stop: jest.fn(),
  };
  const device = { searchContacts: jest.fn(async () => []) } as unknown as typeof DeviceAgent;

  function ctx(over: Partial<AgentContext> = {}): AgentContext {
    return {
      preferences: {
        displayName: 'Gokul',
        customInstructions: '',
        responseStyle: 'natural',
        memoryEnabled: true,
        memories: [{ id: 'm', text: 'My sister is Priya', createdAt: 0 }],
        activeRoutineId: 'assistant',
        routines: [],
      },
      runtimeConfig: { contextLength: 4096, threads: 4, temperature: 0.4, gpuOffload: false },
      toolPolicies: [],
      ...over,
    };
  }

  function spy() {
    const deltas: string[] = [];
    const traces: Array<{ toolName: string; status: string; args: Record<string, unknown> }> = [];
    let sources: SourceLink[] = [];
    const surfaces: string[] = [];
    return {
      deltas,
      traces,
      surfaces,
      get sources() {
        return sources;
      },
      callbacks: {
        onToolTraceUpsert: (t: { toolName: string; status: string; args: Record<string, unknown> }) => {
          traces.push(t);
        },
        onTextDelta: (t: string) => {
          deltas.push(t);
        },
        onA2UIMessages: (_m: unknown[], sid?: string) => {
          if (sid) surfaces.push(sid);
        },
        onSources: (s: SourceLink[]) => {
          sources = s;
        },
        onComplete: () => {},
      },
    };
  }

  test('searches without a model, shows the words sent and the sources', async () => {
    const urls: string[] = [];
    globalThis.fetch = jest.fn(async (url: string) => {
      urls.push(url);
      const body = url.includes('duckduckgo')
        ? { AbstractText: 'Lima is the capital of Peru.', AbstractURL: 'https://en.wikipedia.org/wiki/Lima', Heading: 'Lima' }
        : { query: { search: [{ title: 'Peru', snippet: 'Country' }] } };
      return { status: 200, text: async () => JSON.stringify(body) };
    }) as unknown as typeof fetch;

    const s = spy();
    const agent = createAgentOrchestrator({ llm, device });
    await agent.runAgentTurn(
      'Search the web for the capital of Peru',
      [],
      ctx(),
      { cancelled: false },
      s.callbacks,
    );
    const done = s.traces.find(t => t.toolName === 'web_search' && t.status === 'success');
    expect(done?.args.query).toBe('capital of Peru');
    // Searches carry only the cleaned words; the Wikipedia summary asks for a found article by name.
    const searches = urls.filter(u => !u.includes('/page/summary/'));
    expect(searches.every(u => u.includes('capital%20of%20Peru'))).toBe(true);
    expect(urls.filter(u => u.includes('/page/summary/'))).toEqual([
      'https://en.wikipedia.org/api/rest_v1/page/summary/Peru',
    ]);
    expect(s.sources.map(x => x.site)).toEqual(['en.wikipedia.org', 'en.wikipedia.org']);
    expect(s.deltas[s.deltas.length - 1]).toContain('Lima is the capital of Peru.');
  });

  test('"Ask before searching" shows a card and sends nothing', async () => {
    globalThis.fetch = jest.fn() as unknown as typeof fetch;
    const s = spy();
    const agent = createAgentOrchestrator({ llm, device });
    await agent.runAgentTurn(
      'latest news for Priya’s school',
      [],
      ctx({ toolPolicies: [{ name: 'web_search', label: 'Searching the web', category: 'Internet', requireApproval: true }] }),
      { cancelled: false },
      s.callbacks,
    );
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(s.surfaces).toHaveLength(1);
    expect(s.deltas[0]).toContain('okay to search');
  });

  test('switched off: explains instead of searching', async () => {
    globalThis.fetch = jest.fn() as unknown as typeof fetch;
    const s = spy();
    const agent = createAgentOrchestrator({ llm, device });
    const c = ctx({ forceWebSearch: true });
    c.preferences.webSearch = { enabled: false, provider: 'basic' };
    await agent.runAgentTurn('anything', [], c, { cancelled: false }, s.callbacks);
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(s.deltas[0]).toContain('Web search is turned off');
  });
});
