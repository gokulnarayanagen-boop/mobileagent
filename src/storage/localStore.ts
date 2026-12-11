import type {
  ChatSession,
  PermissionItem,
  RuntimeConfig,
  ToolPolicyItem,
  UserPreferences,
  VoiceSettings,
} from '../types/ui';

export const STORAGE_KEY = 'mobileagent.v4.state';

export interface PersistedAppState {
  sessions?: ChatSession[];
  activeSessionId?: string;
  preferences?: UserPreferences;
  loadedModelId?: string | null;
  runtimeConfig?: RuntimeConfig;
  runtimeConfigChosen?: boolean;
  smsSetupPrompted?: boolean;
  permissions?: PermissionItem[];
  toolPolicies?: ToolPolicyItem[];
  voiceSettings?: Partial<VoiceSettings>;
}

interface StorageLike {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
}

const memoryFallback: Record<string, string> = {};

function getAsyncStorage(): StorageLike {
  try {
    // Lazy require avoids RedBox crashes if Fast Refresh runs before native rebuild
    const mod = require('@react-native-async-storage/async-storage');
    const resolved = mod?.default ?? mod;
    if (
      resolved &&
      typeof resolved.getItem === 'function' &&
      typeof resolved.setItem === 'function'
    ) {
      return resolved as StorageLike;
    }
  } catch {
    // Fall back to in-memory store
  }

  return {
    getItem: async (key: string) => memoryFallback[key] ?? null,
    setItem: async (key: string, value: string) => {
      memoryFallback[key] = value;
    },
    removeItem: async (key: string) => {
      delete memoryFallback[key];
    },
  };
}

function sanitizeSessions(sessions?: ChatSession[]): ChatSession[] | undefined {
  if (!Array.isArray(sessions) || sessions.length === 0) {
    return undefined;
  }
  return sessions.map(s => ({
    ...s,
    messages: Array.isArray(s.messages)
      ? s.messages.map(m => ({ ...m, isStreaming: false }))
      : [],
    surfaces: s.surfaces ?? {},
  }));
}

export async function loadPersistedState(): Promise<PersistedAppState | null> {
  try {
    const raw = await getAsyncStorage().getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as PersistedAppState;
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }
    return {
      ...parsed,
      sessions: sanitizeSessions(parsed.sessions),
    };
  } catch {
    return null;
  }
}

export async function savePersistedState(
  state: PersistedAppState,
): Promise<void> {
  try {
    const sanitized: PersistedAppState = {
      ...state,
      sessions: sanitizeSessions(state.sessions),
    };
    await getAsyncStorage().setItem(STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore persistence write errors
  }
}

export async function clearPersistedState(): Promise<void> {
  try {
    await getAsyncStorage().removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}
