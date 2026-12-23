import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  Share,
  StatusBar,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { ActivityLog } from './src/activity/ActivityLog';
import { llamaEngine } from './src/llm/LlamaEngine';
import { chatSystemPrompt, chatWarmUp, filesForPeer, runAgentTurn } from './src/agent/AgentOrchestrator';
import { DexMesh, generateMeshToken, type MeshSettings } from './src/mesh/DexMesh';
import {
  ANNOUNCE_EVERY_MS,
  announceToPeer,
  applyPeerSeen,
  ensureHost,
  rememberPeerSeen,
} from './src/mesh/LinkedDevices';
import {
  adjustForState,
  countFastCores,
  recommendModel,
  recommendSettings,
  tooSlowAtGb,
  slowerThanTested,
  testIsStale,
  threadOptions,
  toThreadSetting,
  type DeviceSpecs,
  type SpeedTest,
} from './src/llm/DeviceTuning';
import { runSpeedTest, SpeedTestStore, type SpeedTestStep } from './src/llm/SpeedTest';
import { briefCity, DEFAULT_BRIEF_TIME, nextBriefTime } from './src/brief/MorningBrief';
import { DayStore } from './src/day/DayStore';
import { NOTE_PROMPT, noteKind } from './src/day/noteKind';
import { DayNative } from './src/native/DayNative';
import { Needle, NEEDLE_MODEL } from './src/llm/Needle';
import { getModelFile } from './src/native/NativeBridges';
import { MemoryBank } from './src/memory/MemoryBank';
import {
  NetSecrets,
  SECRET_BRAVE_KEY,
  SECRET_CLOUD_KEY,
  SECRET_MESH_CLIENT_TOKEN,
} from './src/native/NetSecrets';
import { DEFAULT_CLOUD } from './src/cloud/CloudEngine';
import { Files, isCancel, type PickedFile } from './src/native/Files';
import { PhoneFiles } from './src/native/PhoneFiles';
import {
  backupFileName,
  buildBackup,
  chatToText,
  mergeBackup,
  parseBackup,
  remindersToRestore,
} from './src/storage/Backup';
import { DEFAULT_WEB_SEARCH } from './src/web/WebSearch';
import {
  DeviceAgent,
  type NativePermissionStatus,
} from './src/native/DeviceAgent';
import {
  CURATED_GGUF_CATALOG,
  isProjectorFile,
  type DeviceMemoryInfo,
  type DeviceSpecsInfo,
  type LocalModelFile,
  ModelManager,
} from './src/native/ModelManager';
import {
  AppLaunch,
  PlansNativeApi,
  type LaunchPayload,
} from './src/native/NativeBridges';
import { PlansStore, useReminders } from './src/plans/PlansStore';
import { TaskResults } from './src/plans/ScheduledTasks';
import {
  clearPersistedState,
  loadPersistedState,
  savePersistedState,
} from './src/storage/localStore';
import type {
  ActiveSheet,
  BriefSettings,
  ChatSession,
  ModelItem,
  PermissionItem,
  PersonalizeTab,
  RoutineItem,
  RuntimeConfig,
  ToolPolicyItem,
  UserPreferences,
  VoiceSettings,
} from './src/types/ui';
import { chatToOpen } from './src/ui/chatPreview';
import { HistoryDrawer } from './src/ui/components/HistoryDrawer';
import { A2UIGalleryModal } from './src/ui/screens/A2UIGalleryModal';
import { AccessSheet } from './src/ui/screens/AccessSheet';
import { ActivitySheet } from './src/ui/screens/ActivitySheet';
import { AgentScreen } from './src/ui/screens/AgentScreen';
import { DevicesSheet } from './src/ui/screens/DevicesSheet';
import { DayShell, placeFor, usePlace } from './src/ui/day/DayShell';
import { DEFAULT_EVENING_TIME, type YouSheet } from './src/ui/day/YouScreen';
import { ModelsSheet } from './src/ui/screens/ModelsSheet';
import { PersonalizationSheet } from './src/ui/screens/PersonalizationSheet';
import { ExpiryStore } from './src/day/expiries';
import { LoanStore } from './src/day/loans';
import { isTodoDone, todosForRange, TodoStore, useTodos } from './src/plans/TodoStore';
import { PlansSheet } from './src/ui/screens/PlansSheet';
import { RemoteScreen } from './src/ui/screens/RemoteScreen';
import { ShortcutsSheet } from './src/ui/screens/ShortcutsSheet';
import { VoiceSettingsSheet } from './src/ui/screens/VoiceSettingsSheet';
import { colors } from './src/ui/theme';
import { langOf } from './src/language/script';
import { DEFAULT_VOICE_SETTINGS } from './src/voice/VoiceService';

const VOICE_NAMES: Record<VoiceSettings['engine'], string> = { system: 'Phone', whisper_base: 'Whisper', whisper_small: 'Whisper, larger' };

const OPENABLE_SHEETS: ActiveSheet[] = [
  'personalize',
  'models',
  'access',
  'gallery',
  'activity',
  'voice',
  'shortcuts',
  'devices',
];

function buildModelsFromDisk(
  diskFiles: LocalModelFile[],
  loadedId: string | null,
  prevModels: ModelItem[],
): ModelItem[] {
  const byFileName = new Map(diskFiles.map(f => [f.name.toLowerCase(), f]));
  const prevById = new Map(prevModels.map(m => [m.id, m]));
  const usedDiskNames = new Set<string>();

  const curated: ModelItem[] = CURATED_GGUF_CATALOG.map(cat => {
    const match = byFileName.get(cat.fileName.toLowerCase());
    const prevVision = prevById.get(cat.id)?.vision;
    const visionFile = cat.vision
      ? byFileName.get(cat.vision.fileName.toLowerCase())
      : undefined;
    const vision: ModelItem['vision'] = cat.vision
      ? {
          ...cat.vision,
          path: visionFile?.path,
          // Keep showing progress while the add-on is still coming down.
          progress: visionFile ? undefined : prevVision?.progress,
        }
      : undefined;
    if (match) {
      usedDiskNames.add(match.name.toLowerCase());
      return {
        id: cat.id,
        name: cat.name,
        fileName: match.name,
        localPath: match.path,
        family: cat.family,
        quant: cat.quant,
        sizeGb: Number((match.sizeBytes / 1024 ** 3).toFixed(2)) || cat.sizeGb,
        minRamGb: cat.minRamGb,
        recommended: cat.recommended,
        description: cat.description,
        status: loadedId === cat.id ? 'loaded' : 'installed',
        downloadProgress: 1,
        customUrl: cat.url,
        vision,
      };
    }

    const existing = prevById.get(cat.id);
    if (existing?.status === 'downloading') {
      return {
        ...existing,
        fileName: cat.fileName,
        customUrl: cat.url,
        vision,
      };
    }

    return {
      id: cat.id,
      name: cat.name,
      fileName: cat.fileName,
      family: cat.family,
      quant: cat.quant,
      sizeGb: cat.sizeGb,
      minRamGb: cat.minRamGb,
      recommended: cat.recommended,
      description: cat.description,
      status: 'available',
      downloadProgress: 0,
      customUrl: cat.url,
      vision,
    };
  });

  const extras: ModelItem[] = diskFiles
    .filter(f => !usedDiskNames.has(f.name.toLowerCase()) && !isProjectorFile(f.name))
    .map(f => {
      const id = `local_${f.name}`;
      return {
        id,
        name: f.name.replace(/\.gguf$/i, ''),
        fileName: f.name,
        localPath: f.path,
        family: 'Imported',
        quant: 'GGUF',
        sizeGb: Number((f.sizeBytes / 1024 ** 3).toFixed(2)) || 1.0,
        minRamGb: 4,
        description: 'Local GGUF file stored on device.',
        status: loadedId === id ? 'loaded' : 'installed',
        downloadProgress: 1,
      };
    });

  return [...extras, ...curated];
}

