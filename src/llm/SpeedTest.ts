/**
 * The on-phone speed test: load the model a few ways, time each, keep the
 * fastest. Results are saved per model file.
 */
import type { RuntimeConfig } from '../types/ui';
import type { LlamaEngineInterface } from './LlamaEngine';
import { pickFastest, type SpeedRun, type SpeedTest } from './DeviceTuning';

const KEY_RESULTS = 'mobileagent.speedTests.v1';
/** Set while the GPU is being tried; still set at the next start = it crashed. */
const KEY_GPU_TRYING = 'mobileagent.speedTests.gpuTrying';
const KEY_GPU_UNSAFE = 'mobileagent.speedTests.gpuUnsafe';

/** Long enough to be steady, short enough to finish in about a minute. */
const PROMPT_TOKENS = 192;
const REPLY_TOKENS = 48;

interface Storage {
  getItem: (k: string) => Promise<string | null>;
  setItem: (k: string, v: string) => Promise<void>;
  removeItem: (k: string) => Promise<void>;
}

function storage(): Storage | null {
  try {
    const mod = require('@react-native-async-storage/async-storage');
    return (mod?.default ?? mod) as Storage;
  } catch {
    return null;
  }
}

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await storage()?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export const SpeedTestStore = {
  async all(): Promise<Record<string, SpeedTest>> {
    return readJson<Record<string, SpeedTest>>(KEY_RESULTS, {});
  },

  async save(test: SpeedTest): Promise<void> {
    const all = await SpeedTestStore.all();
    all[test.modelFile] = test;
    await storage()?.setItem(KEY_RESULTS, JSON.stringify(all));
  },

  /** Models whose GPU try crashed the app: never tried again. */
  async gpuUnsafe(): Promise<string[]> {
    return readJson<string[]>(KEY_GPU_UNSAFE, []);
  },

  /** Run once at start: a GPU try that never finished means it crashed. */
  async recoverFromCrash(): Promise<string | null> {
    const s = storage();
    const trying = await s?.getItem(KEY_GPU_TRYING).catch(() => null);
    if (!trying) return null;
    const unsafe = await SpeedTestStore.gpuUnsafe();
    if (!unsafe.includes(trying)) unsafe.push(trying);
    await s?.setItem(KEY_GPU_UNSAFE, JSON.stringify(unsafe));
    await s?.removeItem(KEY_GPU_TRYING);
    return trying;
  },

  async markGpuTrying(modelFile: string | null): Promise<void> {
    const s = storage();
    if (modelFile) await s?.setItem(KEY_GPU_TRYING, modelFile);
    else await s?.removeItem(KEY_GPU_TRYING);
  },
};

export interface SpeedTestStep {
  step: number;
  total: number;
  label: string;
}

export interface RunSpeedTestArgs {
  engine: LlamaEngineInterface;
  modelPath: string;
  modelFile: string;
  base: RuntimeConfig;
  threadOptions: number[];
  tryGpu: boolean;
  fingerprint?: string;
  appVersion?: string;
  onStep?: (s: SpeedTestStep) => void;
  isCancelled?: () => boolean;
  /** Saves "trying the GPU" so a crash isn't repeated (SpeedTestStore by default). */
  markGpuTrying?: (modelFile: string | null) => Promise<void>;
}

/**
 * Leaves the model loaded with the last setting tried; the caller loads it
 * again with the winner. Returns null when cancelled or nothing worked.
 */
export async function runSpeedTest(args: RunSpeedTestArgs): Promise<SpeedTest | null> {
  const { engine, modelPath, base, threadOptions } = args;
  if (!engine.bench) return null;
  const markGpu = args.markGpuTrying ?? SpeedTestStore.markGpuTrying;
  const total = threadOptions.length + (args.tryGpu ? 1 : 0);
  const runs: SpeedRun[] = [];
  let gpuNote: string | undefined;
  let step = 0;

  const measure = async (threads: number, gpu: boolean): Promise<SpeedRun | null> => {
    const config: RuntimeConfig = {
      ...base,
      threads: threads as RuntimeConfig['threads'],
      gpuOffload: gpu,
    };
    await engine.loadModel(modelPath, config);
    if (gpu) {
      const info = engine.loadInfo?.();
      if (info && !info.gpu) {
        gpuNote = info.reasonNoGPU || 'This phone’s GPU isn’t supported for this model';
        return null;
      }
    }
    // A tiny warm-up first: the first pass also reads the file into memory.
    await engine.bench!(32, 8);
    const r = await engine.bench!(PROMPT_TOKENS, REPLY_TOKENS);
    return r ? { threads, gpu, ...r } : null;
  };

  for (const threads of threadOptions) {
    if (args.isCancelled?.()) return null;
    step += 1;
    args.onStep?.({ step, total, label: `${threads} threads` });
    try {
      const run = await measure(threads, false);
      if (run) runs.push(run);
    } catch {
      // That setting didn't load; try the next.
    }
  }

  if (args.tryGpu && !args.isCancelled?.()) {
    step += 1;
    args.onStep?.({ step, total, label: 'GPU' });
    const cpuBest = pickFastest(runs);
    await markGpu(args.modelFile);
    try {
      const run = await measure(cpuBest?.threads ?? threadOptions[0] ?? 4, true);
      if (run) runs.push(run);
    } catch (e) {
      gpuNote = e instanceof Error && e.message ? e.message : 'The GPU didn’t work with this model';
    } finally {
      await markGpu(null);
    }
  }

  if (args.isCancelled?.()) return null;
  const best = pickFastest(runs);
  if (!best) return null;
  return {
    modelFile: args.modelFile,
    testedAt: Date.now(),
    fingerprint: args.fingerprint,
    appVersion: args.appVersion,
    best,
    runs,
    ...(gpuNote && !best.gpu ? { gpuNote } : null),
  };
}
