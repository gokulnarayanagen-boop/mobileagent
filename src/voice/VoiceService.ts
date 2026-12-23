/**
 * Voice in and out, fully on the phone.
 *
 *  - Whisper (whisper.rn, MIT) turns recorded speech into text with no
 *    internet. The native recorder stops by itself when you pause.
 *  - The phone's own recognizer is the zero-download fallback (on-device only).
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
import { markdownToSpeech, splitThinking } from '../ui/markdown/parse';
import { langIn, langOf, LANGS } from '../language/script';
import { hearRight, listenHint, type KnownNames } from './HeardRight';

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
    desc: 'A little better with mixed languages, much slower',
    fileName: 'ggml-small-q5_1.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin',
    sizeMb: 182,
    speedNote: 'about 4 times slower',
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
  { tag: 'ur-IN', label: 'Urdu' },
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
  const valid = Boolean(info.exists && info.sizeBytes > 1_000_000);
  return { downloaded: valid, path: valid ? info.path : '', sizeBytes: info.sizeBytes };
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
  ) => { stop: () => Promise<void>; promise: Promise<{ result: string; language?: string }> };
  release: () => Promise<void>;
}

let whisperCtx: WhisperCtx | null = null;
let whisperPath = '';
let whisperLoading: Promise<WhisperCtx> | null = null;
let whisperLoadGen = 0;

async function getWhisper(path: string): Promise<WhisperCtx> {
  if (whisperCtx && whisperPath === path) return whisperCtx;
  if (whisperLoading && whisperPath === path) return whisperLoading;

  const myGen = ++whisperLoadGen;
  if (whisperLoading) {
    const oldLoading = whisperLoading;
    whisperLoading = null;
    await oldLoading.then(ctx => ctx.release().catch(() => {})).catch(() => {});
  }
  if (whisperCtx) {
    const oldCtx = whisperCtx;
    whisperCtx = null;
    whisperPath = '';
    await oldCtx.release().catch(() => {});
  }
  if (myGen !== whisperLoadGen) {
    throw new Error('Whisper load cancelled');
  }

  whisperPath = path;
  // Loaded lazily so tests and Basic mode never touch the native library.
  const { initWhisper } = require('whisper.rn');
  const loadingPromise: Promise<WhisperCtx> = initWhisper({ filePath: path, useGpu: false }).then(
    async (ctx: WhisperCtx) => {
      if (myGen !== whisperLoadGen) {
        await ctx.release().catch(() => {});
        throw new Error('Whisper load cancelled');
      }
      whisperCtx = ctx;
      if (whisperLoading === loadingPromise) {
        whisperLoading = null;
      }
      return ctx;
    },
    (err: unknown) => {
      if (whisperLoading === loadingPromise) {
        whisperLoading = null;
      }
      if (whisperPath === path) {
        whisperPath = '';
      }
      throw err;
    },
  );
  whisperLoading = loadingPromise;
  return loadingPromise;
}

export async function releaseWhisper(): Promise<void> {
  whisperLoadGen += 1;
  const pending = whisperLoading;
  whisperLoading = null;
  whisperPath = '';
  const active = whisperCtx;
  whisperCtx = null;
  if (active) {
    await active.release().catch(() => {});
  }
  if (pending) {
    await pending.then(ctx => ctx.release().catch(() => {})).catch(() => {});
  }
}

/** Whisper writes non-speech as [BLANK_AUDIO], (music), <|nospeech|>, etc. Drop those. */
export function cleanTranscript(raw: string): string {
  const cleaned = raw
    .replace(/<\|[^|>]+\|>/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(
      /\((?:music|silence|noise|applause|laughs?|laughter|inaudible|sighs?|coughing|breathing|beeping|clicking|keyboard clicking|buzzing|phone ringing|speaking[^)]*|foreign[^)]*)\)/gi,
      ' ',
    )
    .replace(/[♪♫][^♪♫]*[♪♫]/g, ' ')
    .replace(/[♪♫]/g, ' ')
    .replace(/\*[^*]*\*/g, ' ')
    .replace(/\s+/g, ' ')
    // "Launch Telegram," when the sound was cut there.
    .replace(/[\s,;:–—-]+$/, '')
    .trim();
  if (!cleaned || /^[.\s,!?;:\-–—…'"()]+$/.test(cleaned)) {
    return '';
  }
  if (/^(?:thanks for watching\.?|subtitles by\b.*|amara\.org)$/i.test(cleaned)) {
    return '';
  }
  return cleaned;
}

/**
 * `phone`: the languages set on the phone. Told to guess, Whisper takes a
 * second look at every recording and still hears Indian English as Welsh or
 * Russian; on a phone used only in English there is nothing to guess.
 */
export function whisperLanguage(settings: VoiceSettings, phone: string[] = []): string {
  if (settings.language === 'auto') {
    return phone.length > 0 && phone.every(l => l.toLowerCase().startsWith('en')) ? 'en' : 'auto';
  }
  if (settings.language.toLowerCase().startsWith('en')) return 'en';
  if (settings.mixedLanguages) return 'auto';
  return settings.language.split('-')[0] || 'auto';
}

/**
 * Whisper guesses the language from a second or two of speech and is often
 * wrong with accents ("Welsh", "Malay"). Which language to read it again in,
 * or null when the guess is one people here can pick.
 */
export function retryLanguage(asked: string, detected: string | undefined, phone: string[] = []): string | null {
  if (asked !== 'auto' || !detected) return null;
  if (detected === 'ur' && !phone.includes('ur')) return 'hi'; // the same speech, in the wrong script
  // With languages set on the phone, any other guess is a mistake.
  if (phone.length > 0) return detected === 'en' || phone.includes(detected) ? null : 'en';
  return VOICE_LANGUAGES.some(l => l.tag.split('-')[0] === detected) ? null : 'en';
}

