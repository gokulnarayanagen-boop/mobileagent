/** A text or a page that came with a question: what the whole of Dex does with it. */
import { createAgentOrchestrator, type AgentContext } from '../src/agent/AgentOrchestrator';
import { asAttachment, withText } from '../src/attachments/Given';
import type { A2UIMessage } from '../src/a2ui/types';
import type { LlamaEngineInterface, LlamaMessage } from '../src/llm/LlamaEngine';
import type { DeviceAgent } from '../src/native/DeviceAgent';
import { PlansStore } from '../src/plans/PlansStore';
import type { ChatMessage, ToolCallTrace } from '../src/types/ui';

const NOTE = 'The society meeting is on Sunday 27 December at 11 am in the club house.\nPlease bring the maintenance receipt, and tell Ravi to come.';

const context = (more: Partial<AgentContext> = {}): AgentContext => ({
  preferences: { displayName: 'Alex', customInstructions: '', responseStyle: 'concise', memoryEnabled: true, memories: [], activeRoutineId: '', routines: [], webSearch: { enabled: false } as never },
  runtimeConfig: { contextLength: 4096, threads: 4, temperature: 0.4, gpuOffload: false },
  toolPolicies: [],
  ...more,
});

function run(reply = 'Bring the maintenance receipt.', page?: { title: string; text: string }) {
  const seen: LlamaMessage[][] = [];
  const llm = {
    loadModel: jest.fn(), unloadModel: jest.fn(), stop: jest.fn(), isLoaded: () => true, getLoadedModelPath: () => '/m/qwen2.5-3b-instruct-q4_k_m.gguf',
    generate: jest.fn(async (messages: LlamaMessage[]) => {
      seen.push(messages.map(m => ({ ...m })));
      return { text: reply, content: reply, nativeToolCalls: [] };
    }),
  } as unknown as LlamaEngineInterface;
  const calls: string[] = [];
  const device = new Proxy({}, {
    get: (_t, name: string) => async (...args: unknown[]) => {
      calls.push(name);
      if (name === 'searchContacts') return String(args[0]).toLowerCase().startsWith('amma') ? [{ name: 'Amma', phoneNumber: '9876543210' }] : [];
      if (name === 'fetchUrlText') return { url: String(args[0]), title: page?.title ?? '', description: '', text: page?.text ?? '' };
      return name.startsWith('is') ? true : [];
    },
  }) as unknown as typeof DeviceAgent;
  const agent = createAgentOrchestrator({ llm, device });
  const ask = async (prompt: string, history: ChatMessage[] = [], ctx = context()) => {
    let text = '';
    const cards: A2UIMessage[][] = [];
    const steps: ToolCallTrace[] = [];
    await agent.runAgentTurn(prompt, history, ctx, { cancelled: false }, {
      onTextDelta: t => { text = t; }, onA2UIMessages: m => { cards.push(m); }, onToolTraceUpsert: t => { steps.push(t); }, onComplete: () => {},
    });
    return { text, cards: JSON.stringify(cards), steps: [...new Set(steps.map(s => s.toolName))] };
  };
  const lastSent = () => String(seen[seen.length - 1]?.at(-1)?.content ?? '');
  return { ask, calls, seen, lastSent };
}

const msg = (role: 'user' | 'assistant', text: string, more: Partial<ChatMessage> = {}): ChatMessage => ({ id: `${role}${text}`, role, text, timestamp: 0, ...more });

