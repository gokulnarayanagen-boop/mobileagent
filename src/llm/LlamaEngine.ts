import type { RuntimeConfig } from '../types/ui';

export interface LlamaMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
  /** Local image paths for a model that can see (ignored otherwise). */
  images?: string[];
}

export interface LoadOptions {
  /** Vision projector (mmproj) file: lets the model look at photos. */
  mmprojPath?: string;
}

export interface LlamaNativeToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface LlamaGenerateResult {
  text: string;
  content: string;
  nativeToolCalls: LlamaNativeToolCall[];
}

export interface GenerateOptions {
  /** Cap on reply length; default 640 tokens. */
  maxTokens?: number;
  /** Overrides the runtime config's creativity. */
  temperature?: number;
}

/** How fast the model read the prompt and wrote the reply. */
export interface SpeedSample {
  /** Prompt tokens it had to read (the rest came from the cache). */
  promptTokens: number;
  /** Prompt tokens reused from the last turn, not read again. */
  cachedTokens: number;
  promptMs: number;
  readPerSec: number;
  replyTokens: number;
  writePerSec: number;
}

/** What the loaded model actually runs on. */
export interface LoadInfo {
  gpu: boolean;
  devices: string[];
  reasonNoGPU: string;
}

export interface LlamaEngineInterface {
  loadModel(
    modelPath: string,
    config: RuntimeConfig,
    onProgress?: (progress: number) => void,
    opts?: LoadOptions,
  ): Promise<void>;
  unloadModel(): Promise<void>;
  isLoaded(): boolean;
  /** True when this model is already loaded (or finishes loading now). */
  reuse?(modelPath: string, config: RuntimeConfig, opts?: LoadOptions): Promise<boolean>;
  /** True when the loaded model can look at photos. */
  supportsImages?(): boolean;
  getLoadedModelPath(): string | null;
  generate(
    messages: LlamaMessage[],
    config: RuntimeConfig,
    onToken?: (token: string) => void,
    opts?: GenerateOptions,
  ): Promise<LlamaGenerateResult>;
  stop(): Promise<void>;
  /** Short speed test on the loaded model: tokens a second read and written. */
  bench?(promptTokens: number, replyTokens: number): Promise<{ readPerSec: number; writePerSec: number } | null>;
  /** What the loaded model runs on (GPU or not, and why not). */
  loadInfo?(): LoadInfo | null;
  /** Hear each reply's speed; returns a function that stops listening. */
  onSpeed?(cb: (s: SpeedSample) => void): () => void;
  /** While busy (speed test), chat sees no model and can't start a reply. */
  setBusy?(busy: boolean): void;
  /**
   * Read the instructions ahead of time, right after loading, so the first
   * message only has to read the user's own words.
   */
  warmUp?(messages: LlamaMessage[]): Promise<void>;
  /**
   * A short question beside the chat, answered with one of `choices`. The chat
   * comes first: null when the model is in use, and as soon as a reply needs it.
   */
  aside?(messages: LlamaMessage[], choices: readonly string[]): Promise<AsideAnswer | null>;
  /** After asides: read the chat again, so its next reply starts as fast as before. */
  backToChat?(): Promise<void>;
}

export interface AsideAnswer {
  text: string;
  /** How sure the model was of its first word, 0 to 1. */
  sure: number;
}

interface CompletionTimings {
  cache_n?: number;
  prompt_n?: number;
  prompt_ms?: number;
  prompt_per_second?: number;
  predicted_n?: number;
  predicted_per_second?: number;
}

interface LlamaContextLike {
  completion: (
    params: Record<string, unknown>,
    callback?: (data: {
      token?: string;
      content?: string;
      tool_calls?: Array<{
        function?: { name?: string; arguments?: string };
      }>;
    }) => void,
  ) => Promise<{
    text?: string;
    content?: string;
    tool_calls?: Array<{
      function?: { name?: string; arguments?: string };
    }>;
    timings?: CompletionTimings;
    completion_probabilities?: Array<{ content: string; probs: Array<{ tok_str: string; prob: number }> }>;
  }>;
  stopCompletion: () => Promise<void>;
  bench?: (
    pp: number,
    tg: number,
    pl: number,
    nr: number,
  ) => Promise<{ speedPp?: number; speedTg?: number }>;
  gpu?: boolean;
  devices?: string[];
  reasonNoGPU?: string;
  release: () => Promise<void>;
  initMultimodal?: (p: {
    path: string;
    use_gpu?: boolean;
    image_max_tokens?: number;
  }) => Promise<boolean>;
}

