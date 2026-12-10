/**
 * Picks the model and settings that suit this phone.
 *
 * Specs (memory, cores, storage) narrow things down; a short speed test on
 * the phone settles the rest, because whether more threads or the GPU help
 * depends on the chip and the model file, not on a spec sheet.
 */
import type { RuntimeConfig } from '../types/ui';

export interface DeviceSpecs {
  totalRamGb: number;
  availRamGb: number;
  freeDiskGb: number;
  /** Cores the OS reports. */
  cores: number;
  /** Cores fast enough to help a model (little cores slow it down). */
  fastCores: number;
  /** "Snapdragon SM8845" style label, when the phone says. */
  chip?: string;
  /** Changes with Android updates; a new one means testing again. */
  fingerprint?: string;
  appVersion?: string;
}

export interface PhoneState {
  batterySaver: boolean;
  batteryPct: number | null;
  charging: boolean;
  /** Android thermal status: 0 none … 3 severe … 6 shutdown. */
  thermal: number;
  /** CPU speed allowed right now, 0..1 of full; phones cap it when hot. */
  cpuCap?: number;
}

/** Below this share of full CPU speed the phone is holding back for heat. */
export const HOT_CPU_CAP = 0.75;

export function isThrottled(state: PhoneState | null): boolean {
  if (!state) return false;
  return state.thermal >= 3 || (state.cpuCap != null && state.cpuCap < HOT_CPU_CAP);
}

/** One run of the speed test. */
export interface SpeedRun {
  threads: number;
  gpu: boolean;
  /** Prompt tokens read per second. */
  readPerSec: number;
  /** Reply tokens written per second. */
  writePerSec: number;
}

export interface SpeedTest {
  modelFile: string;
  testedAt: number;
  fingerprint?: string;
  appVersion?: string;
  best: SpeedRun;
  runs: SpeedRun[];
  /** Why the GPU wasn't used, if it was tried and fell short. */
  gpuNote?: string;
}

export interface CatalogEntry {
  id: string;
  sizeGb: number;
  minRamGb: number;
  /** Only models we ship in the list get recommended. */
  curated?: boolean;
}

/** 10.98 GiB reads as the "12 GB" printed on the box. */
export function marketingRam(gib: number): number {
  const sizes = [1, 2, 3, 4, 6, 8, 12, 16, 18, 24, 32, 48, 64];
  return sizes.find(n => n >= gib - 0.05) ?? Math.ceil(gib);
}

/**
 * Cores worth giving the model. Little cores (well below the top speed)
 * make each step wait for the slowest thread, so they are left out.
 */
export function countFastCores(maxFreqsKhz: number[]): number {
  const known = maxFreqsKhz.filter(f => f > 0);
  if (known.length === 0) return 0;
  const top = Math.max(...known);
  return known.filter(f => f >= top * 0.7).length;
}

/** Thread counts worth trying in the speed test. */
export function threadOptions(specs: Pick<DeviceSpecs, 'cores' | 'fastCores'>): number[] {
  const fast = Math.max(2, specs.fastCores || Math.min(4, specs.cores || 4));
  const out = [4, 6, 8].filter(n => n <= fast);
  if (out.length === 0) out.push(2);
  return out;
}

/**
 * The biggest model that fits comfortably: bigger answers better, and one
 * that fits leaves room for the phone's other apps.
 */
export function recommendModel(
  models: CatalogEntry[],
  specs: Pick<DeviceSpecs, 'totalRamGb' | 'freeDiskGb'> | null,
): string | null {
  if (!specs || specs.totalRamGb <= 0) return null;
  const ram = marketingRam(specs.totalRamGb);
  const fits = models
    .filter(m => m.curated !== false)
    .filter(m => m.minRamGb <= ram)
    .sort((a, b) => b.sizeGb - a.sizeGb);
  if (fits.length === 0) {
    const smallest = [...models]
      .filter(m => m.curated !== false)
      .sort((a, b) => a.sizeGb - b.sizeGb)[0];
    return smallest?.id ?? null;
  }
  return fits[0].id;
}