function mapPermissionsToItems(
  status: NativePermissionStatus,
): PermissionItem[] {
  return [
    {
      id: 'sms_contacts',
      title: 'Messages & contacts',
      subtitle: 'Read and send SMS, look up names',
      kind: 'runtime',
      enabled: status.smsRead && status.smsSend && status.contacts,
      capabilities: ['read_sms', 'search_contacts', 'send_sms'],
    },
    {
      id: 'phone_calls',
      title: 'Phone calls',
      subtitle: 'Place calls after you confirm',
      kind: 'runtime',
      enabled: status.callPhone,
      capabilities: ['make_call'],
    },
    {
      id: 'microphone',
      title: 'Microphone',
      subtitle: 'Talk to it instead of typing',
      kind: 'runtime',
      enabled: status.recordAudio,
      capabilities: ['voice'],
    },
    {
      id: 'calendar',
      title: 'Calendar',
      subtitle: 'See and add events in Plans',
      kind: 'runtime',
      enabled: !!status.calendar,
      capabilities: ['get_calendar_events', 'add_calendar_event'],
    },
    {
      id: 'dnd_access',
      title: 'Do Not Disturb & Silent',
      subtitle: 'Switch Silent, Vibrate, Ring & Do Not Disturb',
      kind: 'system_service',
      enabled: !!status.dndAccess,
      capabilities: ['set_dnd', 'set_ringer_mode'],
    },
    {
      id: 'write_settings',
      title: 'Brightness & rotation',
      subtitle: 'Change system brightness and auto-rotate',
      kind: 'system_service',
      enabled: status.writeSettings,
      capabilities: ['set_brightness', 'set_auto_rotate'],
    },
    {
      id: 'notif_listener',
      title: 'App notifications',
      subtitle: 'Sum up WhatsApp, Telegram and email',
      kind: 'system_service',
      enabled: status.notificationListener,
      capabilities: ['get_recent_notifications', 'reply_to_notification'],
    },
    {
      id: 'files',
      title: 'Files on this phone',
      subtitle: 'Optional · finds a file by its name, opens it when you tap',
      kind: 'system_service',
      enabled: !!status.files,
      capabilities: ['find_files'],
    },
    {
      id: 'accessibility',
      title: 'Screen reader & taps',
      subtitle: 'Optional · auto-taps in other apps (some banking apps block this)',
      kind: 'system_service',
      enabled: status.accessibility,
      capabilities: ['read_screen_text', 'perform_ui_action'],
    },
    {
      id: 'overlay',
      title: 'Floating overlay',
      subtitle: 'Stop button and bubble over other apps',
      kind: 'system_service',
      enabled: status.overlay,
      capabilities: ['floating_orb', 'emergency_stop'],
    },
    {
      id: 'battery_unrestricted',
      title: 'Background survival',
      subtitle: 'Optional · keeps scheduled tasks & Dex Mesh alive on Vivo / iQOO',
      kind: 'system_service',
      enabled: status.batteryUnrestricted !== false,
      capabilities: ['dex_mesh', 'schedule_task'],
    },
  ];
}

/** Runtime permission groups the native side knows how to request. */
const RUNTIME_PERMISSION_KEYS: Record<string, string> = {
  sms_contacts: 'sms_contacts',
  phone_calls: 'phone_calls',
  microphone: 'record_audio',
  calendar: 'calendar',
};

const INITIAL_POLICIES: ToolPolicyItem[] = [
  {
    name: 'send_sms',
    label: 'Sending messages',
    category: 'Messaging',
    requireApproval: true,
  },
  {
    name: 'reply_to_notification',
    label: 'Replying to notifications',
    category: 'Messaging',
    requireApproval: true,
  },
  {
    name: 'make_call',
    label: 'Placing phone calls',
    category: 'Phone',
    requireApproval: true,
  },
  {
    name: 'perform_ui_action',
    label: 'Tapping inside other apps',
    category: 'Automation',
    requireApproval: true,
  },
  {
    name: 'set_volume',
    label: 'Changing system volume',
    category: 'Controls',
    requireApproval: false,
  },
  {
    name: 'web_search',
    label: 'Searching the web',
    category: 'Internet',
    requireApproval: false,
  },
];

const BUILT_IN_ROUTINES: RoutineItem[] = [
  {
    id: 'assistant',
    name: 'Assistant',
    subtitle: 'General on-device help across apps & settings',
    instructions: 'Be helpful, accurate, and ask before external actions.',
    samplePrompt: '',
    builtIn: true,
  },
  {
    id: 'morning_brief',
    name: 'Morning Brief',
    subtitle: 'Overnight messages, battery & priority reply',
    instructions: 'Summarize battery, urgent alerts, and pending replies.',
    samplePrompt: 'Give me my Morning Brief',
    builtIn: true,
  },
  {
    id: 'focus_mode',
    name: 'Focus Mode',
    subtitle: 'Do Not Disturb, timer & low distraction',
    instructions: 'Prioritize Do Not Disturb and focus timer setup.',
    samplePrompt: 'Check phone controls and set a 25 minute focus timer',
    builtIn: true,
  },
  {
    id: 'quick_responder',
    name: 'Quick Responder',
    subtitle: 'Draft crisp replies to recent threads',
    instructions: 'Keep drafted messages under 2 sentences.',
    samplePrompt: 'Summarize my unread messages',
    builtIn: true,
  },
];

function createInitialPreferences(): UserPreferences {
  return {
    displayName: '', // asked on first open
    customInstructions: '',
    responseStyle: 'natural',
    memoryEnabled: true,
    memories: [],
    activeRoutineId: 'assistant',
    routines: BUILT_IN_ROUTINES,
  };
}

const OPENS_APP_RE = /^\s*(?:please\s+)?(?:open|launch|start|play|navigate|show)\b/i;

const DEFAULT_MESH: MeshSettings = {
  hostEnabled: false,
  hostPort: 43127,
  hostPin: '',
  pairedPeerName: '',
  pairedPeerUrl: '',
  offloadMode: 'phone_only',
  defaultTvBrand: 'samsung',
  defaultAcBrand: 'lg',
};

function createEmptySession(temporary = false): ChatSession {
  return {
    id: `chat_${Date.now()}`,
    title: temporary ? 'Temporary chat' : 'New chat',
    ...(temporary ? { temporary: true } : null),
    updatedAt: Date.now(),
    group: 'Today',
    messages: [],
    surfaces: {},
  };
}

