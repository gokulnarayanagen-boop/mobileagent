/** Questions about the world: told from the user's own things, looked up, and marked when they were not. */
import { createAgentOrchestrator, type AgentContext } from '../src/agent/AgentOrchestrator';
import { planContext } from '../src/agent/ContextWindow';
import type { ChatMessage } from '../src/types/ui';
import { ageFrom, asksFact, bareQuestion, bestPages, factQuery, factsForModel, forTheWeb, googleWords, lookFor, mayBeAboutChat, parseWikiPages, partFor, saysNotFound, whoIsMeant, type FactPage } from '../src/web/facts';

test.each([
  'how tall is mount everest', 'Who invented the telephone?', "what's photosynthesis", 'tell me about Nellore', 'can you tell me the capital of France', 'capital of Australia', 'Virat Kohli age',
  'when did India get independence', 'how many bones are in the human body', 'is Pluto a planet', 'why is the sky blue', 'how does a refrigerator work', 'longest river in the world', 'full form of ISRO',
  'who won the 2011 cricket world cup', 'which is the largest ocean', 'did Einstein win a Nobel prize', 'what causes diabetes', 'explain photosynthesis', 'how long does it take to reach the moon',
  'what is the animal that sleeps the most', 'when is Diwali this year', 'hey dex who is the president of France', 'where is Machu Picchu',
])('a fact: %s', q => expect(asksFact(q)).toBe(true));

test.each([
  // The user's own things and this phone
  'what is my battery', 'who messaged me', 'when is my exam', 'how much did I spend', 'what are the new messages', 'where is the phone', 'what is on the calendar', 'is the torch on', 'is the tv on',
  'when is the meeting', 'what is playing', 'how many missed calls', 'what is the balance', 'who called', 'what are the plans for tomorrow', 'where is the nearest hospital', 'is wifi on',
  // Something said before
  'how old is he', 'what is it', 'what does that mean', 'who are they', 'when was this made', 'what is that',
  // The AI's own work
  'what should I cook', 'how to make dosa', 'what is the best phone', 'write a poem about rain', 'what is a good name for a dog', 'how do I tie a tie', 'what if it rains', 'what is 5 + 7', 'what about you', "what's up",
  // Orders and small talk
  'send hi to amma', 'turn on the torch', 'find my resume', 'open YouTube', 'who are you', 'how are you', 'good morning', 'thanks', 'play music', 'what', 'who is it', 'what is the time',
])('not a fact to look up: %s', q => expect(asksFact(q)).toBe(false));

test('what is searched for', () => {
  expect(bareQuestion('Hey Dex, can you please tell me how tall Everest is?')).toBe('how tall Everest is?');
  expect(factQuery('how tall is Mount Everest?')).toBe('Mount Everest');
  expect(factQuery('Can you tell me who is Sundar Pichai')).toBe('Sundar Pichai');
  expect(factQuery('tell me about APJ Abdul Kalam')).toBe('APJ Abdul Kalam');
  expect(factQuery('what is the capital of Australia')).toBe('capital of Australia');
  expect(factQuery('how far is the moon from earth')).toBe('the moon from earth distance');
  expect(factQuery('why is the sky blue?')).toBe('why is the sky blue');
  expect(factQuery('full form of ISRO')).toBe('ISRO');
});

test.each([
  ['Check for Virat Kohli', 'Virat Kohli'], ['search for Virat Kohli', 'Virat Kohli'], ['search black holes on the web', 'black holes'], ['can you please look up the Eiffel Tower?', 'the Eiffel Tower'],
  ['google ISRO', 'ISRO'], ['give me details about Virat Kohli', 'Virat Kohli'], ['I want to search for best phones under 20000', 'best phones under 20000'], ['find about black holes', 'black holes'],
])('to look up: %s', (q, what) => expect(lookFor(q)).toBe(what));

