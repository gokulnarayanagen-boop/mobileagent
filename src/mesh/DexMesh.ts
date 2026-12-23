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
  /** The address the host listens on; it goes stale when the Wi-Fi changes. */
  hostIp?: string;
  /** The router's address; on a hotspot, the phone sharing it. */
  gateway?: string;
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
  /** "files": the names of files that fit, for "get my resume from my tablet". */
  kind?: 'prompt' | 'files';
}

/** One look at the other device's screen. */
export interface MeshShot {
  /** 200 with a picture, 204 when nothing moved, or why not. */
  status: number;
  image?: string;
  id: string;
  width: number;
  height: number;
  locked: boolean;
  dark: boolean;
  error?: string;
}

/** A touch, a button, or words for the box that is open there. */
export type MeshTouch =
  | { points: number[]; ms: number }
  | { key: 'back' | 'home' | 'recents' | 'enter' | 'lock' | 'louder' | 'quieter' }
  | { text: string };

/** What became of a file on its way. */
export interface MeshFileResult {
  status: number;
  name?: string;
  path?: string;
  size?: number;
  error?: string;
}

/** A device paired with this one, sent each time it says it is here. */
export interface MeshPeerSeenEvent {
  deviceId: string;
  deviceName: string;
  address: string;
  port: number;
  control: boolean;
  token: string;
  gone: boolean;
}

/** A tablet paired with this phone. Its token is in the keystore. */
export interface LinkedDevice {
  id: string;
  name: string;
  /** Empty while it doesn't allow control. */
  url: string;
  control: boolean;
}

export type MeshOffloadMode = 'phone_only' | 'smart_auto' | 'always_phone' | 'off';

export interface MeshSettings {
  /** What the user calls this device; Android's own name when empty. */
  deviceName?: string;
  /** Phone acts as a Dex Mesh host. */
  hostEnabled: boolean;
  hostPort: number;
  hostPin: string;
  /** Tablet / second device connects to a paired peer URL. */
  pairedPeerName: string;
  pairedPeerUrl: string;
  pairedPeerHasIr?: boolean;
  offloadMode: MeshOffloadMode;
  /** Random id this device uses with its paired phone. */
  deviceId?: string;
  /** This device lets the phone it is paired with control it. */
  allowPeerControl?: boolean;
  /** Devices that paired with this one. */
  linkedDevices?: LinkedDevice[];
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
  | { kind: 'view_screen' }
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
 * Prompts that strictly need the user's primary phone hardware/SIM/IR:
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
 * Recognizes direct cross-device commands. `noun` is a regex source for what
 * the other device is called.
 */
export function parseMeshCommand(rawPrompt: string, noun = 'phone'): MeshIntentKind | null {
  const text = rawPrompt.trim();
  if (!text) return null;
  const re = (source: string) => new RegExp(source.replace(/@/g, () => `(?:my\\s+)?${noun}`), 'i');

  if (re('\\bstop\\s+(?:ringing|ring)\\b.*@(?!\\w)').test(text)) {
    return { kind: 'ring_peer', stop: true };
  }
  if (re('\\b(?:ring|ping|find)\\s+@(?!\\w)').test(text)) {
    return { kind: 'ring_peer', stop: false };
  }

  if (re('\\b(?:get|pull|fetch|paste|read)\\s+(?:clipboard|copied\\s+text)\\s+from\\s+@(?!\\w)').test(text)) {
    return { kind: 'pull_clipboard' };
  }
  const pushClipMatch = text.match(
    re('(?:send|push|copy)\\s+(?:clipboard|["\'](.+?)["\']|(.+?))\\s+to\\s+@(?!\\w)'),
  );
  if (pushClipMatch) {
    const inline = (pushClipMatch[1] || pushClipMatch[2] || '').trim();
    const isGeneric = /^(?:this|my\s+clipboard|clipboard)$/i.test(inline);
    return { kind: 'push_clipboard', text: isGeneric || !inline ? undefined : inline };
  }

  if (re("\\b(?:check|get|what(?:'s|\\s+is))\\s+@(?:'s)?\\s+(?:battery|status)\\b").test(text)) {
    return { kind: 'peer_status' };
  }

  const hotspotMatch = text.match(
    re(
      "\\b(?:turn|switch)\\s+(on|off)\\s+@(?:'s)?\\s+hotspot\\b|\\b(?:turn|switch)\\s+@(?:'s)?\\s+hotspot\\s+(on|off)\\b|\\b(?:turn|switch)\\s+(on|off)\\s+hotspot\\s+on\\s+@(?!\\w)|\\bhotspot\\s+(on|off)\\s+on\\s+@(?!\\w)",
    ),
  );
  if (hotspotMatch) {
    const dir = hotspotMatch[1] || hotspotMatch[2] || hotspotMatch[3] || hotspotMatch[4] || 'on';
    return { kind: 'peer_hotspot', enabled: dir.toLowerCase() === 'on' };
  }

  if (re('\\b(?:get|pull|fetch|latest|last)\\s+(?:the\\s+)?otp\\s+from\\s+@(?!\\w)').test(text)) {
    return { kind: 'pull_otp' };
  }

  const explicitMatch = text.match(re(`^(?:on\\s+@|ask\\s+${noun}|${noun})\\s*[:,-]\\s*(.+)$`));
  const inner = explicitMatch?.[1]?.trim();
  return inner ? { kind: 'forward_prompt', prompt: inner } : null;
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

  /**
   * On a phone's hotspot the phone is the router, and searching by name often
   * finds nothing there: ask that address directly. Null when it isn't Dex.
   */
  async findHotspotHost(port: number): Promise<MeshPeer | null> {
    const { gateway } = await DexMesh.getLocalNetworkInfo();
    if (!gateway) return null;
    const url = `http://${gateway}:${port}`;
    const res = await DexMesh.request(url, 'GET', '/ping').catch(() => null);
    const found = res?.ok ? safeJson(res.body) : null;
    if (!found?.ok) return null;
    return { name: String(found.deviceName || 'Phone'), host: gateway, port, url };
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
      reply: String(parsed?.reply || res.body || 'Done on the other device.'),
    };
  },

