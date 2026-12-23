/**
 * "Show my last 10 photos", "photos from yesterday", "my screenshots": which
 * pictures on the phone are meant. Found by date and by the folder they are
 * in; what is in a picture is never looked at to find it.
 */
import type { A2UIMessage } from '../a2ui/types';
import { timeOf } from './findFile';

export interface PhotoAsk {
  /** "photos", "photos I took", "screenshots" … for the reply. */
  what: string;
  /** '' (all but screenshots), camera, screenshots, whatsapp, telegram, downloads, or a folder the user named. */
  album: string;
  when: { start: number; end: number; label: string } | null;
  /** "My last 10 photos". */
  count: number | null;
  /** "My photos of Goa": photos can't be found by what is in them, only a folder of that name. */
  about: string | null;
  /** Only when there is such a folder; if not, it is about a file ("my passport photo") or the web. */
  maybe?: 'mine' | 'exact';
}

export interface PhonePhoto {
  name: string;
  path: string;
  size: number;
  at: number;
  width: number;
  height: number;
}
export interface PhotoQuery {
  album: string;
  since: number;
  until: number;
  limit: number;
}
export interface FoundPhotos {
  photos: PhonePhoto[];
  total: number;
}

export type PhotoToolResult = (FoundPhotos & { needsAccess?: false }) | { needsAccess: true };

const ALBUM = /\balbum\b/i;
const THING = /\b(?:photos?|photographs?|pictures?|pics?|images?|snaps?|selfies?|screen\s?shots?)\b/i;
/** Something to do with a picture, or one that is made or asked of another app. */
const OTHER_JOB =
  /\b(?:send|share|forward|delete|remove|erase|click\s+(?:a|an)|capture|take\s+(?:a|an|my|some)|edit|crop|print|upload|post|attach|move|copy|hide|back\s?up|scan|read|draw|paint|make|create|generate|design|wallpaper|profile|cover|set|change|convert|compress|how\s+(?:to|do|can)|why|when|who|instagram\s+photos?\s+of|google|online|internet|web|frame|editor|app|apps)\b/i;
const VERB =
  /^(?:(?:please\s+)?(?:show|see|view|display|find|get|give|bring\s+up|pull\s+up|list|look\s+(?:at|for)|search(?:\s+for)?|browse|check|open|where\s+(?:are|is)|what\s+(?:are|were|is)|i\s+(?:want|need)(?:\s+to\s+(?:see|look\s+at))?|let\s+me\s+(?:see|look\s+at)|do\s+i\s+have)(?:\s+(?:me|us))?)\b/i;
const NUMBERS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const NUM = `(\\d{1,3}|${NUMBERS.join('|')})`;
const NEW = '(?:last|latest|newest|recent|most\\s+recent|past|previous)';
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

const ALBUMS: Array<[RegExp, string, string]> = [
  [/\b(?:(?:from|in|on|of|via|through)\s+)?whats\s?app(?:\s+(?:images?|folder|album))?\b/i, 'whatsapp', 'WhatsApp photos'],
  [/\b(?:(?:from|in|on|via|through)\s+)?telegram\b/i, 'telegram', 'Telegram photos'],
  [/\b(?:(?:from|in|on)\s+)?(?:my\s+|the\s+)?download(?:s|ed)?(?:\s+folder)?\b/i, 'downloads', 'downloaded photos'],
  [/\b(?:(?:from|in|on)\s+)?(?:my\s+|the\s+)?camera(?:\s+(?:roll|folder|album))?\b/i, 'camera', 'camera photos'],
];

/** "My Goa trip photos", "the Goa trip folder": the name comes first, and nothing after it. */
const BEFORE = /^\s*(?:all\s+)?(?:of\s+)?(?:my|the|our)\s+.+\s(?:photos?|photographs?|pictures?|pics?|images?|snaps?|folder|album)\s*$/i;

