import { parseScreenQuestion } from '../agent/TapCommand';
import { parseAppSearch } from '../agent/AppSearch';
import { parseDeviceCommand } from '../agent/DeviceControl';
import { parseScreenControl } from '../agent/ScreenControl';
import { NetSecrets, SECRET_MESH_HOST_TOKEN } from '../native/NetSecrets';
import {
  DexMesh,
  generateMeshToken,
  isPrivateLanUrl,
  parseMeshCommand,
  type LinkedDevice,
  type MeshIntentKind,
  type MeshPeerSeenEvent,
  type MeshSettings,
} from './DexMesh';

/**
 * The host's side of a pairing: which devices paired with this one, and which
 * of them let this one control them. Kept apart from `pairedPeerUrl`, so a
 * phone never passes its own SMS, call or hotspot tasks on to the tablet.
 */
export const DEFAULT_MESH_PORT = 43127;
/** How often a paired device says it is still here. */
export const ANNOUNCE_EVERY_MS = 25_000;
const ONLINE_WINDOW_MS = 70_000;
const MAX_LINKED = 8;

const lastSeen = new Map<string, number>();
const seenListeners = new Set<() => void>();

export const linkedTokenKey = (id: string) => `dex_mesh_linked_${id}`;

export function isLinkedOnline(id: string, now = Date.now()): boolean {
  const at = lastSeen.get(id);
  return at !== undefined && now - at < ONLINE_WINDOW_MS;
}

export function subscribeLinkedSeen(cb: () => void): () => void {
  seenListeners.add(cb);
  return () => {
    seenListeners.delete(cb);
  };
}

/** Adds or updates a device from its announcement; same array if nothing changed. */
export function applyPeerSeen(
  devices: LinkedDevice[],
  ev: MeshPeerSeenEvent,
): LinkedDevice[] {
  if (!/^[a-z0-9]{8,40}$/.test(ev.deviceId)) return devices;
  if (ev.gone) {
    return devices.some(d => d.id === ev.deviceId)
      ? devices.filter(d => d.id !== ev.deviceId)
      : devices;
  }
  const url = `http://${ev.address}:${ev.port}`;
  const control = Boolean(ev.control && ev.token && isPrivateLanUrl(url));
  const next: LinkedDevice = {
    id: ev.deviceId,
    name: ev.deviceName.trim().slice(0, 40) || 'Paired device',
    url: control ? url : '',
    control,
  };
  const old = devices.find(d => d.id === next.id);
  if (!old) return [...devices, next].slice(-MAX_LINKED);
  if (old.name === next.name && old.url === next.url && old.control === next.control) {
    return devices;
  }
  return devices.map(d => (d.id === next.id ? next : d));
}

/** Keeps the announced token in the keystore and marks the device as here now. */
export async function rememberPeerSeen(ev: MeshPeerSeenEvent): Promise<void> {
  if (!/^[a-z0-9]{8,40}$/.test(ev.deviceId)) return;
  const key = linkedTokenKey(ev.deviceId);
  if (ev.gone || !ev.control || !ev.token) {
    await NetSecrets.deleteSecret(key).catch(() => undefined);
  } else if ((await NetSecrets.getSecret(key).catch(() => null)) !== ev.token) {
    await NetSecrets.setSecret(key, ev.token).catch(() => undefined);
  }
  if (ev.gone) lastSeen.delete(ev.deviceId);
  else lastSeen.set(ev.deviceId, Date.now());
  seenListeners.forEach(cb => cb());
}

function markSeen(id: string): void {
  lastSeen.set(id, Date.now());
  seenListeners.forEach(cb => cb());
}

