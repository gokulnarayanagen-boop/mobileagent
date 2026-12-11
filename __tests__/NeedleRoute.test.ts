jest.mock('../src/llm/Needle', () => ({
  Needle: {
    isReady: () => true,
    pick: jest.fn(async () => [{ name: 'set_auto_rotate', arguments: { enabled: true } }]),
  },
}));
import { createAgentOrchestrator } from '../src/agent/AgentOrchestrator';
import { Needle } from '../src/llm/Needle';
import type { LlamaEngineInterface } from '../src/llm/LlamaEngine';

test('no chat model: Needle picks the action, Dex does it and says so', async () => {
  const llm: LlamaEngineInterface = {
    loadModel: jest.fn(),
    unloadModel: jest.fn(),
    isLoaded: () => false,
    getLoadedModelPath: () => null,
    generate: jest.fn(),
    stop: jest.fn(),
  };
  const device: any = new Proxy(
    { setAutoRotate: jest.fn(async () => true) },
    { get: (t: any, k) => (k in t ? t[k] : jest.fn(async () => ({}))) },
  );
  const deltas: string[] = [];
  const agent = createAgentOrchestrator({ llm, device });
  await agent.runAgentTurn(
    'let the screen rotate automatically',
    [],
    {
      preferences: { displayName: '', customInstructions: '', responseStyle: 'concise', memoryEnabled: false, memories: [], activeRoutineId: null, routines: [] } as any,
      runtimeConfig: { contextLength: 4096, threads: 4, temperature: 0.2, gpuOffload: false },
      toolPolicies: [],
    },
    { cancelled: false },
    {
      onToolTraceUpsert: () => {},
      onTextDelta: (t: string) => deltas.push(t),
      onA2UIMessages: () => {},
      onComplete: () => {},
    } as any,
  );
  expect(Needle.pick).toHaveBeenCalled();
  const offered = (Needle.pick as jest.Mock).mock.calls[0][1] as string[];
  expect(offered).toContain('set_auto_rotate');
  expect(offered.length).toBeLessThan(25); // far fewer than all 53
  expect(device.setAutoRotate).toHaveBeenCalledWith(true);
  expect(llm.generate).not.toHaveBeenCalled();
  expect(deltas[deltas.length - 1]).toMatch(/^✓ /);
});
