import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Check,
  Download,
  Mic,
  Minus,
  Plus,
  Square,
  Trash2,
  WifiOff,
} from 'lucide-react-native';
import type { VoiceEngineId, VoiceSettings } from '../../types/ui';
import { VoiceIO, type TtsVoice } from '../../native/NativeBridges';
import {
  deleteWhisperModel,
  downloadWhisperModel,
  getWhisperModelState,
  languageLabel,
  speak,
  startListening,
  VOICE_LANGUAGES,
  WHISPER_MODELS,
  type ListenSession,
} from '../../voice/VoiceService';
import { colors, tints } from '../theme';
import { ToggleSwitch } from '../components/ToggleSwitch';
import {
  BottomSheet,
  ListGroup,
  ListRow,
  Section,
  SegmentedControl,
} from '../components/Sheet';
import { Text } from '../Text';

interface VoiceSettingsSheetProps {
  visible: boolean;
  settings: VoiceSettings;
  onChange: (next: Partial<VoiceSettings>) => void;
  onClose: () => void;
}

type ModelState = { downloaded: boolean; progress: number | null; sizeMb: number };

export const VoiceSettingsSheet: React.FC<VoiceSettingsSheetProps> = ({
  visible,
  settings,
  onChange,
  onClose,
}) => {
  const [models, setModels] = useState<Record<string, ModelState>>({
    whisper_base: { downloaded: false, progress: null, sizeMb: WHISPER_MODELS.whisper_base.sizeMb },
    whisper_small: { downloaded: false, progress: null, sizeMb: WHISPER_MODELS.whisper_small.sizeMb },
  });
  const [systemOnDevice, setSystemOnDevice] = useState<boolean | null>(null);
  const [phoneSpeech, setPhoneSpeech] = useState<{ tag: string; state: 'ready' | 'downloading' | 'missing' | 'unknown' }>({ tag: 'en-IN', state: 'unknown' });
  const [picker, setPicker] = useState<'none' | 'language' | 'voice'>('none');
  const [voices, setVoices] = useState<TtsVoice[]>([]);
  const [loadingVoices, setLoadingVoices] = useState(false);
  const [testState, setTestState] = useState<'idle' | 'starting' | 'listening' | 'transcribing'>('idle');
  const [testText, setTestText] = useState('');
  const [testError, setTestError] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const testRef = useRef<ListenSession | null>(null);
  const testGenRef = useRef(0);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const sampleSpeakRef = useRef<{ stop: () => void } | null>(null);
  const cancelRef = useRef<Record<string, () => void>>({});

  const testing = testState !== 'idle';

  const stopSample = useCallback(() => {
    sampleSpeakRef.current?.stop();
    sampleSpeakRef.current = null;
  }, []);

  const refresh = useCallback(async () => {
    const [b, s] = await Promise.all([
      getWhisperModelState('whisper_base'),
      getWhisperModelState('whisper_small'),
    ]);
    setModels(prev => ({
      whisper_base: { ...prev.whisper_base, downloaded: b.downloaded },
      whisper_small: { ...prev.whisper_small, downloaded: s.downloaded },
    }));
    VoiceIO.recognitionSupport()
      .then(r => setSystemOnDevice(r.onDevice))
      .catch(() => setSystemOnDevice(false));
    VoiceIO.speechLanguageState(settings.language)
      .then(setPhoneSpeech)
      .catch(() => {});
  }, [settings.language]);

  useEffect(() => {
    if (visible) {
      refresh();
      setDownloadError('');
      setTestError('');
    } else {
      testGenRef.current += 1;
      testRef.current?.cancel();
      testRef.current = null;
      stopSample();
      setTestState('idle');
      setPicker('none');
    }
  }, [refresh, stopSample, visible]);

  useEffect(
    () => () => {
      testGenRef.current += 1;
      testRef.current?.cancel();
      testRef.current = null;
      stopSample();
    },
    [stopSample],
  );

  const startDownload = (id: Exclude<VoiceEngineId, 'system'>) => {
    setDownloadError('');
    setModels(prev => ({ ...prev, [id]: { ...prev[id], progress: 0 } }));
    const job = downloadWhisperModel(id, p =>
      setModels(prev => ({ ...prev, [id]: { ...prev[id], progress: p } })),
    );
    cancelRef.current[id] = job.cancel;
    job.promise
      .then(() => {
        setModels(prev => ({
          ...prev,
          [id]: { ...prev[id], downloaded: true, progress: null },
        }));
        onChange({ engine: id });
      })
      .catch(err => {
        setModels(prev => ({ ...prev, [id]: { ...prev[id], progress: null } }));
        const msg = err instanceof Error ? err.message : String(err);
        if (!/cancel/i.test(msg)) setDownloadError(`Download failed: ${msg}`);
      })
      .finally(() => {
        delete cancelRef.current[id];
      });
  };

  const downloadPhoneSpeech = async () => {
    const asked = await VoiceIO.downloadSpeechLanguage(phoneSpeech.tag).catch(() => false);
    if (asked) setPhoneSpeech(p => ({ ...p, state: 'downloading' }));
    else setDownloadError('The phone would not start that download. Try it in the phone’s own voice typing settings.');
  };

  const engineOk = (id: VoiceEngineId) =>
    id === 'system' ? true : models[id]?.downloaded;

  const current = settings.engine;
  const status =
    current !== 'system' && models[current]?.downloaded
      ? {
          title: 'Offline voice is on',
          sub: `${WHISPER_MODELS[current].title} · works with no internet`,
          tint: 'green' as const,
          border: 'rgba(52, 211, 153, 0.34)',
        }
      : current !== 'system'
      ? {
          title: 'Download to switch',
          sub: `${WHISPER_MODELS[current].title} needs ${WHISPER_MODELS[current].sizeMb} MB first. Until then the phone’s recognizer is used.`,
          tint: 'amber' as const,
          border: 'rgba(251, 191, 36, 0.34)',
        }
      : {
          title: 'Using your phone’s recognizer',
          sub: systemOnDevice
            ? 'On-device engine found · works offline'
            : 'Offline only if the language pack is installed',
          tint: 'blue' as const,
          border: 'rgba(96, 165, 250, 0.34)',
        };

  const engines: Array<{
    id: VoiceEngineId;
    title: string;
    desc: string;
    meta: string;
    recommended?: boolean;
  }> = [
    {
      id: 'whisper_base',
      title: WHISPER_MODELS.whisper_base.title,
      desc: WHISPER_MODELS.whisper_base.desc,
      meta: `${WHISPER_MODELS.whisper_base.sizeMb} MB · ${models.whisper_base.downloaded ? 'downloaded' : 'not downloaded'}`,
      recommended: true,
    },
    {
      id: 'whisper_small',
      title: WHISPER_MODELS.whisper_small.title,
      desc: WHISPER_MODELS.whisper_small.desc,
      meta: `${WHISPER_MODELS.whisper_small.sizeMb} MB · ${models.whisper_small.downloaded ? 'downloaded' : WHISPER_MODELS.whisper_small.speedNote}`,
    },
    {
      id: 'system',
      title: 'Phone’s built-in',
      desc: 'No download. Offline only if the language pack is installed',
      meta:
        systemOnDevice === null
          ? '0 MB'
          : systemOnDevice && phoneSpeech.state === 'missing'
          ? `${languageLabel(phoneSpeech.tag)} is not on this phone yet, so it mishears more`
          : systemOnDevice && phoneSpeech.state === 'downloading'
          ? `Your phone is downloading ${languageLabel(phoneSpeech.tag)}`
          : systemOnDevice
          ? '0 MB · on-device engine found'
          : '0 MB · less accurate',
    },
  ];

  const toggleTest = async () => {
    if (testState === 'transcribing') return;
    if (testing) {
      setTestState('transcribing');
      testRef.current?.finish();
      return;
    }
    stopSample();
    testRef.current?.cancel();
    testRef.current = null;
    const gen = ++testGenRef.current;
    setTestText('');
    setTestError('');
    setTestState('starting');
    const session = await startListening(
      { ...settings, sendOnPause: true },
      {
        onState: st => {
          if (!visibleRef.current || gen !== testGenRef.current) return;
          if (st === 'listening' || st === 'transcribing' || st === 'starting') {
            setTestState(st);
          }
        },
        onPartial: t => {
          if (visibleRef.current && gen === testGenRef.current) {
            setTestText(t);
          }
        },
        onFinal: t => {
          if (!visibleRef.current || gen !== testGenRef.current) return;
          setTestText(t);
          setTestState('idle');
          testRef.current = null;
        },
        onError: msg => {
          if (!visibleRef.current || gen !== testGenRef.current) return;
          setTestText('');
          setTestError(msg);
          setTestState('idle');
          testRef.current = null;
        },
      },
    );
    if (!visibleRef.current || gen !== testGenRef.current) {
      session.cancel();
      return;
    }
    testRef.current = session;
  };

  const openVoices = async () => {
    const next = picker === 'voice' ? 'none' : 'voice';
    setPicker(next);
    if (next === 'voice' && voices.length === 0 && !loadingVoices) {
      setLoadingVoices(true);
      try {
        const list = await VoiceIO.listVoices().catch(() => []);
        const offline = list.filter(v => v.offline);
        const prefLang = settings.language.toLowerCase();
        const prefBase = prefLang.split('-')[0];
        const indian = new Set(['hi', 'ta', 'te', 'kn', 'ml', 'mr', 'bn', 'gu']);
        const bucket = (v: TtsVoice) => {
          const loc = v.locale.toLowerCase();
          const lang = loc.split('-')[0];
          if (prefLang !== 'auto' && loc === prefLang) return 0;
          if (prefLang !== 'auto' && lang === prefBase) return 1;
          if (loc === 'en-in') return 2;
          if (loc === 'en-us' || loc === 'en-gb') return 3;
          if (lang === 'en') return 4;
          if (indian.has(lang)) return 5;
          return 6;
        };
        offline.sort(
          (a, b) =>
            bucket(a) - bucket(b) ||
            b.quality - a.quality ||
            a.locale.localeCompare(b.locale),
        );
        if (visibleRef.current) {
          setVoices(offline);
        }
      } finally {
        if (visibleRef.current) setLoadingVoices(false);
      }
    }
  };

  const voiceName = settings.voiceName
    ? voices.find(v => v.name === settings.voiceName)?.language ?? settings.voiceName
    : 'Phone default';

  return (
    <BottomSheet
      visible={visible}
      title="Voice"
      subtitle="Talk to it, even with no internet"
      onClose={onClose}
      tall>
      <View style={[styles.status, { borderColor: status.border }]}>
        <View style={[styles.statusIcon, { backgroundColor: tints[status.tint].bg }]}>
          <WifiOff size={20} color={tints[status.tint].fg} />
        </View>
        <View style={styles.statusText}>
          <Text style={styles.statusTitle}>{status.title}</Text>
          <Text style={[styles.statusSub, { color: tints[status.tint].fg }]}>{status.sub}</Text>
        </View>
      </View>

      <Section label="TURNING SPEECH INTO TEXT">
        {engines.map(e => {
          const selected = e.id === current;
          const state = e.id === 'system' ? null : models[e.id];
          const downloading = state?.progress !== null && state?.progress !== undefined;
          return (
            <View
              key={e.id}
              style={[styles.engine, selected && styles.engineSelected]}>
              <TouchableOpacity
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                activeOpacity={0.8}
                style={styles.engineTop}
                onPress={() => onChange({ engine: e.id })}>
                <View style={[styles.radio, selected && styles.radioOn]}>
                  {selected ? <View style={styles.radioDot} /> : null}
                </View>
                <View style={styles.engineText}>
                  <View style={styles.engineTitleRow}>
                    <Text style={styles.engineTitle}>{e.title}</Text>
                    {e.recommended ? (
                      <View style={styles.recommended}>
                        <Text style={styles.recommendedText}>Recommended</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.engineDesc}>{e.desc}</Text>
                </View>
              </TouchableOpacity>
              <View style={styles.engineMetaRow}>
                <Text
                  style={[
                    styles.engineMeta,
                    state?.downloaded && { color: tints.green.fg },
                  ]}>
                  {downloading
                    ? `Downloading · ${Math.round((state!.progress ?? 0) * 100)}%`
                    : e.meta}
                </Text>
                {state && !state.downloaded && !downloading ? (
                  <TouchableOpacity
                    accessibilityLabel={`Download ${e.title}`}
                    style={styles.dlBtn}
                    onPress={() => startDownload(e.id as Exclude<VoiceEngineId, 'system'>)}>
                    <Download size={15} color={colors.accentBright} />
                    <Text style={styles.dlText}>Download</Text>
                  </TouchableOpacity>
                ) : null}
                {e.id === 'system' && phoneSpeech.state === 'missing' ? (
                  <TouchableOpacity
                    accessibilityLabel={`Download ${languageLabel(phoneSpeech.tag)} for the phone's recognizer`}
                    style={styles.dlBtn}
                    onPress={downloadPhoneSpeech}>
                    <Download size={15} color={colors.accentBright} />
                    <Text style={styles.dlText}>Get {languageLabel(phoneSpeech.tag)}</Text>
                  </TouchableOpacity>
                ) : null}
                {downloading ? (
                  <TouchableOpacity
                    accessibilityLabel="Cancel download"
                    style={styles.dlBtn}
                    onPress={() => cancelRef.current[e.id]?.()}>
                    <Text style={styles.dlText}>Cancel</Text>
                  </TouchableOpacity>
                ) : null}
                {state?.downloaded ? (
                  <TouchableOpacity
                    accessibilityLabel={`Delete ${e.title}`}
                    style={styles.iconBtn}
                    onPress={async () => {
                      await deleteWhisperModel(e.id as Exclude<VoiceEngineId, 'system'>);
                      refresh();
                    }}>
                    <Trash2 size={15} color={colors.textMuted} />
                  </TouchableOpacity>
                ) : null}
              </View>
              {downloading ? (
                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.progressFill,
                      { width: `${Math.max(3, Math.round((state!.progress ?? 0) * 100))}%` },
                    ]}
                  />
                </View>
              ) : null}
            </View>
          );
        })}
        {downloadError ? <Text style={styles.warnText}>{downloadError}</Text> : null}
        {!engineOk(current) ? (
          <Text style={styles.warnText}>
            Until it’s downloaded, voice uses the phone’s recognizer.
          </Text>
        ) : null}
      </Section>

      <Section label="LISTENING">
        <ListGroup inset={14}>
          <ListRow
            title="Language"
            subtitle={languageLabel(settings.language)}
            chevron
            onPress={() => setPicker(picker === 'language' ? 'none' : 'language')}
          />
          {picker === 'language' ? (
            <ScrollView style={styles.pickList} nestedScrollEnabled>
              {VOICE_LANGUAGES.map(l => (
                <TouchableOpacity
                  key={l.tag}
                  style={styles.pickItem}
                  onPress={() => {
                    onChange({ language: l.tag });
                    setPicker('none');
                  }}>
                  <Text style={styles.pickText}>{l.label}</Text>
                  {l.tag === settings.language ? (
                    <Check size={16} color={colors.accentBright} />
                  ) : null}
                </TouchableOpacity>
              ))}
            </ScrollView>
          ) : null}
          <ListRow
            title="Understand mixed languages"
            subtitle="Like English with Hindi or Tamil"
            right={
              <ToggleSwitch
                accessibilityLabel="Understand mixed languages"
                value={settings.mixedLanguages}
                onValueChange={v => onChange({ mixedLanguages: v })}
              />
            }
          />
          <ListRow
            title="Send when I pause"
            subtitle="No need to tap Send"
            right={
              <ToggleSwitch
                accessibilityLabel="Send when I pause"
                value={settings.sendOnPause}
                onValueChange={v => onChange({ sendOnPause: v })}
              />
            }
          />
        </ListGroup>
      </Section>

      <Section label="SPOKEN REPLIES">
        <ListGroup inset={14}>
          <ListRow
            title="Read replies aloud"
            subtitle="Uses your phone's voice, offline"
            right={
              <ToggleSwitch
                accessibilityLabel="Read replies aloud"
                value={settings.readRepliesAloud}
                onValueChange={v => onChange({ readRepliesAloud: v })}
              />
            }
          />
          <View style={styles.block}>
            <Text style={styles.blockTitle}>When to speak</Text>
            <SegmentedControl<'voice' | 'always'>
              height={40}
              options={[
                { id: 'voice', label: 'In voice mode' },
                { id: 'always', label: 'Always' },
              ]}
              value={settings.speakWhen}
              onChange={v => onChange({ speakWhen: v })}
            />
          </View>
          <View style={styles.block}>
            <View style={styles.speedHead}>
              <Text style={styles.blockTitle}>Speaking speed</Text>
              <Text style={styles.speedValue}>{settings.speechRate.toFixed(1)}×</Text>
            </View>
            <View style={styles.speedRow}>
              <TouchableOpacity
                accessibilityLabel="Slower"
                style={styles.stepBtn}
                onPress={() =>
                  onChange({ speechRate: Math.max(0.5, Math.round((settings.speechRate - 0.1) * 10) / 10) })
                }>
                <Minus size={16} color={colors.textPrimary} />
              </TouchableOpacity>
              <View style={styles.speedTrack}>
                <View
                  style={[
                    styles.speedFill,
                    { width: `${((settings.speechRate - 0.5) / 1.5) * 100}%` },
                  ]}
                />
              </View>
              <TouchableOpacity
                accessibilityLabel="Faster"
                style={styles.stepBtn}
                onPress={() =>
                  onChange({ speechRate: Math.min(2, Math.round((settings.speechRate + 0.1) * 10) / 10) })
                }>
                <Plus size={16} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>
            <View style={styles.speedLabels}>
              <Text style={styles.speedLabel}>Slower</Text>
              <TouchableOpacity
                onPress={() => {
                  stopSample();
                  sampleSpeakRef.current = speak(
                    'Hi! This is how I will sound when I read replies.',
                    settings,
                    { onDone: () => { sampleSpeakRef.current = null; } },
                  );
                }}>
                <Text style={styles.previewText}>Play sample</Text>
              </TouchableOpacity>
              <Text style={styles.speedLabel}>Faster</Text>
            </View>
          </View>
          <ListRow
            title="Voice"
            subtitle={voiceName}
            chevron
            onPress={openVoices}
          />
          {picker === 'voice' ? (
            <ScrollView style={styles.pickList} nestedScrollEnabled>
              <TouchableOpacity
                style={styles.pickItem}
                onPress={() => {
                  onChange({ voiceName: undefined });
                  setPicker('none');
                }}>
                <Text style={styles.pickText}>Phone default</Text>
                {!settings.voiceName ? <Check size={16} color={colors.accentBright} /> : null}
              </TouchableOpacity>
              {voices.map(v => (
                <TouchableOpacity
                  key={v.name}
                  style={styles.pickItem}
                  onPress={() => {
                    onChange({ voiceName: v.name });
                    setPicker('none');
                    stopSample();
                    sampleSpeakRef.current = speak(
                      'Hello, I am your new voice.',
                      { ...settings, voiceName: v.name },
                      { onDone: () => { sampleSpeakRef.current = null; } },
                    );
                  }}>
                  <View style={styles.pickTextCol}>
                    <Text style={styles.pickText}>{v.language}</Text>
                    <Text style={styles.pickSub} numberOfLines={1}>
                      {v.name}
                    </Text>
                  </View>
                  {v.name === settings.voiceName ? (
                    <Check size={16} color={colors.accentBright} />
                  ) : null}
                </TouchableOpacity>
              ))}
              {loadingVoices ? (
                <Text style={styles.pickSub}>Loading voices…</Text>
              ) : voices.length === 0 ? (
                <Text style={styles.pickSub}>No offline voices found.</Text>
              ) : null}
            </ScrollView>
          ) : null}
        </ListGroup>
      </Section>

      <View style={styles.test}>
        <TouchableOpacity
          accessibilityLabel={testing ? 'Stop the mic test' : 'Test your microphone'}
          disabled={testState === 'transcribing'}
          style={[styles.testBtn, testState === 'transcribing' && { opacity: 0.6 }]}
          onPress={toggleTest}>
          {testing ? (
            <Square size={16} color={colors.onAccent} fill={colors.onAccent} />
          ) : (
            <Mic size={22} color={colors.onAccent} strokeWidth={2.3} />
          )}
        </TouchableOpacity>
        <View style={styles.testText}>
          <Text style={styles.testTitle}>
            {testState === 'transcribing'
              ? 'Transcribing…'
              : testState === 'starting'
                ? 'Opening mic…'
                : testing
                  ? 'Listening…'
                  : 'Test your mic'}
          </Text>
          <Text style={[styles.testSub, testError && !testing && { color: colors.statusWarn }]}>
            {testText
              ? `“${testText}”`
              : testError ||
                'Say anything. It turns into text right on your phone.'}
          </Text>
        </View>
      </View>
      <View style={styles.bottomPad} />
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1,
    backgroundColor: colors.surface,
  },
  statusIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusText: {
    flex: 1,
    gap: 2,
  },
  statusTitle: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  statusSub: {
    fontSize: 13,
    lineHeight: 18,
  },
  engine: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  engineSelected: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentSofter,
  },
  engineTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingTop: 14,
    paddingHorizontal: 14,
    paddingBottom: 8,
  },
  radio: {
    marginTop: 1,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: 'rgba(166, 217, 209, 0.40)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOn: {
    borderColor: colors.accent,
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.accent,
  },
  engineText: {
    flex: 1,
    gap: 3,
  },
  engineTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  engineTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  recommended: {
    height: 20,
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: 'rgba(45, 212, 191, 0.16)',
  },
  recommendedText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.accentBright,
  },
  engineDesc: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  engineMetaRow: {
    minHeight: 30,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 48,
    paddingRight: 14,
    paddingBottom: 12,
  },
  engineMeta: {
    flex: 1,
    fontSize: 12.5,
    color: colors.textMuted,
  },
  dlBtn: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.accentBorder,
  },
  dlText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.accentBright,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: {
    height: 4,
    marginHorizontal: 14,
    marginBottom: 12,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: colors.track,
  },
  progressFill: {
    height: 4,
    backgroundColor: colors.accent,
  },
  warnText: {
    paddingHorizontal: 4,
    fontSize: 12.5,
    lineHeight: 17,
    color: colors.statusWarn,
  },
  pickList: {
    maxHeight: 240,
    marginHorizontal: 14,
    marginBottom: 6,
    borderRadius: 14,
    backgroundColor: colors.surfaceRecessed,
  },
  pickItem: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  pickTextCol: {
    flex: 1,
  },
  pickText: {
    fontSize: 14,
    color: colors.textPrimary,
  },
  pickSub: {
    fontSize: 11.5,
    color: colors.textMuted,
    padding: 2,
  },
  block: {
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  blockTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  speedHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  speedValue: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.accentBright,
  },
  speedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  speedTrack: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    backgroundColor: colors.track,
  },
  speedFill: {
    height: 6,
    backgroundColor: colors.accent,
  },
  speedLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  speedLabel: {
    fontSize: 12,
    color: colors.textMuted,
  },
  previewText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.accentBright,
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  test: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 20,
    backgroundColor: colors.surfaceRecessed,
  },
  testBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
    boxShadow: '0px 0px 0px 6px rgba(45, 212, 191, 0.12)',
  },
  testText: {
    flex: 1,
    gap: 2,
  },
  testTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  testSub: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  bottomPad: {
    height: 8,
  },
});