const DEFAULT_STOP_WORDS = [
  '<|im_end|>',
  '<|eot_id|>',
  '<end_of_turn>',
  '</s>',
  '<|end|>',
];

class LocalLlamaEngine implements LlamaEngineInterface {
  private context: LlamaContextLike | null = null;
  private loadedPath: string | null = null;
  private vision = false;
  private speedListeners = new Set<(s: SpeedSample) => void>();
  private busy = false;
  private warming: Promise<void> | null = null;
  private loadedKey: string | null = null;
  private stops = 0;
  private loading: { key: string; promise: Promise<void> } | null = null;
  /** Replies being written, or waiting to start. */
  private replies = 0;
  private beside: Promise<unknown> | null = null;
  /** The chat as the model last read it, and whether an aside has pushed it out since. */
  private chat: LlamaMessage[] | null = null;
  private pushedOut = false;

  /** What can't change without loading again (threads are left out on purpose). */
  private keyFor(modelPath: string, config: RuntimeConfig, opts?: LoadOptions): string {
    return [modelPath, config.contextLength, !!config.gpuOffload, opts?.mmprojPath ?? ''].join('|');
  }

  /**
   * Closing Dex with Back keeps its process and this model alive, but the
   * screen starts over and asks for the model again. True when it is already
   * here (or on its way), so nothing needs loading.
   */
  async reuse(modelPath: string, config: RuntimeConfig, opts?: LoadOptions): Promise<boolean> {
    const key = this.keyFor(modelPath, config, opts);
    if (this.loading?.key === key) await this.loading.promise.catch(() => undefined);
    return this.context !== null && this.loadedKey === key;
  }

  /** Two answers at once are an error in llama.cpp: stop the aside, and wait until it has. */
  private async stopAside(): Promise<void> {
    for (let asked = this.beside; asked; asked = this.beside) {
      const over = asked.catch(() => undefined);
      await this.context?.stopCompletion().catch(() => undefined);
      // A stop that comes before it has really begun is lost: say it again.
      await Promise.race([over, new Promise(r => setTimeout(r, 150))]);
    }
  }

  async aside(messages: LlamaMessage[], choices: readonly string[]): Promise<AsideAnswer | null> {
    // Reading the instructions after loading: this can wait for that.
    if (this.warming) await this.warming;
    const ctx = this.context;
    if (!ctx || this.busy || this.replies > 0 || this.warming || this.beside) return null;
    this.pushedOut = true;
    const asked = ctx.completion({
      messages: messages.map(m => ({ role: m.role, content: m.content })),
      enable_thinking: false,
      n_predict: 12,
      temperature: 0,
      grammar: `root ::= ${choices.map(c => JSON.stringify(c)).join(' | ')}`,
      n_probs: 5,
      // The model's own odds, before the grammar narrows them.
      post_sampling_probs: false,
      stop: DEFAULT_STOP_WORDS,
    });
    this.beside = asked;
    try {
      const r = await asked;
      const text = (r.content || r.text || '').trim();
      // Stopped half way: "Trav" is not an answer.
      if (this.replies > 0 || !choices.includes(text)) return null;
      const first = r.completion_probabilities?.[0];
      return { text, sure: first?.probs.find(p => p.tok_str === first.content)?.prob ?? 0 };
    } catch {
      return null;
    } finally {
      if (this.beside === asked) this.beside = null;
    }
  }

  async backToChat(): Promise<void> {
    if (this.pushedOut && this.chat && !this.beside && this.replies === 0) await this.warmUp(this.chat);
  }

  warmUp(messages: LlamaMessage[]): Promise<void> {
    const ctx = this.context;
    if (!ctx || this.busy || this.warming) return this.warming ?? Promise.resolve();
    const started = Date.now();
    this.chat = messages;
    this.pushedOut = false;
    this.warming = this.stopAside()
      .then(() =>
        ctx.completion({
          messages: messages.map(m => ({ role: m.role, content: m.content })),
          n_predict: 1,
          temperature: 0,
          stop: DEFAULT_STOP_WORDS,
        }),
      )
      .then(r => {
        console.log(
          `[Dex speed] warm-up read ${r.timings?.prompt_n ?? '?'} tokens in ${Date.now() - started} ms`,
        );
      })
      .catch(() => {
        // Only a head start; the first reply reads it if this didn't.
      })
      .finally(() => {
        this.warming = null;
      });
    return this.warming;
  }

