import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

export interface MeshPeer {
  name: string;
  host: string;
  port: number;
  url: string;
}

export interface MeshHostInfo {
  running: boolean;
  port: number;
  ip: string;
  url: string;
  deviceName: string;
  token: string;
}

export interface MeshNetworkInfo {
  ip: string;
  deviceName: string;
  hostRunning: boolean;
  hostPort: number;
}

export interface MeshRequestResult {
  status: number;
  ok: boolean;
  body: string;
}

export interface MeshHostRequestEvent {
  requestId: string;
  prompt: string;
  fromDevice: string;
}

export type MeshOffloadMode = 'phone_only' | 'smart_auto' | 'always_phone' | 'off';

export interface MeshSettings {
  /** Phone acts as a Dex Mesh host (e.g. iQOO 15R). */
  hostEnabled: boolean;
  hostPort: number;
  hostPin: string;
  /** Tablet / second device connects to a paired peer URL. */
  pairedPeerName: string;
  pairedPeerUrl: string;
  pairedPeerHasIr?: boolean;
  offloadMode: MeshOffloadMode;
  /** Preferred default IR appliance brands saved locally. */
  defaultTvBrand?: string;
  defaultAcBrand?: string;
}

export type MeshIntentKind =
  | { kind: 'ring_peer'; stop?: boolean }
  | { kind: 'pull_clipboard' }
  | { kind: 'push_clipboard'; text?: string }
  | { kind: 'peer_status' }
  | { kind: 'peer_hotspot'; enabled: boolean }
  | { kind: 'pull_otp' }
  | { kind: 'forward_prompt'; prompt: string };

const native =
  Platform.OS === 'android' ? NativeModules.DexMesh : undefined;

const emitter = native ? new NativeEventEmitter(native) : null;

export function isPrivateLanUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  const m = trimmed.match(/^https?:\/\/(\[[^\]]+\]|[^/:]+)(?::(\d+))?(?:\/|$)/i);
  if (!m) return false;
  const host = m[1].replace(/^\[|\]$/g, '').toLowerCase();
  if (m[2]) {
    const port = Number(m[2]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return false;
  }
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
  if (host.endsWith('.local')) return true;
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  const octets = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : -1));
  if (octets.some((o) => o < 0 || o > 255)) return false;
  const [a, b] = octets;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

export function generatePairPin(): string {
  const n = Math.floor(100000 + Math.random() * 900000);
  return String(n);
}