/** "In June", "from March 2025", "on 12 December": the last time it was that. */
function namedTime(text: string, now: number): { when: PhotoAsk['when']; rest: string } | null {
  const d = new Date(now);
  const names = MONTHS.map(m => `${m}|${m.slice(0, 3)}`).join('|');
  const m = text.match(new RegExp(`\\b(?:(?:from|in|on|of|during)\\s+)?(?:(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?)?(${names})\\b\\.?(?:\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\d))?(?:,?\\s+(\\d{4}))?`, 'i'));
  if (m) {
    const month = MONTHS.findIndex(x => x.startsWith(m[2].toLowerCase().slice(0, 3)));
    const day = Number(m[1] ?? m[3]) || null;
    let year = Number(m[4]) || d.getFullYear();
    if (!m[4] && new Date(year, month, day ?? 1).getTime() > now) year -= 1;
    const start = new Date(year, month, day ?? 1);
    const end = day ? new Date(year, month, day + 1) : new Date(year, month + 1, 1);
    const name = m[2].length > 3 || month === 4 ? MONTHS[month] : MONTHS[month].slice(0, 3);
    const label = `${day ? `${day} ` : ''}${name.charAt(0).toUpperCase()}${name.slice(1)}${year === d.getFullYear() ? '' : ` ${year}`}`;
    return { when: { start: start.getTime(), end: end.getTime(), label }, rest: text.replace(m[0], ' ') };
  }
  const y = text.match(/\b(?:from|in|of)\s+(20\d\d)\b/i);
  if (y) return { when: { start: new Date(Number(y[1]), 0, 1).getTime(), end: new Date(Number(y[1]) + 1, 0, 1).getTime(), label: y[1] }, rest: text.replace(y[0], ' ') };
  return null;
}

const SPARE =
  /\b(?:my|mine|the|all|any|some|only|just|please|photos?|photographs?|pictures?|pics?|images?|snaps?|selfies?|screen\s?shots?|i|we|me|was|were|did|have|had|has|got|get|taken|took|take|clicked|captured|saved|received|that|which|from|on|in|at|of|during|there|here|this|gallery|phone|mobile|album|folder|device|camera\s+roll|new|newest|latest|last|recent|recently|most|days?|time|again|now|and|to|with)\b/gi;

