/**
 * "Send my resume to my tablet", "get my last photo from my tablet": one of the
 * user's devices passing a file to the other. Dex looks for it by name and shows
 * it; it goes only on the user's tap, and lands in Downloads there.
 */
import type { A2UIComponentNode, A2UIMessage } from '../a2ui/types';
import { parseFindFile } from '../files/findFile';
import type { PhoneFile } from '../files/searchFiles';
import { aboutFile, allPictures, choices, parseSendFile, type SendFileAsk, shownFiles } from '../files/sendFile';
import type { LinkedDevice, MeshSettings } from './DexMesh';

/** The phone this tablet is paired with; any other id is a linked device. */
export const PEER = 'peer';

export interface DeviceFilesAsk {
  way: 'to' | 'from';
  /** Null when no device is connected yet. */
  device: { id: string; name: string } | null;
  what: string;
  ask: SendFileAsk;
  /** Only when there really is a file by that name: it may well be a text to send. */
  maybe?: boolean;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const HERE = '(?:\\s+(?:to|on|onto|in|into)\\s+(?:my\\s+|this\\s+)?(?:phone|mobile|tablet|tab|me|here|device|one)|\\s+here)?';

/** What each device may be called, the ones with a name of their own first. */
function nouns(mesh: MeshSettings | undefined): Array<{ device: { id: string; name: string } | null; noun: string }> {
  const linked: LinkedDevice[] = mesh?.linkedDevices ?? [];
  const out: Array<{ device: { id: string; name: string } | null; noun: string }> = linked
    .filter(d => d.name.trim().length >= 3 && !/^(?:my\s+)?phone$/i.test(d.name.trim()))
    .map(d => ({ device: { id: d.id, name: d.name.trim() }, noun: escapeRe(d.name.trim()) }));
  const tablet = linked.find(d => d.control) ?? linked[0];
  const peer = mesh?.pairedPeerUrl ? { id: PEER, name: mesh.pairedPeerName.trim() || 'your phone' } : null;
  if (peer && peer.name.length >= 3) out.push({ device: peer, noun: escapeRe(peer.name) });
  if (tablet) out.push({ device: { id: tablet.id, name: tablet.name }, noun: '(?:tablet|tab)' });
  if (peer) out.push({ device: peer, noun: '(?:phone|mobile)' });
  if (!tablet && !peer) out.push({ device: null, noun: '(?:tablet|tab)' });
  return out;
}

export function parseDeviceFiles(prompt: string, mesh: MeshSettings | undefined, now = Date.now()): DeviceFilesAsk | null {
  const p = prompt.trim().replace(/[’]/g, "'").replace(/[?!.,\s]+$/, '').replace(/\s+/g, ' ').replace(/^(?:(?:hey|ok)\s+dex\s+)?(?:(?:can|could|will)\s+you\s+)?(?:please\s+)?/i, '').replace(/\s+(?:please|now)$/i, '');
  if (p.length > 140 || /["“”:]|\b(?:clipboard|copied\s+text|otp)\b/i.test(p)) return null;
  for (const { device, noun } of nouns(mesh)) {
    const it = `(?:my\\s+|the\\s+|our\\s+)?${noun}`;
    const re = (source: string) => p.match(new RegExp(`^${source}$`, 'i'));
    const to = re(`(?:send|share|copy|transfer|move|push|put|forward)\\s+(?:me\\s+)?(.+?)\\s+(?:to|onto|on|into|in)\\s+${it}`) ?? re(`(?:send|share|forward)\\s+${it}\\s+((?:my|the|an?|this|that|these|those|last|latest)\\s.+)`);
    const from = re(`(?:get|bring|fetch|pull|take|download|send|share|copy|transfer|move)\\s+(?:me\\s+)?(.+?)\\s+(?:from|on|in)\\s+${it}${HERE}`);
    // "Send … on my tablet" is to it; "send … from my tablet" is not.
    const found = to && !/\sfrom\s/i.test(p) ? null : from ?? re(`(?:find|search(?:\\s+for)?|look\\s+for|where(?:'s|\\s+is))\\s+(.+?)\\s+(?:on|in|from)\\s+${it}`);
    const way = to && !found ? 'to' : found ? 'from' : null;
    const what = (way === 'to' ? to?.[1] : found?.[1])?.trim();
    if (!way || !what) continue;
    const ask = parseSendFile(`send ${what} to Device`, now);
    if (ask && !(way === 'from' && ask.back)) return { way, device, what, ask };
    // "Send my lic policy to my tablet": a file, if there is one by that name.
    if (way === 'to' && /^(?:my|the)\s/i.test(what) && what.split(' ').length <= 5) {
      const file = parseFindFile(`find ${what}`, now);
      if (file) return { way, device, what, ask: { what, to: '', app: null, file }, maybe: true };
    }
  }
  return null;
}

/** What the other device said it has: only what is needed, and only if it looks right. */
export function readPeerFiles(reply: string): { files: PhoneFile[]; all: boolean; note?: string; needsAccess: boolean } {
  let raw: Record<string, unknown> = {};
  try {
    raw = JSON.parse(reply) ?? {};
  } catch {
    // Nothing that can be used.
  }
  const list = Array.isArray(raw.files) ? (raw.files as Array<Record<string, unknown>>) : [];
  const files = list
    .filter(f => f && typeof f.name === 'string' && typeof f.path === 'string' && f.path.startsWith('/storage/'))
    .slice(0, 30)
    .map(f => ({ name: String(f.name).slice(0, 200), path: String(f.path), size: Number(f.size) || 0, modified: Number(f.modified) || 0 }));
  return { files, all: raw.all === true, note: typeof raw.note === 'string' ? raw.note.slice(0, 200) : undefined, needsAccess: raw.needsAccess === true };
}

export interface DeviceCard {
  way: 'to' | 'from';
  device: { id: string; name: string };
  files: PhoneFile[];
  /** All of them go; otherwise one is picked, the first to begin with. */
  all: boolean;
}

export function buildDeviceFilesSurface(surfaceId: string, card: DeviceCard, now = Date.now()): A2UIMessage[] {
  const files = card.all ? card.files : card.files.slice(0, 4);
  const picks = !card.all && files.length > 1 ? choices(files) : null;
  const send = card.all ? files : files.slice(0, 1);
  const what = allPictures(send) ? 'photos' : 'files';
  // Files on the other device can't be opened from here before they came over.
  const shown: A2UIComponentNode[] =
    card.way === 'to'
      ? shownFiles(send, now)
      : [
          ...send.slice(0, 5).flatMap((f, i): A2UIComponentNode[] => [
            { id: `name_${i}`, component: 'Text', variant: 'body', text: f.name },
            { id: `about_${i}`, component: 'Text', variant: 'caption', tone: 'secondary', text: aboutFile(f, now) },
          ]),
          ...(send.length > 5 ? [{ id: 'rest', component: 'Text', variant: 'caption', tone: 'secondary', text: `and ${send.length - 5} more` } as A2UIComponentNode] : []),
        ];
  const count = send.length > 1 ? ` ${send.length} ${what}` : '';
  return [
    { createSurface: { surfaceId, rootId: 'root' } },
    { updateDataModel: { surfaceId, path: '/', value: { file: picks ? Object.keys(picks)[0] : '' } } },
    {
      updateComponents: {
        surfaceId,
        rootId: 'root',
        components: [
          { id: 'root', component: 'Card', tone: 'default', children: ['title', ...(picks ? ['file_chips'] : shown.map(s => s.id)), 'action_row'] },
          { id: 'title', component: 'Text', variant: 'title', text: card.way === 'to' ? `Send to ${card.device.name}` : `On ${card.device.name}` },
          ...(picks ? [{ id: 'file_chips', component: 'ChipGroup', label: 'Which file?', options: Object.keys(picks), bindPath: '/file' } as A2UIComponentNode] : shown),
          { id: 'action_row', component: 'Row', gap: 8, children: ['cancel_btn', 'go_btn'] },
          { id: 'cancel_btn', component: 'Button', label: 'Cancel', variant: 'ghost', flex: true, action: { name: 'cancel_action', payload: { reason: 'user_cancelled' } } },
          {
            id: 'go_btn',
            component: 'Button',
            label: `${card.way === 'to' ? 'Send' : 'Get'}${count}`,
            variant: 'primary',
            flex: true,
            action: {
              name: card.way === 'to' ? 'device_send' : 'device_get',
              payload: { device: card.device.id, name: card.device.name, ...(picks ? { file: '@path:/file', picks } : { paths: send.map(f => f.path) }) },
            },
          },
        ],
      },
    },
  ];
}

/** The same card once the files are over. */
export function buildDeviceSentSurface(surfaceId: string, name: string, files: string[]): A2UIMessage[] {
  return [
    {
      updateComponents: {
        surfaceId,
        rootId: 'root',
        components: [
          { id: 'root', component: 'Card', tone: 'success', children: ['title', 'text'] },
          { id: 'title', component: 'Text', variant: 'title', text: `Sent to ${name}` },
          { id: 'text', component: 'Text', variant: 'body', tone: 'secondary', text: `${files.length > 3 ? `${files.length} files` : files.join(', ')} · in Downloads there` },
        ],
      },
    },
  ];
}
