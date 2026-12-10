/**
 * Voice in and out, fully on the phone.
 *
 *  - Whisper (whisper.rn, MIT) turns recorded speech into text with no
 *    internet. The native recorder stops by itself when you pause.
 *  - The phone's own recognizer is the zero-download fallback.
 *  - Replies are read with the phone's text-to-speech at your speed/voice.
 */
import { DeviceAgent } from '../native/DeviceAgent';
import { ModelManager } from '../native/ModelManager';
import {
  getModelFile,
  VoiceIO,
  type VoiceIOEvent,
} from '../native/NativeBridges';
import type { VoiceEngineId, VoiceSettings } from '../types/ui';
import { markdownToSpeech } from '../ui/markdown/parse';

export interface WhisperModelInfo {
  id: Exclude<VoiceEngineId, 'system'>;
  title: string;
  desc: string;
  fileName: string;
  url: string;
  sizeMb: number;
  speedNote: string;
}

export const WHISPER_MODELS: Record<
  Exclude<VoiceEngineId, 'system'>,
  WhisperModelInfo
> = {
  whisper_base: {
    id: 'whisper_base',
    title: 'Whisper Base',
    desc: 'Fast and accurate for everyday commands',
    fileName: 'ggml-base-q5_1.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin',
    sizeMb: 57,
    speedNote: 'fast',
  },
  whisper_small: {
    id: 'whisper_small',
    title: 'Whisper Small',
    desc: 'Best with accents and mixed languages',
    fileName: 'ggml-small-q5_1.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin',
    sizeMb: 182,
    speedNote: 'a little slower',
  },
};

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  engine: 'whisper_base',
  language: 'auto',
  mixedLanguages: true,
  sendOnPause: true,
  readRepliesAloud: true,
  speakWhen: 'voice',
  speechRate: 1,
};

export const VOICE_LANGUAGES: Array<{ tag: string; label: string }> = [
  { tag: 'auto', label: 'Detect automatically' },
  { tag: 'en-IN', label: 'English (India)' },
  { tag: 'en-US', label: 'English (US)' },
  { tag: 'en-GB', label: 'English (UK)' },
  { tag: 'hi-IN', label: 'Hindi' },
  { tag: 'ta-IN', label: 'Tamil' },
  { tag: 'te-IN', label: 'Telugu' },
  { tag: 'kn-IN', label: 'Kannada' },
  { tag: 'ml-IN', label: 'Malayalam' },
  { tag: 'mr-IN', label: 'Marathi' },
  { tag: 'bn-IN', label: 'Bengali' },
  { tag: 'gu-IN', label: 'Gujarati' },
  { tag: 'es-ES', label: 'Spanish' },
  { tag: 'fr-FR', label: 'French' },
  { tag: 'de-DE', label: 'German' },
];

export function languageLabel(tag: string): string {
  return VOICE_LANGUAGES.find(l => l.tag === tag)?.label ?? tag;
}

export function engineLabel(engine: VoiceEngineId): string {
  if (engine === 'system') return 'Phone’s built-in';
  return WHISPER_MODELS[engine].title;
}

// ---------------------------------------------------------------- models

export async function getWhisperModelState(
  id: Exclude<VoiceEngineId, 'system'>,
): Promise<{ downloaded: boolean; path: string; sizeBytes: number }> {
  const info = await getModelFile(WHISPER_MODELS[id].fileName).catch(() => ({
    exists: false,
    path: '',
    sizeBytes: 0,
  }));
  return { downloaded: info.exists, path: info.path, sizeBytes: info.sizeBytes };
}

export function downloadWhisperModel(
  id: Exclude<VoiceEngineId, 'system'>,
  onProgress: (progress: number) => void,
): { promise: Promise<void>; cancel: () => void } {
  const m = WHISPER_MODELS[id];
  const unsub = ModelManager.subscribeDownloadProgress(ev => {
    if (ev.fileName === m.fileName && ev.status === 'downloading') {
      onProgress(ev.progress);
    }
  });
  const promise = ModelManager.downloadModel(m.url, m.fileName)
    .then(() => {
      onProgress(1);
    })
    .finally(unsub);
  return {
    promise,
    cancel: () => {
      ModelManager.cancelDownload(m.fileName).catch(() => {});
    },
  };
}

