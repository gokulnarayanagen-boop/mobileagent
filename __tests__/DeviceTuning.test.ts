import {
  adjustForState,
  countFastCores,
  describeRun,
  pickFastest,
  recommendModel,
  recommendSettings,
  slowerThanTested,
  testIsStale,
  threadOptions,
  type SpeedTest,
} from '../src/llm/DeviceTuning';
import { buildSystemPrompt, promptTime } from '../src/tools/ToolRegistry';
import type { RuntimeConfig, UserPreferences } from '../src/types/ui';

const CATALOG = [
  { id: 'qwen25_3b', sizeGb: 1.9, minRamGb: 6 },
  { id: 'qwen25_15b', sizeGb: 1.0, minRamGb: 4 },
  { id: 'llama32_3b', sizeGb: 2.0, minRamGb: 6 },
  { id: 'gemma3_4b', sizeGb: 2.5, minRamGb: 8 },
];

const BASE: RuntimeConfig = { contextLength: 4096, threads: 6, temperature: 0.2, gpuOffload: false };

function test0(over: Partial<SpeedTest> = {}): SpeedTest {
  return {
    modelFile: 'gemma.gguf',
    testedAt: 1,
    fingerprint: 'fp1',
    appVersion: '1.0 (1)',
    best: { threads: 8, gpu: false, readPerSec: 80, writePerSec: 12 },
    runs: [],
    ...over,
  };
}

describe('device specs', () => {
  test('little cores are left out', () => {
    // 2 big, 6 little (typical mid-range phone)
    expect(countFastCores([1800000, 1800000, 1800000, 1800000, 1800000, 1800000, 2800000, 2800000])).toBe(2);
    // 1 prime, 4 performance, 3 efficiency: the efficiency ones are left out
    expect(countFastCores([2000000, 2000000, 2000000, 2800000, 2800000, 2800000, 2800000, 3200000])).toBe(5);
    // all fast (this iQOO: six at 3.32 GHz, two at 3.80 GHz)
    expect(countFastCores([3321600, 3321600, 3321600, 3321600, 3321600, 3321600, 3801600, 3801600])).toBe(8);
    expect(countFastCores([])).toBe(0);
  });

  test('thread options never go past the fast cores', () => {
    expect(threadOptions({ cores: 8, fastCores: 8 })).toEqual([4, 6, 8]);
    expect(threadOptions({ cores: 8, fastCores: 4 })).toEqual([4]);
    expect(threadOptions({ cores: 8, fastCores: 2 })).toEqual([2]);
    // unknown speeds: assume 4
    expect(threadOptions({ cores: 8, fastCores: 0 })).toEqual([4]);
  });
});

describe('recommendModel', () => {
  test('biggest model that fits the phone', () => {
    expect(recommendModel(CATALOG, { totalRamGb: 10.98, freeDiskGb: 50 })).toBe('gemma3_4b');
    expect(recommendModel(CATALOG, { totalRamGb: 7.4, freeDiskGb: 50 })).toBe('gemma3_4b'); // sold as 8 GB
    expect(recommendModel(CATALOG, { totalRamGb: 5.6, freeDiskGb: 50 })).toBe('llama32_3b');
    expect(recommendModel(CATALOG, { totalRamGb: 3.6, freeDiskGb: 50 })).toBe('qwen25_15b');
  });

  test('a tiny phone still gets the smallest model; unknown specs get none', () => {
    expect(recommendModel(CATALOG, { totalRamGb: 2.8, freeDiskGb: 50 })).toBe('qwen25_15b');
    expect(recommendModel(CATALOG, null)).toBeNull();
  });
});