test.each([
  'check for updates', 'check my battery', 'check for new messages', 'search my photos', 'search for songs', 'look for my resume', 'check if the wifi is on', 'check the spelling', 'look at this', 'check for it',
  'search for a file', 'find my phone', 'show me the calendar', 'check for a good name', 'check for missed calls', 'search', 'check for errors in this', 'give me more', 'look for something', 'search for him',
])('not to look up: %s', q => expect(lookFor(q)).toBeNull());

test.each(['best phones under 20000', 'which phone should I buy', 'show me hotels in Goa', 'pushpa 2 collection', 'what happened in Chennai today', 'how to make dosa', 'can you find me a biryani recipe', 'trains to Goa this week'])('with the globe on, to the web: %s', q => expect(forTheWeb(q)).toBe(true));
test.each(['hi', 'Thanks!', 'ok dex', 'good morning', 'who are you', 'what is my balance', 'write a poem about rain', 'translate good morning to Hindi', '25 * 4', 'what does that mean', 'tell me more', 'when is our anniversary', 'yes please'])('also with the globe on, not to the web: %s', q => expect(forTheWeb(q)).toBe(false));

const chat = (...texts: Array<string | [string, boolean]>): ChatMessage[] =>
  texts.flatMap((t, i) => {
    const [text, found] = Array.isArray(t) ? t : [t, false];
    return [
      { id: `u${i}`, role: 'user', text, timestamp: i },
      { id: `a${i}`, role: 'assistant', text: 'Yes.', timestamp: i, sources: found ? [{ title: 'x', url: 'https://x', site: 'x' }] : undefined },
    ] as ChatMessage[];
  });

test('"his" is the one asked about before', () => {
  const asked = chat('Check for Virat Kohli');
  expect(whoIsMeant('I need to know all of his current his centuries', asked)).toEqual({ prompt: 'all of Virat Kohli’s current his centuries', look: 'Virat Kohli centuries', who: 'Virat Kohli' });
  expect(whoIsMeant('how old is he', chat('who is virat kohli'))).toEqual({ prompt: 'how old is virat kohli', look: 'virat kohli', who: 'virat kohli' });
  // Through questions that only say "his", and a search in Google.
  expect(whoIsMeant('what about his wife?', chat('Search for Virat Kohli in googl5', 'how old is he'))?.look).toBe('Virat Kohli wife');
  expect(whoIsMeant('where was she born', chat('tell me about Marie Curie'))?.prompt).toBe('where was Marie Curie born');
  expect(whoIsMeant('when did she get her prize', chat('when was Marie Curie born'))?.prompt).toBe('when did Marie Curie get her prize');
  expect(whoIsMeant('her husband', chat('when did Marie Curie die'))?.prompt).toBe('Marie Curie’s husband');
  expect(whoIsMeant('how tall is it', chat(['what is the Eiffel Tower', true]))?.prompt).toBe('how tall is the Eiffel Tower');
});

test.each([
  ['how old is he', ['call Ravi']], ['what did he say', ['who is Virat Kohli', 'any messages from Ravi?']], ['call him', ['who is Virat Kohli']], ['send him hi', ['check for Virat Kohli']], ['what is his number', ['who is Virat Kohli']],
  ['how tall is it', ['what is the Eiffel Tower']], ['is it on', [['what is a torch', true]]], ['write a poem about him', ['who is Virat Kohli']], ['how old is he', []], ['how long does it take to learn guitar', [['what is a guitar', true]]],
  ['should I call him', ['who is Virat Kohli']], ['how old is he', ['who wrote the Ramayana']], ['did he call me', ['who is Virat Kohli']],
] as Array<[string, Array<string | [string, boolean]>]>)('nobody to look up in "%s" after %j', (q, before) => expect(whoIsMeant(q, chat(...before))).toBeNull());

const page = (title: string, text: string, image?: string): FactPage => ({ title, text, image, url: `https://en.wikipedia.org/wiki/${title.replace(/ /g, '_')}` });
const EVEREST = page('Mount Everest', 'Mount Everest is the highest mountain on Earth above sea level. It lies in the Himalayas. Its height was most recently measured in 2020 as 8,848.86 m. It attracts many climbers. The first ascent was by Tenzing Norgay and Edmund Hillary in 1953.');