/** Seconds a typical turn takes: read a prompt, then write a reply. */
export function turnSeconds(run: SpeedRun, promptTokens = 600, replyTokens = 150): number {
  const read = run.readPerSec > 0 ? promptTokens / run.readPerSec : Infinity;
  const write = run.writePerSec > 0 ? replyTokens / run.writePerSec : Infinity;
  return read + write;
}

/** The run that gets a typical reply out soonest; ties go to fewer threads. */
export function pickFastest(runs: SpeedRun[]): SpeedRun | null {
  const ok = runs.filter(r => r.writePerSec > 0 && r.readPerSec > 0);
  if (ok.length === 0) return null;
  return [...ok].sort((a, b) => {
    const d = turnSeconds(a) - turnSeconds(b);
    // Within 5%: fewer threads (cooler, less battery), CPU before GPU.
    if (Math.abs(d) <= 0.05 * Math.min(turnSeconds(a), turnSeconds(b))) {
      if (a.threads !== b.threads) return a.threads - b.threads;
      return Number(a.gpu) - Number(b.gpu);
    }
    return d;
  })[0];
}

/** Settings this phone should use; the speed test, when there is one, wins. */
export function recommendSettings(
  specs: DeviceSpecs | null,
  test: SpeedTest | null,
): Pick<RuntimeConfig, 'contextLength' | 'threads' | 'gpuOffload'> {
  const ram = specs ? marketingRam(specs.totalRamGb) : 8;
  const contextLength: RuntimeConfig['contextLength'] = ram >= 8 ? 4096 : 2048;
  if (test) {
    return {
      contextLength,
      threads: toThreadSetting(test.best.threads),
      gpuOffload: test.best.gpu,
    };
  }
  const options = specs ? threadOptions(specs) : [4];
  // Without a test: the middle option, never all cores (the screen needs one).
  const guess = options.includes(6) ? 6 : options[options.length - 1];
  return { contextLength, threads: toThreadSetting(guess), gpuOffload: false };
}

export function toThreadSetting(n: number): RuntimeConfig['threads'] {
  if (n >= 8) return 8;
  if (n >= 6) return 6;
  if (n >= 4) return 4;
  return 2;
}

/** Lighter settings while the battery is low, saver is on, or the phone is hot. */
export function adjustForState(
  config: RuntimeConfig,
  state: PhoneState | null,
): { config: RuntimeConfig; reason: string | null } {
  if (!state) return { config, reason: null };
  let reason: string | null = null;
  if (isThrottled(state)) reason = 'your phone is hot and running slower';
  else if (state.batterySaver) reason = 'battery saver is on';
  else if (state.batteryPct != null && state.batteryPct <= 15 && !state.charging) {
    reason = 'the battery is low';
  }
  if (!reason || config.threads <= 2) return { config, reason: null };
  const threads = toThreadSetting(Math.max(2, Math.min(4, config.threads - 2)));
  return { config: { ...config, threads }, reason };
}

/** A test from before an Android or app update, or for another model, is out of date. */
export function testIsStale(
  test: SpeedTest | null,
  now: { modelFile: string; fingerprint?: string; appVersion?: string },
): boolean {
  if (!test) return true;
  if (test.modelFile !== now.modelFile) return true;
  if (now.fingerprint && test.fingerprint && now.fingerprint !== test.fingerprint) return true;
  if (now.appVersion && test.appVersion && now.appVersion !== test.appVersion) return true;
  return false;
}

/**
 * Replies keep coming much slower than the test showed (another app hogging
 * the phone, heat, a setting changed): worth testing again.
 */
export function slowerThanTested(recentWritePerSec: number[], test: SpeedTest | null): boolean {
  if (!test || recentWritePerSec.length < 3) return false;
  const last = recentWritePerSec.slice(-5).sort((a, b) => a - b);
  const median = last[Math.floor(last.length / 2)];
  return median < test.best.writePerSec * 0.5;
}

/** Tokens a second as words a second (about 3 words per 4 tokens). */
export function wordsPerSecond(tokensPerSec: number): number {
  return Math.max(0, Math.round(tokensPerSec * 0.75));
}

export function describeRun(run: SpeedRun): string {
  const words = wordsPerSecond(run.writePerSec);
  const how = run.gpu ? 'GPU' : `${run.threads} threads`;
  return `About ${words} word${words === 1 ? '' : 's'} a second · ${how}`;
}