  /** "Let your phone control this device": without it no screen, touch or file is given. */
  setControlAllowed(on: boolean): void {
    native?.setControlAllowed?.(on);
  },

  async screenOf(baseUrl: string, token: string, ask: { start?: boolean; last?: string; side?: number }): Promise<MeshShot> {
    if (!native) throw new Error('DexMesh native module is only available on Android.');
    return native.screenOf(baseUrl, token, ask);
  },

  async touch(baseUrl: string, token: string, touch: MeshTouch): Promise<{ status: number; error?: string }> {
    const res = await DexMesh.request(baseUrl, 'POST', '/touch', touch, token);
    return { status: res.status, error: res.ok ? undefined : String(safeJson(res.body)?.error ?? '') };
  },

  /** The names on the other device that fit "my resume" or "my last 3 photos". */
  async filesOn(baseUrl: string, token: string, what: string): Promise<{ status: number; error?: string; reply: string }> {
    const res = await DexMesh.request(baseUrl, 'POST', '/files', { what }, token);
    const parsed = safeJson(res.body);
    return { status: res.status, error: res.ok && parsed?.ok !== false ? undefined : String(parsed?.error ?? parsed?.reply ?? ''), reply: String(parsed?.reply ?? '') };
  },

  async sendFile(baseUrl: string, token: string, from: string, path: string): Promise<MeshFileResult> {
    if (!native) throw new Error('DexMesh native module is only available on Android.');
    return native.sendFile(baseUrl, token, from, path);
  },

  async getFile(baseUrl: string, token: string, path: string): Promise<MeshFileResult> {
    if (!native) throw new Error('DexMesh native module is only available on Android.');
    return native.getFile(baseUrl, token, path);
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

  subscribePeerSeen(cb: (ev: MeshPeerSeenEvent) => void): () => void {
    if (!emitter) return () => {};
    const sub = emitter.addListener('DexMeshPeerSeen', cb);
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
