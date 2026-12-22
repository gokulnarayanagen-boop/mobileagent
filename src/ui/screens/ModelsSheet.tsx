import React, { useRef, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import {
  BatteryLow,
  Check,
  Download,
  FolderOpen,
  Gauge,
  Minus,
  Plus,
  ScanEye,
  Trash2,
  TriangleAlert,
} from 'lucide-react-native';
import { CURATED_GGUF_CATALOG, type DeviceMemoryInfo } from '../../native/ModelManager';
import { describeRun, wordsPerSecond, type SpeedTest } from '../../llm/DeviceTuning';
import type { SpeedTestStep } from '../../llm/SpeedTest';
import type { CloudSettings, ModelItem, RuntimeConfig } from '../../types/ui';
import { CloudSettingsCard } from '../components/CloudSettingsCard';
import { BreathingMark } from '../components/BreathingMark';
import {
  BottomSheet,
  Section,
  SegmentedControl,
  SliderBar,
} from '../components/Sheet';
import { ToggleSwitch } from '../components/ToggleSwitch';
import { colors, tints } from '../theme';
import { Text, TextInput } from '../Text';

interface ModelsSheetProps {
  visible: boolean;
  models: ModelItem[];
  loadedModelId: string | null;
  loadingModelId: string | null;
  loadProgress: number;
  memoryInfo: DeviceMemoryInfo | null;
  runtimeConfig: RuntimeConfig;
  onUpdateRuntimeConfig: (next: Partial<RuntimeConfig>) => void;
  onStartDownload: (modelId: string) => void;
  onCancelDownload: (modelId: string) => void;
  onLoadModel: (modelId: string) => void;
  onUnloadModel: () => void;
  onDeleteModel: (modelId: string) => void;
  onImportLocalModel: () => void;
  onAddCustomModel: (name: string, url: string) => void;
  /** Download the photo-understanding add-on of a model. */
  onDownloadVision?: (modelId: string) => void;
  /** The running model is looking at photos right now. */
  visionActive?: boolean;
  /** Smart mode (Claude in the cloud). */
  cloud?: CloudSettings;
  onUpdateCloud?: (next: Partial<CloudSettings>) => void;
  onSaveCloudKey?: (key: string) => Promise<void>;
  /** Most CPU threads worth offering (the phone's fast cores). */
  maxThreads?: number;
  /** Speed test for the running model, if it's still current. */
  speedTest?: SpeedTest | null;
  /** There was a test, but the phone, Dex or the model changed since. */
  speedTestOld?: boolean;
  /** Replies keep coming much slower than the test showed. */
  slowReplies?: boolean;
  speedTestStep?: SpeedTestStep | null;
  onRunSpeedTest?: () => void;
  onCancelSpeedTest?: () => void;
  /** Why lighter settings are on right now (battery saver, heat…). */
  lightReason?: string | null;
  /** What suits this phone best. */
  recommendedConfig?: Pick<RuntimeConfig, 'contextLength' | 'threads' | 'gpuOffload'>;
  onApplyRecommended?: () => void;
  /** Needle: the small action picker. */
  needle?: { state: 'unsupported' | 'absent' | 'downloading' | 'loading' | 'ready' | 'error'; progress?: number; error?: string };
  onGetNeedle?: () => void;
  onRemoveNeedle?: () => void;
  onClose: () => void;
}

const GB = 1024 ** 3;
const ALL_THREAD_STEPS: RuntimeConfig['threads'][] = [2, 4, 6, 8];

function settingsLabel(c: Pick<RuntimeConfig, 'contextLength' | 'threads' | 'gpuOffload'>): string {
  return `${c.contextLength / 1024}K memory · ${c.threads} threads · GPU ${c.gpuOffload ? 'on' : 'off'}`;
}

function gb(n: number): string {
  return n >= 10 ? `${Math.round(n)} GB` : `${n.toFixed(1)} GB`;
}

/** 10.98 GiB reads as the "12 GB" printed on the box. */
function marketingRam(gib: number): number {
  const sizes = [1, 2, 3, 4, 6, 8, 12, 16, 18, 24, 32, 48, 64];
  return sizes.find(n => n >= gib - 0.05) ?? Math.ceil(gib);
}

function sizeLabel(gbValue: number): string {
  return gbValue < 1 ? `${Math.round(gbValue * 1024)} MB` : `${gbValue.toFixed(1)} GB`;
}

/** Small ring showing how much is used. */
const Ring: React.FC<{ free: number; color: string }> = ({ free, color }) => {
  const size = 40;
  const stroke = 5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const used = Math.max(0, Math.min(1, 1 - free));
  return (
    <Svg width={size} height={size}>
      <Circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        stroke="rgba(166, 217, 209, 0.14)"
        strokeWidth={stroke}
        fill="none"
      />
      <Circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        fill="none"
        strokeDasharray={`${c * used} ${c}`}
        rotation={-90}
        origin={`${size / 2}, ${size / 2}`}
      />
    </Svg>
  );
};

const Bar: React.FC<{ value: number }> = ({ value }) => (
  <View
    accessibilityRole="progressbar"
    accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}
    style={styles.bar}>
    <View style={[styles.barFill, { width: `${Math.max(2, value * 100)}%` }]} />
  </View>
);