function AppShell() {
  const insets = useSafeAreaInsets();
  const [hydrated, setHydrated] = useState(false);
  const [sessions, setSessions] = useState<ChatSession[]>(() => [
    createEmptySession(),
  ]);
  const [activeSessionId, setActiveSessionId] = useState<string>(
    () => sessions[0].id,
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeSheet, setActiveSheet] = useState<ActiveSheet>('none');
  const [personalizeTab, setPersonalizeTab] =
    useState<PersonalizeTab>('profile');
  const [preferences, setPreferences] = useState<UserPreferences>(() =>
    createInitialPreferences(),
  );
  const [models, setModels] = useState<ModelItem[]>(() =>
    buildModelsFromDisk([], null, []),
  );
  const [loadedModelId, setLoadedModelId] = useState<string | null>(null);
  const [loadingModelId, setLoadingModelId] = useState<string | null>(null);
  const [loadProgress, setLoadProgress] = useState(0);
  const [memoryInfo, setMemoryInfo] = useState<DeviceMemoryInfo | null>(null);
  const [runtimeConfig, setRuntimeConfig] = useState<RuntimeConfig>({
    contextLength: 4096,
    threads: 4,
    temperature: 0.2,
    gpuOffload: false,
  });
  // Fitting models and settings to this phone.
  const [specsInfo, setSpecsInfo] = useState<DeviceSpecsInfo | null>(null);
  const [specsLoaded, setSpecsLoaded] = useState(false);
  const [speedTests, setSpeedTests] = useState<Record<string, SpeedTest>>({});
  const [gpuUnsafe, setGpuUnsafe] = useState<string[]>([]);
  const [speedTestStep, setSpeedTestStep] = useState<SpeedTestStep | null>(null);
  const [lightReason, setLightReason] = useState<string | null>(null);
  const [slowReplies, setSlowReplies] = useState(false);
  const speedSamples = useRef<number[]>([]);
  const speedTestCancel = useRef(false);
  /** The settings were chosen (by the user or a test), so specs don't override them. */
  const configChosen = useRef(false);
  const prefsForWarmUp = useRef(preferences);
  prefsForWarmUp.current = preferences;
  const chatForWarmUp = useRef<ChatSession | null>(null);
  const runtimeRef = useRef(runtimeConfig);
  runtimeRef.current = runtimeConfig;
  const [permissions, setPermissions] = useState<PermissionItem[]>(() =>
    mapPermissionsToItems({
      smsRead: false,
      smsSend: false,
      contacts: false,
      callPhone: false,
      recordAudio: false,
      postNotifications: false,
      notificationListener: false,
      accessibility: false,
      overlay: false,
      writeSettings: false,
    }),
  );
  const [toolPolicies, setToolPolicies] =
    useState<ToolPolicyItem[]>(INITIAL_POLICIES);
  const policiesRef = useRef(toolPolicies);
  policiesRef.current = toolPolicies;
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>(
    DEFAULT_VOICE_SETTINGS,
  );
  /** Counts up: the chat starts listening each time. */
  const [talkNow, setTalkNow] = useState(0);
  const at = usePlace();
  const { goTab, openPage, setPlace } = at;
  const [pendingPrompt, setPendingPrompt] = useState<{
    id: string;
    text: string;
    sharedFile?: PickedFile;
  } | null>(null);
  const reminders = useReminders();
  const todos = useTodos();
  useEffect(() => {
    TodoStore.load().catch(() => undefined);
  }, []);

  const loadedModelIdRef = useRef<string | null>(null);
  loadedModelIdRef.current = loadedModelId;
  /** The model to bring back after a restart: the last one loaded, until the user unloads it. */
  const lastModelRef = useRef<string | null>(null);
  const autoLoadTried = useRef(false);
  /** The last model is about to come back after a restart; true until its load starts. */
  const [bringingBack, setBringingBack] = useState(false);
  /** The model files on the phone have been read at least once. */
  const diskReadRef = useRef(false);

  const refreshNativeState = useCallback(async () => {
    try {
      const [mem, diskFiles, permStatus] = await Promise.all([
        ModelManager.getDeviceMemoryInfo(),
        ModelManager.listModels(),
        DeviceAgent.getPermissionStatus(),
      ]);

      setMemoryInfo(mem);
      diskReadRef.current = true;
      setModels(prev =>
        buildModelsFromDisk(diskFiles, loadedModelIdRef.current, prev),
      );
      setPermissions(mapPermissionsToItems(permStatus));

      await PlansStore.refresh();
    } catch {
      // Safe fallback in non-Android test environments
      if (!diskReadRef.current) setBringingBack(false);
    }
  }, []);

  // Hydrate persisted state + native device state
  useEffect(() => {
    let mounted = true;
    loadPersistedState().then(saved => {
      if (!mounted) return;
      if (saved) {
        if (saved.sessions && saved.sessions.length > 0) {
          // Yesterday's chat stays in the list; the app opens ready for a new one.
          const open = chatToOpen(saved.sessions) ?? createEmptySession();
          setSessions(saved.sessions.some(s => s.id === open.id) ? saved.sessions : [open, ...saved.sessions]);
          setActiveSessionId(open.id);
        }
        if (saved.preferences) {
          setPreferences(prev => ({
            ...prev,
            ...saved.preferences,
            routines:
              saved.preferences?.routines &&
              saved.preferences.routines.length > 0
                ? saved.preferences.routines
                : prev.routines,
          }));
        }
        if (saved.loadedModelId) {
          lastModelRef.current = saved.loadedModelId;
          setBringingBack(!!saved.loadedModelId);
        }
        if (saved.runtimeConfig) {
          setRuntimeConfig(saved.runtimeConfig);
        }
        if (saved.runtimeConfigChosen) {
          configChosen.current = true;
        }
        if (saved.toolPolicies) {
          const savedPolicies = saved.toolPolicies;
          // Newer switches (e.g. web search) join older saved lists.
          setToolPolicies([
            ...savedPolicies,
            ...INITIAL_POLICIES.filter(p => !savedPolicies.some(x => x.name === p.name)),
          ]);
        }
        if (saved.voiceSettings) {
          setVoiceSettings({ ...DEFAULT_VOICE_SETTINGS, ...saved.voiceSettings });
        }
      }
      setHydrated(true);
    });

    ActivityLog.hydrate();
    refreshNativeState();
    return () => {
      mounted = false;
    };
  }, [refreshNativeState]);

  // Refresh permissions/notifications when returning from Android Settings
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        refreshNativeState();
      }
    });
    return () => sub.remove();
  }, [refreshNativeState]);

  // Subscribe to real GGUF download progress events
  useEffect(() => {
    const unsub = ModelManager.subscribeDownloadProgress(ev => {
      setModels(prev =>
        prev.map(m => {
          if (m.vision && m.vision.fileName === ev.fileName) {
            const progress =
              ev.status === 'downloading' ? Math.max(0.01, ev.progress) : undefined;
            return { ...m, vision: { ...m.vision, progress } };
          }
          if (m.fileName !== ev.fileName) return m;
          if (ev.status === 'downloading') {
            return {
              ...m,
              status: 'downloading',
              downloadProgress: ev.progress,
            };
          }
          if (ev.status === 'cancelled' || ev.status === 'error') {
            return { ...m, status: 'available', downloadProgress: 0 };
          }
          return m;
        }),
      );
      if (ev.status === 'completed') {
        refreshNativeState();
      }
    });
    return unsub;
  }, [refreshNativeState]);

  // Debounced persistence
  useEffect(() => {
    if (!hydrated) return;
    if (sessions.some(s => s.messages.some(m => m.isStreaming))) return;
    const handle = setTimeout(() => {
      // Temporary chats are never written to storage.
      const kept = sessions.filter(s => !s.temporary);
      savePersistedState({
        sessions: kept.length > 0 ? kept : [createEmptySession()],
        activeSessionId: kept.some(s => s.id === activeSessionId)
          ? activeSessionId
          : kept[0]?.id ?? '',
        preferences,
        runtimeConfig,
        runtimeConfigChosen: configChosen.current,
        toolPolicies,
        voiceSettings,
        loadedModelId: loadedModelId ?? lastModelRef.current,
      });
    }, 350);
    return () => clearTimeout(handle);
  }, [
    hydrated,
    loadedModelId,
    sessions,
    activeSessionId,
    preferences,
    runtimeConfig,
    toolPolicies,
    voiceSettings,
  ]);

  // Once for everyone, also after the update that brought the day screens.
  const firstMinutes = hydrated && !preferences.started;

  // What the day screens and the notes need to know from the settings.
  const city = briefCity(preferences);
  useEffect(() => {
    if (hydrated) DayStore.setCity(city);
  }, [city, hydrated]);
  useEffect(() => {
    if (hydrated) DayNative.setNoteVoice(voiceSettings.voiceName ?? null, voiceSettings.speechRate).catch(() => undefined);
  }, [hydrated, voiceSettings.speechRate, voiceSettings.voiceName]);

  // Saved chats are on screen: let the splash (orb) go after this frame.
  useEffect(() => {
    if (!hydrated) return;
    const raf = requestAnimationFrame(() => AppLaunch.appReady());
    return () => cancelAnimationFrame(raf);
  }, [hydrated]);

  // Reminders change from notifications (Done / Snooze) and after reboots.
  useEffect(() => PlansNativeApi.subscribe(() => PlansStore.refresh()), []);

  const activeSession = useMemo(
    () => sessions.find(s => s.id === activeSessionId) ?? sessions[0],
    [activeSessionId, sessions],
  );
  chatForWarmUp.current = activeSession;

  const handleUpdateSession = useCallback(
    (sessionId: string, updater: (prev: ChatSession) => ChatSession) => {
      setSessions(prev =>
        prev.map(s => (s.id === sessionId ? updater(s) : s)),
      );
    },
    [],
  );

  const handleNewChat = useCallback(() => {
    const existingEmpty = sessions.find(s => s.messages.length === 0 && !s.temporary);
    if (existingEmpty) {
      setActiveSessionId(existingEmpty.id);
      return;
    }
    const fresh = createEmptySession();
    setSessions(prev => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
  }, [sessions]);

  /** A chat that is never saved and uses no memory (like incognito). */
  const handleNewTemporaryChat = useCallback(() => {
    const fresh = createEmptySession(true);
    setSessions(prev => [fresh, ...prev.filter(s => !s.temporary)]);
    setActiveSessionId(fresh.id);
  }, []);

  // Leaving a temporary chat throws it away.
  useEffect(() => {
    setSessions(prev =>
      prev.some(s => s.temporary && s.id !== activeSessionId)
        ? prev.filter(s => !s.temporary || s.id === activeSessionId)
        : prev,
    );
  }, [activeSessionId]);

  const drawerSessions = useMemo(() => sessions.filter(s => !s.temporary), [sessions]);

  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const preferencesRef = useRef(preferences);
  preferencesRef.current = preferences;
  const activeSessionIdRef = useRef(activeSessionId);
  activeSessionIdRef.current = activeSessionId;

  // Lets the agent save / forget memories and search earlier chats. The refs
  // are updated straight away so two saves in one turn see each other.
  useEffect(
    () =>
      MemoryBank.attach({
        isEnabled: () => preferencesRef.current.memoryEnabled,
        list: () => preferencesRef.current.memories,
        add: item => {
          const p = preferencesRef.current;
          preferencesRef.current = { ...p, memories: [item, ...p.memories] };
          setPreferences(prev =>
            prev.memories.some(m => m.id === item.id)
              ? prev
              : { ...prev, memories: [item, ...prev.memories] },
          );
        },
        remove: id => {
          const p = preferencesRef.current;
          preferencesRef.current = {
            ...p,
            memories: p.memories.filter(m => m.id !== id),
          };
          setPreferences(prev => ({
            ...prev,
            memories: prev.memories.filter(m => m.id !== id),
          }));
        },
        sessions: () => sessionsRef.current.filter(s => !s.temporary),
        activeSessionId: () => activeSessionIdRef.current,
      }),
    [],
  );

  /** Switch to an empty chat (reusing one if it exists) for a handed-over prompt. */
  const openFreshChat = useCallback(() => {
    const existingEmpty = sessionsRef.current.find(
      s => s.messages.length === 0 && !s.temporary,
    );
    if (existingEmpty) {
      setActiveSessionId(existingEmpty.id);
      return;
    }
    const fresh = createEmptySession();
    setSessions(prev => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
  }, []);

  /** Answers from scheduled tasks become chats of their own. */
  const addTaskSessions = useCallback((list: ChatSession[]) => {
    if (!list.length) return;
    setSessions(prev => {
      const known = new Set(prev.map(s => s.id));
      const fresh = list.filter(s => !known.has(s.id)).reverse();
      return fresh.length ? [...fresh, ...prev] : prev;
    });
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    TaskResults.takePending().then(addTaskSessions);
    const detach = TaskResults.attach(s => addTaskSessions([s]));
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') TaskResults.takePending().then(addTaskSessions);
    });
    return () => {
      detach();
      sub.remove();
    };
  }, [addTaskSessions, hydrated]);

  const handleLaunch = useCallback(
    (payload: LaunchPayload | null) => {
      if (!payload) return;
      const prompt = payload.prompt?.trim();
      const sheet = payload.openSheet;
      setDrawerOpen(false);
      if (payload.openSession) {
        // A scheduled task's notification: open its answer.
        const id = payload.openSession;
        setActiveSheet('none');
        goTab('ask');
        TaskResults.takePending().then(list => {
          addTaskSessions(list);
          setActiveSessionId(id);
        });
        return;
      }
      if (sheet === 'remember') {
        if (prompt) {
          setPreferences(prev => ({
            ...prev,
            memories: [
              { id: `mem_${Date.now()}`, text: prompt, createdAt: Date.now() },
              ...prev.memories,
            ],
          }));
        }
        setPersonalizeTab('memory');
        setActiveSheet('personalize');
        return;
      }
      if (prompt || payload.sharedFile?.path) {
        setActiveSheet('none');
        goTab('ask');
        openFreshChat();
        setPendingPrompt({
          id: `launch_${Date.now()}`,
          text: prompt ?? '',
          sharedFile: payload.sharedFile,
        });
      }
      const place = placeFor(sheet);
      if (place) {
        if (sheet === 'plans') PlansStore.refresh();
        setActiveSheet('none');
        setPlace(place);
      } else if (sheet && OPENABLE_SHEETS.includes(sheet as ActiveSheet)) {
        setActiveSheet(sheet as ActiveSheet);
      }
    },
    [addTaskSessions, goTab, openFreshChat, setPlace],
  );

  // Prompts and sheets handed over by the assist panel, the share menu
  // and reminder notifications. Waits for saved chats so nothing is lost.
  useEffect(() => {
    if (!hydrated) return;
    AppLaunch.consumeLaunchIntent().then(handleLaunch).catch(() => {});
    return AppLaunch.subscribe(() => {
      AppLaunch.consumeLaunchIntent().then(handleLaunch).catch(() => {});
    });
  }, [handleLaunch, hydrated]);

  const handleOpenSheet = useCallback(
    (sheet: ActiveSheet) => {
      setDrawerOpen(false);
      if (sheet === 'plans' || sheet === 'money') goTab(sheet);
      else setActiveSheet(sheet);
    },
    [goTab],
  );

  /** A row in You, or the last line of Plans. */
  const handleYouSheet = useCallback((sheet: YouSheet | 'plans') => {
    if (sheet === 'about' || sheet === 'backup') {
      setPersonalizeTab('profile');
      setActiveSheet('personalize');
    } else setActiveSheet(sheet);
  }, []);

  const handleTogglePinSession = useCallback((sessionId: string) => {
    setSessions(prev =>
      prev.map(s => (s.id === sessionId ? { ...s, pinned: !s.pinned } : s)),
    );
  }, []);

  const handleRenameSession = useCallback(
    (sessionId: string, newTitle: string) => {
      setSessions(prev =>
        prev.map(s => (s.id === sessionId ? { ...s, title: newTitle } : s)),
      );
    },
    [],
  );

  const handleDeleteSession = useCallback(
    (sessionId: string) => {
      setSessions(prev => {
        const remaining = prev.filter(s => s.id !== sessionId);
        if (remaining.length === 0) {
          const fallback = createEmptySession();
          setActiveSessionId(fallback.id);
          return [fallback];
        }
        if (sessionId === activeSessionId) {
          setActiveSessionId(remaining[0].id);
        }
        return remaining;
      });
    },
    [activeSessionId],
  );

  const handleShareSession = useCallback(
    (sessionId: string) => {
      const target = sessions.find(s => s.id === sessionId);
      if (!target || target.messages.length === 0) return;
      Share.share({
        title: target.title,
        message: chatToText(target, { userName: preferences.displayName }),
      }).catch(() => undefined);
    },
    [preferences.displayName, sessions],
  );

  const handleExportBackup = useCallback(async () => {
    if (!Files.isAvailable()) {
      Alert.alert('Backup', 'Saving a backup works on the phone.');
      return;
    }
    await Promise.all([TodoStore.load(), LoanStore.load(), ExpiryStore.load()]);
    const backup = buildBackup({
      sessions,
      preferences,
      runtimeConfig,
      toolPolicies,
      voiceSettings,
      reminders: PlansStore.all(),
      todos: TodoStore.all(),
      loans: LoanStore.all(),
      expiries: ExpiryStore.all(),
    });
    try {
      await Files.saveTextDocument(
        backupFileName(),
        'application/json',
        JSON.stringify(backup),
      );
      const chats = backup.data.sessions.length;
      const mems = backup.data.preferences.memories.length;
      Alert.alert(
        'Backup saved',
        `${chats} ${chats === 1 ? 'chat' : 'chats'} and ${mems} ${mems === 1 ? 'memory' : 'memories'} are in the file. Keep it somewhere safe: anyone with the file can read your chats.`,
      );
    } catch (e) {
      if (!isCancel(e)) {
        Alert.alert('Couldn’t save the backup', (e as Error)?.message ?? 'Try again.');
      }
    }
  }, [preferences, runtimeConfig, sessions, toolPolicies, voiceSettings]);

  const handleRestoreBackup = useCallback(async () => {
    if (!Files.isAvailable()) return;
    let picked: { name: string; text: string };
    try {
      picked = await Files.openTextDocument([
        'application/json',
        'text/plain',
        'application/octet-stream',
      ]);
    } catch (e) {
      if (!isCancel(e)) {
        Alert.alert('Couldn’t open the file', (e as Error)?.message ?? 'Try again.');
      }
      return;
    }
    const parsed = parseBackup(picked.text);
    if (!parsed.ok) {
      Alert.alert('Couldn’t restore', parsed.error);
      return;
    }
    const { backup } = parsed;
    const merged = mergeBackup(
      { sessions: sessions.filter(s => !s.temporary), preferences },
      backup,
    );
    setSessions(prev => [...prev.filter(s => s.temporary), ...merged.sessions]);
    setPreferences(merged.preferences);
    if (backup.data.voiceSettings) {
      setVoiceSettings({ ...DEFAULT_VOICE_SETTINGS, ...backup.data.voiceSettings });
    }
    if (backup.data.toolPolicies?.length) {
      const restored = backup.data.toolPolicies;
      setToolPolicies(prev =>
        prev.map(p => {
          const r = restored.find(x => x.name === p.name);
          return r ? { ...p, requireApproval: r.requireApproval } : p;
        }),
      );
    }
    let plans = 0;
    for (const r of remindersToRestore(backup, PlansStore.all())) {
      try {
        await PlansStore.add({
          title: r.title,
          dueAt: r.dueAt,
          note: r.note,
          repeat: r.repeat,
          prompt: r.prompt,
        });
        plans += 1;
      } catch {
        // skip one that can't be scheduled
      }
    }
    await TodoStore.restore(backup.data.todos);
    await LoanStore.merge(backup.data.loans);
    await ExpiryStore.merge(backup.data.expiries);
    const { chats, memories, routines } = merged.summary;
    const parts = [
      `${chats} ${chats === 1 ? 'chat' : 'chats'}`,
      `${memories} ${memories === 1 ? 'memory' : 'memories'}`,
    ];
    if (routines) parts.push(`${routines} ${routines === 1 ? 'routine' : 'routines'}`);
    if (plans) parts.push(`${plans} ${plans === 1 ? 'reminder' : 'reminders'}`);
    const keys =
      backup.data.preferences.webSearch?.provider === 'brave' ||
      (backup.data.preferences.cloud && backup.data.preferences.cloud.mode !== 'off')
        ? ' Keys aren’t in backups: add them again in settings.'
        : '';
    Alert.alert('Backup restored', `Added ${parts.join(', ')}.${keys}`);
  }, [preferences, sessions]);

  const handleResetDemoData = useCallback(async () => {
    await clearPersistedState();
    const fresh = createEmptySession();
    setSessions([fresh]);
    setActiveSessionId(fresh.id);
    setPreferences(createInitialPreferences());
    setToolPolicies(INITIAL_POLICIES);
    setActiveSheet('none');
  }, []);

  const startDownload = useCallback(
    (modelId: string) => {
      const target = models.find(m => m.id === modelId);
      if (!target?.customUrl || !target.fileName) return;
      setModels(prev =>
        prev.map(m =>
          m.id === modelId
            ? { ...m, status: 'downloading', downloadProgress: 0.01 }
            : m,
        ),
      );
      const vision = target.vision;
      const withNeedle =
        CURATED_GGUF_CATALOG.find(c => c.id === modelId)?.actions === 'needle';
      ModelManager.downloadModel(target.customUrl, target.fileName)
        .then(() => {
          // The photo add-on comes right after the model itself.
          if (vision && !vision.path) {
            return ModelManager.downloadModel(vision.url, vision.fileName).then(
              () => undefined,
            );
          }
          return undefined;
        })
        .then(async () => {
          // Models that are weak at actions come with Needle, which picks them.
          if (!withNeedle) return;
          const have = await getModelFile(NEEDLE_MODEL.fileName);
          if (!have.exists) {
            await ModelManager.downloadModel(NEEDLE_MODEL.url, NEEDLE_MODEL.fileName);
          }
        })
        .catch(() => undefined)
        .finally(() => refreshNativeState());
    },
    [models, refreshNativeState],
  );

  const downloadVision = useCallback(
    (modelId: string) => {
      const vision = models.find(m => m.id === modelId)?.vision;
      if (!vision || vision.path) return;
      setModels(prev =>
        prev.map(m =>
          m.id === modelId && m.vision
            ? { ...m, vision: { ...m.vision, progress: 0.01 } }
            : m,
        ),
      );
      ModelManager.downloadModel(vision.url, vision.fileName)
        .catch(() => undefined)
        .finally(() => refreshNativeState());
    },
    [models, refreshNativeState],
  );

  const cancelDownload = useCallback(
    (modelId: string) => {
      const target = models.find(m => m.id === modelId);
      if (!target?.fileName) return;
      const visionName =
        target.vision && target.vision.progress != null ? target.vision.fileName : null;
      Promise.all([
        ModelManager.cancelDownload(target.fileName),
        visionName ? ModelManager.cancelDownload(visionName) : Promise.resolve(true),
      ]).finally(() => refreshNativeState());
    },
    [models, refreshNativeState],
  );

  const loadModel = useCallback(
    async (modelId: string, configOverride?: RuntimeConfig, keepIfLoaded = false) => {
      const target = models.find(m => m.id === modelId);
      if (!target?.localPath) return;
      setLoadingModelId(modelId);
      setLoadProgress(0);
      try {
        // Lighter while battery saver is on, the battery is low, or it's hot.
        const phone = await ModelManager.getPhoneState();
        const { config, reason } = adjustForState(configOverride ?? runtimeConfig, phone);
        setLightReason(reason);
        speedSamples.current = [];
        setSlowReplies(false);
        const loadOpts = { mmprojPath: target.vision?.path };
        const ready =
          keepIfLoaded && (await llamaEngine.reuse?.(target.localPath, config, loadOpts));
        if (!ready) {
          await llamaEngine.loadModel(
            target.localPath,
            config,
            progress => setLoadProgress(progress / 100),
            loadOpts,
          );
        }
        // Read the instructions and the open chat now, so the first message
        // doesn't wait for it.
        const chat = chatForWarmUp.current;
        llamaEngine.warmUp?.(
          chatWarmUp(
            chat?.temporary
              ? { ...prefsForWarmUp.current, memoryEnabled: false }
              : prefsForWarmUp.current,
            !!chat?.temporary,
            chat?.messages ?? [],
            chat?.contextSummary,
            config.contextLength,
          ) ?? [{ role: 'system', content: chatSystemPrompt(prefsForWarmUp.current) }],
        );
        setLoadedModelId(modelId);
        lastModelRef.current = modelId;
        setModels(prev =>
          prev.map(m => {
            if (m.id === modelId) return { ...m, status: 'loaded' };
            if (m.status === 'loaded') return { ...m, status: 'installed' };
            return m;
          }),
        );
      } catch {
        setLoadedModelId(null);
      } finally {
        setLoadingModelId(null);
        setLoadProgress(0);
      }
    },
    [models, runtimeConfig],
  );

  const unloadModel = useCallback(async () => {
    await llamaEngine.unloadModel();
    lastModelRef.current = null;
    setLoadedModelId(null);
    setModels(prev =>
      prev.map(m =>
        m.status === 'loaded' ? { ...m, status: 'installed' } : m,
      ),
    );
  }, []);

  // What this phone is made of, past speed tests, and a GPU try that crashed.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        await SpeedTestStore.recoverFromCrash().catch(() => null);
        const [info, tests, unsafe] = await Promise.all([
          ModelManager.getDeviceSpecs(),
          SpeedTestStore.all(),
          SpeedTestStore.gpuUnsafe(),
        ]);
        if (!alive) return;
        setSpecsInfo(info);
        setSpeedTests(tests);
        setGpuUnsafe(unsafe);
      } finally {
        if (alive) setSpecsLoaded(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const deviceSpecs = useMemo<DeviceSpecs | null>(() => {
    if (!specsInfo || !memoryInfo) return null;
    return {
      totalRamGb: memoryInfo.totalRamBytes / 1024 ** 3,
      availRamGb: memoryInfo.availRamBytes / 1024 ** 3,
      freeDiskGb: memoryInfo.freeDiskBytes / 1024 ** 3,
      cores: specsInfo.cores,
      fastCores: countFastCores(specsInfo.maxFreqsKhz),
      chip: specsInfo.chip || undefined,
      fingerprint: specsInfo.fingerprint || undefined,
      appVersion: specsInfo.appVersion || undefined,
    };
  }, [specsInfo, memoryInfo]);

  const bestModelId = useMemo(() => {
    // Speed tests that showed a model too slow on this phone keep suggestions smaller.
    const tested = Object.values(speedTests)
      .map(t => {
        const cat = CURATED_GGUF_CATALOG.find(c => c.fileName.toLowerCase() === t.modelFile.toLowerCase());
        return cat ? { sizeGb: cat.sizeGb, writePerSec: t.best.writePerSec } : null;
      })
      .filter((x): x is { sizeGb: number; writePerSec: number } => !!x);
    return recommendModel(
      CURATED_GGUF_CATALOG.map(c => ({ id: c.id, sizeGb: c.sizeGb, minRamGb: c.minRamGb, actions: c.actions })),
      deviceSpecs,
      { tooSlowAtGb: tooSlowAtGb(tested) },
    );
  }, [deviceSpecs, speedTests]);
  const modelsForSheet = useMemo(
    () => (bestModelId ? models.map(m => ({ ...m, recommended: m.id === bestModelId })) : models),
    [models, bestModelId],
  );

  const loadedFile = models.find(m => m.id === loadedModelId)?.fileName ?? null;
  const loadedTest = loadedFile ? speedTests[loadedFile] ?? null : null;
  const loadedTestStale = loadedFile
    ? testIsStale(loadedTest, {
        modelFile: loadedFile,
        fingerprint: deviceSpecs?.fingerprint,
        appVersion: deviceSpecs?.appVersion,
      })
    : false;
  const recommendedConfig = useMemo(
    () => recommendSettings(deviceSpecs, loadedTestStale ? null : loadedTest),
    [deviceSpecs, loadedTest, loadedTestStale],
  );

  // First run (or upgrade before device-aware auto-tuning): apply phone-matched threads/context.
  useEffect(() => {
    if (!hydrated || !deviceSpecs || configChosen.current) return;
    configChosen.current = true;
    const next = { ...runtimeRef.current, ...recommendedConfig };
    runtimeRef.current = next;
    setRuntimeConfig(next);
  }, [hydrated, deviceSpecs, recommendedConfig]);

  // Replies much slower than the test showed: suggest testing again.
  const slowCheck = useRef({ test: loadedTest, config: runtimeConfig, light: lightReason });
  slowCheck.current = { test: loadedTest, config: runtimeConfig, light: lightReason };
  useEffect(() => {
    const off = llamaEngine.onSpeed?.(sample => {
      if (sample.replyTokens < 20) return; // too short to time fairly
      speedSamples.current = [...speedSamples.current.slice(-9), sample.writePerSec];
      const { test, config, light } = slowCheck.current;
      // Only when running as tested; lighter settings are slower on purpose.
      const asTested =
        !!test && config.threads === test.best.threads && config.gpuOffload === test.best.gpu;
      if (!light && asTested && slowerThanTested(speedSamples.current, test)) {
        setSlowReplies(true);
      }
    });
    return off;
  }, []);

  const runSpeedTestFor = useCallback(
    async (modelId: string) => {
      const target = models.find(m => m.id === modelId);
      if (!target?.localPath || !target.fileName || speedTestStep) return;
      const file = target.fileName;
      speedTestCancel.current = false;
      setSpeedTestStep({ step: 0, total: 1, label: 'Getting ready' });
      await llamaEngine.stop();
      llamaEngine.setBusy?.(true);
      let next: RuntimeConfig = runtimeConfig;
      try {
        const result = await runSpeedTest({
          engine: llamaEngine,
          modelPath: target.localPath,
          modelFile: file,
          base: runtimeConfig,
          threadOptions: threadOptions(deviceSpecs ?? { cores: 4, fastCores: 4 }),
          tryGpu: !gpuUnsafe.includes(file),
          fingerprint: deviceSpecs?.fingerprint,
          appVersion: deviceSpecs?.appVersion,
          onStep: setSpeedTestStep,
          isCancelled: () => speedTestCancel.current,
        });
        if (result) {
          await SpeedTestStore.save(result);
          setSpeedTests(prev => ({ ...prev, [file]: result }));
          next = {
            ...runtimeConfig,
            threads: toThreadSetting(result.best.threads),
            gpuOffload: result.best.gpu,
          };
          configChosen.current = true;
          setRuntimeConfig(next);
        }
      } catch {
        // Fall through: load it back the way it was.
      } finally {
        llamaEngine.setBusy?.(false);
        setSpeedTestStep(null);
      }
      await loadModel(modelId, next);
    },
    [deviceSpecs, gpuUnsafe, loadModel, models, runtimeConfig, speedTestStep],
  );

  const applyRecommendedSettings = useCallback(() => {
    const next: RuntimeConfig = { ...runtimeConfig, ...recommendedConfig };
    configChosen.current = true;
    setRuntimeConfig(next);
    if (loadedModelId) loadModel(loadedModelId, next);
  }, [loadModel, loadedModelId, recommendedConfig, runtimeConfig]);

  /** The morning and evening notes: each keeps one daily task in step with its switch and time. */
  const briefJob = useRef<Promise<void>>(Promise.resolve());
  const handleBriefChange = useCallback((next: Partial<BriefSettings>) => {
    setPreferences(prev => ({ ...prev, brief: { ...(prev.brief ?? {}), ...next } }));
    const want: BriefSettings = { ...(preferencesRef.current.brief ?? {}), ...next };
    preferencesRef.current = { ...preferencesRef.current, brief: want };
    // One after the other: two quick taps must not make two tasks.
    briefJob.current = briefJob.current.then(async () => {
      const b = preferencesRef.current.brief ?? {};
      const keep = async (on: boolean, id: string | undefined, title: string, prompt: string, time: string): Promise<string | undefined> => {
        const existing = (id ? PlansStore.find(id) : undefined) ?? PlansStore.all().find(r => r.prompt === prompt && r.repeat === 'daily');
        if (!on) {
          if (existing) await PlansStore.remove(existing.id);
          return undefined;
        }
        const dueAt = nextBriefTime(time);
        if (existing) {
          await PlansStore.update(existing.id, { dueAt, repeat: 'daily', done: false });
          return existing.id;
        }
        return (await PlansStore.add({ title, dueAt, repeat: 'daily', prompt })).item.id;
      };
      try {
        const ids = {
          taskId: await keep(!!b.enabled, b.taskId, 'Morning note', NOTE_PROMPT.morning, b.time ?? DEFAULT_BRIEF_TIME),
          eveningTaskId: await keep(!!b.evening, b.eveningTaskId, 'Evening note', NOTE_PROMPT.evening, b.eveningTime ?? DEFAULT_EVENING_TIME),
        };
        preferencesRef.current = { ...preferencesRef.current, brief: { ...(preferencesRef.current.brief ?? {}), ...ids } };
        setPreferences(prev => ({ ...prev, brief: { ...(prev.brief ?? {}), ...ids } }));
      } catch {
        // The switch is saved anyway; the task is set again on the next change.
      }
    });
  }, []);

  // After a restart or update: load the model the user had, once it's found on disk and device specs are ready.
  useEffect(() => {
    if (!hydrated || !specsLoaded || autoLoadTried.current || loadedModelId || loadingModelId || speedTestStep) return;
    const id = lastModelRef.current;
    if (!id) {
      autoLoadTried.current = true;
      return;
    }
    if (!diskReadRef.current) return; // the phone's model files aren't read yet
    autoLoadTried.current = true;
    setBringingBack(false);
    const target = models.find(m => m.id === id);
    if (target?.localPath) {
      const effectiveConfig =
        !configChosen.current && deviceSpecs
          ? { ...runtimeRef.current, ...recommendedConfig }
          : runtimeRef.current;
      loadModel(id, effectiveConfig, true);
    }
  }, [deviceSpecs, hydrated, loadModel, loadedModelId, loadingModelId, models, recommendedConfig, specsLoaded, speedTestStep]);

  // Needle: the small action picker for low-end phones and weak models.
  const [needle, setNeedle] = useState<{
    state: 'unsupported' | 'absent' | 'downloading' | 'loading' | 'ready' | 'error';
    progress?: number;
    error?: string;
  }>({ state: 'absent' });
  const loadNeedle = useCallback(async () => {
    const file = await getModelFile(NEEDLE_MODEL.fileName);
    if (!file.exists) {
      setNeedle({ state: 'absent' });
      return;
    }
    setNeedle({ state: 'loading' });
    try {
      await Needle.load(file.path, 4);
      setNeedle({ state: 'ready' });
    } catch (e) {
      setNeedle({ state: 'error', error: e instanceof Error ? e.message : String(e) });
    }
  }, []);
  useEffect(() => {
    (async () => {
      if (!(await Needle.isSupported())) {
        setNeedle({ state: 'unsupported' });
        return;
      }
      await loadNeedle();
    })();
  }, [loadNeedle]);
  useEffect(
    () =>
      ModelManager.subscribeDownloadProgress(ev => {
        if (ev.fileName !== NEEDLE_MODEL.fileName) return;
        if (ev.status === 'downloading') setNeedle({ state: 'downloading', progress: ev.progress });
        else if (ev.status === 'completed') loadNeedle();
        else if (ev.status === 'error') setNeedle({ state: 'error', error: ev.error ?? 'Download failed' });
        else if (ev.status === 'cancelled') setNeedle({ state: 'absent' });
      }),
    [loadNeedle],
  );
  const getNeedle = useCallback(() => {
    setNeedle({ state: 'downloading', progress: 0 });
    ModelManager.downloadModel(NEEDLE_MODEL.url, NEEDLE_MODEL.fileName).catch(e =>
      setNeedle({ state: 'error', error: e instanceof Error ? e.message : String(e) }),
    );
  }, []);
  const removeNeedle = useCallback(async () => {
    Needle.disable();
    await ModelManager.deleteModel(NEEDLE_MODEL.fileName).catch(() => false);
    setNeedle({ state: 'absent' });
  }, []);

  const deleteModel = useCallback(
    async (modelId: string) => {
      const target = models.find(m => m.id === modelId);
      if (loadedModelId === modelId) {
        await unloadModel();
      }
      if (target?.fileName) {
        await ModelManager.deleteModel(target.fileName);
      }
      if (target?.vision?.path) {
        await ModelManager.deleteModel(target.vision.fileName);
      }
      refreshNativeState();
    },
    [loadedModelId, models, refreshNativeState, unloadModel],
  );

  const importLocalModel = useCallback(async () => {
    try {
      await ModelManager.importLocalModel();
      refreshNativeState();
    } catch {
      // Cancelled or error
    }
  }, [refreshNativeState]);

  const addCustomModel = useCallback(
    (name: string, url: string) => {
      const fileName =
        url.split('/').pop()?.split('?')[0] ||
        `${name.replace(/\s+/g, '-')}.gguf`;
      const id = `custom_${Date.now()}`;
      setModels(prev => [
        {
          id,
          name,
          fileName,
          family: 'Custom',
          quant: 'GGUF',
          sizeGb: 2.0,
          minRamGb: 6,
          description: `Source: ${url}`,
          status: 'downloading',
          downloadProgress: 0.01,
          customUrl: url,
        },
        ...prev,
      ]);
      ModelManager.downloadModel(url, fileName).finally(() =>
        refreshNativeState(),
      );
    },
    [refreshNativeState],
  );

  const handleTogglePermission = useCallback(
    async (id: string) => {
      const runtimeKey = RUNTIME_PERMISSION_KEYS[id];
      if (runtimeKey) {
        const already = permissions.find(p => p.id === id)?.enabled;
        if (already) {
          // Android only lets people take a permission back in Settings.
          await DeviceAgent.openSystemSetting('app_details');
          return;
        }
        const startedAt = Date.now();
        const status = await DeviceAgent.requestRuntimePermissions([runtimeKey]);
        const items = mapPermissionsToItems(status);
        setPermissions(items);
        // No dialog appeared (asked too often before): send them to Settings.
        if (!items.find(p => p.id === id)?.enabled && Date.now() - startedAt < 350) {
          await DeviceAgent.openSystemSetting('app_details');
        }
        refreshNativeState();
        return;
      }
      if (id === 'notif_listener') {
        await DeviceAgent.openSystemSetting('notification_listener');
      } else if (id === 'dnd_access') {
        await DeviceAgent.openSystemSetting('dnd_access');
      } else if (id === 'write_settings') {
        await DeviceAgent.openSystemSetting('write_settings');
      } else if (id === 'accessibility') {
        const enabled = permissions.find(p => p.id === id)?.enabled;
        if (enabled) {
          await DeviceAgent.disableAccessibility();
          refreshNativeState();
        } else {
          await DeviceAgent.openSystemSetting('accessibility');
        }
      } else if (id === 'files') {
        await PhoneFiles.changeAccess();
        refreshNativeState();
      } else if (id === 'overlay') {
        await DeviceAgent.openSystemSetting('overlay');
      } else if (id === 'battery_unrestricted') {
        await DeviceAgent.openSystemSetting('battery_optimization');
      }
    },
    [permissions, refreshNativeState],
  );

  const handleEnableAllPermissions = useCallback(async () => {
    const status = await DeviceAgent.requestRuntimePermissions();
    setPermissions(mapPermissionsToItems(status));
    refreshNativeState();
  }, [refreshNativeState]);

  const { width } = useWindowDimensions();
  const isTablet = width >= 720;

  // Restart the host only when these three settings change.
  const mesh = preferences.mesh;
  const meshRef = useRef(mesh);
  meshRef.current = mesh;
  const patchMesh = useCallback((patch: (m: MeshSettings) => Partial<MeshSettings>) => {
    setPreferences(prev => {
      const current = { ...DEFAULT_MESH, ...(prev.mesh ?? {}) };
      return { ...prev, mesh: { ...current, ...patch(current) } };
    });
  }, []);

  // The other device sees this screen, touches it and takes files only while this is on.
  useEffect(() => DexMesh.setControlAllowed(!!mesh?.allowPeerControl), [mesh?.allowPeerControl]);
  const [shownDevice, setShownDevice] = useState<string | null>(null);
  const remote = mesh?.linkedDevices?.find(d => d.id === shownDevice);

  // Host mode: started with the app, and moved when the hotspot or Wi-Fi changes.
  useEffect(() => {
    const start = () => {
      if (meshRef.current) ensureHost(meshRef.current).catch(() => false);
    };
    start();
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') start();
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') start();
    }, ANNOUNCE_EVERY_MS);
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [mesh?.hostEnabled, mesh?.hostPin, mesh?.hostPort]);

  // The phone's side: devices that paired with this one show up in Devices.
  useEffect(
    () =>
      DexMesh.subscribePeerSeen(async ev => {
        await rememberPeerSeen(ev);
        const known = meshRef.current?.linkedDevices ?? [];
        if (applyPeerSeen(known, ev) === known) return;
        patchMesh(m => ({ linkedDevices: applyPeerSeen(m.linkedDevices ?? [], ev) }));
      }),
    [patchMesh],
  );

  // The tablet's side: tell the paired phone this device is here.
  useEffect(() => {
    if (!mesh?.pairedPeerUrl) return;
    if (!mesh.deviceId) {
      patchMesh(() => ({ deviceId: generateMeshToken().slice(0, 16) }));
      return;
    }
    const announce = async () => {
      if (AppState.currentState !== 'active') return;
      const token = await NetSecrets.getSecret(SECRET_MESH_CLIENT_TOKEN).catch(() => null);
      if (token && meshRef.current) await announceToPeer(meshRef.current, token).catch(() => false);
    };
    announce();
    const timer = setInterval(announce, ANNOUNCE_EVERY_MS);
    const sub = AppState.addEventListener('change', announce);
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [
    mesh?.pairedPeerUrl,
    mesh?.deviceId,
    mesh?.deviceName,
    mesh?.allowPeerControl,
    mesh?.hostEnabled,
    patchMesh,
  ]);

  useEffect(() => {
    const unsub = DexMesh.subscribeHostRequests(async ev => {
      let reply = '';
      let showedCard = false;
      try {
        if (ev.kind === 'files') {
          await DexMesh.resolveHostRequest(ev.requestId, { ok: true, reply: await filesForPeer(ev.prompt) });
          return;
        }
        // Behind another app, Android silently blocks opening apps: don't
        // claim it worked.
        if (AppState.currentState !== 'active' && OPENS_APP_RE.test(ev.prompt)) {
          const can = await DeviceAgent.getPermissionStatus();
          if (!can.overlay) {
            await DexMesh.resolveHostRequest(ev.requestId, {
              ok: true,
              reply:
                'Dex is behind another app there, so Android won\'t let it open apps. Open Dex on it, or in its Devices page allow **Open apps from the background**.',
            });
            return;
          }
        }
        await runAgentTurn(
          ev.prompt,
          [],
          {
            preferences: prefsForWarmUp.current,
            runtimeConfig: runtimeRef.current,
            toolPolicies: policiesRef.current,
            skipMeshForward: true,
          },
          { cancelled: false },
          {
            onToolTraceUpsert: () => {},
            onTextDelta: t => {
              reply = t;
            },
            onA2UIMessages: () => {
              showedCard = true;
            },
            onComplete: () => {},
          },
        );
        // Cards and approvals can't be tapped from the other device: say so.
        const answer =
          reply ||
          (showedCard
            ? 'That needs a tap on the other device. Open Dex there and ask for it.'
            : 'Done.');
        await DexMesh.resolveHostRequest(ev.requestId, { ok: true, reply: answer });
      } catch (e: unknown) {
        await DexMesh.resolveHostRequest(ev.requestId, {
          ok: false,
          reply: e instanceof Error ? e.message : 'Host execution error.',
        });
      }
    });
    return unsub;
  }, []);

  const loadedModel = models.find(m => m.id === loadedModelId) ?? null;
  // What the chat shows while a model loads, including the moment before it starts.
  const comingModel = loadedModel && !loadingModelId
    ? null
    : models.find(m => m.id === (loadingModelId ?? (bringingBack ? lastModelRef.current : null)));
  const modelLoading = comingModel
    ? { name: comingModel.name, progress: loadingModelId ? loadProgress : 0 }
    : null;
  const permissionsReadyCount = permissions.filter(p => p.enabled).length;
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const dueToday = reminders.filter(
    r => !r.done && !noteKind(r.prompt) && r.dueAt >= Date.now() && r.dueAt <= endOfToday.getTime(),
  );
  const openTodos = todosForRange(todos, startOfToday.getTime(), endOfToday.getTime()).filter(
    t => !isTodoDone(t),
  );
  // A to-do with a time also has a reminder: count it once.
  const plansLeftToday =
    openTodos.length + dueToday.filter(r => !openTodos.some(t => t.reminderId === r.id)).length;
  const closeSheet = () => setActiveSheet('none');
  // The day screens cover the chat, which stays as it was underneath.
  const chatCovered = firstMinutes || at.place.tab !== 'ask' || at.place.pages.length > 0;
  const linked = preferences.mesh?.linkedDevices?.length ?? 0;
  const youInfo = {
    name: preferences.displayName.trim(),
    model: loadedModel ? loadedModel.name : modelLoading ? 'Loading' : 'None yet',
    voice: VOICE_NAMES[voiceSettings.engine],
    access: `${permissionsReadyCount} of ${permissions.length} on`,
    devices: linked || preferences.mesh?.pairedPeerUrl ? `${Math.max(1, linked)} linked` : 'None',
    brief: preferences.brief,
    language: preferences.language,
  };

  return (
    <View style={[styles.container, isTablet && styles.tabletShell, !isTablet && { paddingTop: insets.top }]}>
      {isTablet ? (
        <HistoryDrawer
          mode="sidebar"
          visible={true}
          topInset={insets.top}
          bottomInset={insets.bottom}
          sessions={drawerSessions}
          activeSessionId={activeSession.id}
          preferences={preferences}
          loadedModelName={loadedModel ? loadedModel.name : null}
          modelLoading={modelLoading}
          permissionsReadyCount={permissionsReadyCount}
          permissionsTotalCount={permissions.length}
          plansLeftToday={plansLeftToday}
          onOpenSheet={handleOpenSheet}
          onClose={() => setDrawerOpen(false)}
          onSelectSession={setActiveSessionId}
          onTogglePinSession={handleTogglePinSession}
          onRenameSession={handleRenameSession}
          onDeleteSession={handleDeleteSession}
          onShareSession={handleShareSession}
          onNewChat={handleNewChat}
          onOpenPersonalize={() => {
            setPersonalizeTab('profile');
            setActiveSheet('personalize');
          }}
          onOpenModels={() => setActiveSheet('models')}
          onOpenAccess={() => setActiveSheet('access')}
        />
      ) : null}

      <View style={[styles.mainPane, isTablet && { paddingTop: insets.top }]} importantForAccessibility={chatCovered ? 'no-hide-descendants' : 'auto'}>
        <AgentScreen
          session={activeSession}
          preferences={preferences}
          runtimeConfig={runtimeConfig}
          toolPolicies={toolPolicies}
          loadedModelName={loadedModel ? loadedModel.name : null}
          modelLoading={modelLoading}
          bottomInset={insets.bottom}
          isTablet={isTablet}
          talkNow={talkNow}
          covered={chatCovered}
          onCloseChat={() => goTab('today')}
          onOpenMemory={() => openPage('memory')}
          onOpenPage={openPage}
          onShowDevice={setShownDevice}
          onUpdateSession={handleUpdateSession}
          onOpenDrawer={() => setDrawerOpen(true)}
          onNewChat={handleNewChat}
          onOpenModels={() => setActiveSheet('models')}
          onOpenPersonalize={tab => {
            setPersonalizeTab(tab ?? 'profile');
            setActiveSheet('personalize');
          }}
          onOpenGallery={() => setActiveSheet('gallery')}
          onSelectStyle={responseStyle =>
            setPreferences(prev => ({ ...prev, responseStyle }))
          }
          onSelectRoutine={activeRoutineId =>
            setPreferences(prev => ({ ...prev, activeRoutineId }))
          }
          onOpenSheet={handleOpenSheet}
          onNewTemporaryChat={handleNewTemporaryChat}
          voiceSettings={voiceSettings}
          pendingPrompt={pendingPrompt}
          onPendingPromptConsumed={() => setPendingPrompt(null)}
        />
      </View>

      {!isTablet ? (
        <HistoryDrawer
          mode="drawer"
          visible={drawerOpen}
          topInset={insets.top}
          bottomInset={insets.bottom}
          sessions={drawerSessions}
          activeSessionId={activeSession.id}
          preferences={preferences}
          loadedModelName={loadedModel ? loadedModel.name : null}
          modelLoading={modelLoading}
          permissionsReadyCount={permissionsReadyCount}
          permissionsTotalCount={permissions.length}
          plansLeftToday={plansLeftToday}
          onOpenSheet={handleOpenSheet}
          onClose={() => setDrawerOpen(false)}
          onSelectSession={setActiveSessionId}
          onTogglePinSession={handleTogglePinSession}
          onRenameSession={handleRenameSession}
          onDeleteSession={handleDeleteSession}
          onShareSession={handleShareSession}
          onNewChat={handleNewChat}
          onOpenPersonalize={() => {
            setPersonalizeTab('profile');
            setActiveSheet('personalize');
          }}
          onOpenModels={() => setActiveSheet('models')}
          onOpenAccess={() => setActiveSheet('access')}
        />
      ) : null}

      <PersonalizationSheet
        visible={activeSheet === 'personalize'}
        initialTab={personalizeTab}
        preferences={preferences}
        onUpdatePreferences={next =>
          setPreferences(prev => ({ ...prev, ...next }))
        }
        onAddMemory={text =>
          setPreferences(prev => ({
            ...prev,
            memories: [
              { id: `mem_${Date.now()}`, text, createdAt: Date.now() },
              ...prev.memories,
            ],
          }))
        }
        onDeleteMemory={id =>
          setPreferences(prev => ({
            ...prev,
            memories: prev.memories.filter(m => m.id !== id),
          }))
        }
        onAddRoutine={routine => {
          const newId = `routine_${Date.now()}`;
          setPreferences(prev => ({
            ...prev,
            activeRoutineId: newId,
            routines: [...prev.routines, { ...routine, id: newId }],
          }));
        }}
        onDeleteRoutine={id =>
          setPreferences(prev => ({
            ...prev,
            activeRoutineId:
              prev.activeRoutineId === id ? 'assistant' : prev.activeRoutineId,
            routines: prev.routines.filter(r => r.id !== id),
          }))
        }
        onRunRoutine={routine => {
          setPreferences(prev => ({ ...prev, activeRoutineId: routine.id }));
          goTab('ask');
          handleNewChat();
        }}
        onResetDemoData={handleResetDemoData}
        onExportBackup={handleExportBackup}
        onRestoreBackup={handleRestoreBackup}
        onRestoreSampleMemories={() =>
          setPreferences(prev => {
            const samples = createInitialPreferences().memories.filter(
              m => !prev.memories.some(x => x.text === m.text),
            );
            return { ...prev, memories: [...prev.memories, ...samples] };
          })
        }
        onClose={() => setActiveSheet('none')}
      />

      {hydrated ? (
        <DayShell
          at={at}
          top={insets.top}
          bottom={insets.bottom}
          voice={voiceSettings}
          info={youInfo}
          first={firstMinutes}
          onStarted={() => setPreferences(prev => ({ ...prev, started: true, welcomed: true }))}
          onBrief={handleBriefChange}
          onLanguage={id => {
            setPreferences(prev => ({ ...prev, language: id }));
            // Listening follows, so the microphone expects the same language.
            setVoiceSettings(prev => ({ ...prev, language: langOf(id)?.tag ?? 'auto' }));
          }}
          onSheet={handleYouSheet}
          onTalk={() => {
            goTab('ask');
            setTalkNow(n => n + 1);
          }}
        />
      ) : null}

      <ModelsSheet
        visible={activeSheet === 'models'}
        models={modelsForSheet}
        loadedModelId={loadedModelId}
        loadingModelId={loadingModelId}
        loadProgress={loadProgress}
        memoryInfo={memoryInfo}
        runtimeConfig={runtimeConfig}
        onUpdateRuntimeConfig={next => {
          configChosen.current = true;
          setRuntimeConfig(prev => ({ ...prev, ...next }));
        }}
        maxThreads={Math.max(4, deviceSpecs?.fastCores ?? 6)}
        speedTest={loadedTestStale ? null : loadedTest}
        speedTestOld={!!loadedTest && loadedTestStale}
        slowReplies={slowReplies}
        speedTestStep={speedTestStep}
        onRunSpeedTest={() => loadedModelId && runSpeedTestFor(loadedModelId)}
        onCancelSpeedTest={() => {
          speedTestCancel.current = true;
        }}
        lightReason={lightReason}
        recommendedConfig={recommendedConfig}
        onApplyRecommended={applyRecommendedSettings}
        needle={needle}
        onGetNeedle={getNeedle}
        onRemoveNeedle={removeNeedle}
        onStartDownload={startDownload}
        onCancelDownload={cancelDownload}
        onLoadModel={loadModel}
        onUnloadModel={unloadModel}
        onDeleteModel={deleteModel}
        onImportLocalModel={importLocalModel}
        onAddCustomModel={addCustomModel}
        onDownloadVision={downloadVision}
        cloud={{ ...DEFAULT_CLOUD, ...(preferences.cloud ?? {}) }}
        onUpdateCloud={next =>
          setPreferences(prev => ({
            ...prev,
            cloud: { ...DEFAULT_CLOUD, ...(prev.cloud ?? {}), ...next },
          }))
        }
        onSaveCloudKey={async key => {
          if (key) {
            await NetSecrets.setSecret(SECRET_CLOUD_KEY, key);
          } else {
            await NetSecrets.deleteSecret(SECRET_CLOUD_KEY);
          }
        }}
        visionActive={!!loadedModelId && !!llamaEngine.supportsImages?.()}
        onClose={() => setActiveSheet('none')}
      />

      <AccessSheet
        visible={activeSheet === 'access'}
        permissions={permissions}
        toolPolicies={toolPolicies}
        onTogglePermission={handleTogglePermission}
        onEnableAllPermissions={handleEnableAllPermissions}
        onToggleToolPolicy={toolName =>
          setToolPolicies(prev =>
            prev.map(t =>
              t.name === toolName
                ? { ...t, requireApproval: !t.requireApproval }
                : t,
            ),
          )
        }
        onOpenGallery={() => setActiveSheet('gallery')}
        onClose={() => setActiveSheet('none')}
        webSearch={{ ...DEFAULT_WEB_SEARCH, ...(preferences.webSearch ?? {}) }}
        onUpdateWebSearch={next =>
          setPreferences(prev => ({
            ...prev,
            webSearch: { ...DEFAULT_WEB_SEARCH, ...(prev.webSearch ?? {}), ...next },
          }))
        }
        onSaveBraveKey={async key => {
          if (key) {
            await NetSecrets.setSecret(SECRET_BRAVE_KEY, key);
          } else {
            await NetSecrets.deleteSecret(SECRET_BRAVE_KEY);
          }
        }}
      />

      <A2UIGalleryModal
        visible={activeSheet === 'gallery'}
        onClose={closeSheet}
      />

      <PlansSheet
        visible={activeSheet === 'plans'}
        voiceSettings={voiceSettings}
        brief={preferences.brief}
        onChangeBrief={handleBriefChange}
        onOpenVoiceSettings={() => setActiveSheet('voice')}
        onClose={closeSheet}
      />

      <ActivitySheet visible={activeSheet === 'activity'} onClose={closeSheet} />

      <VoiceSettingsSheet
        visible={activeSheet === 'voice'}
        settings={voiceSettings}
        onChange={next => setVoiceSettings(prev => ({ ...prev, ...next }))}
        onClose={closeSheet}
      />

      <ShortcutsSheet visible={activeSheet === 'shortcuts'} onClose={closeSheet} />

      <DevicesSheet
        visible={activeSheet === 'devices'}
        mesh={
          preferences.mesh ?? DEFAULT_MESH
        }
        onChangeMesh={next =>
          setPreferences(prev => ({
            ...prev,
            mesh: {
              ...DEFAULT_MESH,
              ...(prev.mesh ?? {}),
              ...next,
            },
          }))
        }
        onShowDevice={id => {
          closeSheet();
          setShownDevice(id);
        }}
        onRunPrompt={text => {
          goTab('ask');
          setPendingPrompt({ id: `mesh_q_${Date.now()}`, text });
        }}
        onClose={closeSheet}
      />
      {remote ? <RemoteScreen device={remote} onClose={() => setShownDevice(null)} /> : null}
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar
        translucent
        barStyle="light-content"
        backgroundColor="transparent"
      />
      <AppShell />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  tabletShell: {
    flexDirection: 'row',
  },
  mainPane: {
    flex: 1,
    minWidth: 0,
  },
});