// ---------------------------------------------------------------- listening

export type ListenState = 'starting' | 'listening' | 'transcribing' | 'idle';

export type ListenErrorKind =
  | 'no_speech'
  | 'permission'
  | 'unavailable'
  | 'audio'
  | 'transcribe'
  | 'unknown';

export interface ListenCallbacks {
  onState?: (state: ListenState) => void;
  onLevel?: (level: number, speaking: boolean) => void;
  onPartial?: (text: string) => void;
  onFinal: (text: string) => void;
  onError?: (message: string, kind?: ListenErrorKind) => void;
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

let activeListenToken = 0;
let activeListenCancel: (() => void) | null = null;

export interface ListenOptions {
  /**
   * A spoken note: keeps listening through pauses (up to 3 minutes) until
   * it is finished, instead of stopping when the user takes a breath.
   */
  longNote?: boolean;
}

const CARRIES_ON =
  /^(?:at|on|by|in|for|to|with|from|of|and|or|but|before|after|around|about|until|till|today|tonight|tomorrow|next|this|every|(?:mon|tues|wednes|thurs|fri|satur|sun)day|morning|afternoon|evening|\d+)\b/i;
const LEFT_HANGING =
  /\b(?:at|on|by|in|for|to|with|from|of|and|or|the|a|an|my|your|his|her|their|our|is|then|also|before|after|around|about|need|want|have|call|buy|pay|send|get|remind me)$/i;

/** Joins pieces of speech split by pauses: a new thought gets a comma, half a sentence doesn't. */
export function joinSpoken(pieces: string[]): string {
  return pieces
    .map(p => p.trim())
    .filter(Boolean)
    .reduce(
      (all, p) =>
        !all ? p : `${all}${CARRIES_ON.test(p) || LEFT_HANGING.test(all) ? ' ' : ', '}${p}`,
      '',
    );
}

/** "Remind me to", "send it to": the rest is still coming. */
const leftHanging = (text: string): boolean => LEFT_HANGING.test(text.replace(/[\s.,…?!-]+$/, ''));

// -------------------------------------------------- the names on this phone

interface PhoneFacts extends KnownNames {
  /** People messaged lately, and family: the ones a name is likely to be. */
  close: string[];
  languages: string[];
}

const NAMES_LAST_MS = 10 * 60000;
let facts: PhoneFacts = { apps: [], people: [], close: [], languages: [] };
let factsAt = 0;
let factsLoading: Promise<PhoneFacts> | null = null;

const FAMILY = /^(?:amma|appa|mom|mum|mummy|dad|daddy|papa|nanna|maa|akka|anna|thammudu|chelli|bhai|didi|wife|husband|home)\b/i;

/**
 * Apps, contacts and languages here, so "Brave" isn't "brae" and a name is
 * heard as a name. Names only, never numbers, and they stay on the phone.
 * Contacts are used when already allowed; this never asks.
 */
function phoneFacts(): Promise<PhoneFacts> {
  if (Date.now() - factsAt < NAMES_LAST_MS) return Promise.resolve(facts);
  factsLoading ??= (async () => {
    const quiet = async <T>(get: () => Promise<T>, otherwise: T): Promise<T> => {
      try {
        return (await get()) ?? otherwise;
      } catch {
        return otherwise;
      }
    };
    const can = await quiet<Awaited<ReturnType<typeof DeviceAgent.getPermissionStatus>> | null>(() => DeviceAgent.getPermissionStatus(), null);
    const [apps, contacts, notices, languages] = await Promise.all([
      quiet(() => DeviceAgent.listInstalledApps(), []),
      can?.contacts ? quiet(() => DeviceAgent.searchContacts('', 5000), []) : [],
      can?.notificationListener ? quiet(() => DeviceAgent.getRecentNotifications(undefined, 60), []) : [],
      quiet(() => VoiceIO.phoneLanguages(), []),
    ]);
    const people = [...new Set(contacts.map(c => c.name.trim()).filter(n => /\p{L}{2}/u.test(n)))];
    const lately = new Set(notices.map(n => n.title.replace(/\s*\(.*$/, '').trim().toLowerCase()));
    facts = {
      apps: apps.map(a => a.label),
      people,
      close: [...people.filter(p => lately.has(p.toLowerCase())), ...people.filter(p => FAMILY.test(p) && !lately.has(p.toLowerCase()))].slice(0, 30),
      languages,
    };
    factsAt = apps.length > 0 ? Date.now() : 0;
    factsLoading = null;
    quiet(() => VoiceIO.setListenWords([...facts.close, ...facts.apps.slice(0, 150), ...people.slice(0, 200)]), false);
    return facts;
  })();
  return factsLoading;
}

/** Forgets the names, for tests and when contacts change hands. */
export function forgetPhoneFacts(): void {
  factsAt = 0;
  factsLoading = null;
  facts = { apps: [], people: [], close: [], languages: [] };
}

/** With no speech to go on, the hint itself can come back: "reminder, wake me up, hotspot". */
export function isHintEcho(text: string, hint: string): boolean {
  const said = text.toLowerCase().replace(/[.\s]+$/, '').split(/\s*,\s*/).filter(Boolean);
  const given = new Set(hint.toLowerCase().split(/\s*[,.]\s*/).filter(Boolean));
  return said.length >= 2 && said.filter(x => given.has(x)).length >= Math.max(2, said.length * 0.6);
}

/** Longest note taken with the mic, and longest shared voice note read. */
export const LONG_NOTE_MS = 3 * 60000;
export const SHARED_NOTE_MS = 10 * 60000;

/**
 * Turns a voice note shared from another app into text, on the phone, and
 * deletes the decoded copy afterwards.
 */
export async function transcribeVoiceNote(
  path: string,
  settings: VoiceSettings,
): Promise<{ text: string; cut: boolean }> {
  const preferred = settings.engine === 'whisper_small' ? 'whisper_small' : 'whisper_base';
  const other = preferred === 'whisper_small' ? 'whisper_base' : 'whisper_small';
  let model = await getWhisperModelState(preferred);
  if (!model.downloaded) model = await getWhisperModelState(other);
  if (!model.downloaded) throw new NoWhisperError();
  try {
    const wav = await VoiceIO.decodeVoiceNote(path, SHARED_NOTE_MS);
    const ctx = await getWhisper(model.path);
    const options = { maxThreads: 4, translate: false, beamSize: 1, bestOf: 1, temperature: 0, maxContext: 0 };
    // Somebody else's voice: any language people here speak is possible.
    const language = whisperLanguage(settings);
    let res = await ctx.transcribe(wav.path, { ...options, language }).promise;
    const again = retryLanguage(language, res.language);
    if (again) res = await ctx.transcribe(wav.path, { ...options, language: again }).promise;
    return { text: cleanTranscript(res.result ?? ''), cut: wav.cut };
  } finally {
    VoiceIO.clearRecordings().catch(() => {});
  }
}

/** No Whisper model on the phone yet, so audio files can't be read. */
export class NoWhisperError extends Error {
  constructor() {
    super('Get a Whisper voice model in Voice settings to read voice notes.');
    this.name = 'NoWhisperError';
  }
}

export async function startListening(
  settings: VoiceSettings,
  cb: ListenCallbacks,
  opts: ListenOptions = {},
): Promise<ListenSession> {
  const token = ++activeListenToken;
  activeListenCancel?.();
  activeListenCancel = null;

  let cancelledBeforeStart = false;
  let innerSession: ListenSession | null = null;

  const cancelOuter = () => {
    cancelledBeforeStart = true;
    if (innerSession) {
      innerSession.cancel();
    } else {
      cb.onState?.('idle');
    }
    if (activeListenCancel === cancelOuter) {
      activeListenCancel = null;
    }
  };
  activeListenCancel = cancelOuter;

  const isSuperseded = () => cancelledBeforeStart || token !== activeListenToken;

  cb.onState?.('starting');
  if (!VoiceIO.isAvailable()) {
    if (!isSuperseded()) {
      if (activeListenCancel === cancelOuter) activeListenCancel = null;
      cb.onError?.('Voice needs the Android app.', 'unavailable');
      cb.onState?.('idle');
    }
    return { finish: () => {}, cancel: () => {} };
  }

  const hasMic = await ensureMic();
  if (isSuperseded()) {
    return { finish: () => {}, cancel: () => {} };
  }
  if (!hasMic) {
    if (activeListenCancel === cancelOuter) activeListenCancel = null;
    cb.onError?.('Allow the microphone to talk to Dex.', 'permission');
    cb.onState?.('idle');
    return { finish: () => {}, cancel: () => {} };
  }

  let whisperState: { downloaded: boolean; path: string; sizeBytes: number } | null = null;
  if (settings.engine !== 'system') {
    whisperState = await getWhisperModelState(settings.engine);
    if (isSuperseded()) {
      return { finish: () => {}, cancel: () => {} };
    }
  }

  // Whisper Base is weak in Indian languages. The phone's own listener is
  // better there, when it has the language and so stays offline.
  const indian = LANGS.some(l => l.tag === settings.language);
  const phoneKnows = indian && whisperState?.downloaded
    ? (await VoiceIO.speechLanguageState(settings.language).catch(() => null))?.state === 'ready'
    : false;
  if (isSuperseded()) {
    return { finish: () => {}, cancel: () => {} };
  }

  innerSession = whisperState?.downloaded && !phoneKnows
    ? startWhisperSession(whisperState.path, settings, cb, () => {
        if (activeListenCancel === cancelOuter) activeListenCancel = null;
      }, opts)
    : startSystemSession(settings, cb, () => {
        if (activeListenCancel === cancelOuter) activeListenCancel = null;
      }, opts);

  return innerSession;
}

/** A reading begun before it was sure the user had finished. */
interface EarlyReading {
  dropped: boolean;
  job: { stop: () => Promise<void> } | null;
  text: Promise<string | null>;
  /** How much of the recording it covers. */
  coversMs: number;
}

/** Silence that ends a request, and how long to wait when it stops mid-sentence. */
const SILENCE_MS = 1300;
const UNFINISHED_SILENCE_MS = 2800;
/** The longest a reading may hold the microphone open. */
const READING_SILENCE_MS = 5000;

function startWhisperSession(
  modelPath: string,
  settings: VoiceSettings,
  cb: ListenCallbacks,
  onRelease?: () => void,
  opts: ListenOptions = {},
): ListenSession {
  let ended = false;
  let finishing = false;
  let heardSpeech = false;
  const openedAt = Date.now();
  let partialBusy = false;
  let partialJob: { stop: () => Promise<void> } | null = null;
  let partialPromise: Promise<void> | null = null;
  let finalJob: { stop: () => Promise<void> } | null = null;
  /** Reading begun at a short pause, in case that was the end. */
  let early: EarlyReading | null = null;
  const quickOpts = {
    maxThreads: 4,
    translate: false,
    beamSize: 1,
    bestOf: 1,
    temperature: 0,
    maxContext: 0,
  };
  const about = phoneFacts();

  /** The reading that counts: several weighed, with the names here in mind. */
  const readCarefully = async (path: string, onJob: (job: { stop: () => Promise<void> } | null) => void, stillWanted: () => boolean): Promise<string | null> => {
    const ctx = await ctxPromise;
    const phone = await about;
    if (!stillWanted()) return null;
    const language = whisperLanguage(settings, phone.languages);
    const hint = opts.longNote || (language !== 'en' && language !== 'auto') ? '' : listenHint({ apps: phone.apps, people: phone.close });
    const careful = {
      ...quickOpts,
      ...(opts.longNote ? null : { beamSize: 5 }),
      // A hint is only read when the model may look back.
      ...(hint ? { prompt: hint, maxContext: 224 } : null),
    };
    const read = async (options: Record<string, unknown>) => {
      const job = ctx.transcribe(path, options);
      onJob(job);
      try {
        return await job.promise;
      } finally {
        onJob(null);
      }
    };
    let res = await read({ ...careful, language });
    if (!stillWanted()) return null;
    const again = retryLanguage(language, res.language, phone.languages);
    if (again) res = await read({ ...careful, language: again });
    if (!stillWanted()) return null;
    let text = cleanTranscript(res.result ?? '');
    if (hint && isHintEcho(text, hint)) {
      res = await read({ ...quickOpts, language: again ?? language });
      text = cleanTranscript(res.result ?? '');
    }
    return stillWanted() ? text : null;
  };

  const readEarly = () => {
    if (ended || finishing || early || opts.longNote) return;
    const mine: EarlyReading = { dropped: false, job: null, text: Promise.resolve(null), coversMs: 0 };
    const wanted = () => !ended && !mine.dropped;
    early = mine;
    // The microphone stays open until this is read: it ends no later than it
    // would have, and someone who goes on speaking is still heard.
    let wait = SILENCE_MS;
    VoiceIO.setSilence?.(READING_SILENCE_MS).catch(() => {});
    mine.text = (async () => {
      try {
        // One reading at a time: the live preview makes way.
        await partialJob?.stop().catch(() => {});
        await partialPromise?.catch(() => {});
        if (!wanted()) return null;
        const snap = await VoiceIO.snapshotRecording();
        if (!wanted() || snap.durationMs < 600) return null;
        mine.coversMs = snap.durationMs;
        const text = await readCarefully(snap.path, job => { mine.job = job; }, wanted);
        if (text && wanted() && !finishing) {
          cb.onPartial?.(text);
          if (leftHanging(text)) wait = UNFINISHED_SILENCE_MS;
        }
        return text;
      } catch {
        return null;
      } finally {
        if (wanted() && !finishing) VoiceIO.setSilence?.(wait).catch(() => {});
      }
    })();
  };

  /** Speaking again: what was read so far is only the beginning. */
  const dropEarly = () => {
    const old = early;
    if (!old || finishing) return;
    old.dropped = true;
    old.job?.stop().catch(() => {});
    VoiceIO.setSilence?.(SILENCE_MS).catch(() => {});
    old.text.finally(() => {
      if (early === old) early = null;
    });
  };

  let startPromise: Promise<boolean> | null = null;
  const ctxPromise = getWhisper(modelPath);

  cb.onEngine?.('Offline · Whisper', true);

  const cleanup = () => {
    if (ended) return;
    ended = true;
    clearInterval(partialTimer);
    unsub();
    onRelease?.();
  };

  ctxPromise.catch(err => {
    if (ended || finishing) return;
    cleanup();
    VoiceIO.cancelRecording().catch(() => {});
    cb.onError?.(
      err instanceof Error && err.message && !/cancelled/i.test(err.message)
        ? 'Could not load the Whisper voice model. Try re-downloading it in Voice settings.'
        : 'Could not load the Whisper voice model.',
      'transcribe',
    );
    cb.onState?.('idle');
  });

  const finish = () => {
    if (ended || finishing) return;
    finishing = true;
    clearInterval(partialTimer);
    cb.onState?.('transcribing');
    (async () => {
      try {
        if (startPromise) {
          await startPromise.catch(() => {});
          if (ended) return;
        }
        if (partialJob) {
          await partialJob.stop().catch(() => {});
          partialJob = null;
        }
        if (partialPromise) {
          await partialPromise.catch(() => {});
          if (ended) return;
        }
        const take = await VoiceIO.stopRecording();
        if (ended) return;
        if (take.durationMs < 400) {
          cleanup();
          cb.onError?.('That was too short. Try again.', 'no_speech');
          cb.onState?.('idle');
          return;
        }
        // Read already, while waiting to be sure this was the end. When only a
        // tap ends it, something said softly after the pause may be missing.
        let text = await (early?.text ?? null);
        if (early && !settings.sendOnPause && take.durationMs - early.coversMs > 1500) text = null;
        if (ended) return;
        for (let i = 0; i < 40 && partialBusy; i += 1) {
          await new Promise<void>(r => setTimeout(r, 50));
          if (ended) return;
        }
        if (text === null) text = await readCarefully(take.path, job => { finalJob = job; }, () => !ended);
        finalJob = null;
        if (ended) return;
        const names = await about;
        if (ended) return;
        cleanup();
        if (text) {
          cb.onFinal(opts.longNote ? text : hearRight([text], names));
        } else {
          cb.onError?.('I didn’t catch that. Try again.', 'no_speech');
        }
      } catch (err) {
        finalJob = null;
        if (ended) return;
        cleanup();
        cb.onError?.(
          err instanceof Error ? err.message : 'Could not turn speech into text.',
          'transcribe',
        );
      }
      cb.onState?.('idle');
    })();
  };

  const cancel = () => {
    if (ended) return;
    cleanup();
    partialJob?.stop().catch(() => {});
    partialJob = null;
    finalJob?.stop().catch(() => {});
    finalJob = null;
    if (early) {
      early.dropped = true;
      early.job?.stop().catch(() => {});
    }
    VoiceIO.cancelRecording().catch(() => {});
    cb.onState?.('idle');
  };

  const unsub = VoiceIO.subscribe((ev: VoiceIOEvent) => {
    if (ended) return;
    if (ev.type === 'level') {
      cb.onLevel?.(ev.level, ev.speaking);
    } else if (ev.type === 'speech_start') {
      heardSpeech = true;
    } else if (ev.type === 'pause') {
      readEarly();
    } else if (ev.type === 'resumed') {
      dropEarly();
    } else if (ev.type === 'stt_error') {
      cleanup();
      VoiceIO.cancelRecording().catch(() => {});
      cb.onError?.(ev.error || 'Microphone error. Try again.', 'audio');
      cb.onState?.('idle');
    } else if (ev.type === 'autostop') {
      if (ev.reason === 'no_speech') {
        cleanup();
        VoiceIO.cancelRecording().catch(() => {});
        cb.onError?.('I didn’t hear anything. Try again.', 'no_speech');
        cb.onState?.('idle');
      } else {
        finish();
      }
    }
  });

  const partialTimer = setInterval(() => {
    if (ended || finishing || partialBusy || early || !heardSpeech) return;
    // Previews only cover the first seconds; don't keep copying a long note.
    if (opts.longNote && Date.now() - openedAt > 14000) return;
    partialBusy = true;
    const run = (async () => {
      try {
        const ctx = await ctxPromise;
        if (ended || finishing) return;
        const snap = await VoiceIO.snapshotRecording();
        if (ended || finishing || early || snap.durationMs < 600 || snap.durationMs > 12000) return;
        const job = ctx.transcribe(snap.path, { ...quickOpts, language: whisperLanguage(settings, facts.languages) });
        partialJob = job;
        const res = await job.promise;
        partialJob = null;
        const text = cleanTranscript(res.result ?? '');
        if (!ended && !finishing && !early && text) cb.onPartial?.(text);
      } catch {
        // A failed preview is fine; the final pass is what counts.
      } finally {
        partialJob = null;
        partialBusy = false;
        partialPromise = null;
      }
    })();
    partialPromise = run;
  }, 2000);

  startPromise = VoiceIO.startRecording({
    silenceMs: SILENCE_MS,
    maxMs: opts.longNote ? LONG_NOTE_MS : 30000,
    autoStop: opts.longNote ? false : settings.sendOnPause,
  });
  startPromise
    .then(() => {
      if (!ended && !finishing) cb.onState?.('listening');
    })
    .catch(err => {
      if (ended) return;
      cleanup();
      const msg = err instanceof Error ? err.message : 'Microphone failed.';
      const kind: ListenErrorKind = /permission/i.test(msg) ? 'permission' : 'audio';
      cb.onError?.(msg, kind);
      cb.onState?.('idle');
    });

  return { finish, cancel };
}

function startSystemSession(
  settings: VoiceSettings,
  cb: ListenCallbacks,
  onRelease?: () => void,
  opts: ListenOptions = {},
): ListenSession {
  let ended = false;
  let finishing = false;
  let lastText = '';
  phoneFacts().catch(() => {});
  // The phone's recognizer stops at every pause. A long note starts it again
  // and joins the pieces until the user taps done.
  const openedAt = Date.now();
  const pieces: string[] = [];
  let quietRuns = 0;
  let restartTimer: ReturnType<typeof setTimeout> | null = null;
  const heard = () => joinSpoken([...pieces, lastText]);
  const keepGoing = (text: string): boolean => {
    if (!opts.longNote || finishing) return false;
    if (text) pieces.push(text);
    lastText = '';
    quietRuns = text ? 0 : quietRuns + 1;
    if (quietRuns >= 3 || Date.now() - openedAt > LONG_NOTE_MS) return false;
    if (startTimer) {
      clearTimeout(startTimer);
      startTimer = null;
    }
    restartTimer = setTimeout(() => {
      restartTimer = null;
      if (!ended && !finishing) begin();
    }, 120);
    return true;
  };
  let startTimer: ReturnType<typeof setTimeout> | null = null;
  let finishTimer: ReturnType<typeof setTimeout> | null = null;

  const clearTimers = () => {
    if (restartTimer) {
      clearTimeout(restartTimer);
      restartTimer = null;
    }
    if (startTimer) {
      clearTimeout(startTimer);
      startTimer = null;
    }
    if (finishTimer) {
      clearTimeout(finishTimer);
      finishTimer = null;
    }
  };

  const cleanup = () => {
    if (ended) return;
    ended = true;
    clearTimers();
    unsub();
    onRelease?.();
  };

  const unsub = VoiceIO.subscribe((ev: VoiceIOEvent) => {
    if (ended) return;
    switch (ev.type) {
      case 'ready':
      case 'speech_start':
        if (startTimer) {
          clearTimeout(startTimer);
          startTimer = null;
        }
        break;
      case 'level':
        cb.onLevel?.(ev.level, ev.speaking);
        break;
      case 'stt_partial':
        if (startTimer) {
          clearTimeout(startTimer);
          startTimer = null;
        }
        if (ev.text) {
          lastText = ev.text;
          cb.onPartial?.(heard());
        }
        break;
      case 'stt_final':
        if (keepGoing(ev.text || lastText)) break;
        if (ev.text && !(opts.longNote && !finishing)) {
          lastText = hearRight(ev.guesses?.length ? ev.guesses : [ev.text], facts);
        }
        cleanup();
        cb.onState?.('idle');
        if (heard()) {
          cb.onFinal(heard());
        } else {
          cb.onError?.('I didn’t catch that. Try again.', 'no_speech');
        }
        break;
      case 'stt_error': {
        // 6 and 7: a pause with nothing said.
        if ((ev.code === 6 || ev.code === 7) && keepGoing(lastText)) break;
        cleanup();
        cb.onState?.('idle');
        if (heard()) {
          cb.onFinal(heard());
        } else {
          const info = speechErrorInfo(ev.code);
          cb.onError?.(info.message, info.kind);
        }
        break;
      }
      case 'stt_fallback':
        cb.onEngine?.('Phone · English (US) only', true);
        break;
      default:
        break;
    }
  });

  const begin = () => VoiceIO.startSystemRecognition(settings.language, true)
    .then(res => {
      if (ended) {
        VoiceIO.cancelSystemRecognition().catch(() => {});
        return;
      }
      cb.onEngine?.(
        res.onDevice ? 'Phone · on-device' : 'Phone recognizer',
        res.onDevice,
      );
      cb.onState?.('listening');
      startTimer = setTimeout(() => {
        if (ended || finishing) return;
        cleanup();
        VoiceIO.cancelSystemRecognition().catch(() => {});
        if (heard()) cb.onFinal(heard());
        else cb.onError?.('The speech recognizer did not respond. Try again.', 'audio');
        cb.onState?.('idle');
      }, 10000);
    })
    .catch(err => {
      if (ended) return;
      cleanup();
      if (heard()) {
        cb.onFinal(heard());
        cb.onState?.('idle');
        return;
      }
      const msg = err instanceof Error ? err.message : 'Speech recognizer unavailable.';
      const kind: ListenErrorKind =
        err?.code === 'STT_PRIVATE_ONLY' || /offline|Whisper/i.test(msg)
          ? 'unavailable'
          : err?.code === 'AUDIO_PERMISSION' || /permission/i.test(msg)
            ? 'permission'
            : 'audio';
      cb.onError?.(msg, kind);
      cb.onState?.('idle');
    });

  begin();

  const finalizeFromTimeout = () => {
    if (ended) return;
    cleanup();
    VoiceIO.cancelSystemRecognition().catch(() => {});
    cb.onState?.('idle');
    if (heard()) {
      cb.onFinal(heard());
    } else {
      cb.onError?.('I didn’t hear anything. Try again.', 'no_speech');
    }
  };

  return {
    finish: () => {
      if (ended || finishing) return;
      finishing = true;
      clearTimers();
      cb.onState?.('transcribing');
      finishTimer = setTimeout(finalizeFromTimeout, 2500);
      VoiceIO.stopSystemRecognition()
        .then(stopped => {
          if (!ended && stopped === false) {
            finalizeFromTimeout();
          }
        })
        .catch(() => {
          finalizeFromTimeout();
        });
    },
    cancel: () => {
      if (ended) return;
      cleanup();
      VoiceIO.cancelSystemRecognition().catch(() => {});
      cb.onState?.('idle');
    },
  };
}

// ---------------------------------------------------------------- speaking

/**
 * Android's speech error codes in plain words. Only a missing language or
 * recognizer needs Whisper; most errors just need another try.
 */
export function speechErrorInfo(code: number | undefined): {
  message: string;
  kind: ListenErrorKind;
} {
  switch (code) {
    case 6: // speech timeout
    case 7: // no match
      return {
        message: 'I didn’t hear anything. Tap to try again.',
        kind: 'no_speech',
      };
    case 9:
      return {
        message: 'Dex needs the microphone. Allow it in Phone access & safety.',
        kind: 'permission',
      };
    case 1: // network timeout
    case 2: // network
    case 4: // server
      return {
        message: 'The recognizer stopped. Tap to try again.',
        kind: 'audio',
      };
    case 3: // audio
    case 5: // client
    case 8: // busy
    case 11: // server disconnected
      return {
        message: 'I couldn’t hear you clearly. Tap to try again.',
        kind: 'audio',
      };
    case 12: // language not supported
    case 13: // language unavailable
      return {
        message: 'This phone can’t recognise your language offline. Download Whisper in Voice settings.',
        kind: 'unavailable',
      };
    default:
      return {
        message: 'I couldn’t hear that. Tap to try again, or download Whisper in Voice settings.',
        kind: 'unknown',
      };
  }
}

export function speechErrorText(code: number | undefined): string {
  return speechErrorInfo(code).message;
}

/** "9876543210" → "9 8 7 6 5, 4 3 2 1 0": one digit at a time, with a short pause between groups. */
function digitsAloud(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  const plus = raw.trim().startsWith('+');
  const groups: string[] = [];
  let rest = digits;
  if (digits.length > 10) {
    // The country code (or leading 0) first, then the ten digits.
    groups.push(digits.slice(0, digits.length - 10));
    rest = digits.slice(-10);
  }
  if (rest.length === 10) groups.push(rest.slice(0, 5), rest.slice(5));
  else groups.push(rest);
  return (plus ? 'plus ' : '') + groups.map(g => g.split('').join(' ')).join(', ');
}

const PHONE_NUMBER_RE = new RegExp(
  [
    '\\+\\d(?:[ -]?\\d){7,14}', // +91 98765 43210
    '\\d{10,15}', // 9876543210
    '\\d{5}[ -]\\d{5}', // 98765 43210
    '1[89]00[ -]\\d{3}[ -]\\d{3,4}', // 1800 425 3800
    '\\d{3}[ -]\\d{3}[ -]\\d{4}', // 987-654-3210
    '0\\d{2,4}[ -]\\d{6,8}', // 040 23456789
  ].join('|'),
  'g',
);
const CODE_RE = /\b(OTP|code|PIN|passcode|pincode)\b([^\d\n.]{0,25})(\d{4,8})\b(?![.,]\d)/gi;

/** Phone numbers and codes are read digit by digit, never as "nine billion…". Amounts are left alone. */
export function numbersAloud(text: string): string {
  return text
    .replace(PHONE_NUMBER_RE, (match: string, offset: number, all: string) => {
      const before = all.slice(Math.max(0, offset - 6), offset);
      const after = all.slice(offset + match.length, offset + match.length + 2);
      const partOfNumber = /[\d.,]$/.test(before) && /\d[.,]?$/.test(before);
      if (partOfNumber || /^(?:\d|[.,]\d)/.test(after)) return match;
      if (/(?:[₹$€£]|\bRs\.?|\bINR|\bUSD)\s*$/i.test(before)) return match;
      return digitsAloud(match);
    })
    .replace(CODE_RE, (match: string, word: string, gap: string, code: string) =>
      /[₹$€£]|\bRs\b|\bINR\b/i.test(gap) ? match : `${word}${gap}${code.split('').join(' ')}`,
    );
}

/** Removes markdown, emoji and symbols that sound bad when read aloud. */
export function speakableText(text: string): string {
  // Drops thinking notes, code, links and Markdown symbols first.
  const clean = markdownToSpeech(text)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#>|~]/g, '')
    .replace(/\[(.*?)\]\((.*?)\)/g, '$1')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\s*[•·]\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
  return numbersAloud(clean);
}

const STREAM_ABBREV_RE =
  /(?:\b(?:Dr|Mr|Mrs|Ms|Prof|Sr|Jr|St|Rs|vs|etc|No|approx|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\.|(?:e\.g|i\.e|a\.m|p\.m)\.|(?:^|\s)[A-Z]\.)$/i;

/**
 * Splits streamed text at safe sentence/paragraph boundaries without breaking
 * decimals, abbreviations, numbered list markers, code fences, or links.
 */
export function extractReadySentences(
  fullText: string,
  consumedLen: number,
  isFinal: boolean,
): { sentences: string[]; nextConsumedLen: number } {
  let start = Math.max(0, Math.min(consumedLen, fullText.length));
  if (start >= fullText.length) {
    return { sentences: [], nextConsumedLen: fullText.length };
  }

  const sentences: string[] = [];

  for (let i = start; i < fullText.length; i += 1) {
    const ch = fullText[i];
    const minLen = start === 0 && sentences.length === 0 ? 18 : 28;

    let boundaryEnd = -1;
    if (ch === '\n') {
      const seg = fullText.slice(start, i).trim();
      const isDoubleBreak = fullText[i + 1] === '\n';
      if (seg.length >= (isDoubleBreak ? 18 : Math.max(minLen, 20))) {
        boundaryEnd = i + 1;
      }
    } else if (ch === '.' || ch === '!' || ch === '?' || ch === '।') {
      const next = fullText[i + 1] ?? '';
      const atEnd = i + 1 === fullText.length;
      // While still streaming, wait for trailing whitespace so decimals, ellipses,
      // and abbreviations are never split mid-token.
      if (!(/\s/.test(next) || (isFinal && atEnd))) {
        continue;
      }
      if (ch === '.') {
        if (next === '.' || (i > 0 && fullText[i - 1] === '.')) continue;
        const lineStart = Math.max(start, fullText.lastIndexOf('\n', i) + 1);
        if (/^\s*\d+$/.test(fullText.slice(lineStart, i))) continue;
        const upToDot = fullText.slice(start, i + 1);
        if (STREAM_ABBREV_RE.test(upToDot)) continue;
      }
      const seg = fullText.slice(start, i + 1).trim();
      if (seg.length >= minLen) {
        boundaryEnd = i + 1;
      }
    }

    if (boundaryEnd === -1) continue;

    // Wait if inside an unclosed code fence or unclosed markdown link while streaming.
    if (!isFinal) {
      const prefix = fullText.slice(0, boundaryEnd);
      const fenceCount = prefix.match(/```/g)?.length ?? 0;
      if (fenceCount % 2 === 1) continue;

      const tailSeg = fullText.slice(start, boundaryEnd);
      const lastOpen = tailSeg.lastIndexOf('[');
      if (lastOpen !== -1) {
        const afterOpen = tailSeg.slice(lastOpen + 1);
        const closeBracket = afterOpen.indexOf(']');
        if (closeBracket === -1) continue;
        const afterClose = afterOpen.slice(closeBracket + 1);
        if (/^\s*\(/.test(afterClose) && afterClose.indexOf(')') === -1) continue;
      }
    }

    const ready = fullText.slice(start, boundaryEnd).trim();
    if (ready) {
      sentences.push(ready);
    }
    start = boundaryEnd;
    while (start < fullText.length && /\s/.test(fullText[start])) {
      start += 1;
    }
    i = start - 1;
  }

  if (isFinal) {
    const tail = fullText.slice(start).trim();
    if (tail) {
      sentences.push(tail);
    }
    return { sentences, nextConsumedLen: fullText.length };
  }

  return { sentences, nextConsumedLen: start };
}

/** A reply in Telugu needs a Telugu voice, whatever the usual one is. */
const tagFor = (text: string): string | undefined => langOf(langIn(text))?.tag;

export interface SpeakCallbacks {
  onStart?: () => void;
  onRange?: (start: number, end: number) => void;
  onDone?: (interrupted: boolean) => void;
}

export interface StreamingSpeakCallbacks {
  onStart?: () => void;
  onUpdate?: (spokenText: string, spokenEnd: number) => void;
  onDone?: (interrupted: boolean) => void;
}

export interface StreamingSpeaker {
  push: (rawText: string) => void;
  finish: (finalRawText: string) => void;
  stop: () => void;
  hasStarted: () => boolean;
}

let utteranceCounter = 0;

export function createStreamingSpeaker(
  settings: Pick<VoiceSettings, 'speechRate' | 'voiceName'>,
  cb: StreamingSpeakCallbacks = {},
): StreamingSpeaker {
  let rawConsumed = 0;
  let rawPrefix = '';
  let spokenText = '';
  let spokenEnd = 0;
  let hasQueuedAny = false;
  let started = false;
  let inputFinished = false;
  let done = false;
  const inFlight = new Map<string, { baseOffset: number; length: number }>();

  const complete = (interrupted: boolean) => {
    if (done) return;
    done = true;
    unsub();
    inFlight.clear();
    cb.onDone?.(interrupted);
  };

  const unsub = VoiceIO.subscribe((ev: VoiceIOEvent) => {
    if (done || !('utteranceId' in ev)) return;
    const meta = inFlight.get(ev.utteranceId);
    if (!meta) return;
    if (ev.type === 'tts_start') {
      if (!started) {
        started = true;
        cb.onStart?.();
      }
    } else if (ev.type === 'tts_range') {
      const nextEnd = meta.baseOffset + ev.end;
      if (nextEnd > spokenEnd) {
        spokenEnd = nextEnd;
        cb.onUpdate?.(spokenText, spokenEnd);
      }
    } else if (ev.type === 'tts_done' || ev.type === 'tts_error') {
      inFlight.delete(ev.utteranceId);
      spokenEnd = Math.max(spokenEnd, meta.baseOffset + meta.length);
      cb.onUpdate?.(spokenText, spokenEnd);
      if (ev.type === 'tts_done' && ev.interrupted) {
        complete(true);
      } else if (inputFinished && inFlight.size === 0) {
        complete(false);
      }
    }
  });

  const enqueueChunk = (rawChunk: string) => {
    if (done) return;
    const clean = speakableText(rawChunk);
    if (!clean) return;
    const baseOffset = spokenText.length ? spokenText.length + 1 : 0;
    spokenText = spokenText ? `${spokenText} ${clean}` : clean;
    utteranceCounter += 1;
    const utteranceId = `ma_s_${Date.now()}_${utteranceCounter}`;
    inFlight.set(utteranceId, { baseOffset, length: clean.length });
    const queue = hasQueuedAny;
    hasQueuedAny = true;
    cb.onUpdate?.(spokenText, spokenEnd);

    VoiceIO.speak(clean, {
      rate: settings.speechRate,
      voiceName: settings.voiceName,
      utteranceId,
      queue,
      language: tagFor(clean),
    })
      .then(ok => {
        if (done) return;
        if (!ok && inFlight.delete(utteranceId)) {
          spokenEnd = Math.max(spokenEnd, baseOffset + clean.length);
          cb.onUpdate?.(spokenText, spokenEnd);
          if (inputFinished && inFlight.size === 0) {
            complete(false);
          }
        }
      })
      .catch(() => {
        if (done) return;
        if (inFlight.delete(utteranceId)) {
          spokenEnd = Math.max(spokenEnd, baseOffset + clean.length);
          cb.onUpdate?.(spokenText, spokenEnd);
          if (inputFinished && inFlight.size === 0) {
            complete(false);
          }
        }
      });
  };

  const ingest = (rawText: string, isFinal: boolean) => {
    if (done) return;
    const answerText = splitThinking(rawText).answer;
    if (rawPrefix && !answerText.startsWith(rawPrefix)) {
      rawConsumed = 0;
      rawPrefix = '';
    }
    const { sentences, nextConsumedLen } = extractReadySentences(
      answerText,
      rawConsumed,
      isFinal,
    );
    rawConsumed = nextConsumedLen;
    rawPrefix = answerText.slice(0, nextConsumedLen);
    for (const s of sentences) {
      enqueueChunk(s);
    }
  };

  return {
    push: (rawText: string) => {
      if (done || inputFinished) return;
      ingest(rawText, false);
    },
    finish: (finalRawText: string) => {
      if (done || inputFinished) return;
      inputFinished = true;
      ingest(finalRawText, true);
      if (inFlight.size === 0 && !done) {
        setTimeout(() => {
          complete(false);
        }, 0);
      }
    },
    stop: () => {
      if (done) return;
      VoiceIO.stopSpeaking().catch(() => {});
      complete(true);
    },
    hasStarted: () => started,
  };
}

export function speak(
  text: string,
  settings: Pick<VoiceSettings, 'speechRate' | 'voiceName'>,
  cb: SpeakCallbacks = {},
): { spoken: string; stop: () => void } {
  const spoken = speakableText(text);
  utteranceCounter += 1;
  const utteranceId = `ma_${Date.now()}_${utteranceCounter}`;
  let finished = false;
  const finish = (interrupted: boolean) => {
    if (finished) return;
    finished = true;
    unsub();
    cb.onDone?.(interrupted);
  };
  const unsub = VoiceIO.subscribe((ev: VoiceIOEvent) => {
    if (!('utteranceId' in ev) || ev.utteranceId !== utteranceId) return;
    if (ev.type === 'tts_start') cb.onStart?.();
    else if (ev.type === 'tts_range') cb.onRange?.(ev.start, ev.end);
    else if (ev.type === 'tts_done' || ev.type === 'tts_error') {
      finish(ev.type === 'tts_done' ? !!ev.interrupted : true);
    }
  });
  if (!spoken) {
    unsub();
    setTimeout(() => {
      if (!finished) {
        finished = true;
        cb.onDone?.(false);
      }
    }, 0);
    return {
      spoken,
      stop: () => {
        finished = true;
      },
    };
  }
  VoiceIO.speak(spoken, {
    rate: settings.speechRate,
    voiceName: settings.voiceName,
    utteranceId,
    language: tagFor(spoken),
  })
    .then(ok => {
      if (!ok) finish(false);
    })
    .catch(() => {
      finish(true);
    });
  return {
    spoken,
    stop: () => {
      VoiceIO.stopSpeaking().catch(() => {});
      finish(true);
    },
  };
}