test('the page about it comes first; a film of that name and pages about something else do not', () => {
  const found = [page('Ramayana (2026 film)', 'Ramayana is a 2026 Indian film.'), page('Ramayana', 'The Ramayana is a Sanskrit epic. Tradition names Valmiki as its author.'), page('Gold (2018 film)', 'Gold is a film.')];
  expect(bestPages('who wrote the ramayana', found).map(p => p.title)).toEqual(['Ramayana', 'Ramayana (2026 film)']);
  const kohli = [page('Virat Kohli', 'Virat Kohli is an Indian cricketer with 88 centuries.'), page('List of international cricket centuries by Virat Kohli', 'Virat Kohli has made 88 centuries, 30 in Test cricket.')];
  expect(bestPages('Virat Kohli centuries', kohli)[0].title).toMatch(/^List of/);
  expect(bestPages('Virat Kohli', kohli)[0].title).toBe('Virat Kohli');
  expect(bestPages('what is the capital of peru', [page('Ocean', 'Water.')])).toEqual([]);
});

test('from a long page, the sentences that answer', () => {
  expect(partFor('how tall is mount everest', EVEREST, 130)).toBe('Mount Everest is the highest mountain on Earth above sea level. Its height was most recently measured in 2020 as 8,848.86 m.');
  const said = factsForModel('how tall is mount everest', [EVEREST]);
  expect(said).toContain('[1] Mount Everest: ');
  expect(said).toContain('sentences: how tall is mount everest\n');
});

test('ages are worked out here, not by the AI', () => {
  const now = new Date(2026, 11, 23);
  expect(ageFrom('how old is Virat Kohli', page('Virat Kohli', 'Virat Kohli (Hindi pronunciation: [ʋɪˈɾaːʈ]; born 5 November 1988) is an Indian cricketer.'), now)).toBe('Virat Kohli is 38 years old (born 5 November 1988).');
  expect(ageFrom('how old is Ada', page('Ada', 'Ada (born December 24, 2000) is a singer.'), now)).toBe('Ada is 25 years old (born 24 December 2000).');
  expect(ageFrom('how old is Gandhi', page('Mahatma Gandhi', 'Mohandas Gandhi (2 October 1869 – 30 January 1948) was an Indian lawyer.'), now)).toBeNull();
  expect(ageFrom('who is Virat Kohli', page('Virat Kohli', 'Virat Kohli (born 5 November 1988) is a cricketer.'), now)).toBeNull();
});

test('reading what Wikipedia sends', () => {
  const got = parseWikiPages({ query: { pages: { 7: { index: 2, title: 'B', extract: 'Bee.' }, 9: { index: 1, title: 'A', extract: 'Ay.', fullurl: 'https://en.wikipedia.org/wiki/A', thumbnail: { source: 'https://x/a.jpg' } }, 3: { index: 3, title: 'C', extract: 'C may refer to:', pageprops: { disambiguation: '' } }, 4: { index: 4, title: 'D', extract: '' } } } });
  expect(got).toEqual([{ title: 'A', text: 'Ay.', url: 'https://en.wikipedia.org/wiki/A', image: 'https://x/a.jpg' }, { title: 'B', text: 'Bee.', url: 'https://en.wikipedia.org/wiki/B', image: undefined }]);
  expect(parseWikiPages({})).toEqual([]);
  expect(saysNotFound("The text does not mention who built it.")).toBe(true);
  expect(saysNotFound('Everest is 8,848.86 m tall. [1]')).toBe(false);
});

// ---- Through the reply engine -------------------------------------------------

const wiki = (p: FactPage) => ({ query: { pages: { 1: { index: 1, title: p.title, extract: p.text, fullurl: p.url, thumbnail: p.image ? { source: p.image } : undefined } } } });

