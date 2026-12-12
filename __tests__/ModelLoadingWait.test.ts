import { createAgentOrchestrator } from '../src/agent/AgentOrchestrator';
import type { LlamaEngineInterface } from '../src/llm/LlamaEngine';

/** A model that is still loading, and a question sent meanwhile. */
function setup() {
  const state = { loaded: false, loading: true };
  const llm: LlamaEngineInterface = {
    loadModel: jest.fn(),
    unloadModel: jest.fn(),
    isLoaded: () => state.loaded,
    getLoadedModelPath: () => (state.loaded ? '/models/qwen.gguf' : null),
    generate: jest.fn(async () => ({
      text: 'A haiku about rain.',
      content: 'A haiku about rain.',
      nativeToolCalls: [],
    })),
    stop: jest.fn(),
  };
  const device: any = new Proxy({}, { get: () => jest.fn(async () => ({})) });
  const deltas: string[] = [];
  const token = { cancelled: false };
  const onComplete = jest.fn();
  const ask = (prompt: string) =>
    createAgentOrchestrator({ llm, device }).runAgentTurn(
      prompt,
      [],
      {
        preferences: { displayName: '', customInstructions: '', responseStyle: 'concise', memoryEnabled: false, memories: [], activeRoutineId: null, routines: [] } as any,
        runtimeConfig: { contextLength: 4096, threads: 4, temperature: 0.2, gpuOffload: false },
        toolPolicies: [],
        isModelLoading: () => state.loading,
      },
      token,
      {
        onToolTraceUpsert: () => {},
        onTextDelta: (t: string) => deltas.push(t),
        onA2UIMessages: () => {},
        onComplete,
      } as any,
    );
  return { state, llm, deltas, token, onComplete, ask };
}

const pause = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

test('a question sent while the model loads waits, then the model answers', async () => {
  const t = setup();
  const turn = t.ask('write a haiku about rain');
  await pause(300);
  expect(t.deltas).toEqual([]);
  expect(t.onComplete).not.toHaveBeenCalled();
  t.state.loaded = true;
  t.state.loading = false;
  await turn;
  expect(t.llm.generate).toHaveBeenCalled();
  expect(t.deltas[t.deltas.length - 1]).toContain('haiku about rain');
});

test('sums do not wait for the model', async () => {
  const t = setup();
  await t.ask('12 * 12');
  expect(t.deltas[0]).toContain('144');
  expect(t.state.loading).toBe(true);
});

test('Stop ends the wait without a reply', async () => {
  const t = setup();
  const turn = t.ask('write a haiku about rain');
  await pause(200);
  t.token.cancelled = true;
  await turn;
  expect(t.deltas).toEqual([]);
  expect(t.llm.generate).not.toHaveBeenCalled();
});

test('if loading fails, Dex still replies', async () => {
  const t = setup();
  const turn = t.ask('write a haiku about rain');
  await pause(200);
  t.state.loading = false;
  await turn;
  expect(t.deltas.length).toBeGreaterThan(0);
  expect(t.llm.generate).not.toHaveBeenCalled();
});