/** Null when it isn't about the pictures on this phone. */
export function parsePhotos(prompt: string, now = Date.now()): PhotoAsk | null {
  const p = prompt.trim().replace(/[?!.,\s]+$/, '').replace(/\s+/g, ' ');
  const noThing = !THING.test(p);
  if (p.length > 100 || (noThing && !ALBUM.test(p)) || /https?:/i.test(p)) return null;
  const shots = /\bscreen\s?shots?\b/i.test(p);
  const tookQ = /^what\s+(?:photos?|pictures?|pics?)\s+did\s+i\s+(?:take|click)\b/i.test(p);
  const verb = VERB.exec(p);
  let rest = verb ? p.slice(verb[0].length) : tookQ ? p.slice(4) : p;
  if (!tookQ && OTHER_JOB.test(verb ? rest : p)) return null;
  const mine = /\b(?:my|i|mine)\b/i.test(rest) || tookQ;
  const took = tookQ || /\bi\s+(?:took|clicked|captured|shot)\b|\btaken\s+by\s+me\b|\bselfies?\b/i.test(rest);

  const time = namedTime(rest, now) ?? timeOf(rest, now);
  // "Last week" is a time; what is left of "last" goes with the photos.
  rest = time.rest.replace(/['’]s\b/g, ' ');

  let count: number | null = null;
  const n = rest.match(new RegExp(`\\b(?:${NEW}\\s+${NUM}|${NUM}\\s+${NEW}|${NUM}(?=\\s+(?:photos?|pictures?|pics?|images?|snaps?|selfies?|screen\\s?shots?)\\b))\\b`, 'i'));
  if (n) {
    const said = (n[1] ?? n[2] ?? n[3]).toLowerCase();
    count = Number(said) || NUMBERS.indexOf(said) + 1;
    rest = rest.replace(n[0], ' ');
  } else if (new RegExp(`\\b${NEW}\\s+(?:photo|photograph|picture|pic|image|snap|selfie|screen\\s?shot)\\b`, 'i').test(rest)) count = 1;
  const newest = count !== null || new RegExp(`\\b${NEW}\\b`, 'i').test(rest);

  let album = shots ? 'screenshots' : took ? 'camera' : '';
  let what = shots ? 'screenshots' : took ? 'photos you took' : 'photos';
  if (!shots) {
    for (const [re, id, name] of ALBUMS) {
      if (!re.test(rest)) continue;
      album = id;
      what = name;
      rest = rest.replace(re, ' ');
      break;
    }
  }
  const from = rest.match(/\b(of|from|in|at|with|about)\s+(?:the\s+|my\s+)?(.+)$/i);
  const left = rest.replace(SPARE, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (noThing && (!mine || !verb || !left)) return null;
  const known = mine || newest || album !== '' || time.when !== null;
  if (!left) {
    // "Photos" alone may be the name of an app.
    if (!verb && !known) return null;
    if (/^open\b/i.test(p) && !time.when && count === null && !shots) return null;
    return { what, album, when: time.when, count, about: null };
  }
  // In WhatsApp or the downloads, nothing says whose or what a picture is.
  if (shots || (album !== '' && !took) || left.split(' ').length > 3) return null;
  const folder = /\bfolder\b/i.test(rest) || (mine && ALBUM.test(rest));
  const ask: PhotoAsk = { what: 'photos', album: left, when: time.when, count, about: left };
  if (from ? folder || (mine && verb) : folder && BEFORE.test(rest)) return noThing ? { ...ask, maybe: 'mine' } : ask;
  // "My Goa trip photos" may be a folder; "my passport photo" is a file.
  if (mine && (from ? verb : BEFORE.test(rest))) return { ...ask, maybe: 'mine' };
  // "Pictures of tigers" are for the web, unless a folder has just that name.
  return verb && from ? { ...ask, maybe: 'exact' } : null;
}

const plain = (s: string) => s.normalize('NFD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Is there such a folder? `found` is what the phone gave for its name. */
export const isFolder = (ask: PhotoAsk, found: FoundPhotos): boolean =>
  ask.maybe === 'exact' ? found.photos.some(x => plain(x.path.split('/').slice(-2)[0]) === plain(ask.album)) : found.photos.length > 0;

/** The same from a tool call's plain arguments. */
export function photosFromArgs(args: Record<string, unknown>, now = Date.now()): PhotoAsk {
  // Already understood, and only waiting for access.
  if (args.photos) return args.photos as PhotoAsk;
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const album = str(args.album ?? args.type).toLowerCase();
  const count = Number(args.count ?? args.limit) || 0;
  const said = `show my ${count > 0 ? `last ${Math.round(count)} ` : ''}${album && !/^(?:any|all|photos?)$/.test(album) ? `${album} ` : ''}photos ${str(args.when ?? args.date)}`;
  return parsePhotos(said, now) ?? { what: 'photos', album: '', when: null, count: count > 0 ? Math.round(count) : null, about: null };
}

export const FIRST_PHOTOS = 30;

export const photoQuery = (ask: PhotoAsk): PhotoQuery => ({
  album: ask.album,
  since: ask.when?.start ?? 0,
  until: ask.when?.end ?? 0,
  limit: Math.min(ask.count ?? FIRST_PHOTOS, 200),
});

const plural = (n: number, what: string) => `${n} ${n === 1 ? what.replace(/\b(photo|screenshot)s\b/, '$1') : what}`;
const inTime = (when: NonNullable<PhotoAsk['when']>) =>
  /^(?:today|yesterday|last|this|on|\d+ days ago)/i.test(when.label) ? when.label : `from ${when.label}`;

export function sayPhotos(ask: PhotoAsk, found: FoundPhotos): string {
  const time = ask.when ? ` ${inTime(ask.when)}` : '';
  const n = found.photos.length;
  if (ask.about) {
    if (!n && ask.when) return `No photos found${time} in a folder called “${ask.about}”.`;
    return n
      ? `${plural(found.total, 'photos')} in your **${ask.about}** folder${time}. Tap ${n === 1 ? 'it' : 'one'} to see it big.`
      : `There is no photo folder called “${ask.about}”. Dex finds photos by date or folder, not by what is in them. Try “my photos from last week”.`;
  }
  if (!n) return `No ${ask.what} found${time}.`;
  const tap = n === 1 ? 'Tap it to see it big.' : 'Tap one to see it big.';
  if (ask.when) return `${plural(found.total, ask.what)}${time}${found.total > n ? `, the newest ${n} here` : ''}. ${tap}`;
  if (n === 1) return `Your latest ${ask.what.replace(/s\b(?=$| you)/, '')}. ${tap}`;
  return `Your last ${plural(n, ask.what)}, the newest first. ${tap}`;
}

export function buildPhotosSurface(surfaceId: string, photos: PhonePhoto[]): A2UIMessage[] {
  return [
    { createSurface: { surfaceId, rootId: 'root' } },
    {
      updateComponents: {
        surfaceId,
        rootId: 'root',
        components: [
          { id: 'root', component: 'Card', tone: 'default', children: ['row'] },
          { id: 'row', component: 'PhotoRow', photos: photos.map(({ name, path, size, at }) => ({ name, path, size, at })) },
        ],
      },
    },
  ];
}

/** The plain arguments a tool call would have, to look again once access is on. */
export const photoArgs = (ask: PhotoAsk): Record<string, unknown> => ({ photos: ask });