describe('in the chat', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = realFetch; });

  function dex(opts: { net?: FactPage | 'off' | 'empty'; says?: string | ((asked: string) => string); model?: boolean; web?: boolean; contacts?: string[] } = {}) {
    const urls: string[] = [];
    globalThis.fetch = jest.fn(async (url: string) => {
      urls.push(url);
      if (opts.net === 'off') throw new TypeError('Network request failed');
      const body = url.includes('wikipedia') && opts.net && opts.net !== 'empty' ? wiki(opts.net) : {};
      return { status: 200, text: async () => (url.includes('news.google') ? '<rss></rss>' : JSON.stringify(body)) };
    }) as unknown as typeof fetch;
    const asked: string[] = [];
    const generate = jest.fn(async (m: any[]) => {
      asked.push(m[m.length - 1].content);
      const text = typeof opts.says === 'function' ? opts.says(asked[asked.length - 1]) : opts.says ?? '(memory)';
      return { text, content: text, nativeToolCalls: [] };
    });
    const llm: any = { loadModel: jest.fn(), unloadModel: jest.fn(), isLoaded: () => opts.model ?? true, getLoadedModelPath: () => '/qwen2.5-3b.gguf', generate, stop: jest.fn() };
    const device: any = new Proxy({}, { get: (_t, name: string) => async (q: string) => (name === 'searchContacts' ? (opts.contacts ?? []).filter(c => c.toLowerCase().includes(q.toLowerCase())).map(n => ({ name: n, phoneNumber: '1' })) : name === 'listInstalledApps' || name === 'getRecentNotifications' ? [] : undefined) });
    const engine = createAgentOrchestrator({ llm, device });
    const ctx = {
      preferences: { displayName: 'Asha', customInstructions: '', responseStyle: 'concise', memoryEnabled: false, memories: [], activeRoutineId: null, routines: [], webSearch: { enabled: opts.web ?? true, provider: 'basic' } },
      runtimeConfig: { contextLength: 4096, threads: 4, temperature: 0.3, gpuOffload: false },
      toolPolicies: [],
    } as unknown as AgentContext;
    return {
      urls, asked,
      async say(text: string, history: ChatMessage[] = [], globe = false) {
        const r = { reply: '', sources: [] as any[], cards: [] as string[] };
        await engine.runAgentTurn(text, history, { ...ctx, forceWebSearch: globe }, { cancelled: false }, { onTextDelta: (t: string) => { r.reply = t; }, onSources: (s: any[]) => { r.sources = s; }, onA2UIMessages: (_m: unknown, id?: string) => { if (id) r.cards.push(id); }, onToolTraceUpsert: () => {}, onComplete: () => {} } as any);
        return r;
      },
    };
  }

  test('looked up first, and the AI words it from the page', async () => {
    const d = dex({ net: { ...EVEREST, image: 'https://upload/e.jpg' }, says: 'Mount Everest is 8,848.86 m tall. [1]' });
    const r = await d.say('Hey, how tall is Mount Everest?');
    expect(r.reply).toBe('Mount Everest is 8,848.86 m tall. [1]');
    expect(r.sources).toEqual([{ title: 'Mount Everest', url: 'https://en.wikipedia.org/wiki/Mount_Everest', site: 'en.wikipedia.org' }]);
    expect(r.cards).toHaveLength(1);
    expect(d.asked).toHaveLength(1);
    expect(d.asked[0]).toContain('8,848.86 m');
    expect(d.urls.every(u => u.includes('Mount%20Everest'))).toBe(true);
  });

  const KOHLI = page('Virat Kohli', 'Virat Kohli (born 5 November 1988) is an Indian cricketer. He has made 88 centuries in international cricket.');

  test('"check for", then "his": both looked up', async () => {
    const d = dex({ net: KOHLI, says: 'He has made 88 centuries. [1]' });
    const first = await d.say('Check for Virat Kohli');
    expect(first.sources).toHaveLength(1);
    expect(d.asked[0]).toContain('sentences: Tell me about Virat Kohli');
    d.urls.length = 0;
    const r = await d.say('I need to know all of his current his centuries', chat('Check for Virat Kohli'));
    expect(r.reply).toBe('He has made 88 centuries. [1]');
    expect(d.urls.some(u => u.includes('wikipedia') && u.includes('Virat%20Kohli%20centuries'))).toBe(true);
  });

  test('the globe: what is not a plain fact is looked up too, but nothing of the user’s own', async () => {
    const d = dex({ net: KOHLI });
    await d.say('which cricket bat should I buy');
    expect(d.urls).toEqual([]);
    await d.say('which cricket bat should I buy', [], true);
    expect(d.urls.length).toBeGreaterThan(0);
    d.urls.length = 0;
    const file = { id: 'a', kind: 'pdf' as const, name: 'Resume_Asha.pdf', path: '/x', text: 'Asha, Acme College, Kotlin', staysHere: true };
    const history = [{ id: '1', role: 'user', text: 'read it', timestamp: 1, attachments: [file] }, { id: '2', role: 'assistant', text: 'A resume.', timestamp: 2 }] as ChatMessage[];
    for (const q of ['thanks', 'what is my balance', 'write a poem about rain']) await d.say(q, [], true);
    for (const q of ['compare Acme College with others', 'what is the college']) await d.say(q, history, true);
    expect(d.urls).toEqual([]);
  });

  test('someone the user knows is not looked up, however it is asked', async () => {
    const d = dex({ net: KOHLI, contacts: ['Asha Rao'] });
    await d.say('check for asha');
    await d.say('Check for Asha Rao');
    await d.say('I need to know his age', chat('who is asha rao'));
    await d.say('what are all of her awards', chat('who is Asha'));
    expect(d.urls).toEqual([]);
    const off = dex({ web: false });
    await off.say('check for Virat Kohli');
    await off.say('how old is he', chat('check for Virat Kohli'));
    expect(off.urls).toEqual([]);
  });

  test('a number that is not on the page: the page’s own words instead', async () => {
    const r = await dex({ net: EVEREST, says: 'It is 9,120 m tall. [1]' }).say('how tall is mount everest');
    expect(r.reply).toContain('8,848.86 m');
    expect(r.reply).not.toContain('9,120');
  });

  test('no internet, or nothing found: from memory, and it says so', async () => {
    const off = await dex({ net: 'off' }).say('how tall is mount everest');
    expect(off.reply).toBe('_Not checked online: there is no internet right now. It may be wrong._\n\n(memory)');
    expect(off.sources).toEqual([]);
    expect((await dex({ net: 'empty' }).say('how tall is mount everest')).reply).toBe('_Not checked online: nothing was found about it. It may be wrong._\n\n(memory)');
    const beside = await dex({ net: EVEREST, says: a => (a.includes('Looked up') ? 'The text does not mention that.' : 'Tenzing.') }).say('who climbed mount everest twice');
    expect(beside.reply).toBe('_Not checked online: the pages found didn’t say. It may be wrong._\n\nTenzing.');
    expect(beside.sources).toEqual([]);
  });

  test('without an AI model: the page’s own words', async () => {
    const r = await dex({ net: EVEREST, model: false }).say('how tall is mount everest');
    expect(r.reply).toMatch(/^Mount Everest is the highest mountain.*8,848\.86 m.* \[1\]$/);
  });

  test('not looked up: web search off, the user’s own things, someone they know', async () => {
    const off = dex({ web: false });
    expect((await off.say('how tall is mount everest')).reply).toBe('(memory)');
    const own = dex();
    await own.say('what should I wear to the wedding');
    const known = dex({ contacts: ['Ravi Kumar'] });
    expect((await known.say('Who is Ravi')).reply).toBe('(memory)');
    expect([...off.urls, ...own.urls, ...known.urls]).toEqual([]);
  });

  test('after a file from this phone: nothing that is in it, or was said about it, is looked up', async () => {
    const file = { id: 'a', kind: 'pdf' as const, name: 'Resume_Asha.pdf', path: '/x', text: 'Asha, Acme College, Kotlin', staysHere: true };
    const history = [
      { id: '1', role: 'user', text: 'where did they work', timestamp: 1, attachments: [file] },
      { id: '2', role: 'assistant', text: 'At Globex, in Pune.', timestamp: 2 },
    ] as ChatMessage[];
    const d = dex({ net: EVEREST });
    for (const q of ['where is Acme College', 'who is the founder of Globex', 'who is Asha', 'what is the college']) await d.say(q, history);
    expect(d.urls).toEqual([]);
    // Something else entirely is a question like any other.
    await d.say('how tall is Mount Everest', history);
    expect(d.urls.length).toBeGreaterThan(0);
    // Its words don't count as the file's afterwards, also when it wasn't looked up that time.
    const later = [...history, { id: '3', role: 'user', text: 'how tall is Mount Everest', timestamp: 3 }, { id: '4', role: 'assistant', text: 'About 8,848 m', timestamp: 4 }] as ChatMessage[];
    expect(mayBeAboutChat('how tall is Mount Everest', later, new Set())).toBe(false);
    expect(mayBeAboutChat('who is the founder of Globex', later, new Set())).toBe(true);
  });
});

