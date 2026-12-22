import type { VoiceIOEvent } from '../src/native/NativeBridges';
import type { VoiceSettings } from '../src/types/ui';

type Listener = (ev: VoiceIOEvent) => void;

const listeners = new Set<Listener>();
const emitVoiceEvent = (ev: VoiceIOEvent) => {
  for (const cb of Array.from(listeners)) {
    cb(ev);
  }
};

const mockVoiceIO = {
  isAvailable: jest.fn(() => true),
  subscribe: jest.fn((cb: Listener) => {
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  }),
  startRecording: jest.fn((_opts: unknown) => Promise.resolve(true)),
  stopRecording: jest.fn(() => Promise.resolve({ path: '/tmp/take.wav', durationMs: 1200 })),
  snapshotRecording: jest.fn(() => Promise.resolve({ path: '/tmp/snap.wav', durationMs: 900 })),
  cancelRecording: jest.fn(() => Promise.resolve(true)),
  recognitionSupport: jest.fn(() => Promise.resolve({ onDevice: true, any: true })),
  startSystemRecognition: jest.fn((_lang: string, _pref: boolean) =>
    Promise.resolve({ onDevice: true }),
  ),
  stopSystemRecognition: jest.fn(() => Promise.resolve(true)),
  cancelSystemRecognition: jest.fn(() => Promise.resolve(true)),
  setSilence: jest.fn((_ms: number) => Promise.resolve(true)),
  phoneLanguages: jest.fn(() => Promise.resolve([] as string[])),
  setListenWords: jest.fn((_words: string[]) => Promise.resolve(true)),
  speak: jest.fn((_text: string, _opts: unknown) => Promise.resolve(true)),
  stopSpeaking: jest.fn(() => Promise.resolve(true)),
  listVoices: jest.fn(() => Promise.resolve([])),
};

const mockGetModelFile = jest.fn((_fileName: string) =>
  Promise.resolve({ exists: false, path: '', sizeBytes: 0 }),
);

const mockDeviceAgent = {
  getPermissionStatus: jest.fn(() => Promise.resolve({ recordAudio: true })),
  requestRuntimePermissions: jest.fn((_keys?: string[]) =>
    Promise.resolve({ recordAudio: true }),
  ),
  listInstalledApps: jest.fn(() => Promise.resolve([] as Array<{ label: string }>)),
  searchContacts: jest.fn((_q: string, _n?: number) => Promise.resolve([] as Array<{ name: string; phoneNumber: string }>)),
  getRecentNotifications: jest.fn(() => Promise.resolve([] as Array<{ title: string }>)),
};

const mockInitWhisper = jest.fn((_opts: unknown) => Promise.resolve({}));

jest.mock('../src/native/NativeBridges', () => ({
  VoiceIO: {
    isAvailable: () => mockVoiceIO.isAvailable(),
    subscribe: (cb: Listener) => mockVoiceIO.subscribe(cb),
    startRecording: (opts: unknown) => mockVoiceIO.startRecording(opts),
    stopRecording: () => mockVoiceIO.stopRecording(),
    snapshotRecording: () => mockVoiceIO.snapshotRecording(),
    cancelRecording: () => mockVoiceIO.cancelRecording(),
    recognitionSupport: () => mockVoiceIO.recognitionSupport(),
    startSystemRecognition: (lang: string, pref: boolean) =>
      mockVoiceIO.startSystemRecognition(lang, pref),
    stopSystemRecognition: () => mockVoiceIO.stopSystemRecognition(),
    cancelSystemRecognition: () => mockVoiceIO.cancelSystemRecognition(),
    setSilence: (ms: number) => mockVoiceIO.setSilence(ms),
    phoneLanguages: () => mockVoiceIO.phoneLanguages(),
    setListenWords: (words: string[]) => mockVoiceIO.setListenWords(words),
    speak: (text: string, opts: unknown) => mockVoiceIO.speak(text, opts),
    stopSpeaking: () => mockVoiceIO.stopSpeaking(),
    listVoices: () => mockVoiceIO.listVoices(),
  },
  getModelFile: (fileName: string) => mockGetModelFile(fileName),
}));

