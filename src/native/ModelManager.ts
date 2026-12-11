import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

export interface LocalModelFile {
  name: string;
  path: string;
  sizeBytes: number;
  modifiedAt: number;
}

export interface DeviceMemoryInfo {
  totalRamBytes: number;
  availRamBytes: number;
  lowMemory: boolean;
  /** "Extended RAM" / virtual RAM backed by storage (swap). */
  swapTotalBytes?: number;
  swapFreeBytes?: number;
  freeDiskBytes: number;
  totalDiskBytes: number;
}

export interface DeviceSpecsInfo {
  cores: number;
  /** Top speed of each core in kHz (0 when unknown). */
  maxFreqsKhz: number[];
  chip: string;
  fingerprint: string;
  appVersion: string;
  sdk: number;
}

export interface PhoneStateInfo {
  batterySaver: boolean;
  batteryPct: number | null;
  charging: boolean;
  thermal: number;
  /** CPU speed the phone currently allows, 0..1 of full (lower when hot). */
  cpuCap?: number;
}

export interface ModelDownloadProgressEvent {
  fileName: string;
  bytesDownloaded: number;
  totalBytes: number;
  progress: number;
  status: 'downloading' | 'completed' | 'cancelled' | 'error';
  error?: string;
}

export interface CuratedCatalogModel {
  id: string;
  name: string;
  fileName: string;
  url: string;
  family: string;
  quant: string;
  sizeGb: number;
  minRamGb: number;
  recommended?: boolean;
  description: string;
  /**
   * Who picks phone actions: the model itself ('self'), or Needle ('needle')
   * for models that call tools poorly. Needle is downloaded with these.
   */
  actions?: 'self' | 'needle';
  /** Vision projector (mmproj): lets this model look at photos. */
  vision?: { fileName: string; url: string; sizeGb: number };
}

export const CURATED_GGUF_CATALOG: CuratedCatalogModel[] = [
  // Small models for low-end phones (2–4 GB RAM). Sizes checked on Hugging Face.
  {
    id: 'qwen3_17b',
    name: 'Qwen3-1.7B',
    fileName: 'Qwen3-1.7B-Q4_K_M.gguf',
    url: 'https://huggingface.co/unsloth/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q4_K_M.gguf',
    family: 'Qwen 3',
    quant: 'Q4_K_M',
    sizeGb: 1.1,
    minRamGb: 4,
    actions: 'self',
    description: 'Best small model: good answers and good at phone actions on its own.',
  },
  {
    id: 'gemma3_1b',
    name: 'Gemma-3-1B-IT',
    fileName: 'google_gemma-3-1b-it-Q4_K_M.gguf',
    url: 'https://huggingface.co/bartowski/google_gemma-3-1b-it-GGUF/resolve/main/google_gemma-3-1b-it-Q4_K_M.gguf',
    family: 'Gemma 3',
    quant: 'Q4_K_M',
    sizeGb: 0.81,
    minRamGb: 3,
    actions: 'needle',
    description: 'Natural chat and Indian languages in a small size. Needle handles the actions.',
  },
  {
    id: 'llama32_1b',
    name: 'Llama-3.2-1B-Instruct',
    fileName: 'Llama-3.2-1B-Instruct-Q4_K_M.gguf',
    url: 'https://huggingface.co/bartowski/Llama-3.2-1B-Instruct-GGUF/resolve/main/Llama-3.2-1B-Instruct-Q4_K_M.gguf',
    family: 'Llama 3.2',
    quant: 'Q4_K_M',
    sizeGb: 0.81,
    minRamGb: 3,
    actions: 'needle',
    description: 'Fast and reliable for English chat. Needle handles the actions.',
  },
  {
    id: 'qwen3_06b',
    name: 'Qwen3-0.6B',
    fileName: 'Qwen3-0.6B-Q4_K_M.gguf',
    url: 'https://huggingface.co/unsloth/Qwen3-0.6B-GGUF/resolve/main/Qwen3-0.6B-Q4_K_M.gguf',
    family: 'Qwen 3',
    quant: 'Q4_K_M',
    sizeGb: 0.4,
    minRamGb: 2,
    actions: 'needle',
    description: 'For very low-end phones: quick simple answers. Needle handles the actions.',
  },
  {
    id: 'qwen25_05b',
    name: 'Qwen2.5-0.5B-Instruct',
    fileName: 'qwen2.5-0.5b-instruct-q4_k_m.gguf',
    url: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf',
    family: 'Qwen 2.5',
    quant: 'Q4_K_M',
    sizeGb: 0.49,
    minRamGb: 2,
    actions: 'needle',
    description: 'The smallest and fastest. Needle handles the actions.',
  },
  {
    id: 'qwen25_3b',
    name: 'Qwen2.5-3B-Instruct',
    fileName: 'qwen2.5-3b-instruct-q4_k_m.gguf',
    url: 'https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_k_m.gguf',
    family: 'Qwen 2.5',
    quant: 'Q4_K_M',
    sizeGb: 2.0,
    minRamGb: 6,
    recommended: true,
    description:
      'Best everyday balance for fast summaries, tool calling, and device actions.',
  },
  {
    id: 'qwen25_15b',
    name: 'Qwen2.5-1.5B-Instruct',
    fileName: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
    url: 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
    family: 'Qwen 2.5',
    quant: 'Q4_K_M',
    sizeGb: 1.1,
    minRamGb: 4,
    description:
      'Ultra-fast lightweight model ideal for quick replies and voice commands.',
  },
  {
    id: 'llama32_3b',
    name: 'Llama-3.2-3B-Instruct',
    fileName: 'Llama-3.2-3B-Instruct-Q4_K_M.gguf',
    url: 'https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/main/Llama-3.2-3B-Instruct-Q4_K_M.gguf',
    family: 'Llama 3.2',
    quant: 'Q4_K_M',
    sizeGb: 2.0,
    minRamGb: 6,
    description:
      'Natural conversational tone for drafting messages and summaries.',
  },
  {
    id: 'gemma3_4b',
    name: 'Gemma-3-4B-IT',
    fileName: 'google_gemma-3-4b-it-Q4_K_M.gguf',
    url: 'https://huggingface.co/bartowski/google_gemma-3-4b-it-GGUF/resolve/main/google_gemma-3-4b-it-Q4_K_M.gguf',
    family: 'Gemma 3',
    quant: 'Q4_K_M',
    sizeGb: 2.5,
    minRamGb: 8,
    // Strong chat and photos, but no tool-calling format: Needle picks actions.
    actions: 'needle',
    description:
      'Higher reasoning capacity for multi-step cross-app automation. Can also look at photos.',
    vision: {
      fileName: 'mmproj-google_gemma-3-4b-it-f16.gguf',
      url: 'https://huggingface.co/bartowski/google_gemma-3-4b-it-GGUF/resolve/main/mmproj-google_gemma-3-4b-it-f16.gguf',
      sizeGb: 0.85,
    },
  },
];

