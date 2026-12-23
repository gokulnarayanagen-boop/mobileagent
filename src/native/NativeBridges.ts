/**
 * Thin typed wrappers for the newer native modules: VoiceIO (recording,
 * phone recognizer, TTS), Plans (reminders + calendar) and AppLaunch
 * (assistant panel, share target, floating bubble). Each degrades to a
 * harmless no-op off Android so tests and previews keep working.
 */
import {
  DeviceEventEmitter,
  NativeModules,
  Platform,
  type EmitterSubscription,
} from 'react-native';
import type { CalendarEventItem, ReminderItem } from '../types/ui';
import type { PickedFile } from './Files';

const isAndroid = Platform.OS === 'android';
const VoiceIONative = isAndroid ? NativeModules.VoiceIO : undefined;
const PlansNative = isAndroid ? NativeModules.Plans : undefined;
const LaunchNative = isAndroid ? NativeModules.AppLaunch : undefined;
const ModelNative = isAndroid ? NativeModules.ModelManager : undefined;

export type VoiceIOEvent =
  | { type: 'level'; level: number; speaking: boolean; elapsedMs?: number }
  | { type: 'speech_start' | 'speech_end' | 'ready' }
  /** A short silence that may be the end, and speech again after it. */
  | { type: 'pause' | 'resumed' }
  | { type: 'stt_fallback'; wanted: string; using: string }
  | { type: 'autostop'; reason: 'pause' | 'max' | 'no_speech' }
  | { type: 'stt_partial' | 'stt_final'; text: string; guesses?: string[] }
  | { type: 'stt_error'; code: number; error: string }
  | { type: 'tts_start' | 'tts_error'; utteranceId: string }
  | { type: 'tts_done'; utteranceId: string; interrupted?: boolean }
  | { type: 'tts_range'; utteranceId: string; start: number; end: number };

export interface TtsVoice {
  name: string;
  locale: string;
  language: string;
  quality: number;
  offline: boolean;
}

function listen<T>(event: string, cb: (ev: T) => void): () => void {
  const sub: EmitterSubscription = DeviceEventEmitter.addListener(event, cb);
  return () => sub.remove();
}