export function generateMeshToken(): string {
  const chars = '0123456789abcdef';
  let out = '';
  for (let i = 0; i < 48; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

/**
 * Prompts that strictly need the user's primary phone (iQOO 15R) hardware/SIM/IR:
 * SMS/OTP, phone calls, cellular hotspot, or IR blaster TV/AC control.
 */
export function isPhoneOnlyPrompt(rawPrompt: string): boolean {
  const text = rawPrompt.toLowerCase();
  if (/\b(?:otp|verification\s+code|sms|text\s+message|expenses?|spending|upi)\b/.test(text)) {
    return true;
  }
  if (/\b(?:hotspot|tethering|mobile\s+data)\b/.test(text)) {
    return true;
  }
  if (/\b(?:ring\s+my\s+phone|find\s+my\s+phone)\b/.test(text)) {
    return true;
  }
  if (/\b(?:ir\s+blaster|tv|television|air\s*conditioner|\bac\b|projector|set[-\s]?top)\b/.test(text) &&
      /\b(?:turn\s+(?:on|off)|switch\s+(?:on|off)|mute|volume|channel|temp|cooler|warmer|colder|fan|speed|power|control)\b/.test(text)) {
    return true;
  }
  if (/^\s*(?:call|dial|text|sms)\b/.test(text)) {
    return true;
  }
  return false;
}

/**
 * Recognizes direct cross-device commands typed on the tablet or second device.
 */
export function parseMeshCommand(rawPrompt: string): MeshIntentKind | null {
  const lower = rawPrompt.trim().toLowerCase();
  if (!lower) return null;

  if (/\bstop\s+(?:ringing|ring)\b/.test(lower) && /\bphone\b/.test(lower)) {
    return { kind: 'ring_peer', stop: true };
  }
  if (/\b(?:ring|ping|find)\s+(?:my\s+)?phone\b/.test(lower)) {
    return { kind: 'ring_peer', stop: false };
  }

  if (/\b(?:get|pull|fetch|paste|read)\s+(?:clipboard|copied\s+text)\s+from\s+(?:my\s+)?phone\b/.test(lower)) {
    return { kind: 'pull_clipboard' };
  }
  const pushClipMatch = rawPrompt.match(
    /(?:send|push|copy)\s+(?:clipboard|["'](.+?)["']|(.+?))\s+to\s+(?:my\s+)?phone/i,
  );
  if (pushClipMatch) {
    const inline = (pushClipMatch[1] || pushClipMatch[2] || '').trim();
    const isGeneric = /^(?:this|my\s+clipboard|clipboard)$/i.test(inline);
    return { kind: 'push_clipboard', text: isGeneric || !inline ? undefined : inline };
  }

  if (/\b(?:check|get|what(?:'s|\s+is))\s+(?:my\s+)?phone(?:'s)?\s+(?:battery|status)\b/.test(lower)) {
    return { kind: 'peer_status' };
  }

  const hotspotMatch = lower.match(
    /\b(?:turn|switch)\s+(on|off)\s+(?:my\s+)?phone(?:'s)?\s+hotspot\b|\b(?:turn|switch)\s+(?:my\s+)?phone(?:'s)?\s+hotspot\s+(on|off)\b|\b(?:turn|switch)\s+(on|off)\s+hotspot\s+on\s+(?:my\s+)?phone\b|\bhotspot\s+(on|off)\s+on\s+(?:my\s+)?phone\b/,
  );
  if (hotspotMatch) {
    const dir = (hotspotMatch[1] || hotspotMatch[2] || hotspotMatch[3] || hotspotMatch[4] || 'on') === 'on';
    return { kind: 'peer_hotspot', enabled: dir };
  }

  if (/\b(?:get|pull|fetch|latest|last)\s+(?:the\s+)?otp\s+from\s+(?:my\s+)?phone\b/.test(lower)) {
    return { kind: 'pull_otp' };
  }

  const explicitPhoneMatch = rawPrompt.match(/^(?:on\s+(?:my\s+)?phone|ask\s+phone|phone)\s*[:,-]\s*(.+)$/i);
  if (explicitPhoneMatch?.[1]) {
    return { kind: 'forward_prompt', prompt: explicitPhoneMatch[1].trim() };
  }

  return null;
}

export const DexMesh = {
  isAvailable(): boolean {
    return Boolean(native);
  },

  async getLocalNetworkInfo(): Promise<MeshNetworkInfo> {
    if (!native) {
      return { ip: '', deviceName: 'Android', hostRunning: false, hostPort: 0 };
    }
    return native.getLocalNetworkInfo();
  },

  async startHost(
    port: number,
    deviceName: string,
    pin: string,
    token: string,
  ): Promise<MeshHostInfo> {
    if (!native) throw new Error('DexMesh native module is only available on Android.');
    return native.startHost(port, deviceName, pin, token);
  },

  async stopHost(): Promise<boolean> {
    if (!native) return false;
    return native.stopHost();
  },

  async discoverPeers(timeoutMs = 3500): Promise<MeshPeer[]> {
    if (!native) return [];
    return native.discoverPeers(timeoutMs);
  },

  async request(
    baseUrl: string,
    method: 'GET' | 'POST',
    path: string,
    body?: Record<string, unknown>,
    token?: string,
  ): Promise<MeshRequestResult> {
    if (!native) throw new Error('DexMesh native module is only available on Android.');
    if (!isPrivateLanUrl(baseUrl)) {
      throw new Error('Blocked non-LAN URL. Dex Mesh only connects on local Wi-Fi.');
    }
    return native.meshRequest(
      baseUrl,
      method,
      path,
      body ? JSON.stringify(body) : null,
      token ?? null,
    );
  },

  async pairWithPeer(
    baseUrl: string,
    pin: string,
    myDeviceName: string,
  ): Promise<{ token: string; deviceName: string; model: string; hasIr: boolean }> {
    const res = await DexMesh.request(baseUrl, 'POST', '/pair', {
      pin: pin.trim(),
      deviceName: myDeviceName,
    });
    const parsed = safeJson(res.body);
    if (!res.ok || !parsed?.token) {
      throw new Error(parsed?.error || `Pairing failed (HTTP ${res.status})`);
    }
    return {
      token: String(parsed.token),
      deviceName: String(parsed.deviceName || 'Phone'),
      model: String(parsed.model || 'Android'),
      hasIr: Boolean(parsed.hasIr),
    };
  },

  async fetchPeerStatus(
    baseUrl: string,
    token: string,
  ): Promise<{ deviceName: string; model: string; batteryPercent: number; wifiConnected: boolean; hasIr: boolean }> {
    const res = await DexMesh.request(baseUrl, 'GET', '/status', undefined, token);
    const parsed = safeJson(res.body);
    if (!res.ok) throw new Error(parsed?.error || `HTTP ${res.status}`);
    return {
      deviceName: String(parsed?.deviceName || 'Peer'),
      model: String(parsed?.model || 'Android'),
      batteryPercent: typeof parsed?.batteryPercent === 'number' ? parsed.batteryPercent : -1,
      wifiConnected: Boolean(parsed?.wifiConnected),
      hasIr: Boolean(parsed?.hasIr),
    };
  },

  async ringPeer(baseUrl: string, token: string, durationSeconds = 8, stop = false): Promise<boolean> {
    const res = await DexMesh.request(baseUrl, 'POST', '/ring', { durationSeconds, stop }, token);
    if (!res.ok) {
      const parsed = safeJson(res.body);
      throw new Error(parsed?.error || `HTTP ${res.status}`);
    }
    return true;
  },

  async pullClipboard(baseUrl: string, token: string): Promise<string> {
    const res = await DexMesh.request(baseUrl, 'GET', '/clipboard', undefined, token);
    const parsed = safeJson(res.body);
    if (!res.ok) throw new Error(parsed?.error || `HTTP ${res.status}`);
    return String(parsed?.text || '');
  },

  async pushClipboard(baseUrl: string, token: string, text: string): Promise<boolean> {
    const res = await DexMesh.request(baseUrl, 'POST', '/clipboard', { text }, token);
    if (!res.ok) {
      const parsed = safeJson(res.body);
      throw new Error(parsed?.error || `HTTP ${res.status}`);
    }
    return true;
  },

  async sendPromptToPeer(
    baseUrl: string,
    token: string,
    prompt: string,
    fromDevice: string,
  ): Promise<{ ok: boolean; reply: string }> {
    const res = await DexMesh.request(
      baseUrl,
      'POST',
      '/prompt',
      { prompt, fromDevice },
      token,
    );
    const parsed = safeJson(res.body);
    if (!res.ok) {
      throw new Error(parsed?.error || `Peer returned HTTP ${res.status}`);
    }
    return {
      ok: parsed?.ok !== false,
      reply: String(parsed?.reply || res.body || 'Done on paired phone.'),
    };
  },

  async resolveHostRequest(requestId: string, payload: { ok: boolean; reply: string }): Promise<void> {
    if (!native) return;
    await native.resolveHostRequest(requestId, JSON.stringify(payload));
  },

  subscribeHostRequests(cb: (ev: MeshHostRequestEvent) => void): () => void {
    if (!emitter) return () => {};
    const sub = emitter.addListener('DexMeshHostRequest', cb);
    return () => sub.remove();
  },

  subscribePeerPaired(cb: (ev: { deviceName: string }) => void): () => void {
    if (!emitter) return () => {};
    const sub = emitter.addListener('DexMeshPeerPaired', cb);
    return () => sub.remove();
  },
};

function safeJson(raw: string): Record<string, any> | null {
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