jest.mock('../src/native/DeviceAgent', () => ({
  DeviceAgent: {
    getPermissionStatus: () => mockDeviceAgent.getPermissionStatus(),
    requestRuntimePermissions: (keys?: string[]) =>
      mockDeviceAgent.requestRuntimePermissions(keys),
    listInstalledApps: () => mockDeviceAgent.listInstalledApps(),
    searchContacts: (q: string, n?: number) => mockDeviceAgent.searchContacts(q, n),
    getRecentNotifications: () => mockDeviceAgent.getRecentNotifications(),
  },
}));

jest.mock(
  'whisper.rn',
  () => ({
    initWhisper: (opts: unknown) => mockInitWhisper(opts),
  }),
  { virtual: true },
);

import {
  cleanTranscript,
  createStreamingSpeaker,
  DEFAULT_VOICE_SETTINGS,
  extractReadySentences,
  forgetPhoneFacts,
  releaseWhisper,
  speak,
  speechErrorInfo,
  speechErrorText,
  startListening,
  joinSpoken,
  speakableText,
  retryLanguage,
  whisperLanguage,
} from '../src/voice/VoiceService';

const flushMicrotasks = async (ticks = 6) => {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
};

describe('VoiceService', () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    listeners.clear();
    jest.clearAllMocks();
    mockVoiceIO.isAvailable.mockReturnValue(true);
    mockVoiceIO.startRecording.mockResolvedValue(true);
    mockVoiceIO.stopRecording.mockResolvedValue({ path: '/tmp/take.wav', durationMs: 1200 });
    mockVoiceIO.snapshotRecording.mockResolvedValue({ path: '/tmp/snap.wav', durationMs: 900 });
    mockVoiceIO.cancelRecording.mockResolvedValue(true);
    mockVoiceIO.startSystemRecognition.mockResolvedValue({ onDevice: true });
    mockVoiceIO.stopSystemRecognition.mockResolvedValue(true);
    mockVoiceIO.cancelSystemRecognition.mockResolvedValue(true);
    mockVoiceIO.speak.mockResolvedValue(true);
    mockGetModelFile.mockResolvedValue({ exists: false, path: '', sizeBytes: 0 });
    mockDeviceAgent.getPermissionStatus.mockResolvedValue({ recordAudio: true });
    mockDeviceAgent.requestRuntimePermissions.mockResolvedValue({ recordAudio: true });
    mockDeviceAgent.listInstalledApps.mockResolvedValue([]);
    mockDeviceAgent.searchContacts.mockResolvedValue([]);
    mockDeviceAgent.getRecentNotifications.mockResolvedValue([]);
    mockVoiceIO.phoneLanguages.mockResolvedValue([]);
    mockVoiceIO.setSilence.mockImplementation(() => Promise.resolve(true));
    forgetPhoneFacts();
    await releaseWhisper();
  });

  afterEach(async () => {
    await releaseWhisper();
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  describe('cleanTranscript', () => {
    test('strips Whisper tokens, brackets, parenthetical noise, and music notes', () => {
      expect(cleanTranscript('[BLANK_AUDIO]')).toBe('');
      expect(cleanTranscript('<|startoftranscript|><|en|> (music) ♪ la la ♪  call Amma ')).toBe(
        'call Amma',
      );
      expect(cleanTranscript('... , ! ?')).toBe('');
      expect(cleanTranscript('Thanks for watching.')).toBe('');
      expect(cleanTranscript('Subtitles by Amara.org')).toBe('');
      expect(cleanTranscript('*cough* set a 5 minute timer (keyboard clicking)')).toBe(
        'set a 5 minute timer',
      );
    });
  });

  describe('whisperLanguage', () => {
    test('handles auto, English variants with mixedLanguages, and non-English', () => {
      const base: VoiceSettings = { ...DEFAULT_VOICE_SETTINGS };
      expect(whisperLanguage({ ...base, language: 'auto', mixedLanguages: true })).toBe('auto');
      // Nothing to guess on a phone used only in English.
      expect(whisperLanguage({ ...base, language: 'auto' }, ['en'])).toBe('en');
      expect(whisperLanguage({ ...base, language: 'auto' }, ['en', 'te'])).toBe('auto');
      expect(whisperLanguage({ ...base, language: 'te-IN', mixedLanguages: false }, ['en'])).toBe('te');
      expect(whisperLanguage({ ...base, language: 'en-IN', mixedLanguages: true })).toBe('en');
      expect(whisperLanguage({ ...base, language: 'en-US', mixedLanguages: false })).toBe('en');
      expect(whisperLanguage({ ...base, language: 'hi-IN', mixedLanguages: true })).toBe('auto');
      expect(whisperLanguage({ ...base, language: 'hi-IN', mixedLanguages: false })).toBe('hi');
    });
  });

  test('phone numbers and codes are read digit by digit, amounts are not', () => {
    const num = '9 8 7 6 5, 4 3 2 1 0';
    expect(speakableText('📞 Calling Amma (9876543210).')).toBe(`Calling Amma (${num}).`);
    expect(speakableText('Call **98765 43210**?')).toBe(`Call ${num}?`);
    expect(speakableText('Call +91 98765 43210? Tap Call Now.')).toBe(`Call plus 9 1, ${num}? Tap Call Now.`);
    expect(speakableText('Call +919876543210?')).toBe(`Call plus 9 1, ${num}?`);
    expect(speakableText('Your OTP is 482913.')).toBe('Your OTP is 4 8 2 9 1 3.');
    expect(speakableText('You spent ₹12,34,567 this month.')).toBe('You spent ₹12,34,567 this month.');
    expect(speakableText('Revenue was Rs 98765432100.')).toBe('Revenue was Rs 98765432100.');
    expect(speakableText('Sensex is at 81234.56 on 2026-12-12.')).toBe('Sensex is at 81234.56 on 2026-12-12.');
  });

  test('a pause in the middle of a sentence does not split it', () => {
    expect(joinSpoken(['call mom', 'at 6 pm', 'buy milk'])).toBe('call mom at 6 pm, buy milk');
    expect(joinSpoken(['I need to', 'call the bank', 'tomorrow'])).toBe('I need to call the bank tomorrow');
    expect(joinSpoken(['buy milk', 'order dinner'])).toBe('buy milk, order dinner');
    expect(joinSpoken(['', 'pay rent', ''])).toBe('pay rent');
  });

  test('an unlikely language guess is read again in English; a chosen one never is', () => {
    expect(retryLanguage('auto', 'cy')).toBe('en');
    expect(retryLanguage('auto', 'ur')).toBe('hi');
    expect(retryLanguage('auto', 'te')).toBeNull();
    expect(retryLanguage('auto', 'en')).toBeNull();
    expect(retryLanguage('en', 'cy')).toBeNull();
    // With the phone's own languages known, only those are likely.
    expect(retryLanguage('auto', 'ta', ['en', 'te'])).toBe('en');
    expect(retryLanguage('auto', 'te', ['en', 'te'])).toBeNull();
  });

  describe('speechErrorInfo & speechErrorText', () => {
    test('maps error codes to kinds and preserves plain-language messages', () => {
      expect(speechErrorInfo(6).kind).toBe('no_speech');
      expect(speechErrorInfo(7)).toEqual({
        message: 'I didn’t hear anything. Tap to try again.',
        kind: 'no_speech',
      });
      expect(speechErrorInfo(9).kind).toBe('permission');
      expect(speechErrorInfo(12).kind).toBe('unavailable');
      expect(speechErrorText(13)).toContain('Download Whisper');
      expect(speechErrorInfo(8).kind).toBe('audio');
      expect(speechErrorText(8)).toContain('try again');
      expect(speechErrorInfo(999).kind).toBe('unknown');
    });
  });

  describe('startSystemSession', () => {
    const sysSettings: VoiceSettings = { ...DEFAULT_VOICE_SETTINGS, engine: 'system' };

    test('finish() timeout fallback delivers lastText or no_speech', async () => {
      const onFinal = jest.fn();
      const onError = jest.fn();
      const onState = jest.fn();
      const session = await startListening(sysSettings, { onFinal, onError, onState });
      await flushMicrotasks();

      emitVoiceEvent({ type: 'stt_partial', text: 'turn on flashlight' });
      session.finish();
      expect(onState).toHaveBeenCalledWith('transcribing');

      jest.advanceTimersByTime(2500);
      await flushMicrotasks();

      expect(onFinal).toHaveBeenCalledWith('turn on flashlight');
      expect(onError).not.toHaveBeenCalled();

      const onFinal2 = jest.fn();
      const onError2 = jest.fn();
      const session2 = await startListening(sysSettings, {
        onFinal: onFinal2,
        onError: onError2,
      });
      await flushMicrotasks();

      session2.finish();
      jest.advanceTimersByTime(2500);
      await flushMicrotasks();

      expect(onFinal2).not.toHaveBeenCalled();
      expect(onError2).toHaveBeenCalledWith(
        'I didn’t hear anything. Try again.',
        'no_speech',
      );
    });

    test('stopSystemRecognition() returning false resolves immediately', async () => {
      mockVoiceIO.stopSystemRecognition.mockResolvedValueOnce(false);
      const onFinal = jest.fn();
      const onError = jest.fn();
      const session = await startListening(sysSettings, { onFinal, onError });
      await flushMicrotasks();

      emitVoiceEvent({ type: 'stt_partial', text: 'check battery' });
      session.finish();
      await flushMicrotasks();

      expect(onFinal).toHaveBeenCalledWith('check battery');
      expect(onError).not.toHaveBeenCalled();
    });

    test('cancel() drops subsequent events and starting a second session cancels the first', async () => {
      const onFinal1 = jest.fn();
      const onError1 = jest.fn();
      const session1 = await startListening(sysSettings, {
        onFinal: onFinal1,
        onError: onError1,
      });
      await flushMicrotasks();

      session1.cancel();
      emitVoiceEvent({ type: 'stt_final', text: 'should be ignored' });
      expect(onFinal1).not.toHaveBeenCalled();

      const onFinal1b = jest.fn();
      await startListening(sysSettings, { onFinal: onFinal1b });
      await flushMicrotasks();

      const onFinal2 = jest.fn();
      await startListening(sysSettings, { onFinal: onFinal2 });
      await flushMicrotasks();

      expect(mockVoiceIO.cancelSystemRecognition).toHaveBeenCalled();
      emitVoiceEvent({ type: 'stt_final', text: 'second session' });
      expect(onFinal1b).not.toHaveBeenCalled();
      expect(onFinal2).toHaveBeenCalledWith('second session');
    });

    test('a long note keeps listening through pauses and joins the pieces', async () => {
      const onFinal = jest.fn();
      const session = await startListening(sysSettings, { onFinal }, { longNote: true });
      await flushMicrotasks();
      const before = mockVoiceIO.startSystemRecognition.mock.calls.length;
      emitVoiceEvent({ type: 'stt_final', text: 'call the bank' });
      expect(onFinal).not.toHaveBeenCalled();
      jest.advanceTimersByTime(200);
      await flushMicrotasks();
      expect(mockVoiceIO.startSystemRecognition.mock.calls.length).toBe(before + 1);
      emitVoiceEvent({ type: 'stt_error', code: 7 } as VoiceIOEvent);
      jest.advanceTimersByTime(200);
      await flushMicrotasks();
      emitVoiceEvent({ type: 'stt_partial', text: 'buy milk' });
      session.finish();
      emitVoiceEvent({ type: 'stt_final', text: 'buy milk' });
      expect(onFinal).toHaveBeenCalledTimes(1);
      expect(onFinal).toHaveBeenCalledWith('call the bank, buy milk');
    });

    test('STT_PRIVATE_ONLY rejection reports unavailable kind', async () => {
      mockVoiceIO.startSystemRecognition.mockRejectedValueOnce(
        Object.assign(new Error('This phone can’t recognise speech offline.'), {
          code: 'STT_PRIVATE_ONLY',
        }),
      );
      const onError = jest.fn();
      const onFinal = jest.fn();
      await startListening(sysSettings, { onFinal, onError });
      await flushMicrotasks();

      expect(onError).toHaveBeenCalledWith(
        'This phone can’t recognise speech offline.',
        'unavailable',
      );
    });
  });

  describe('startWhisperSession', () => {
    const whisperSettings: VoiceSettings = {
      ...DEFAULT_VOICE_SETTINGS,
      engine: 'whisper_base',
      sendOnPause: true,
    };

    beforeEach(() => {
      mockGetModelFile.mockResolvedValue({
        exists: true,
        path: '/data/models/ggml-base-q5_1.bin',
        sizeBytes: 60_000_000,
      });
    });

    test('finish() awaits active partial transcription without overlapping ctx.transcribe()', async () => {
      let resolvePartial!: (v: { result: string }) => void;
      let activeCalls = 0;
      let maxConcurrent = 0;
      const stopPartial = jest.fn(() => {
        resolvePartial({ result: 'partial text' });
        return Promise.resolve();
      });
      const mockCtx = {
        transcribe: jest.fn((path: string) => {
          activeCalls += 1;
          maxConcurrent = Math.max(maxConcurrent, activeCalls);
          if (path === '/tmp/snap.wav') {
            return {
              stop: stopPartial,
              promise: new Promise<{ result: string }>(res => {
                resolvePartial = res;
              }).finally(() => {
                activeCalls -= 1;
              }),
            };
          }
          return {
            stop: jest.fn(() => Promise.resolve()),
            promise: Promise.resolve({ result: 'call Amma' }).finally(() => {
              activeCalls -= 1;
            }),
          };
        }),
        release: jest.fn(() => Promise.resolve()),
      };
      mockInitWhisper.mockResolvedValue(mockCtx);

      const onFinal = jest.fn();
      const session = await startListening(whisperSettings, { onFinal });
      await flushMicrotasks();

      emitVoiceEvent({ type: 'speech_start' });
      jest.advanceTimersByTime(2000);
      await flushMicrotasks();

      expect(mockCtx.transcribe).toHaveBeenCalledTimes(1);
      session.finish();
      await flushMicrotasks(30);

      expect(stopPartial).toHaveBeenCalled();
      expect(maxConcurrent).toBe(1);
      expect(onFinal).toHaveBeenCalledWith('call Amma');
    });

    /** A Whisper that answers from a list, and remembers what it was asked. */
    const reader = (...answers: Array<string | { result: string; language?: string }>) => {
      const asked: Array<{ path: string; options: Record<string, unknown> }> = [];
      const stops: jest.Mock[] = [];
      const ctx = {
        transcribe: jest.fn((path: string, options: Record<string, unknown>) => {
          asked.push({ path, options });
          const next = answers.length > 1 ? answers.shift()! : answers[0];
          const stop = jest.fn(() => Promise.resolve());
          stops.push(stop);
          return { stop, promise: Promise.resolve(typeof next === 'string' ? { result: next, language: 'en' } : next) };
        }),
        release: jest.fn(() => Promise.resolve()),
      };
      mockInitWhisper.mockResolvedValue(ctx);
      return { asked, stops };
    };
    const speakThen = async (...events: VoiceIOEvent[]) => {
      for (const ev of events) {
        emitVoiceEvent(ev);
        await flushMicrotasks(40);
      }
    };

    test('reads at the first short pause, and does not read again when that was the end', async () => {
      const { asked } = reader('call Amma');
      const onFinal = jest.fn();
      const onPartial = jest.fn();
      await startListening(whisperSettings, { onFinal, onPartial });
      await flushMicrotasks(30);
      await speakThen({ type: 'speech_start' }, { type: 'pause' });
      expect(onPartial).toHaveBeenCalledWith('call Amma');
      await speakThen({ type: 'autostop', reason: 'pause' });
      expect(onFinal).toHaveBeenCalledWith('call Amma');
      expect(asked).toHaveLength(1);
      expect(asked[0].path).toBe('/tmp/snap.wav');
      expect(mockVoiceIO.stopRecording).toHaveBeenCalled();
    });

    test('going on speaking after the pause reads all of it', async () => {
      const { asked } = reader('remind me to', 'remind me to call the bank');
      const onFinal = jest.fn();
      await startListening(whisperSettings, { onFinal });
      await flushMicrotasks(30);
      await speakThen({ type: 'speech_start' }, { type: 'pause' }, { type: 'resumed' });
      await speakThen({ type: 'autostop', reason: 'pause' });
      expect(onFinal).toHaveBeenCalledWith('remind me to call the bank');
      expect(asked.map(a => a.path)).toEqual(['/tmp/snap.wav', '/tmp/take.wav']);
    });

    test('ended by a tap long after the pause: all of it is read again', async () => {
      const { asked } = reader('buy milk', 'buy milk and also bread');
      mockVoiceIO.stopRecording.mockResolvedValue({ path: '/tmp/take.wav', durationMs: 6000 });
      const onFinal = jest.fn();
      const session = await startListening({ ...whisperSettings, sendOnPause: false }, { onFinal });
      await flushMicrotasks(30);
      await speakThen({ type: 'speech_start' }, { type: 'pause' });
      session.finish();
      await flushMicrotasks(60);
      expect(asked.map(a => a.path)).toEqual(['/tmp/snap.wav', '/tmp/take.wav']);
      expect(onFinal).toHaveBeenCalledWith('buy milk and also bread');
    });

    const watchWaits = () => {
      const waits: number[] = [];
      mockVoiceIO.setSilence.mockImplementation((ms: number) => {
        waits.push(ms);
        return Promise.resolve(true);
      });
      return waits;
    };

    test('waits longer when the sentence stops halfway, and the microphone stays open while it reads', async () => {
      const waits = watchWaits();
      reader('remind me to');
      await startListening(whisperSettings, { onFinal: jest.fn() });
      await flushMicrotasks(30);
      await speakThen({ type: 'speech_start' }, { type: 'pause' });
      expect(waits).toEqual([5000, 2800]);
      await speakThen({ type: 'resumed' });
      expect(waits).toEqual([5000, 2800, 1300]);
    });

    test('a whole sentence ends after the usual pause', async () => {
      const waits = watchWaits();
      reader('call Amma');
      await startListening(whisperSettings, { onFinal: jest.fn() });
      await flushMicrotasks(30);
      await speakThen({ type: 'speech_start' }, { type: 'pause' });
      expect(waits).toEqual([5000, 1300]);
    });

    test('knows the names here: heard with them in mind, and put right by sound', async () => {
      forgetPhoneFacts();
      mockDeviceAgent.getPermissionStatus.mockResolvedValue({ recordAudio: true, contacts: true, notificationListener: true } as never);
      mockDeviceAgent.listInstalledApps.mockResolvedValue([{ label: 'Swiggy: Food Delivery' }, { label: 'Camera' }]);
      mockDeviceAgent.searchContacts.mockResolvedValue([{ name: 'Yugendher', phoneNumber: '+919800000004' }, { name: 'Bhavani', phoneNumber: '+919800000009' }]);
      mockDeviceAgent.getRecentNotifications.mockResolvedValue([{ title: 'Yugendher (2 messages)' }]);
      mockVoiceIO.phoneLanguages.mockResolvedValue(['en']);
      const { asked } = reader('Open Swidi.');
      const onFinal = jest.fn();
      const session = await startListening(whisperSettings, { onFinal });
      await flushMicrotasks(30);
      session.finish();
      await flushMicrotasks(60);
      expect(onFinal).toHaveBeenCalledWith('Open Swiggy');
      expect(asked[0].options.language).toBe('en');
      expect(asked[0].options.maxContext).toBe(224);
      // The person messaged lately, by name only.
      expect(asked[0].options.prompt).toContain('Yugendher');
      expect(asked[0].options.prompt).not.toContain('Bhavani');
      expect(asked[0].options.prompt).not.toMatch(/9800/);
    });

    test('contacts are not looked at, or asked for, without permission', async () => {
      forgetPhoneFacts();
      reader('call Amma');
      const session = await startListening(whisperSettings, { onFinal: jest.fn() });
      await flushMicrotasks(30);
      session.finish();
      await flushMicrotasks(60);
      expect(mockDeviceAgent.searchContacts).not.toHaveBeenCalled();
      expect(mockDeviceAgent.requestRuntimePermissions).not.toHaveBeenCalled();
    });

    test('a language nobody set on this phone is a mistake: read again in English', async () => {
      forgetPhoneFacts();
      mockVoiceIO.phoneLanguages.mockResolvedValue(['en', 'te']);
      mockDeviceAgent.listInstalledApps.mockResolvedValue([{ label: 'Camera' }]);
      const { asked } = reader({ result: 'Оконц Виггий', language: 'ru' }, 'open Swiggy');
      const onFinal = jest.fn();
      const session = await startListening(whisperSettings, { onFinal });
      await flushMicrotasks(30);
      session.finish();
      await flushMicrotasks(60);
      expect(asked.map(a => a.options.language)).toEqual(['auto', 'en']);
      expect(onFinal).toHaveBeenCalledWith('open Swiggy');
    });

    test('silence that comes back as the hint is read again without it', async () => {
      const { asked } = reader('Reminder, wake me up, hotspot, torch.', '');
      const onFinal = jest.fn();
      const onError = jest.fn();
      const session = await startListening(whisperSettings, { onFinal, onError });
      await flushMicrotasks(30);
      session.finish();
      await flushMicrotasks(60);
      expect(asked).toHaveLength(2);
      expect(asked[1].options.prompt).toBeUndefined();
      expect(onFinal).not.toHaveBeenCalled();
      expect(onError).toHaveBeenCalledWith(expect.stringMatching(/didn’t catch/), 'no_speech');
    });

    test('a long note is written down as it was said', async () => {
      const { asked } = reader('Open Swidi and cool Praveen, remind me to');
      const onFinal = jest.fn();
      const session = await startListening(whisperSettings, { onFinal }, { longNote: true });
      await flushMicrotasks(30);
      await speakThen({ type: 'speech_start' }, { type: 'pause' });
      session.finish();
      await flushMicrotasks(60);
      expect(onFinal).toHaveBeenCalledWith('Open Swidi and cool Praveen, remind me to');
      expect(asked).toHaveLength(1);
      expect(asked[0].options.maxContext).toBe(0);
    });

    test('cancel() during finish() suppresses onFinal and onError', async () => {
      let resolveFinal!: (v: { result: string }) => void;
      const stopFinal = jest.fn(() => Promise.resolve());
      const mockCtx = {
        transcribe: jest.fn(() => ({
          stop: stopFinal,
          promise: new Promise<{ result: string }>(res => {
            resolveFinal = res;
          }),
        })),
        release: jest.fn(() => Promise.resolve()),
      };
      mockInitWhisper.mockResolvedValue(mockCtx);

      const onFinal = jest.fn();
      const onError = jest.fn();
      const session = await startListening(whisperSettings, { onFinal, onError });
      await flushMicrotasks();

      session.finish();
      await flushMicrotasks();
      session.cancel();
      resolveFinal({ result: 'hello' });
      await flushMicrotasks();

      expect(stopFinal).toHaveBeenCalled();
      expect(onFinal).not.toHaveBeenCalled();
      expect(onError).not.toHaveBeenCalled();
    });

    test('initWhisper failure surfaces transcribe error', async () => {
      mockInitWhisper.mockRejectedValue(new Error('bad ggml file'));
      const onError = jest.fn();
      const onFinal = jest.fn();
      await startListening(whisperSettings, { onFinal, onError });
      await flushMicrotasks(8);

      expect(onError).toHaveBeenCalledWith(
        expect.stringContaining('Could not load the Whisper voice model'),
        'transcribe',
      );
      expect(mockVoiceIO.cancelRecording).toHaveBeenCalled();
    });

    test('no_speech autostop surfaces no_speech error', async () => {
      mockInitWhisper.mockResolvedValue({
        transcribe: jest.fn(),
        release: jest.fn(() => Promise.resolve()),
      });
      const onError = jest.fn();
      const onFinal = jest.fn();
      await startListening(whisperSettings, { onFinal, onError });
      await flushMicrotasks();

      emitVoiceEvent({ type: 'autostop', reason: 'no_speech' });
      await flushMicrotasks();

      expect(onError).toHaveBeenCalledWith(
        'I didn’t hear anything. Try again.',
        'no_speech',
      );
    });
  });

  describe('speak', () => {
    test('resolves onDone(false) when native returns false, and stop() is idempotent', async () => {
      mockVoiceIO.speak.mockResolvedValueOnce(false);
      const onDone1 = jest.fn();
      speak('Hello there', DEFAULT_VOICE_SETTINGS, { onDone: onDone1 });
      await flushMicrotasks();
      expect(onDone1).toHaveBeenCalledTimes(1);
      expect(onDone1).toHaveBeenCalledWith(false);

      mockVoiceIO.speak.mockResolvedValueOnce(true);
      const onDone2 = jest.fn();
      const handle = speak('Testing stop', DEFAULT_VOICE_SETTINGS, { onDone: onDone2 });
      handle.stop();
      handle.stop();
      expect(onDone2).toHaveBeenCalledTimes(1);
      expect(onDone2).toHaveBeenCalledWith(true);
    });
  });

  describe('extractReadySentences', () => {
    test('splits completed sentences without breaking decimals, abbreviations, list numbers, links, or code', () => {
      const sample =
        "Dr. Smith paid Rs. 1,250.50 at 3.14 p.m. today. Here is today's complete summary! Next sentence follows";
      const r1 = extractReadySentences(sample, 0, false);
      expect(r1.sentences).toEqual([
        'Dr. Smith paid Rs. 1,250.50 at 3.14 p.m. today.',
        "Here is today's complete summary!",
      ]);
      expect(sample.slice(r1.nextConsumedLen)).toBe('Next sentence follows');

      // Holds numbered list prefix, unclosed link, and unclosed code fence while streaming
      const unclosed = '1. First step check this [link](https://example';
      expect(extractReadySentences(unclosed, 0, false).sentences).toEqual([]);
      const fence = 'Sure here is code:\n```ts\nconsole.log("hi");\n';
      expect(extractReadySentences(fence, 0, false).sentences).toEqual([]);

      // Final flush emits tail cleanly
      const rFinal = extractReadySentences(sample, r1.nextConsumedLen, true);
      expect(rFinal.sentences).toEqual(['Next sentence follows']);
      expect(rFinal.nextConsumedLen).toBe(sample.length);
    });
  });

  describe('createStreamingSpeaker', () => {
    beforeEach(() => {
      jest.clearAllMocks();
    });

    test('queues sentences incrementally with queue: false then queue: true and finishes after all utterances', async () => {
      const onStart = jest.fn();
      const onUpdate = jest.fn();
      const onDone = jest.fn();
      const speaker = createStreamingSpeaker(DEFAULT_VOICE_SETTINGS, {
        onStart,
        onUpdate,
        onDone,
      });

      speaker.push('Checking your battery now. ');
      await flushMicrotasks();
      expect(mockVoiceIO.speak).toHaveBeenCalledTimes(1);
      const firstCall = mockVoiceIO.speak.mock.calls[0] as [string, { utteranceId: string; queue?: boolean }];
      expect(firstCall[0]).toBe('Checking your battery now.');
      expect(firstCall[1].queue).toBe(false);
      const id1 = firstCall[1].utteranceId;

      emitVoiceEvent({ type: 'tts_start', utteranceId: id1 });
      expect(onStart).toHaveBeenCalledTimes(1);

      speaker.push('Checking your battery now. Battery is 84 percent and charging. More');
      await flushMicrotasks();
      expect(mockVoiceIO.speak).toHaveBeenCalledTimes(2);
      const secondCall = mockVoiceIO.speak.mock.calls[1] as [string, { utteranceId: string; queue?: boolean }];
      expect(secondCall[0]).toBe('Battery is 84 percent and charging.');
      expect(secondCall[1].queue).toBe(true);
      const id2 = secondCall[1].utteranceId;

      speaker.finish('Checking your battery now. Battery is 84 percent and charging. Done!');
      await flushMicrotasks();
      expect(mockVoiceIO.speak).toHaveBeenCalledTimes(3);
      const thirdCall = mockVoiceIO.speak.mock.calls[2] as [string, { utteranceId: string; queue?: boolean }];
      expect(thirdCall[0]).toBe('Done!');
      expect(thirdCall[1].queue).toBe(true);
      const id3 = thirdCall[1].utteranceId;

      // Completing utterance 1 & 2 does not fire onDone yet
      emitVoiceEvent({ type: 'tts_done', utteranceId: id1 });
      emitVoiceEvent({ type: 'tts_done', utteranceId: id2 });
      expect(onDone).not.toHaveBeenCalled();

      // Completing final utterance fires onDone(false)
      emitVoiceEvent({ type: 'tts_done', utteranceId: id3 });
      expect(onDone).toHaveBeenCalledTimes(1);
      expect(onDone).toHaveBeenCalledWith(false);
    });

    test('stop() interrupts once and stops native speaking', async () => {
      const onDone = jest.fn();
      const speaker = createStreamingSpeaker(DEFAULT_VOICE_SETTINGS, { onDone });
      speaker.push('First sentence finishes right here. Second');
      await flushMicrotasks();
      speaker.stop();
      speaker.stop();
      expect(mockVoiceIO.stopSpeaking).toHaveBeenCalledTimes(1);
      expect(onDone).toHaveBeenCalledTimes(1);
      expect(onDone).toHaveBeenCalledWith(true);
    });
  });
});