describe('speed test', () => {
  test('the fastest typical turn wins, close calls go to fewer threads', () => {
    const best = pickFastest([
      { threads: 4, gpu: false, readPerSec: 60, writePerSec: 10 },
      { threads: 6, gpu: false, readPerSec: 85, writePerSec: 13 },
      { threads: 8, gpu: false, readPerSec: 86, writePerSec: 13.1 },
      { threads: 6, gpu: true, readPerSec: 40, writePerSec: 6 },
    ]);
    expect(best).toMatchObject({ threads: 6, gpu: false });
  });

  test('failed runs are ignored', () => {
    expect(pickFastest([{ threads: 4, gpu: true, readPerSec: 0, writePerSec: 0 }])).toBeNull();
  });

  test('settings follow the test, or a safe guess without one', () => {
    expect(recommendSettings({ totalRamGb: 11, availRamGb: 4, freeDiskGb: 50, cores: 8, fastCores: 8 }, test0()))
      .toEqual({ contextLength: 4096, threads: 8, gpuOffload: false });
    expect(recommendSettings({ totalRamGb: 11, availRamGb: 4, freeDiskGb: 50, cores: 8, fastCores: 8 }, null))
      .toEqual({ contextLength: 4096, threads: 6, gpuOffload: false });
    expect(recommendSettings({ totalRamGb: 3.7, availRamGb: 1, freeDiskGb: 50, cores: 8, fastCores: 2 }, null))
      .toEqual({ contextLength: 2048, threads: 2, gpuOffload: false });
  });

  test('words a second in plain words', () => {
    expect(describeRun({ threads: 6, gpu: false, readPerSec: 80, writePerSec: 12 })).toBe(
      'About 9 words a second · 6 threads',
    );
  });
});

describe('re-testing', () => {
  test('stale after another model, an Android update or an app update', () => {
    const t = test0();
    expect(testIsStale(t, { modelFile: 'gemma.gguf', fingerprint: 'fp1', appVersion: '1.0 (1)' })).toBe(false);
    expect(testIsStale(t, { modelFile: 'qwen.gguf', fingerprint: 'fp1' })).toBe(true);
    expect(testIsStale(t, { modelFile: 'gemma.gguf', fingerprint: 'fp2' })).toBe(true);
    expect(testIsStale(t, { modelFile: 'gemma.gguf', appVersion: '1.1 (2)' })).toBe(true);
    expect(testIsStale(null, { modelFile: 'gemma.gguf' })).toBe(true);
  });

  test('replies much slower than tested, three times running', () => {
    const t = test0();
    expect(slowerThanTested([5, 5], t)).toBe(false);
    expect(slowerThanTested([5, 4, 5], t)).toBe(true);
    expect(slowerThanTested([11, 12, 5], t)).toBe(false);
  });
});

describe('battery and heat', () => {
  test('lighter while battery saver is on, low, or hot', () => {
    const calm = { batterySaver: false, batteryPct: 80, charging: false, thermal: 0 };
    expect(adjustForState(BASE, calm)).toEqual({ config: BASE, reason: null });
    expect(adjustForState(BASE, { ...calm, batterySaver: true })).toEqual({
      config: { ...BASE, threads: 4 },
      reason: 'battery saver is on',
    });
    expect(adjustForState({ ...BASE, threads: 8 }, { ...calm, thermal: 3 }).config.threads).toBe(4);
    // Phones that never report heat but cap the CPU (like this iQOO: ~52% while hot)
    expect(adjustForState(BASE, { ...calm, cpuCap: 0.52 })).toEqual({
      config: { ...BASE, threads: 4 },
      reason: 'your phone is hot and running slower',
    });
    expect(adjustForState(BASE, { ...calm, cpuCap: 0.95 }).reason).toBeNull();
    expect(adjustForState(BASE, { ...calm, batteryPct: 10 }).reason).toBe('the battery is low');
    // low but charging: fine
    expect(adjustForState(BASE, { ...calm, batteryPct: 10, charging: true }).reason).toBeNull();
    // already light: nothing to change
    expect(adjustForState({ ...BASE, threads: 2 }, { ...calm, batterySaver: true }).reason).toBeNull();
  });
});