test('after a photo or messages, "what is the total" is about them; the capital of France is not', () => {
  const history = [
    { id: '1', role: 'user', text: 'read this', timestamp: 1, attachments: [{ id: 'a', kind: 'image', name: 'bill.jpg', path: '/x', text: 'Total 420' }] },
    { id: '2', role: 'assistant', text: 'A bill.', timestamp: 2 },
  ] as ChatMessage[];
  expect(mayBeAboutChat('what is the total', history, new Set())).toBe(true);
  expect(mayBeAboutChat('what is the capital of France', history, new Set())).toBe(false);
  expect(mayBeAboutChat('what is the total', [], new Set())).toBe(false);
});

test('the note and the source numbers are not shown to the AI later', () => {
  const history = [
    { id: '1', role: 'user', text: 'how tall is everest', timestamp: 1 },
    { id: '2', role: 'assistant', text: '_Not checked online: there is no internet right now. It may be wrong._\n\nAbout 8,848 m.', timestamp: 2 },
    { id: '3', role: 'user', text: 'who climbed it first', timestamp: 3 },
    { id: '4', role: 'assistant', text: 'Tenzing Norgay and Edmund Hillary. [1]', timestamp: 4, sources: [{ title: 'x', url: 'https://x', site: 'x' }] },
  ] as ChatMessage[];
  expect(planContext(history, 2000).window.map(m => m.content)).toEqual(['how tall is everest', 'About 8,848 m.', 'who climbed it first', 'Tenzing Norgay and Edmund Hillary.']);
});

