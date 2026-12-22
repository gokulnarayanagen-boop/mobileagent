import { chatWarmUp, createAgentOrchestrator } from '../src/agent/AgentOrchestrator';
import type { LlamaEngineInterface, LlamaMessage } from '../src/llm/LlamaEngine';
import type { ChatMessage } from '../src/types/ui';

const prefs: any = { displayName: 'Sam', customInstructions: '', responseStyle: 'concise', memoryEnabled: true, memories: [], activeRoutineId: null, routines: [], webSearch: { enabled: false } };

/** What the model is given for a question, after the chat so far. */
async function sent(prompt: string, history: ChatMessage[]): Promise<LlamaMessage[]> {
  let got: LlamaMessage[] = [];
  const llm: LlamaEngineInterface = {
    loadModel: jest.fn(), unloadModel: jest.fn(), isLoaded: () => true, stop: jest.fn(),
    getLoadedModelPath: () => '/models/qwen2.5-3b-instruct-q4_k_m.gguf',
    generate: jest.fn(async (m: LlamaMessage[]) => {
      got = m.map(x => ({ ...x }));
      return { text: 'Sure.', content: 'Sure.', nativeToolCalls: [] };
    }),
  };
  const device: any = new Proxy({}, { get: () => jest.fn(async () => ({})) });
  await createAgentOrchestrator({ llm, device }).runAgentTurn(
    prompt, history,
    { preferences: prefs, runtimeConfig: { contextLength: 4096, threads: 4, temperature: 0, gpuOffload: false }, toolPolicies: [] },
    { cancelled: false },
    { onToolTraceUpsert: () => {}, onTextDelta: () => {}, onA2UIMessages: () => {}, onComplete: () => {} } as any,
  );
  return got;
}
let n = 0;
const said = (q: string, a: string): ChatMessage[] => [
  { id: `u${(n += 1)}`, role: 'user', text: q, timestamp: 1 },
  { id: `a${n}`, role: 'assistant', text: a, timestamp: 1 },
];

describe('the model never reads the same chat twice', () => {
  const asks = ['could you check how my phone is doing, battery and storage', 'explain why batteries get hot', 'please make the screen less bright, like 30 percent', 'what is a good name for a puppy'];

  test('each turn starts with exactly what the last one sent, whatever the subject', async () => {
    let history: ChatMessage[] = [];
    let before: LlamaMessage[] | null = null;
    for (const q of asks) {
      const now = await sent(q, history);
      expect(now.length).toBeGreaterThan(1);
      if (before) expect(now.slice(0, before.length)).toEqual(before);
      before = now;
      history = [...history, ...said(q, 'Sure.')];
    }
  });

  test('tools are listed once per chat', async () => {
    const history = said(asks[0], 'Fine.');
    const all = (await sent(asks[2], history)).map(m => m.content).join('\n');
    expect(all.split('"name":"set_brightness"').length).toBe(2);
  });

  test('the early read is the start of the real request', async () => {
    const history = [...said(asks[0], 'Fine.'), ...said(asks[1], 'Heat.')];
    const early = chatWarmUp(prefs, false, history, null, 4096) ?? [];
    expect(early.length).toBe(5);
    expect((await sent(asks[3], history)).slice(0, early.length)).toEqual(early);
  });
});
