import { parseNeedleOutput, schemaFromHint, toolsJsonFor } from '../src/llm/Needle';
import { weakAtTools } from '../src/agent/AgentOrchestrator';

describe('Needle', () => {
  test('tool examples become JSON Schema', () => {
    expect(schemaFromHint('{"recipient": "Amma", "percent": 50, "enabled": true, "mode": "normal|vibrate|silent"}')).toEqual({
      recipient: { type: 'string', description: 'e.g. Amma' },
      percent: { type: 'number' },
      enabled: { type: 'boolean' },
      mode: { type: 'string', enum: ['normal', 'vibrate', 'silent'] },
    });
    const tools = JSON.parse(toolsJsonFor(['set_flashlight', 'not_a_tool']));
    expect(tools).toHaveLength(1);
    expect(tools[0]).toMatchObject({ name: 'set_flashlight', parameters: { type: 'object' } });
  });

  test('reads both answer forms, and only real tools', () => {
    expect(
      parseNeedleOutput('{"type":"call","function_calls":[{"name":"set_flashlight","arguments":{"enabled":true}}],"confidence":0.94}'),
    ).toEqual([{ name: 'set_flashlight', arguments: { enabled: true } }]);
    expect(
      parseNeedleOutput('<think>torch</think>\n<tool_call>[{"name":"set_alarm","arguments":{"hour":6,"minute":0}}]</tool_call>'),
    ).toEqual([{ name: 'set_alarm', arguments: { hour: 6, minute: 0 } }]);
    expect(parseNeedleOutput('{"function_calls":[{"name":"hack_phone","arguments":{}}]}')).toEqual([]);
    expect(parseNeedleOutput('{"function_calls":[]}')).toEqual([]);
    expect(parseNeedleOutput('not json')).toEqual([]);
  });

  test('which chat models get Needle for actions', () => {
    expect(weakAtTools(null)).toBe(true);
    expect(weakAtTools('/data/models/google_gemma-3-4b-it-Q4_K_M.gguf')).toBe(true);
    expect(weakAtTools('/data/models/qwen2.5-0.5b-instruct-q4_k_m.gguf')).toBe(true);
    expect(weakAtTools('/data/models/qwen2.5-3b-instruct-q4_k_m.gguf')).toBe(false);
    expect(weakAtTools('/data/models/Llama-3.2-3B-Instruct-Q4_K_M.gguf')).toBe(false);
    // From Dex's list: Qwen 3 1.7B picks its own actions; the tiny ones get Needle.
    expect(weakAtTools('/data/models/Qwen3-1.7B-Q4_K_M.gguf')).toBe(false);
    expect(weakAtTools('/data/models/google_gemma-3-1b-it-Q4_K_M.gguf')).toBe(true);
    expect(weakAtTools('/data/models/Llama-3.2-1B-Instruct-Q4_K_M.gguf')).toBe(true);
    expect(weakAtTools('/data/models/Qwen3-0.6B-Q4_K_M.gguf')).toBe(true);
  });
});

test('low-end phones are offered a small model', () => {
  const { recommendModel } = require('../src/llm/DeviceTuning');
  const { CURATED_GGUF_CATALOG } = require('../src/native/ModelManager');
  const list = CURATED_GGUF_CATALOG.map((c: any) => ({ id: c.id, sizeGb: c.sizeGb, minRamGb: c.minRamGb }));
  expect(recommendModel(list, { totalRamGb: 1.8, freeDiskGb: 20 })).toBe('qwen25_05b'); // 2 GB phone
  expect(recommendModel(list, { totalRamGb: 2.8, freeDiskGb: 20 })).toBe('gemma3_1b'); // 3 GB (ties with Llama 1B; Gemma knows Indian languages)
  expect(recommendModel(list, { totalRamGb: 3.7, freeDiskGb: 20 })).toBe('qwen3_17b'); // 4 GB: best small model
});

describe('suggesting a model for the phone', () => {
  const { recommendModel, tooSlowAtGb } = require('../src/llm/DeviceTuning');
  const { CURATED_GGUF_CATALOG } = require('../src/native/ModelManager');
  const list = CURATED_GGUF_CATALOG.map((c: any) => ({ id: c.id, sizeGb: c.sizeGb, minRamGb: c.minRamGb, actions: c.actions }));

  test('a big phone gets the best model that does its own actions, not the biggest', () => {
    expect(recommendModel(list, { totalRamGb: 10.98, freeDiskGb: 100 })).toBe('qwen25_3b');
  });

  test('little free storage: only models that fit, with room to spare', () => {
    // 2.5 GB free: the 2 GB models don't leave 1 GB spare.
    expect(recommendModel(list, { totalRamGb: 10.98, freeDiskGb: 2.5 })).toBe('qwen3_17b');
    expect(recommendModel(list, { totalRamGb: 10.98, freeDiskGb: 1.45 })).toBe('qwen3_06b'); // the 0.49 GB one doesn't leave 1 GB spare
  });

  test('a speed test that was too slow moves the suggestion smaller', () => {
    const slowAt = tooSlowAtGb([{ sizeGb: 2.0, writePerSec: 5 }]); // ~4 words a second
    expect(slowAt).toBe(2.0);
    expect(recommendModel(list, { totalRamGb: 10.98, freeDiskGb: 100 }, { tooSlowAtGb: slowAt })).toBe('qwen3_17b');
    expect(tooSlowAtGb([{ sizeGb: 2.0, writePerSec: 12 }])).toBeUndefined(); // ~9 words a second: fine
  });

  test('small phones still get the biggest that fits', () => {
    expect(recommendModel(list, { totalRamGb: 1.8, freeDiskGb: 20 })).toBe('qwen25_05b');
    expect(recommendModel(list, { totalRamGb: 2.8, freeDiskGb: 20 })).toBe('gemma3_1b');
    expect(recommendModel(list, { totalRamGb: 3.7, freeDiskGb: 20 })).toBe('qwen3_17b');
  });
});