describe('prompt reuse', () => {
  test('the prompt stays identical across different minutes of the same day for KV-cache reuse', () => {
    const prefs: UserPreferences = {
      displayName: 'Sam',
      customInstructions: '',
      responseStyle: 'concise',
      memoryEnabled: true,
      memories: [{ id: 'm1', text: 'Likes tea', createdAt: 1 }],
      activeRoutineId: null,
      routines: [],
    } as unknown as UserPreferences;
    const a = buildSystemPrompt(prefs, '2026-12-10T05:24:10.123Z');
    const b = buildSystemPrompt(prefs, '2026-12-10T05:31:59.999Z');
    const nextDay = buildSystemPrompt(prefs, '2026-12-11T05:31:59.999Z');
    const dateAt = a.indexOf('Current date:');
    expect(dateAt).toBeGreaterThan(a.indexOf('Available tools:'));
    expect(a).toBe(b);
    expect(a.slice(0, dateAt)).toBe(nextDay.slice(0, dateAt));
    expect(a.slice(dateAt)).not.toBe(nextDay.slice(dateAt));
    expect(a.slice(dateAt)).not.toMatch(/\d\d:\d\d/);
    expect(promptTime('not a date')).toBe('not a date');
  });
});

describe('runSpeedTest', () => {
  // Imported here so the AsyncStorage mock above applies only to this block.
  const { runSpeedTest } = require('../src/llm/SpeedTest');

  function fakeEngine(opts: { gpuWorks: boolean }) {
    let current = { threads: 4, gpu: false };
    const loads: Array<{ threads: number; gpu: boolean }> = [];
    return {
      loads,
      engine: {
        loadModel: async (_p: string, c: RuntimeConfig) => {
          current = { threads: c.threads, gpu: c.gpuOffload };
          loads.push(current);
        },
        unloadModel: async () => {},
        isLoaded: () => true,
        getLoadedModelPath: () => 'x',
        generate: async () => ({ text: '', content: '', nativeToolCalls: [] }),
        stop: async () => {},
        loadInfo: () => ({ gpu: current.gpu && opts.gpuWorks, devices: [], reasonNoGPU: 'no OpenCL' }),
        // 6 threads is the sweet spot on this pretend phone.
        bench: async () => {
          const speed = { 4: 10, 6: 14, 8: 12 }[current.threads] ?? 8;
          return { readPerSec: speed * 7, writePerSec: speed };
        },
      },
    };
  }

  test('tries each thread count and the GPU, keeps the fastest', async () => {
    const { engine, loads } = fakeEngine({ gpuWorks: false });
    const marks: Array<string | null> = [];
    const steps: string[] = [];
    const result = await runSpeedTest({
      engine,
      modelPath: '/m.gguf',
      modelFile: 'm.gguf',
      base: BASE,
      threadOptions: [4, 6, 8],
      tryGpu: true,
      fingerprint: 'fp',
      onStep: (s: { label: string }) => steps.push(s.label),
      markGpuTrying: async (f: string | null) => {
        marks.push(f);
      },
    });
    expect(steps).toEqual(['4 threads', '6 threads', '8 threads', 'GPU']);
    expect(result.best).toMatchObject({ threads: 6, gpu: false, writePerSec: 14 });
    expect(result.gpuNote).toBe('no OpenCL');
    // GPU tried with the best CPU thread count, and the crash marker cleared after.
    expect(loads[loads.length - 1]).toEqual({ threads: 6, gpu: true });
    expect(marks).toEqual(['m.gguf', null]);
  });

  test('stops when cancelled', async () => {
    const { engine } = fakeEngine({ gpuWorks: true });
    let n = 0;
    const result = await runSpeedTest({
      engine,
      modelPath: '/m.gguf',
      modelFile: 'm.gguf',
      base: BASE,
      threadOptions: [4, 6, 8],
      tryGpu: true,
      isCancelled: () => ++n > 2,
      markGpuTrying: async () => {},
    });
    expect(result).toBeNull();
  });
});