/** Asks controllable devices directly: behind another app they stop announcing. */
export async function checkLinked(devices: LinkedDevice[]): Promise<void> {
  await Promise.all(
    devices
      .filter(d => d.control)
      .map(async d => {
        const token = await NetSecrets.getSecret(linkedTokenKey(d.id)).catch(() => null);
        if (!token) return;
        const ok = await DexMesh.fetchPeerStatus(d.url, token).then(
          () => true,
          () => false,
        );
        if (ok) markSeen(d.id);
      }),
  );
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "Mute my tablet", "what's on my tablet's screen", "which app is open on my tablet". */
function wholeDevice(prompt: string, noun: string): string | null {
  const it = `(?:my\\s+|the\\s+)?${noun}`;
  const is = (source: string) => new RegExp(`^(?:please\\s+)?${source}$`, 'i').test(prompt);
  if (is(`mute\\s+${it}`)) return 'mute';
  if (is(`unmute\\s+${it}`)) return 'unmute';
  if (is(`lock\\s+${it}(?:'s)?(?:\\s+screen)?`)) return 'lock the screen';
  if (is(`(?:what(?:'s|\\s+is)\\s+on|read|describe)\\s+${it}(?:'s)?\\s+screen`)) return 'read the screen';
  if (
    is(`(?:which|what)\\s+app\\s+(?:is|have|has)\\s+.*(?:on|in)\\s+${it}`) ||
    is(`(?:which|what)\\s+app\\s+(?:is|have|has)\\s+(?:currently\\s+)?${it}\\s+(?:is\\s+)?(?:open(?:ed)?|running|using)`)
  ) {
    return 'which app is open';
  }
  return null;
}

/** "Show my tablet's screen", "control my tablet from here": its screen, live, to touch. */
function wantsScreen(prompt: string, noun: string): boolean {
  const it = `(?:my\\s+|the\\s+)?${noun}(?:'?s)?`;
  const here = '(?:\\s+(?:here|(?:on|in|from|with|to)\\s+(?:my\\s+|this\\s+|the\\s+)?(?:phone|mobile|here)))?';
  const is = (source: string) => new RegExp(`^(?:(?:hey|ok)\\s+dex\\s+)?(?:(?:can|could|let)\\s+(?:you|i|me)\\s+|i\\s+(?:want|need|would\\s+like)\\s+to\\s+|i'd\\s+like\\s+to\\s+)?(?:please\\s+)?${source}${here}(?:\\s+please)?$`, 'i').test(prompt);
  return (
    is(`(?:show|see|view|watch|mirror|cast|open|display|share|look\\s+at)\\s+(?:me\\s+)?${it}\\s+(?:live\\s+)?(?:screen|display)`) ||
    is(`(?:show|see|view|watch|open)\\s+(?:me\\s+)?(?:the\\s+)?(?:screen|display)\\s+(?:of|on)\\s+${it}`) ||
    is(`(?:mirror|control|operate|use)\\s+${it}(?:\\s+screen)?`) ||
    is(`(?:show|see|view|watch)\\s+(?:me\\s+)?${it}`) ||
    is(`(?:remote(?:ly)?\\s+control|screen\\s+share|share\\s+screen\\s+(?:of|with|from))\\s+${it}`)
  );
}

/** Puts a bare search or song in a form the other device opens by itself. */
function plainRequest(inner: string): string {
  const search = inner.match(/^(?:search|look\s+up)(?:\s+for)?\s+(.+)$/i);
  if (search && !parseAppSearch(inner) && !parseDeviceCommand(inner)) {
    return `open and search for ${search[1]}`;
  }
  const play = inner.match(/^play\s+(.+)$/i);
  const known = play ? parseDeviceCommand(inner) : null;
  const justPlays = !known || (known.kind === 'play_query' && !known.app);
  if (play && !parseScreenControl(inner) && justPlays && !/\b(?:on|in)\s+\w+$/i.test(inner)) {
    return `play ${play[1]} on youtube`;
  }
  return inner;
}

const ACTION_START =
  '(?:(?:hey|ok)\\s+dex\\s+)?(?:(?:can|could|will|would)\\s+you\\s+)?(?:please\\s+)?(?:open|launch|click|tap|press|select|choose|scroll|read|remind|type|go|take|close|add|find|look|search|press|lock|start|play|pause|resume|stop|skip|next|previous|turn|switch|set|increase|decrease|raise|lower|mute|unmute|show)\\b';

const ASKS_RE =
  /^(?:hey\s+|ok\s+)?(?:(?:can|could|will|would)\s+you\s+|please\s+|tell\s+me\b|what|how\s+much|how\s+many|check|show|get|is\b|see\b|battery|my\b|tablet|tab\b)/i;
/** Questions about batteries in general, not "how full is it now". */
const ADVICE_RE =
  /\b(?:why|drain\w*|improve|save|saver|saving|replace\w*|health|last\s+long\w*|life|charger|best|should|tips?|buy|cost|price|how\s+(?:to|do|can|long))\b/i;

/** "Check my connected devices", "is my tablet connected?" */
export function asksConnectedDevices(rawPrompt: string): boolean {
  const p = rawPrompt.trim().replace(/[.!?]+$/, '');
  if (/\b(?:bluetooth|wi-?fi|hotspot|usb|earbuds?|headphones?|speaker|how\s+(?:to|do|can)|why)\b/i.test(p)) {
    return false;
  }
  if (p.split(/\s+/).length > 12) return false;
  return (
    (ASKS_RE.test(p) || /^(?:which|list|are|any)\b/i.test(p)) &&
    (/\b(?:connected|paired|linked)\b.*\bdevices?\b/i.test(p) ||
      /\bdevices?\b.*\b(?:connected|paired|linked)\b/i.test(p) ||
      /^(?:is|check\s+if)\s+(?:my\s+|the\s+)?(?:tablet|tab|phone)\s+(?:is\s+)?(?:connected|paired|linked)$/i.test(p))
  );
}

/** What is linked to this device right now, in plain words. */
export async function describeLinked(mesh: MeshSettings | undefined): Promise<string> {
  const devices = mesh?.linkedDevices ?? [];
  await checkLinked(devices).catch(() => undefined);
  const lines = devices.map(d =>
    !isLinkedOnline(d.id)
      ? `• **${d.name}**: not connected right now. Open Dex on it.`
      : d.control
        ? `• **${d.name}**: connected. You can say "open YouTube on my tablet", "show my tablet's screen" or "send my last photo to my tablet".`
        : `• **${d.name}**: connected, but it doesn't let this phone control it yet. Turn that on in **Devices** on it.`,
  );
  if (mesh?.pairedPeerUrl) {
    const now =
      peerState === 'connected'
        ? 'connected'
        : peerState === 'removed'
          ? 'needs pairing again'
          : 'not reachable right now';
    lines.push(`• **${mesh.pairedPeerName || 'Your phone'}**: ${now}.`);
  }
  return lines.length > 0 ? lines.join('\n') : NO_DEVICES;
}

export const NO_DEVICES =
  'No tablet is connected to Dex yet. On this phone, open **Devices** and turn on **Host mode**. On the tablet, open Dex → **Devices** and pair using the address and PIN shown here.';

/** Same command, but nothing is paired: better said than guessed at by the model. */
export function namesMissingTablet(prompt: string, devices: LinkedDevice[]): boolean {
  if (devices.length > 0) return false;
  return (
    parseLinkedCommand(prompt, [{ id: 'none', name: 'tablet', url: '', control: false }]) !== null
  );
}

/**
 * A command that names another device out loud: "ring my tablet", "open
 * YouTube on my tablet", or the device's own name. Nothing is ever guessed.
 */
export function parseLinkedCommand(
  rawPrompt: string,
  devices: LinkedDevice[],
): { device: LinkedDevice; command: MeshIntentKind } | null {
  const prompt = rawPrompt.trim().replace(/[.!?]+$/, '').replace(/[’]/g, "'").replace(/\s+(?:right\s+now|now|currently)$/i, '');
  const named = devices
    .filter(d => d.name.trim().length >= 3 && !/^(?:my\s+)?phone$/i.test(d.name.trim()))
    .map(device => ({ device, noun: escapeRe(device.name.trim()) }));
  // "my tablet": one that can be controlled first, else say why it can't.
  const tablet = devices.find(d => d.control) ?? devices[0];
  if (tablet) named.push({ device: tablet, noun: '(?:tablet|tab|tap)' });

  for (const { device, noun } of named) {
    if (wantsScreen(prompt, noun)) return { device, command: { kind: 'view_screen' } };
    const direct = parseMeshCommand(prompt, noun);
    if (direct) return { device, command: direct };
    const whole = wholeDevice(prompt, noun);
    if (whole) return { device, command: { kind: 'forward_prompt', prompt: whole } };
    if (
      ASKS_RE.test(prompt) &&
      /\b(?:battery|charge|charging)\b/i.test(prompt) &&
      !ADVICE_RE.test(prompt) &&
      new RegExp(`(?<!\\w)${noun}(?!\\w)`, 'i').test(prompt)
    ) {
      return { device, command: { kind: 'peer_status' } };
    }
    const after = prompt.match(
      new RegExp(`^(${ACTION_START}.*?)\\s+(?:on|in)\\s+(?:my\\s+|the\\s+)?${noun}(?:\\s+please)?$`, 'i'),
    );
    const before = prompt.match(
      new RegExp(`^(?:on|in)\\s+(?:my\\s+|the\\s+)?${noun}\\s+(${ACTION_START}.*)$`, 'i'),
    );
    // "Open Netflix in my tab and click the Asha profile": named in the middle.
    const middle = prompt.match(
      new RegExp(
        `^(${ACTION_START}.*?)\\s+(?:on|in)\\s+(?:my\\s+|the\\s+)?${noun}\\s*,?\\s+(?:and\\s+)?(?:then\\s+)?(${ACTION_START}.*)$`,
        'i',
      ),
    );
    // "What profiles are there in my tab": a question, not an action.
    const asks = prompt.match(new RegExp(`^(.+?)\\s+(?:on|in)\\s+(?:my\\s+|the\\s+)?${noun}$`, 'i'));
    if (asks && parseScreenQuestion(asks[1])) {
      return { device, command: { kind: 'forward_prompt', prompt: asks[1] } };
    }
    const joined = middle ? `${middle[1]} and ${middle[2]}` : undefined;
    const inner = (after?.[1] || before?.[1] || joined)?.trim();
    // "Turn on the tablet" is not "turn", on the tablet.
    if (inner && !/\b(?:open|launch|start|turn|switch|set|increase|decrease|raise|lower|show|click|tap|press|select|choose|scroll|read|remind|type|go|take|close|add|find|look|search|lock)$/i.test(inner)) return { device, command: { kind: 'forward_prompt', prompt: plainRequest(inner) } };
  }
  return null;
}

async function hostToken(): Promise<string> {
  const saved = await NetSecrets.getSecret(SECRET_MESH_HOST_TOKEN).catch(() => null);
  if (saved) return saved;
  const token = generateMeshToken();
  await NetSecrets.setSecret(SECRET_MESH_HOST_TOKEN, token);
  return token;
}

/** Starts the host, or moves it when the Wi-Fi or hotspot address has changed. */
export function ensureHost(mesh: MeshSettings): Promise<boolean> {
  // One at a time: two starts at once would close each other's socket.
  const run = hostQueue.then(() => startHostIfNeeded(mesh));
  hostQueue = run.catch(() => false);
  return run;
}

let hostQueue: Promise<unknown> = Promise.resolve();

async function startHostIfNeeded(mesh: MeshSettings): Promise<boolean> {
  if (!mesh.hostEnabled || !mesh.hostPin) return false;
  const info = await DexMesh.getLocalNetworkInfo();
  if (info.hostRunning && (!info.ip || (info.hostIp ?? info.ip) === info.ip)) return true;
  const started = await DexMesh.startHost(
    mesh.hostPort || DEFAULT_MESH_PORT,
    mesh.deviceName?.trim() || info.deviceName,
    mesh.hostPin,
    await hostToken(),
  );
  return started.running;
}

/**
 * Stops everyone paired so far from reaching this device: they all share one
 * token, so it has to change for all of them.
 */
export async function revokeHostAccess(mesh: MeshSettings): Promise<void> {
  await DexMesh.stopHost().catch(() => false);
  await NetSecrets.deleteSecret(SECRET_MESH_HOST_TOKEN).catch(() => undefined);
  for (const d of mesh.linkedDevices ?? []) {
    await NetSecrets.deleteSecret(linkedTokenKey(d.id)).catch(() => undefined);
    lastSeen.delete(d.id);
  }
}

export type PeerState = 'unknown' | 'connected' | 'removed' | 'unreachable';
let peerState: PeerState = 'unknown';
export const getPeerState = (): PeerState => peerState;
function setPeerState(next: PeerState): void {
  if (next === peerState) return;
  peerState = next;
  seenListeners.forEach(cb => cb());
}

/** Tells the paired phone this device is here, and whether it may control it. */
export async function announceToPeer(
  mesh: MeshSettings,
  peerToken: string,
  gone = false,
): Promise<boolean> {
  if (!mesh.pairedPeerUrl || !mesh.deviceId) return false;
  const control =
    !gone && Boolean(mesh.allowPeerControl) && (await ensureHost(mesh).catch(() => false));
  const info = await DexMesh.getLocalNetworkInfo();
  const body = {
    deviceId: mesh.deviceId,
    deviceName: mesh.deviceName?.trim() || info.deviceName,
    port: control ? info.hostPort : 0,
    control,
    token: control ? await hostToken() : '',
    gone,
  };
  const res = await DexMesh.request(
    mesh.pairedPeerUrl,
    'POST',
    '/peer',
    body,
    peerToken,
  ).catch(() => null);
  // 401: the phone removed this device, so it has to pair again.
  setPeerState(
    gone ? 'unknown' : res?.ok ? 'connected' : res?.status === 401 ? 'removed' : 'unreachable',
  );
  return Boolean(res?.ok);
}