export const VoiceIO = {
  isAvailable: () => Boolean(VoiceIONative),
  subscribe: (cb: (ev: VoiceIOEvent) => void) => listen('VoiceIOEvent', cb),

  startRecording(opts: {
    silenceMs?: number;
    maxMs?: number;
    autoStop?: boolean;
  }): Promise<boolean> {
    if (!VoiceIONative) return Promise.reject(new Error('No microphone'));
    return VoiceIONative.startRecording(opts);
  },
  stopRecording(): Promise<{ path: string; durationMs: number }> {
    if (!VoiceIONative) return Promise.reject(new Error('No microphone'));
    return VoiceIONative.stopRecording();
  },
  snapshotRecording(): Promise<{ path: string; durationMs: number }> {
    if (!VoiceIONative) return Promise.reject(new Error('No microphone'));
    return VoiceIONative.snapshotRecording();
  },
  /** A shared voice note (Opus, M4A, MP3…) as a WAV Whisper can read. */
  decodeVoiceNote(
    path: string,
    maxMs: number,
  ): Promise<{ path: string; durationMs: number; cut: boolean }> {
    if (!VoiceIONative?.decodeVoiceNote) {
      return Promise.reject(new Error('Voice notes need the Android app.'));
    }
    return VoiceIONative.decodeVoiceNote(path, maxMs);
  },
  /** Deletes the recordings left from listening. */
  clearRecordings(): Promise<boolean> {
    return VoiceIONative?.clearRecordings ? VoiceIONative.clearRecordings() : Promise.resolve(true);
  },
  cancelRecording(): Promise<boolean> {
    return VoiceIONative ? VoiceIONative.cancelRecording() : Promise.resolve(true);
  },

  recognitionSupport(): Promise<{ onDevice: boolean; any: boolean }> {
    return VoiceIONative
      ? VoiceIONative.isOnDeviceRecognitionAvailable()
      : Promise.resolve({ onDevice: false, any: false });
  },
  /** Waits this long in silence before the recording counts as finished. */
  setSilence(ms: number): Promise<boolean> {
    return VoiceIONative?.setSilence ? VoiceIONative.setSilence(ms) : Promise.resolve(false);
  },
  /** Languages set on the phone ("en", "te"); empty when unknown. */
  phoneLanguages(): Promise<string[]> {
    return VoiceIONative?.phoneLanguages ? VoiceIONative.phoneLanguages() : Promise.resolve([]);
  },
  /** Whether the phone's own recogniser has the language it would use. */
  speechLanguageState(language: string): Promise<{ tag: string; state: 'ready' | 'downloading' | 'missing' | 'unknown' }> {
    return VoiceIONative?.speechLanguageState
      ? VoiceIONative.speechLanguageState(language)
      : Promise.resolve({ tag: language, state: 'unknown' });
  },
  downloadSpeechLanguage(tag: string): Promise<boolean> {
    return VoiceIONative?.downloadSpeechLanguage ? VoiceIONative.downloadSpeechLanguage(tag) : Promise.resolve(false);
  },
  /** Names to listen out for: installed apps, contacts. Stays on the phone. */
  setListenWords(words: string[]): Promise<boolean> {
    return VoiceIONative?.setListenWords
      ? VoiceIONative.setListenWords(words)
      : Promise.resolve(false);
  },
  startSystemRecognition(
    language: string,
    preferOffline: boolean,
  ): Promise<{ onDevice: boolean }> {
    if (!VoiceIONative) return Promise.reject(new Error('No recognizer'));
    return VoiceIONative.startSystemRecognition(language, preferOffline);
  },
  stopSystemRecognition(): Promise<boolean> {
    return VoiceIONative
      ? VoiceIONative.stopSystemRecognition()
      : Promise.resolve(true);
  },
  cancelSystemRecognition(): Promise<boolean> {
    return VoiceIONative
      ? VoiceIONative.cancelSystemRecognition()
      : Promise.resolve(true);
  },

  speak(
    text: string,
    opts: { rate?: number; pitch?: number; voiceName?: string; utteranceId?: string; queue?: boolean; language?: string },
  ): Promise<boolean> {
    return VoiceIONative ? VoiceIONative.speak(text, opts) : Promise.resolve(false);
  },
  /** Android's own page to add a voice for a language. */
  addVoices(): Promise<boolean> {
    return VoiceIONative?.addVoices ? VoiceIONative.addVoices() : Promise.resolve(false);
  },
  stopSpeaking(): Promise<boolean> {
    return VoiceIONative ? VoiceIONative.stopSpeaking() : Promise.resolve(true);
  },
  listVoices(): Promise<TtsVoice[]> {
    return VoiceIONative ? VoiceIONative.listVoices() : Promise.resolve([]);
  },
};

export interface ModelFileInfo {
  exists: boolean;
  path: string;
  sizeBytes: number;
}

export function getModelFile(fileName: string): Promise<ModelFileInfo> {
  if (!ModelNative?.getModelFile) {
    return Promise.resolve({ exists: false, path: '', sizeBytes: 0 });
  }
  return ModelNative.getModelFile(fileName);
}

export type PlansEvent = { type: 'done' | 'snoozed' | 'fired'; id: string };