  setBusy(busy: boolean): void {
    this.busy = busy;
  }

  async loadModel(
    modelPath: string,
    config: RuntimeConfig,
    onProgress?: (progress: number) => void,
    opts?: LoadOptions,
  ): Promise<void> {
    const key = this.keyFor(modelPath, config, opts);
    const promise = this.loadFresh(modelPath, config, onProgress, opts);
    const mine = { key, promise };
    this.loading = mine;
    try {
      await promise;
      this.loadedKey = key;
    } finally {
      if (this.loading === mine) this.loading = null;
    }
  }

  private async loadFresh(
    modelPath: string,
    config: RuntimeConfig,
    onProgress?: (progress: number) => void,
    opts?: LoadOptions,
  ): Promise<void> {
    if (this.context) {
      await this.unloadModel();
    }
    const llamaModule = require('llama.rn');
    const initLlama = llamaModule.initLlama as (
      params: Record<string, unknown>,
      onProg?: (p: number) => void,
    ) => Promise<LlamaContextLike>;

    const ctx = await initLlama(
      {
        model: modelPath,
        n_ctx: config.contextLength,
        n_batch: 512,
        n_threads: config.threads,
        n_gpu_layers: config.gpuOffload ? 99 : 0,
        // Flash attention speeds up CPU prefill/attention; keep off on OpenCL GPU
        // because llama.rn disables prompt state checkpoints with OpenCL + flash_attn.
        flash_attn_type: config.gpuOffload ? 'off' : 'auto',
        use_mmap: true,
        use_progress_callback: Boolean(onProgress),
        // Pictures take fixed places in the context; shifting would break them.
        ...(opts?.mmprojPath ? { ctx_shift: false } : null),
      },
      onProgress,
    );

    this.context = ctx;
    this.loadedPath = modelPath;
    this.vision = false;
    if (opts?.mmprojPath && ctx.initMultimodal) {
      try {
        this.vision = await ctx.initMultimodal({
          path: opts.mmprojPath,
          use_gpu: config.gpuOffload,
          // Fewer picture tokens: faster and lighter on a phone.
          image_max_tokens: 512,
        });
      } catch {
        this.vision = false;
      }
    }
  }

  loadInfo(): LoadInfo | null {
    const ctx = this.context;
    if (!ctx) return null;
    return {
      gpu: !!ctx.gpu,
      devices: Array.isArray(ctx.devices) ? ctx.devices : [],
      reasonNoGPU: ctx.reasonNoGPU ?? '',
    };
  }

  async bench(
    promptTokens: number,
    replyTokens: number,
  ): Promise<{ readPerSec: number; writePerSec: number } | null> {
    const ctx = this.context;
    if (!ctx?.bench) return null;
    const r = await ctx.bench(promptTokens, replyTokens, 1, 1);
    const readPerSec = Number(r?.speedPp) || 0;
    const writePerSec = Number(r?.speedTg) || 0;
    if (readPerSec <= 0 || writePerSec <= 0) return null;
    return { readPerSec, writePerSec };
  }

  onSpeed(cb: (s: SpeedSample) => void): () => void {
    this.speedListeners.add(cb);
    return () => {
      this.speedListeners.delete(cb);
    };
  }

  private reportSpeed(t: CompletionTimings | undefined): void {
    if (!t) return;
    // cache_n is everything in the model's memory after the reply (prompt +
    // reply); what was reused is the part it didn't have to read.
    const reused = Math.max(0, (t.cache_n ?? 0) - (t.prompt_n ?? 0) - (t.predicted_n ?? 0));
    const sample: SpeedSample = {
      promptTokens: t.prompt_n ?? 0,
      cachedTokens: reused,
      promptMs: Math.round(t.prompt_ms ?? 0),
      readPerSec: Math.round((t.prompt_per_second ?? 0) * 10) / 10,
      replyTokens: t.predicted_n ?? 0,
      writePerSec: Math.round((t.predicted_per_second ?? 0) * 10) / 10,
    };
    // One line per reply in the phone's log, to see where the time goes.
    console.log(
      `[Dex speed] read ${sample.promptTokens} tokens in ${sample.promptMs} ms` +
        ` (${sample.cachedTokens} reused) · wrote ${sample.replyTokens} at ${sample.writePerSec}/s`,
    );
    this.speedListeners.forEach(cb => {
      try {
        cb(sample);
      } catch {
        // A listener's problem is not the reply's problem.
      }
    });
  }