export async function deleteWhisperModel(
  id: Exclude<VoiceEngineId, 'system'>,
): Promise<void> {
  await releaseWhisper();
  await ModelManager.deleteModel(WHISPER_MODELS[id].fileName);
}

// ---------------------------------------------------------------- whisper

interface WhisperCtx {
  transcribe: (
    path: string,
    opts: Record<string, unknown>,
  ) => { stop: () => Promise<void>; promise: Promise<{ result: string }> };
  release: () => Promise<void>;
}

let whisperCtx: WhisperCtx | null = null;
let whisperPath = '';
let whisperLoading: Promise<WhisperCtx> | null = null;

async function getWhisper(path: string): Promise<WhisperCtx> {
  if (whisperCtx && whisperPath === path) return whisperCtx;
  if (whisperLoading && whisperPath === path) return whisperLoading;
  if (whisperCtx) {
    await whisperCtx.release().catch(() => {});
    whisperCtx = null;
  }
  whisperPath = path;
  // Loaded lazily so tests and Basic mode never touch the native library.
  const { initWhisper } = require('whisper.rn');
  whisperLoading = initWhisper({ filePath: path, useGpu: false }).then(
    (ctx: WhisperCtx) => {
      whisperCtx = ctx;
      whisperLoading = null;
      return ctx;
    },
    (err: unknown) => {
      whisperLoading = null;
      whisperPath = '';
      throw err;
    },
  );
  return whisperLoading as Promise<WhisperCtx>;
}

export async function releaseWhisper(): Promise<void> {
  if (whisperCtx) {
    await whisperCtx.release().catch(() => {});
  }
  whisperCtx = null;
  whisperPath = '';
}