export const PlansNativeApi = {
  isAvailable: () => Boolean(PlansNative),
  subscribe: (cb: (ev: PlansEvent) => void) => listen('PlansEvent', cb),

  scheduleReminder(r: ReminderItem): Promise<{ exact: boolean }> {
    if (!PlansNative) return Promise.resolve({ exact: false });
    return PlansNative.scheduleReminder({
      id: r.id,
      title: r.title,
      note: r.note ?? '',
      dueAt: r.dueAt,
      createdAt: r.createdAt,
      repeat: r.repeat ?? 'none',
      done: !!r.done,
      prompt: r.prompt ?? '',
    });
  },
  /** Shows a scheduled task's answer; tapping it opens that chat. */
  postTaskResult(id: string, title: string, body: string, sessionId: string): Promise<boolean> {
    return PlansNative
      ? PlansNative.postTaskResult(id, title, body, sessionId)
      : Promise.resolve(false);
  },
  cancelReminder(id: string): Promise<boolean> {
    return PlansNative ? PlansNative.cancelReminder(id) : Promise.resolve(true);
  },
  listReminders(): Promise<ReminderItem[]> {
    return PlansNative ? PlansNative.listReminders() : Promise.resolve([]);
  },
  canScheduleExactAlarms(): Promise<boolean> {
    return PlansNative
      ? PlansNative.canScheduleExactAlarms()
      : Promise.resolve(true);
  },
  getCalendarEvents(startMs: number, endMs: number): Promise<CalendarEventItem[]> {
    if (!PlansNative) return Promise.resolve([]);
    return PlansNative.getCalendarEvents(startMs, endMs);
  },
  addCalendarEvent(ev: {
    title: string;
    startAt: number;
    endAt?: number;
    allDay?: boolean;
    location?: string;
  }): Promise<{ id: string; startAt: number; endAt: number }> {
    if (!PlansNative) return Promise.reject(new Error('Calendar unavailable'));
    return PlansNative.addCalendarEvent(ev);
  },
  deleteCalendarEvent(id: string): Promise<boolean> {
    return PlansNative
      ? PlansNative.deleteCalendarEvent(id)
      : Promise.resolve(false);
  },
};

export interface LaunchPayload {
  prompt?: string;
  openSheet?: string;
  /** Open this chat (e.g. a scheduled task's answer). */
  openSession?: string;
  /** Photo or PDF shared directly to Dex from another app. */
  sharedFile?: PickedFile;
}

export interface ScreenSnapshot {
  packageName: string;
  appName: string;
  text: string;
  screenshotPath: string | null;
  screenshotWidth: number;
  screenshotHeight: number;
}

export const AppLaunch = {
  isAvailable: () => Boolean(LaunchNative),
  subscribe: (cb: (p: LaunchPayload) => void) => listen('LaunchIntentEvent', cb),
  consumeLaunchIntent(): Promise<LaunchPayload | null> {
    return LaunchNative
      ? LaunchNative.consumeLaunchIntent()
      : Promise.resolve(null);
  },
  consumeScreenSnapshot(): Promise<ScreenSnapshot | null> {
    return LaunchNative?.consumeScreenSnapshot
      ? LaunchNative.consumeScreenSnapshot()
      : Promise.resolve(null);
  },
  openMainApp(prompt?: string, openSheet?: string): Promise<boolean> {
    return LaunchNative
      ? LaunchNative.openMainApp(prompt ?? null, openSheet ?? null)
      : Promise.resolve(false);
  },
  openMainAppWithFile(prompt?: string, file?: PickedFile | null): Promise<boolean> {
    return LaunchNative
      ? LaunchNative.openMainAppWithFile(prompt ?? null, file ?? null)
      : Promise.resolve(false);
  },
  /** First screen drawn: the splash (orb) can go. */
  appReady(): void {
    LaunchNative?.appReady?.();
  },
  closeAssist(): Promise<boolean> {
    return LaunchNative ? LaunchNative.closeAssist() : Promise.resolve(true);
  },
  isDefaultAssistant(): Promise<boolean> {
    return LaunchNative
      ? LaunchNative.isDefaultAssistant()
      : Promise.resolve(false);
  },
  setBubbleEnabled(enabled: boolean): Promise<boolean> {
    return LaunchNative
      ? LaunchNative.setBubbleEnabled(enabled)
      : Promise.resolve(false);
  },
  isBubbleShowing(): Promise<boolean> {
    return LaunchNative
      ? LaunchNative.isBubbleShowing()
      : Promise.resolve(false);
  },
};