/** Vision projector files sit next to models but aren't models themselves. */
export function isProjectorFile(name: string): boolean {
  return /mmproj/i.test(name);
}

const native =
  Platform.OS === 'android' ? NativeModules.ModelManager : undefined;
const emitter = native ? new NativeEventEmitter(native) : null;

function requireNative() {
  if (!native) {
    throw new Error('ModelManager native module is only available on Android.');
  }
  return native;
}

export const ModelManager = {
  isAvailable(): boolean {
    return Boolean(native);
  },

  async getDeviceMemoryInfo(): Promise<DeviceMemoryInfo> {
    if (!native) {
      return {
        totalRamBytes: 8 * 1024 ** 3,
        availRamBytes: 4.2 * 1024 ** 3,
        lowMemory: false,
        freeDiskBytes: 28.4 * 1024 ** 3,
        totalDiskBytes: 128 * 1024 ** 3,
      };
    }
    return native.getDeviceMemoryInfo();
  },

  async getDeviceSpecs(): Promise<DeviceSpecsInfo | null> {
    if (!native?.getDeviceSpecs) return null;
    try {
      return await native.getDeviceSpecs();
    } catch {
      return null;
    }
  },

  async getPhoneState(): Promise<PhoneStateInfo | null> {
    if (!native?.getPhoneState) return null;
    try {
      return await native.getPhoneState();
    } catch {
      return null;
    }
  },

  async listModels(): Promise<LocalModelFile[]> {
    if (!native) return [];
    return native.listModels();
  },

  async downloadModel(
    url: string,
    fileName: string,
  ): Promise<{ name: string; path: string; sizeBytes: number }> {
    return requireNative().downloadModel(url, fileName);
  },

  async cancelDownload(fileName: string): Promise<boolean> {
    if (!native) return true;
    return native.cancelDownload(fileName);
  },

  async deleteModel(fileName: string): Promise<boolean> {
    if (!native) return true;
    return native.deleteModel(fileName);
  },

  async importLocalModel(): Promise<{
    name: string;
    path: string;
    sizeBytes: number;
  }> {
    return requireNative().importLocalModel();
  },

  subscribeDownloadProgress(
    cb: (event: ModelDownloadProgressEvent) => void,
  ): () => void {
    if (!emitter) return () => {};
    const sub = emitter.addListener('ModelDownloadProgress', cb);
    return () => sub.remove();
  },
};