/** Whisper writes non-speech as [BLANK_AUDIO], (music), etc. Drop those. */
export function cleanTranscript(raw: string): string {
  return raw
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\((?:music|silence|noise|applause|laughs?|inaudible)[^)]*\)/gi, ' ')
    .replace(/\*[^*]*\*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function whisperLanguage(settings: VoiceSettings): string {
  if (settings.mixedLanguages || settings.language === 'auto') return 'auto';
  return settings.language.split('-')[0] || 'auto';
}

// ---------------------------------------------------------------- listening

export type ListenState = 'starting' | 'listening' | 'transcribing' | 'idle';

export interface ListenCallbacks {
  onState?: (state: ListenState) => void;
  onLevel?: (level: number, speaking: boolean) => void;
  onPartial?: (text: string) => void;
  onFinal: (text: string) => void;
  onError?: (message: string) => void;
  /** Which engine actually runs, e.g. "Offline · Whisper". */
  onEngine?: (label: string, offline: boolean) => void;
}

export interface ListenSession {
  /** Stop listening now and turn what was heard into text. */
  finish: () => void;
  /** Stop without producing text. */
  cancel: () => void;
}

async function ensureMic(): Promise<boolean> {
  const perms = await DeviceAgent.getPermissionStatus().catch(() => null);
  if (perms?.recordAudio) return true;
  const after = await DeviceAgent.requestRuntimePermissions(['record_audio']).catch(
    () => null,
  );
  return !!after?.recordAudio;
}

export async function startListening(
  settings: VoiceSettings,
  cb: ListenCallbacks,
): Promise<ListenSession> {
  cb.onState?.('starting');
  if (!VoiceIO.isAvailable()) {
    cb.onError?.('Voice needs the Android app.');
    cb.onState?.('idle');
    return { finish: () => {}, cancel: () => {} };
  }
  if (!(await ensureMic())) {
    cb.onError?.('Allow the microphone to talk to MobileAgent.');
    cb.onState?.('idle');
    return { finish: () => {}, cancel: () => {} };
  }

  if (settings.engine !== 'system') {
    const state = await getWhisperModelState(settings.engine);
    if (state.downloaded) {
      return startWhisperSession(state.path, settings, cb);
    }
  }
  return startSystemSession(settings, cb);
}

function startWhisperSession(
  modelPath: string,
  settings: VoiceSettings,
  cb: ListenCallbacks,
): ListenSession {
  let ended = false;
  let finishing = false;
  let heardSpeech = false;
  let partialBusy = false;
  let partialJob: { stop: () => Promise<void> } | null = null;
  const language = whisperLanguage(settings);
  const ctxPromise = getWhisper(modelPath);
  ctxPromise.catch(() => {});

  cb.onEngine?.('Offline · Whisper', true);

  const unsub = VoiceIO.subscribe((ev: VoiceIOEvent) => {
    if (ended) return;
    if (ev.type === 'level') {
      cb.onLevel?.(ev.level, ev.speaking);
    } else if (ev.type === 'speech_start') {
      heardSpeech = true;
    } else if (ev.type === 'autostop') {
      if (ev.reason === 'no_speech') {
        cancel();
        cb.onError?.('I didn’t hear anything. Tap the mic to try again.');
      } else {
        finish();
      }
    }
  });

  const partialTimer = setInterval(async () => {
    if (ended || finishing || partialBusy || !heardSpeech) return;
    partialBusy = true;
    try {
      const ctx = await ctxPromise;
      const snap = await VoiceIO.snapshotRecording();
      if (ended || finishing || snap.durationMs < 600) return;
      const job = ctx.transcribe(snap.path, {
        language,
        maxThreads: 4,
        translate: false,
      });
      partialJob = job;
      const res = await job.promise;
      partialJob = null;
      const text = cleanTranscript(res.result ?? '');
      if (!ended && !finishing && text) cb.onPartial?.(text);
    } catch {
      // A failed preview is fine; the final pass is what counts.
    } finally {
      partialBusy = false;
    }
  }, 1600);

  const cleanup = () => {
    ended = true;
    clearInterval(partialTimer);
    unsub();
  };

  const finish = () => {
    if (ended || finishing) return;
    finishing = true;
    clearInterval(partialTimer);
    cb.onState?.('transcribing');
    (async () => {
      try {
        if (partialJob) {
          await partialJob.stop().catch(() => {});
          partialJob = null;
        }
        const take = await VoiceIO.stopRecording();
        if (take.durationMs < 400) {
          cleanup();
          cb.onError?.('That was too short. Try again.');
          cb.onState?.('idle');
          return;
        }
        const ctx = await ctxPromise;
        // Wait for any preview pass still holding the context.
        for (let i = 0; i < 40 && partialBusy; i += 1) {
          await new Promise<void>(r => setTimeout(r, 50));
        }
        const res = await ctx.transcribe(take.path, {
          language,
          maxThreads: 4,
          translate: false,
        }).promise;
        cleanup();
        const text = cleanTranscript(res.result ?? '');
        if (text) {
          cb.onFinal(text);
        } else {
          cb.onError?.('I didn’t catch that. Try again.');
        }
      } catch (err) {
        cleanup();
        cb.onError?.(
          err instanceof Error ? err.message : 'Could not turn speech into text.',
        );
      }
      cb.onState?.('idle');
    })();
  };

  const cancel = () => {
    if (ended) return;
    cleanup();
    partialJob?.stop().catch(() => {});
    VoiceIO.cancelRecording().catch(() => {});
    cb.onState?.('idle');
  };

  VoiceIO.startRecording({
    silenceMs: 1300,
    maxMs: 30000,
    autoStop: settings.sendOnPause,
  })
    .then(() => {
      if (!ended) cb.onState?.('listening');
    })
    .catch(err => {
      cleanup();
      cb.onError?.(err instanceof Error ? err.message : 'Microphone failed.');
      cb.onState?.('idle');
    });

  return { finish, cancel };
}

function startSystemSession(
  settings: VoiceSettings,
  cb: ListenCallbacks,
): ListenSession {
  let ended = false;
  let lastText = '';
  const unsub = VoiceIO.subscribe((ev: VoiceIOEvent) => {
    if (ended) return;
    switch (ev.type) {
      case 'level':
        cb.onLevel?.(ev.level, ev.speaking);
        break;
      case 'stt_partial':
        if (ev.text) {
          lastText = ev.text;
          cb.onPartial?.(ev.text);
        }
        break;
      case 'stt_final':
        ended = true;
        unsub();
        cb.onState?.('idle');
        if (ev.text || lastText) {
          cb.onFinal(ev.text || lastText);
        } else {
          cb.onError?.('I didn’t catch that. Try again.');
        }
        break;
      case 'stt_error':
        ended = true;
        unsub();
        cb.onState?.('idle');
        if (lastText) {
          cb.onFinal(lastText);
        } else {
          cb.onError?.(
            ev.code === 7 || ev.code === 6
              ? 'I didn’t hear anything. Tap the mic to try again.'
              : 'The phone’s recognizer is not available. Download Whisper in Voice settings.',
          );
        }
        break;
      default:
        break;
    }
  });

  VoiceIO.startSystemRecognition(settings.language, true)
    .then(res => {
      cb.onEngine?.(
        res.onDevice ? 'Phone · on-device' : 'Phone recognizer',
        res.onDevice,
      );
      if (!ended) cb.onState?.('listening');
    })
    .catch(err => {
      ended = true;
      unsub();
      cb.onError?.(
        err instanceof Error ? err.message : 'Speech recognizer unavailable.',
      );
      cb.onState?.('idle');
    });

  return {
    finish: () => {
      if (ended) return;
      cb.onState?.('transcribing');
      VoiceIO.stopSystemRecognition().catch(() => {});
    },
    cancel: () => {
      if (ended) return;
      ended = true;
      unsub();
      VoiceIO.cancelSystemRecognition().catch(() => {});
      cb.onState?.('idle');
    },
  };
}

// ---------------------------------------------------------------- speaking

/** Removes markdown, emoji and symbols that sound bad when read aloud. */
export function speakableText(text: string): string {
  // Drops thinking notes, code, links and Markdown symbols first.
  return markdownToSpeech(text)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#>|~]/g, '')
    .replace(/\[(.*?)\]\((.*?)\)/g, '$1')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\s*[•·]\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface SpeakCallbacks {
  onStart?: () => void;
  onRange?: (start: number, end: number) => void;
  onDone?: (interrupted: boolean) => void;
}

let utteranceCounter = 0;

export function speak(
  text: string,
  settings: Pick<VoiceSettings, 'speechRate' | 'voiceName'>,
  cb: SpeakCallbacks = {},
): { spoken: string; stop: () => void } {
  const spoken = speakableText(text);
  utteranceCounter += 1;
  const utteranceId = `ma_${Date.now()}_${utteranceCounter}`;
  let finished = false;
  const unsub = VoiceIO.subscribe((ev: VoiceIOEvent) => {
    if (!('utteranceId' in ev) || ev.utteranceId !== utteranceId) return;
    if (ev.type === 'tts_start') cb.onStart?.();
    else if (ev.type === 'tts_range') cb.onRange?.(ev.start, ev.end);
    else if (ev.type === 'tts_done' || ev.type === 'tts_error') {
      if (finished) return;
      finished = true;
      unsub();
      cb.onDone?.(ev.type === 'tts_done' ? !!ev.interrupted : true);
    }
  });
  if (!spoken) {
    unsub();
    setTimeout(() => cb.onDone?.(false), 0);
    return { spoken, stop: () => {} };
  }
  VoiceIO.speak(spoken, {
    rate: settings.speechRate,
    voiceName: settings.voiceName,
    utteranceId,
  }).catch(() => {
    if (!finished) {
      finished = true;
      unsub();
      cb.onDone?.(true);
    }
  });
  return {
    spoken,
    stop: () => {
      VoiceIO.stopSpeaking().catch(() => {});
      if (!finished) {
        finished = true;
        unsub();
        cb.onDone?.(true);
      }
    },
  };
}