describe('"Google it" under a reply', () => {
  const words = (text: string, reply: object = {}, more: object = {}) => googleWords({ text, ...more } as ChatMessage, reply as ChatMessage, t => t === 'read_sms' || t === 'find_files');
  test.each([
    ['Hey, how tall is Mount Everest?', 'how tall is Mount Everest?'],
    ['how to make dosa', 'how to make dosa'],
    ['which phone is best under 20000', 'which phone is best under 20000'],
    ['should kids drink coffee?', 'should kids drink coffee?'],
    ['best places to visit in Kerala?', 'best places to visit in Kerala?'],
  ])('%s', (q, w) => expect(words(q)).toBe(w));
  test('also when the reply has sources', () => expect(words('gold rate today', { sources: [{ title: 'a', url: 'b', site: 'c' }] })).toBe('gold rate today'));
  test.each(['turn on the torch', 'what are my plans', 'how are you?', 'who are you', 'thanks', 'good morning', 'find my resume', 'what does that mean?', 'is wifi on', 'call Asha'])('not for "%s"', q => expect(words(q)).toBeNull());
  test('never after something personal was read, or about a file', () => {
    const read = { toolCalls: [{ id: 't', toolName: 'read_sms', args: {}, status: 'success' }] };
    expect(words('who sent the money', read)).toBeNull();
    expect(words('how tall is Mount Everest', read)).toBeNull();
    expect(words('what is the capital of France', {}, { attachments: [{ id: 'a' }] })).toBeNull();
    expect(words('is the torch working', { toolCalls: [{ id: 't', toolName: 'set_flashlight', args: {}, status: 'success' }] })).toBeNull();
  });
});