  supportsImages(): boolean {
    return this.context !== null && this.vision;
  }

  async unloadModel(): Promise<void> {
    await this.stopAside();
    if (this.warming && this.context) {
      try {
        await this.context.stopCompletion();
        await this.warming;
      } catch {
        // Unloading anyway.
      }
    }
    const ctx = this.context;
    this.context = null;
    this.loadedPath = null;
    this.loadedKey = null;
    this.vision = false;
    this.chat = null;
    this.pushedOut = false;
    if (ctx) {
      try {
        await ctx.release();
      } catch {
        // Ignore release errors
      }
    }
  }

  isLoaded(): boolean {
    return this.context !== null && !this.busy;
  }

  getLoadedModelPath(): string | null {
    return this.loadedPath;
  }

  async generate(
    messages: LlamaMessage[],
    config: RuntimeConfig,
    onToken?: (token: string) => void,
    opts?: GenerateOptions,
  ): Promise<LlamaGenerateResult> {
    if (!this.context) {
      throw new Error('No local model loaded.');
    }
    if (this.busy) {
      throw new Error('The model is being tested; try again in a minute.');
    }
    this.replies += 1;
    const stops = this.stops;
    try {
      await this.stopAside();
      if (stops !== this.stops) return { text: '', content: '', nativeToolCalls: [] };
      return await this.reply(messages, config, onToken, opts);
    } finally {
      this.replies -= 1;
    }
  }

  private async reply(
    messages: LlamaMessage[],
    config: RuntimeConfig,
    onToken?: (token: string) => void,
    opts?: GenerateOptions,
  ): Promise<LlamaGenerateResult> {
    // Still reading the instructions from load: let it finish, it's the head start.
    if (this.warming) {
      const stops = this.stops;
      await this.warming;
      // Stop was tapped while waiting: don't start a reply nobody wants.
      if (stops !== this.stops) return { text: '', content: '', nativeToolCalls: [] };
    }
    if (!this.context) {
      throw new Error('No local model loaded.');
    }

    // Pictures would have to be looked at again: those chats start over instead.
    this.chat = messages.some(m => m.images?.length) ? null : messages;
    this.pushedOut = false;
    const vision = this.vision;
    const prepared = messages.map(m => {
      if (vision && m.images && m.images.length > 0) {
        return {
          role: m.role,
          content: [
            ...m.images.map(p => ({
              type: 'image_url',
              image_url: { url: p.startsWith('file://') ? p : `file://${p}` },
            })),
            { type: 'text', text: m.content },
          ],
        };
      }
      return { role: m.role, content: m.content };
    });

    const result = await this.context.completion(
      {
        messages: prepared,
        // Models that "think" first (Qwen 3) skip it: on a phone it costs
        // seconds and doesn't help commands or short answers.
        enable_thinking: false,
        n_predict: opts?.maxTokens ?? 640,
        temperature: opts?.temperature ?? config.temperature,
        top_p: 0.9,
        stop: DEFAULT_STOP_WORDS,
      },
      data => {
        if (onToken && typeof data.token === 'string' && data.token.length > 0) {
          onToken(data.token);
        }
      },
    );

    this.reportSpeed(result.timings);

    const nativeToolCalls: LlamaNativeToolCall[] = [];
    if (Array.isArray(result.tool_calls)) {
      for (const tc of result.tool_calls) {
        const name = tc.function?.name;
        if (!name) continue;
        let args: Record<string, unknown> = {};
        try {
          args = tc.function?.arguments
            ? (JSON.parse(tc.function.arguments) as Record<string, unknown>)
            : {};
        } catch {
          args = {};
        }
        nativeToolCalls.push({ name, arguments: args });
      }
    }

    return {
      text: result.text ?? '',
      content: result.content ?? result.text ?? '',
      nativeToolCalls,
    };
  }

  async stop(): Promise<void> {
    this.stops += 1;
    if (!this.context) return;
    try {
      await this.context.stopCompletion();
    } catch {
      // Ignore stop errors
    }
  }
}

export const llamaEngine: LlamaEngineInterface = new LocalLlamaEngine();
