import { llamaEngine } from '../llm/LlamaEngine';

/** The loaded on-device model, for tidying a spoken note. Never the cloud. */
export const noteLlm = {
  isLoaded: () => llamaEngine.isLoaded(),
  generate: async (
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
    maxTokens: number,
  ): Promise<string> => {
    const res = await llamaEngine.generate(
      messages,
      { contextLength: 4096, threads: 4, temperature: 0.1, gpuOffload: false },
      undefined,
      { maxTokens, temperature: 0.1 },
    );
    return res.content;
  },
  stop: () => llamaEngine.stop(),
};