export const ModelsSheet: React.FC<ModelsSheetProps> = ({
  visible,
  models,
  loadedModelId,
  loadingModelId,
  loadProgress,
  memoryInfo,
  runtimeConfig,
  onUpdateRuntimeConfig,
  onStartDownload,
  onCancelDownload,
  onLoadModel,
  onUnloadModel,
  onDeleteModel,
  onImportLocalModel,
  onAddCustomModel,
  onDownloadVision,
  visionActive,
  cloud,
  onUpdateCloud,
  onSaveCloudKey,
  maxThreads = 6,
  speedTest,
  speedTestOld,
  slowReplies,
  speedTestStep,
  onRunSpeedTest,
  onCancelSpeedTest,
  lightReason,
  recommendedConfig,
  onApplyRecommended,
  needle,
  onGetNeedle,
  onRemoveNeedle,
  onClose,
}) => {
  const THREAD_STEPS = ALL_THREAD_STEPS.filter(n => n <= maxThreads);
  const needleFor = (id: string) => CURATED_GGUF_CATALOG.find(c => c.id === id)?.actions === 'needle';
  const matchesBest =
    !!recommendedConfig &&
    recommendedConfig.contextLength === runtimeConfig.contextLength &&
    recommendedConfig.threads === runtimeConfig.threads &&
    recommendedConfig.gpuOffload === runtimeConfig.gpuOffload;
  const [customName, setCustomName] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const scrollRef = useRef<ScrollView | null>(null);
  const tuneY = useRef(0);

  const totalRam = memoryInfo ? memoryInfo.totalRamBytes / GB : 0;
  const availRam = memoryInfo ? memoryInfo.availRamBytes / GB : 0;
  // Count "Extended RAM" the way the phone's own settings do.
  const swapTotal = memoryInfo?.swapTotalBytes ? memoryInfo.swapTotalBytes / GB : 0;
  const swapFree = memoryInfo?.swapFreeBytes ? memoryInfo.swapFreeBytes / GB : 0;
  const hasExtended = swapTotal >= 1;
  const ramLabel = marketingRam(totalRam);
  const availAll = availRam + (hasExtended ? swapFree : 0);
  const totalAll = totalRam + (hasExtended ? swapTotal : 0);
  const freeDisk = memoryInfo ? memoryInfo.freeDiskBytes / GB : 0;
  const totalDisk = memoryInfo ? memoryInfo.totalDiskBytes / GB : 0;

  const loaded = models.find(m => m.id === loadedModelId) ?? null;
  const rank = (m: ModelItem) =>
    m.status === 'installed' ? 0 : m.status === 'downloading' ? 1 : m.recommended ? 2 : 3;
  const others = models
    .filter(m => m.id !== loadedModelId)
    .sort((a, b) => rank(a) - rank(b));
  const bestInstalled = others.find(m => m.status === 'installed');
  const recommended = others.find(m => m.recommended && m.status === 'available');

  const urlOk = /^https?:\/\/\S+$/i.test(customUrl.trim());
  const submitCustom = () => {
    const url = customUrl.trim();
    if (!urlOk) return;
    const name =
      customName.trim() ||
      url.split('/').pop()?.split('?')[0]?.replace(/\.gguf$/i, '') ||
      'My model';
    onAddCustomModel(name, url);
    setCustomName('');
    setCustomUrl('');
  };

  const confirmDelete = (m: ModelItem) => {
    Alert.alert(
      `Delete ${m.name}?`,
      `This frees ${sizeLabel(m.sizeGb)}. You can download it again later.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => onDeleteModel(m.id) },
      ],
    );
  };

  const renderStatus = (m: ModelItem) => {
    if (loadingModelId === m.id) {
      return (
        <Text style={[styles.status, { color: colors.accentBright }]}>
          Loading · {Math.round(loadProgress * 100)}%
        </Text>
      );
    }
    if (m.status === 'downloading') {
      const done = m.sizeGb * m.downloadProgress;
      return (
        <Text style={[styles.status, { color: colors.accentBright }]}>
          Downloading · {sizeLabel(done)} of {sizeLabel(m.sizeGb)}
        </Text>
      );
    }
    if (m.status === 'installed') {
      return (
        <Text style={[styles.status, { color: tints.green.fg }]}>
          Downloaded · {sizeLabel(m.sizeGb)}
        </Text>
      );
    }
    return (
      <Text style={styles.status}>
        {sizeLabel(m.sizeGb)} · needs {m.minRamGb} GB memory
        {m.recommended ? ' · Best for your phone' : ''}
      </Text>
    );
  };

  /** "Photo understanding" line for models that can look at pictures. */
  const renderVision = (m: ModelItem) => {
    const v = m.vision;
    if (!v) return null;
    const isLoaded = m.id === loadedModelId;
    let text: string;
    let tone: string = colors.textMuted;
    let action: React.ReactNode = null;
    if (v.path) {
      if (isLoaded && !visionActive) {
        text = 'Photo understanding downloaded · unload and load again to use it';
      } else {
        text = isLoaded ? 'Looks at photos you attach' : 'Photo understanding ready';
        tone = tints.green.fg;
      }
    } else if (v.progress != null) {
      text = `Adding photo understanding · ${Math.round(v.progress * 100)}%`;
      tone = colors.accentBright;
    } else if (m.status === 'available' || m.status === 'downloading') {
      text = `Get also adds photo understanding (${sizeLabel(v.sizeGb)})`;
    } else {
      text = `Can look at photos with a ${sizeLabel(v.sizeGb)} add-on`;
      action = onDownloadVision ? (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`Add photo understanding to ${m.name}`}
          style={styles.btnOutline}
          onPress={() => onDownloadVision(m.id)}>
          <Download size={15} color={colors.accentBright} />
          <Text style={styles.btnOutlineText}>Add</Text>
        </TouchableOpacity>
      ) : null;
    }
    return (
      <View>
        <View style={styles.visionRow}>
          <ScanEye size={14} color={tone} />
          <Text style={[styles.visionText, { color: tone }]}>{text}</Text>
          {action}
        </View>
        {v.progress != null && !v.path ? <Bar value={v.progress} /> : null}
      </View>
    );
  };

  /** "How fast on this phone" inside the running card. */
  const renderSpeed = () => {
    if (speedTestStep) {
      const frac = speedTestStep.total ? speedTestStep.step / speedTestStep.total : 0;
      return (
        <View style={styles.speedBox}>
          <View style={styles.speedRow}>
            <Gauge size={15} color={colors.accentBright} />
            <Text style={[styles.speedText, { color: colors.accentBright }]}>
              Testing speed · {speedTestStep.step} of {speedTestStep.total}
              {speedTestStep.step > 0 ? ` · ${speedTestStep.label}` : ''}
            </Text>
          </View>
          <Bar value={Math.max(0.04, frac)} />
          <View style={styles.speedRow}>
            <Text style={[styles.speedNote, styles.flex]}>
              About a minute. Keep Dex open; Basic mode answers meanwhile.
            </Text>
            {onCancelSpeedTest ? (
              <TouchableOpacity style={styles.btnNeutral} onPress={onCancelSpeedTest}>
                <Text style={styles.btnNeutralText}>Stop</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      );
    }
    if (!onRunSpeedTest) return null;
    const tested = !!speedTest;
    const words = speedTest ? wordsPerSecond(speedTest.best.writePerSec) : 0;
    return (
      <View style={styles.speedBox}>
        <View style={styles.speedRow}>
          <Gauge size={15} color={tested ? tints.green.fg : colors.textMuted} />
          <Text style={[styles.speedText, tested ? { color: tints.green.fg } : null]}>
            {speedTest
              ? describeRun(speedTest.best)
              : speedTestOld
                ? 'Your phone, Dex or the model changed since the last speed test'
                : 'Not tested on this phone yet'}
          </Text>
        </View>
        {slowReplies ? (
          <View style={styles.warnRow}>
            <TriangleAlert size={13} color={colors.statusWarn} />
            <Text style={styles.warnText}>Replies are slower than the last test</Text>
          </View>
        ) : null}
        {speedTest && words < 6 ? (
          <Text style={styles.speedNote}>Feels slow? Smaller models answer faster.</Text>
        ) : null}
        {speedTest?.gpuNote ? (
          <Text style={styles.speedNote}>GPU doesn’t speed up this model on your phone.</Text>
        ) : null}
        {lightReason ? (
          <View style={styles.speedRow}>
            <BatteryLow size={14} color={colors.statusWarn} />
            <Text style={[styles.speedNote, styles.flex]}>
              Lighter settings for now: {lightReason}. Load again later for full speed.
            </Text>
          </View>
        ) : null}
        {tested && !slowReplies ? (
          <TouchableOpacity
            accessibilityRole="button"
            style={styles.linkBtn}
            onPress={onRunSpeedTest}>
            <Text style={styles.linkText}>Test again</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            accessibilityRole="button"
            style={styles.btnSolidWide}
            onPress={onRunSpeedTest}>
            <Text style={styles.btnSolidText}>Find best settings · about 1 min</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  const renderAction = (m: ModelItem) => {
    if (loadingModelId === m.id) return null;
    if (m.status === 'downloading') {
      return (
        <TouchableOpacity style={styles.btnNeutral} onPress={() => onCancelDownload(m.id)}>
          <Text style={styles.btnNeutralText}>Cancel</Text>
        </TouchableOpacity>
      );
    }
    if (m.status === 'installed') {
      return (
        <View style={styles.actionRow}>
          <TouchableOpacity
            accessibilityLabel={`Delete ${m.name}`}
            style={styles.iconBtn}
            onPress={() => confirmDelete(m)}>
            <Trash2 size={16} color={colors.textMuted} />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.btnSolid, loadingModelId || speedTestStep ? styles.dim : null]}
            disabled={!!loadingModelId || !!speedTestStep}
            onPress={() => onLoadModel(m.id)}>
            <Text style={styles.btnSolidText}>Load</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return (
      <TouchableOpacity
        accessibilityLabel={`Download ${m.name}`}
        style={styles.btnOutline}
        onPress={() => onStartDownload(m.id)}>
        <Download size={15} color={colors.accentBright} />
        <Text style={styles.btnOutlineText}>Get</Text>
      </TouchableOpacity>
    );
  };

  return (
    <BottomSheet
      visible={visible}
      title="AI models"
      subtitle="Runs privately on your phone"
      onClose={onClose}
      tall
      scrollRef={scrollRef}
      contentGap={20}>
      <View style={styles.statRow}>
        <View style={styles.statCard}>
          <Ring free={totalAll ? availAll / totalAll : 0.5} color={colors.accent} />
          <View style={styles.statText}>
            <Text style={styles.statLabel}>RAM</Text>
            <Text style={styles.statValue}>{memoryInfo ? gb(availAll) : '—'}</Text>
            <Text style={styles.statSub} numberOfLines={1}>
              {!memoryInfo
                ? 'checking…'
                : hasExtended
                  ? `free of ${ramLabel} + ${Math.round(swapTotal)} GB`
                  : `free of ${ramLabel} GB`}
            </Text>
          </View>
        </View>
        <View style={styles.statCard}>
          <Ring free={totalDisk ? freeDisk / totalDisk : 0.5} color={tints.blue.fg} />
          <View style={styles.statText}>
            <Text style={styles.statLabel}>STORAGE</Text>
            <Text style={styles.statValue}>{memoryInfo ? gb(freeDisk) : '—'}</Text>
            <Text style={styles.statSub}>
              {memoryInfo ? `free of ${Math.round(totalDisk)} GB` : 'checking…'}
            </Text>
          </View>
        </View>
      </View>

      <Text style={styles.ramNote}>
        {hasExtended
          ? `${ramLabel} GB RAM plus ${Math.round(swapTotal)} GB extended RAM, counted like your phone’s settings. Android frees memory from background apps when a model loads.`
          : 'Android keeps recent apps in memory and frees it automatically when a model loads.'}
      </Text>

      <Section label="RUNNING NOW">
        {loaded ? (
          <View style={[styles.card, styles.runningCard]}>
            <View style={styles.runHead}>
              <BreathingMark size={44} animated={false} />
              <View style={styles.flex}>
                <Text style={styles.runName} numberOfLines={1}>
                  {loaded.name}
                </Text>
                <View style={styles.liveRow}>
                  <View style={styles.liveDot} />
                  <Text style={styles.liveText} numberOfLines={1}>
                    Running · {sizeLabel(loaded.sizeGb)}
                    {loaded.recommended ? ' · Best for your phone' : ''}
                  </Text>
                </View>
              </View>
            </View>
            <Text style={styles.desc}>{loaded.description}</Text>
            {renderVision(loaded)}
            <View style={styles.miniStats}>
              <View style={styles.miniStat}>
                <Text style={styles.miniLabel}>Context</Text>
                <Text style={styles.miniValue}>{runtimeConfig.contextLength / 1024}K tokens</Text>
              </View>
              <View style={styles.miniStat}>
                <Text style={styles.miniLabel}>CPU threads</Text>
                <Text style={styles.miniValue}>{runtimeConfig.threads}</Text>
              </View>
              <View style={styles.miniStat}>
                <Text style={styles.miniLabel}>GPU</Text>
                <Text style={styles.miniValue}>{runtimeConfig.gpuOffload ? 'On' : 'Off'}</Text>
              </View>
            </View>
            {renderSpeed()}
            <View style={styles.twoBtns}>
              <TouchableOpacity style={styles.btnWide} onPress={onUnloadModel}>
                <Text style={styles.btnNeutralText}>Unload</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.btnWide}
                onPress={() =>
                  scrollRef.current?.scrollTo({ y: Math.max(0, tuneY.current - 8), animated: true })
                }>
                <Text style={styles.btnNeutralText}>Tune settings</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={styles.card}>
            <View style={styles.runHead}>
              <View style={styles.idleOrb}>
                <BreathingMark size={44} animated={false} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.runName}>
                  {loadingModelId ? 'Loading your model…' : 'No AI model running'}
                </Text>
                <Text style={styles.status}>
                  {loadingModelId
                    ? `${Math.round(loadProgress * 100)}% · this takes a few seconds`
                    : 'Basic mode is on'}
                </Text>
              </View>
            </View>
            {loadingModelId ? (
              <Bar value={loadProgress} />
            ) : (
              <>
                <Text style={styles.desc}>
                  Basic mode still handles reminders, texts, calls and phone
                  controls. Load a model for open-ended chat and smarter replies.
                </Text>
                {bestInstalled ? (
                  <TouchableOpacity
                    style={styles.btnSolidWide}
                    onPress={() => onLoadModel(bestInstalled.id)}>
                    <Text style={styles.btnSolidText}>Load {bestInstalled.name}</Text>
                  </TouchableOpacity>
                ) : recommended ? (
                  <TouchableOpacity
                    style={styles.btnSolidWide}
                    onPress={() => onStartDownload(recommended.id)}>
                    <Text style={styles.btnSolidText}>
                      Get {recommended.name} · {sizeLabel(recommended.sizeGb)}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </>
            )}
          </View>
        )}
      </Section>

      {others.length ? (
        <Section label="MORE MODELS">
          <View style={styles.card0}>
            {others.map((m, i) => {
              const slow = totalRam > 0 && m.minRamGb > ramLabel;
              return (
                <View key={m.id}>
                  {i > 0 ? <View style={styles.divider} /> : null}
                  <View style={styles.modelRow}>
                    <View style={styles.modelHead}>
                      <View style={styles.flex}>
                        <Text style={styles.modelName} numberOfLines={1}>
                          {m.name}
                        </Text>
                        {renderStatus(m)}
                      </View>
                      {renderAction(m)}
                    </View>
                    {m.status === 'downloading' ? <Bar value={m.downloadProgress} /> : null}
                    {loadingModelId === m.id ? <Bar value={loadProgress} /> : null}
                    <Text style={styles.modelDesc}>{m.description}</Text>
                    {renderVision(m)}
                    {needleFor(m.id) ? (
                      <Text style={styles.needleNote}>
                        Actions by Needle{needle?.state === 'ready' ? ' · ready' : ' · 35 MB, comes with Get'}
                      </Text>
                    ) : null}
                    {slow && m.status === 'available' ? (
                      <View style={styles.warnRow}>
                        <TriangleAlert size={13} color={colors.statusWarn} />
                        <Text style={styles.warnText}>May run slowly on this phone</Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        </Section>
      ) : null}

      {needle && needle.state !== 'unsupported' ? (
        <Section label="ACTIONS ON SMALL PHONES">
          <View style={[styles.card, styles.needleCard]}>
            <View style={styles.modelHead}>
              <View style={styles.flex}>
                <Text style={styles.modelName}>Needle · picks phone actions</Text>
                <Text
                  style={[
                    styles.status,
                    needle.state === 'ready' && { color: tints.green.fg },
                    needle.state === 'error' && { color: colors.statusWarn },
                  ]}>
                  {needle.state === 'ready'
                    ? 'Ready · on this phone'
                    : needle.state === 'loading'
                      ? 'Loading…'
                      : needle.state === 'downloading'
                        ? `Downloading · ${Math.round((needle.progress ?? 0) * 100)}%`
                        : needle.state === 'error'
                          ? needle.error ?? 'Something went wrong'
                          : '35 MB · runs on the phone'}
                </Text>
              </View>
              {needle.state === 'absent' || needle.state === 'error' ? (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Get Needle"
                  style={styles.btnOutline}
                  onPress={onGetNeedle}>
                  <Download size={15} color={colors.accentBright} />
                  <Text style={styles.btnOutlineText}>Get</Text>
                </TouchableOpacity>
              ) : needle.state === 'ready' ? (
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Remove Needle"
                  style={styles.iconBtn}
                  onPress={onRemoveNeedle}>
                  <Trash2 size={16} color={colors.textMuted} />
                </TouchableOpacity>
              ) : null}
            </View>
            {needle.state === 'downloading' ? <Bar value={needle.progress ?? 0} /> : null}
            <Text style={styles.modelDesc}>
              A tiny helper that turns requests like “turn on the torch” or “set an alarm for 6”
              into actions. Dex uses it when no model is loaded, or the model is weak at actions
              (Gemma, the smallest models), so even low-end phones can control things by chat.
            </Text>
          </View>
        </Section>
      ) : null}

      {cloud && onUpdateCloud && onSaveCloudKey ? (
        <Section label="SMART MODE">
          <CloudSettingsCard
            settings={cloud}
            onChange={onUpdateCloud}
            onSaveKey={onSaveCloudKey}
          />
        </Section>
      ) : null}

      <Section label="ADD YOUR OWN">
        <View style={[styles.card, styles.addCard]}>
          <TouchableOpacity style={styles.importBtn} onPress={onImportLocalModel}>
            <FolderOpen size={17} color={colors.accentBright} />
            <Text style={styles.importText}>Import a .gguf file</Text>
          </TouchableOpacity>
          <View style={styles.orRow}>
            <View style={styles.orLine} />
            <Text style={styles.orText}>or download from a link</Text>
            <View style={styles.orLine} />
          </View>
          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Name</Text>
            <TextInput
              style={styles.input}
              value={customName}
              onChangeText={setCustomName}
              placeholder="My model"
              placeholderTextColor={colors.textDim}
              selectionColor={colors.accentBright}
              cursorColor={colors.accentBright}
            />
          </View>
          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Download link</Text>
            <TextInput
              style={styles.input}
              value={customUrl}
              onChangeText={setCustomUrl}
              placeholder="https://huggingface.co/…/model.gguf"
              placeholderTextColor={colors.textDim}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              selectionColor={colors.accentBright}
              cursorColor={colors.accentBright}
            />
          </View>
          <TouchableOpacity
            style={[styles.btnSolidWide, !urlOk && styles.dim]}
            disabled={!urlOk}
            onPress={submitCustom}>
            <Text style={styles.btnSolidText}>Add and download</Text>
          </TouchableOpacity>
        </View>
      </Section>

      <View onLayout={e => (tuneY.current = e.nativeEvent.layout.y)}>
        <Section label="TUNE SETTINGS">
          {recommendedConfig && onApplyRecommended ? (
            <View style={[styles.card, styles.bestCard]}>
              {matchesBest ? (
                <View style={styles.speedRow}>
                  <Check size={16} color={tints.green.fg} />
                  <Text style={[styles.speedText, { color: tints.green.fg }]}>
                    Using the best settings for your phone
                  </Text>
                </View>
              ) : (
                <>
                  <View style={styles.flex}>
                    <Text style={styles.tuneTitle}>Best for your phone</Text>
                    <Text style={styles.tuneSub}>
                      {settingsLabel(recommendedConfig)}
                      {speedTest ? ' · from your speed test' : ' · from your phone’s specs'}
                    </Text>
                  </View>
                  <TouchableOpacity
                    accessibilityRole="button"
                    style={[styles.btnSolidWide, speedTestStep ? styles.dim : null]}
                    disabled={!!speedTestStep}
                    onPress={onApplyRecommended}>
                    <Text style={styles.btnSolidText}>
                      {loaded ? 'Use these and reload' : 'Use these settings'}
                    </Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          ) : null}
          <View style={styles.card0}>
            <View style={styles.tuneBlock}>
              <View style={styles.tuneHead}>
                <Text style={styles.tuneTitle}>Creativity</Text>
                <Text style={styles.tuneValue}>{runtimeConfig.temperature.toFixed(1)}</Text>
              </View>
              <SliderBar
                value={runtimeConfig.temperature}
                min={0}
                max={1.5}
                step={0.1}
                accessibilityLabel="Creativity"
                formatValue={v => v.toFixed(1)}
                onChange={temperature => onUpdateRuntimeConfig({ temperature })}
              />
              <View style={styles.tuneEnds}>
                <Text style={styles.tuneEnd}>Precise</Text>
                <Text style={styles.tuneEnd}>Creative</Text>
              </View>
            </View>
            <View style={styles.divider} />
            <View style={styles.tuneBlock}>
              <View>
                <Text style={styles.tuneTitle}>Memory window</Text>
                <Text style={styles.tuneSub}>
                  How much of a chat it reads word for word. Older parts are summarized.
                </Text>
              </View>
              <SegmentedControl
                height={40}
                options={[
                  { id: '2048', label: '2K' },
                  { id: '4096', label: '4K' },
                  { id: '8192', label: '8K' },
                ]}
                value={String(runtimeConfig.contextLength) as '2048' | '4096' | '8192'}
                onChange={v =>
                  onUpdateRuntimeConfig({
                    contextLength: Number(v) as RuntimeConfig['contextLength'],
                  })
                }
              />
            </View>
            <View style={styles.divider} />
            <View style={styles.tuneRow}>
              <View style={styles.flex}>
                <Text style={styles.tuneTitle}>CPU threads</Text>
                <Text style={styles.tuneSub}>Faster, but uses more battery</Text>
              </View>
              <View style={styles.stepper}>
                <TouchableOpacity
                  accessibilityLabel="Fewer threads"
                  style={styles.stepBtn}
                  onPress={() => {
                    const i = THREAD_STEPS.indexOf(runtimeConfig.threads);
                    onUpdateRuntimeConfig({ threads: THREAD_STEPS[Math.max(0, i - 1)] });
                  }}>
                  <Minus size={16} color={colors.textPrimary} />
                </TouchableOpacity>
                <Text style={styles.stepValue}>{runtimeConfig.threads}</Text>
                <TouchableOpacity
                  accessibilityLabel="More threads"
                  style={styles.stepBtn}
                  onPress={() => {
                    const i = THREAD_STEPS.indexOf(runtimeConfig.threads);
                    onUpdateRuntimeConfig({
                      threads: THREAD_STEPS[Math.min(THREAD_STEPS.length - 1, i + 1)],
                    });
                  }}>
                  <Plus size={16} color={colors.textPrimary} />
                </TouchableOpacity>
              </View>
            </View>
            <View style={styles.divider} />
            <View style={styles.tuneRow}>
              <View style={styles.flex}>
                <Text style={styles.tuneTitle}>GPU acceleration</Text>
                <Text style={styles.tuneSub}>Faster replies on supported phones</Text>
              </View>
              <ToggleSwitch
                accessibilityLabel="GPU acceleration"
                value={runtimeConfig.gpuOffload}
                onValueChange={gpuOffload => onUpdateRuntimeConfig({ gpuOffload })}
              />
            </View>
          </View>
          {loaded ? (
            <Text style={styles.footNote}>
              Changes apply the next time you load a model.
            </Text>
          ) : null}
        </Section>
      </View>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  visionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 32,
  },
  visionText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  flex: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  statRow: {
    flexDirection: 'row',
    gap: 8,
  },
  ramNote: {
    marginTop: -10,
    paddingHorizontal: 4,
    fontSize: 12,
    lineHeight: 17,
    color: colors.textMuted,
  },
  statCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  statText: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.6,
    color: colors.textMuted,
  },
  statValue: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  statSub: {
    fontSize: 12,
    color: colors.textMuted,
  },
  card: {
    gap: 12,
    padding: 16,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  card0: {
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  runningCard: {
    borderColor: colors.accentBorder,
  },
  runHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  idleOrb: {
    opacity: 0.45,
  },
  runName: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  liveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.statusLive,
  },
  liveText: {
    fontSize: 12.5,
    color: tints.green.fg,
  },
  desc: {
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  miniStats: {
    flexDirection: 'row',
    gap: 8,
  },
  miniStat: {
    flex: 1,
    gap: 2,
    padding: 10,
    borderRadius: 14,
    backgroundColor: colors.surfaceRecessed,
  },
  miniLabel: {
    fontSize: 11,
    color: colors.textMuted,
  },
  miniValue: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  twoBtns: {
    flexDirection: 'row',
    gap: 8,
  },
  btnWide: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  status: {
    fontSize: 12.5,
    color: colors.textMuted,
  },
  modelRow: {
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  modelHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  modelName: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  modelDesc: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  divider: {
    height: 1,
    marginHorizontal: 16,
    backgroundColor: colors.borderSubtle,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnSolid: {
    height: 38,
    paddingHorizontal: 16,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  btnSolidWide: {
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    backgroundColor: colors.accent,
  },
  btnSolidText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.onAccent,
  },
  btnNeutral: {
    height: 38,
    paddingHorizontal: 16,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  btnNeutralText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  btnOutline: {
    height: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: colors.accentBorder,
  },
  btnOutlineText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.accentBright,
  },
  dim: {
    opacity: 0.45,
  },
  bar: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    backgroundColor: colors.track,
  },
  barFill: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.accent,
  },
  warnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  warnText: {
    fontSize: 12,
    color: colors.statusWarn,
  },
  addCard: {
    gap: 12,
  },
  importBtn: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 22,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderDashed,
  },
  importText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  orRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  orLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.border,
  },
  orText: {
    fontSize: 12,
    color: colors.textMuted,
  },
  field: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  input: {
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRecessed,
    fontSize: 14,
    color: colors.textPrimary,
  },
  tuneBlock: {
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  tuneHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  tuneTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  tuneValue: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.accentBright,
  },
  tuneSub: {
    fontSize: 12.5,
    color: colors.textMuted,
  },
  tuneEnds: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  tuneEnd: {
    fontSize: 12,
    color: colors.textMuted,
  },
  tuneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 2,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRecessed,
  },
  stepBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepValue: {
    width: 20,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  speedBox: {
    gap: 8,
    paddingTop: 4,
  },
  speedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  speedText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  speedNote: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.textMuted,
  },
  linkBtn: {
    alignSelf: 'flex-start',
    minHeight: 32,
    justifyContent: 'center',
  },
  linkText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.accentBright,
  },
  needleNote: {
    fontSize: 12,
    color: colors.accentBright,
  },
  needleCard: {
    gap: 10,
  },
  bestCard: {
    gap: 10,
    marginBottom: 8,
  },
  footNote: {
    paddingHorizontal: 4,
    fontSize: 12,
    color: colors.textMuted,
  },
});