describe('a question about a shared text', () => {
  it.each(['what should I bring', 'when is the meeting', 'what is the date', 'Summarize this', 'Give me the key points of this', 'Translate this into Telugu'])('"%s" is answered from the text alone', async q => {
    const t = run('From the text.');
    const add = jest.spyOn(PlansStore, 'add');
    const got = await t.ask(withText(q, NOTE));
    expect(got.text).toBe('From the text.');
    expect(got.steps).toEqual(['read_attachment']);
    expect(t.lastSent()).toContain('maintenance receipt');
    expect(t.lastSent()).toContain(q);
    expect(t.lastSent()).not.toMatch(/<tools>|get_calendar_events/);
    expect(add).not.toHaveBeenCalled();
    expect(t.calls.filter(c => !c.startsWith('is'))).toEqual([]);
  });

  it('reads the same from the chip in a chat', async () => {
    const t = run('On Sunday at 11 am.');
    const got = await t.ask('when is the meeting', [], context({ attachments: [asAttachment({ name: 'Shared text', text: NOTE })] }));
    expect(got).toMatchObject({ text: 'On Sunday at 11 am.', steps: ['read_attachment'] });
  });

  it('and so is the next question about it, but not one about the phone', async () => {
    const t = run('On Sunday at 11 am.');
    const before = [msg('user', 'what should I bring', { attachments: [asAttachment({ name: 'Shared text', text: NOTE })] }), msg('assistant', 'The receipt.')];
    expect(await t.ask('when is the meeting?', before)).toMatchObject({ text: 'On Sunday at 11 am.', steps: [] });
    expect(JSON.stringify(t.seen.at(-1))).toContain('27 December at 11 am');
    const count = t.seen.length;
    await t.ask('what time is it', before);
    expect(t.seen).toHaveLength(count);
  });

  it('"Send this" asks who, then shows the whole text on a card', async () => {
    const t = run();
    const first = await t.ask(withText('Send this', NOTE));
    expect(first.text).toBe('Who should I send it to?');
    const got = await t.ask('Amma', [msg('user', 'Send this'), msg('assistant', first.text)]);
    expect(got.cards).toContain('9876543210');
    expect(got.cards).toContain('11 am in the club house.\\\\nPlease bring the maintenance receipt, and tell Ravi to come'.replace('\\\\', '\\'));
    expect(t.seen).toHaveLength(0);
    expect((await t.ask(withText('send this to Amma', NOTE))).cards).toContain('maintenance receipt');
  });

  it('"Add this to my to-do list" takes its first line', async () => {
    const t = run();
    const got = await t.ask(withText('add this to my to-do list', NOTE));
    expect(got.text).toMatch(/^Added “The society meeting is in the club house” to your to-do list/);
  });
});

describe('a link', () => {
  const url = 'https://example.com/rail';
  it('is read before the question is answered', async () => {
    const t = run('It opens on 4 January.', { title: 'New rail line', text: 'The new rail line opens on 4 January. '.repeat(6) });
    const got = await t.ask(`when does it open ${url}`);
    expect(got).toMatchObject({ text: 'It opens on 4 January.', steps: ['fetch_url'] });
    expect(t.lastSent()).toContain('The page "New rail line"');
    expect(t.lastSent()).toMatch(/when does it open$/);
  });
  it('with almost nothing on the page says so', async () => {
    const t = run('made up', { title: 'Log in', text: '' });
    expect((await t.ask(`Summarize this: ${url}`)).text).toBe('The page is called **Log in**, but it has almost no text I can read.');
    expect(t.seen).toHaveLength(0);
  });
});

it('"remember this" with nothing to go by is asked, not guessed', async () => {
  const t = run('made up');
  expect((await t.ask('remember this')).text).toBe('What should I remember?');
  expect(t.seen).toHaveLength(0);
});

describe('the weather without a place', () => {
  it('asks which city, and keeps the question', async () => {
    const t = run();
    const web = context();
    web.preferences.webSearch = undefined;
    const asked = await t.ask('will it rain today?', [], web);
    expect(asked.text).toBe('Which city are you in?');
    // A new question instead of a city is answered as one.
    expect((await t.ask('what is 20% of 500', [msg('assistant', asked.text)], web)).text).toContain('100');
    await t.ask('will it rain today?', [], web);
    expect((await t.ask('what time is it now', [msg('assistant', asked.text)], web)).text).toMatch(/^It's \*\*/);
  });
});
