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

export interface LlamaEngineInterface {
  loadModel(
    modelPath: string,
    config: RuntimeConfig,
    onProgress?: (progress: number) => void,
    opts?: LoadOptions,
  ): Promise<void>;
  unloadModel(): Promise<void>;
  isLoaded(): boolean;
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
  }>;
  stopCompletion: () => Promise<void>;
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

  async loadModel(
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
        n_threads: config.threads,
        n_gpu_layers: config.gpuOffload ? 99 : 0,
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

  supportsImages(): boolean {
    return this.context !== null && this.vision;
  }

  async unloadModel(): Promise<void> {
    const ctx = this.context;
    this.context = null;
    this.loadedPath = null;
    this.vision = false;
    if (ctx) {
      try {
        await ctx.release();
      } catch {
        // Ignore release errors
      }
    }
  }

  isLoaded(): boolean {
    return this.context !== null;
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
    if (!this.context) return;
    try {
      await this.context.stopCompletion();
    } catch {
      // Ignore stop errors
    }
  }
}

export const llamaEngine: LlamaEngineInterface = new LocalLlamaEngine();
