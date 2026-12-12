import { createAgentOrchestrator } from '../src/agent/AgentOrchestrator';
import { buildMorningBrief } from '../src/brief/MorningBrief';
import type { LlamaEngineInterface } from '../src/llm/LlamaEngine';
import { isTodoDone, TodoStore } from '../src/plans/TodoStore';

const llm: LlamaEngineInterface = {
  loadModel: jest.fn(),
  unloadModel: jest.fn(),
  isLoaded: () => false,
  getLoadedModelPath: () => null,
  generate: jest.fn(),
  stop: jest.fn(),
};
const device: any = new Proxy({}, { get: () => jest.fn(async () => ({})) });

async function say(prompt: string): Promise<{ text: string; cards: string }> {
  let text = '';
  let cards = '';
  await createAgentOrchestrator({ llm, device }).runAgentTurn(
    prompt,
    [],
    {
      preferences: { displayName: '', customInstructions: '', responseStyle: 'concise', memoryEnabled: false, memories: [], activeRoutineId: null, routines: [] } as any,
      runtimeConfig: { contextLength: 4096, threads: 4, temperature: 0.2, gpuOffload: false },
      toolPolicies: [],
    },
    { cancelled: false },
    {
      onToolTraceUpsert: () => {},
      onTextDelta: (t: string) => {
        text = t;
      },
      onA2UIMessages: (m: unknown) => {
        cards += JSON.stringify(m);
      },
      onComplete: () => {},
    } as any,
  );
  return { text, cards };
}

beforeEach(() => TodoStore.reset());

test('make, see and finish a to-do list in chat, with no model', async () => {
  const made = await say('make a to-do list: call the bank, buy milk and eggs, and pay the rent');
  expect(made.text).toBe('Added 3 things to your to-do list.');
  expect(made.cards).toContain('Buy milk and eggs');

  expect((await say('show my to-do list')).text).toBe('3 things to do today.');
  expect((await say('mark the bank call as done')).text).toBe('✓ Done: Call the bank. 2 left today.');
  expect(TodoStore.all().filter(isTodoDone)).toHaveLength(1);
  expect(llm.generate).not.toHaveBeenCalled();
});

test('the morning brief mentions open to-dos and what was left', async () => {
  const brief = await buildMorningBrief(
    { city: null, now: new Date(2026, 11, 12, 7, 30) },
    {
      weather: async () => null,
      news: async () => [],
      topNews: async () => [],
      agenda: async () => [],
      notifications: async () => [],
      todos: async () => [
        { text: 'Pay the rent', leftOver: true },
        { text: 'Gym', leftOver: false },
      ],
    },
  );
  expect(brief.text).toContain('✅ **To-do (1 left from before):** Pay the rent, Gym.');
});
