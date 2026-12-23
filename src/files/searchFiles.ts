/**
 * Finds a file on the phone by its name. Only names, folders, sizes and dates
 * are looked at; nothing is opened, and nothing leaves the phone.
 */
import { typos } from '../day/items';
import { ANY_FILE, EXTENSIONS, squeeze, type FileAsk, type FilePlace, type FileType, type NamePart } from './findFile';

export interface PhoneFile {
  name: string;
  path: string;
  size: number;
  /** When it was last changed, which for a download is when it arrived. */
  modified: number;
}

export interface FileQuery {
  /** The name has one of these in it. Empty: any name. */
  words: string[];
  exts: string[];
  since: number;
  until: number;
  limit: number;
}

export type FileLook = (q: FileQuery) => Promise<PhoneFile[]>;

export type FoundHow =
  /** The name has everything asked for. */
  | 'named'
  /** By name, but another type, folder or time than asked. */
  | 'other'
  /** Some of the words. */
  | 'close'
  /** Nothing by that name: the newest of that type instead. */
  | 'newest'
  /** No name was asked: a list. */
  | 'list'
  | 'none';

export interface FileResult {
  how: FoundHow;
  label: string;
  type: FileType | null;
  place: FilePlace | null;
  when: string | null;
  from: string | null;
  files: PhoneFile[];
}

/** More than this is not a find. */
const MOST = 40;

export const extOf = (name: string): string => name.match(/\.([A-Za-z0-9]{1,5})$/)?.[1].toLowerCase() ?? '';

/** "MyResume_Final-2024 (1).pdf" → my, resume, final, 2024, 1 */
function wordsIn(name: string): string[] {
  return name
    .replace(/\.[A-Za-z0-9]{1,5}$/, '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, '$1 $2')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** How well a name has this in it: 1 exactly, 0 not at all. */
function has(part: NamePart, words: string[], all: string): number {
  let best = 0;
  const look = (names: string[], worth: number) => {
    for (const n of names) {
      const bare = words.map(w => w.replace(/\d+$/, ''));
      // "cv" inside "recvd" is not a CV, so short names must stand alone.
      if (words.includes(n) || (n.length <= 3 && !/\d/.test(n) && bare.includes(n))) best = Math.max(best, worth);
      else if (n.length >= 4 && all.includes(n)) best = Math.max(best, worth * 0.95);
      else if (n.length >= 5 && !/\d/.test(n) && words.some(w => w.length >= 4 && w[0] === n[0] && typos(w, n, 1) <= 1)) best = Math.max(best, worth * 0.8);
      // "certificates" was asked, "certificate" is there
      else if (n.length >= 5 && n.endsWith('s') && all.includes(n.slice(0, -1))) best = Math.max(best, worth * 0.95);
    }
  };
  look(part.names, 1);
  if (best < 0.7 && part.also) look(part.also, 0.7);
  return best;
}

const DOCS = new Set(EXTENSIONS.document);
const IMAGES = new Set(EXTENSIONS.image);

/** Names that match, best first; `whole` when the name has every part. */
export function rank(files: PhoneFile[], ask: Pick<FileAsk, 'parts' | 'type' | 'newest'>): Array<{ file: PhoneFile; score: number; whole: boolean }> {
  const out: Array<{ file: PhoneFile; score: number; whole: boolean }> = [];
  for (const file of files) {
    const words = wordsIn(file.name);
    const all = words.join('');
    const need = ask.parts.filter(p => !p.soft).map(p => has(p, words, all));
    const hits = need.filter(g => g > 0).length;
    if (!hits) continue;
    const extra = ask.parts.filter(p => p.soft && has(p, words, all) > 0).length;
    const ext = extOf(file.name);
    // No type was asked: a paper is likelier a document than a picture, and that likelier than a song.
    const kind = ask.type ? 0 : DOCS.has(ext) ? 0 : IMAGES.has(ext) ? 0.1 : 0.3;
    const score = need.reduce((n, g) => n + g, 0) / need.length - kind + extra * 0.2;
    out.push({ file, score, whole: hits === need.length });
  }
  const step = (n: number) => Math.round(n * 10);
  return out.sort((a, b) => Number(b.whole) - Number(a.whole) || (ask.newest ? 0 : step(b.score) - step(a.score)) || b.file.modified - a.file.modified);
}

/** The same file kept twice ("Resume.pdf" in WhatsApp and "Resume (1).pdf" in Downloads) is shown once. */
export function withoutCopies(files: PhoneFile[]): PhoneFile[] {
  const seen = new Set<string>();
  return files.filter(f => {
    const name = f.name.toLowerCase().replace(/(?:\s*\(\d+\)|\s*-\s*copy(?:\s*\(\d+\))?|-\d)(?=\.[a-z0-9]{1,5}$)/, '');
    const key = `${squeeze(name)}|${f.size}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Which folder it is in, as people say it. */
export function placeLabel(path: string): string {
  const p = path.replace(/^\/storage\/(?:emulated\/\d+|self\/primary|[A-Z0-9-]+)\//i, '').replace(/^\/sdcard\//, '');
  const card = /^\/storage\/[A-Z0-9]{4}-[A-Z0-9]{4}\//i.test(path);
  const dirs = p.split('/').slice(0, -1);
  const label = (() => {
    if (/whatsapp business/i.test(p)) return 'WhatsApp Business';
    if (/whatsapp/i.test(p)) return /\/sent(?:\/|$)/i.test(dirs.join('/').concat('/')) ? 'WhatsApp, sent by you' : 'WhatsApp';
    if (/telegram/i.test(p)) return 'Telegram';
    if (!dirs.length) return 'Phone storage';
    if (/^downloads?$/i.test(dirs[0])) return dirs.length > 1 ? `Downloads › ${dirs[dirs.length - 1]}` : 'Downloads';
    if (/^dcim$/i.test(dirs[0])) return 'Camera photos';
    return dirs.length > 1 ? `${dirs[0]} › ${dirs[dirs.length - 1]}` : dirs[0];
  })();
  return card ? `SD card › ${label}` : label;
}

export function isIn(path: string, place: FilePlace): boolean {
  const dir = path.slice(0, path.lastIndexOf('/') + 1);
  if (place === 'whatsapp') return /whatsapp/i.test(dir);
  if (place === 'telegram') return /telegram/i.test(dir);
  if (place === 'downloads') return /\/downloads?\//i.test(dir);
  return /\/documents\//i.test(dir);
}

/** What the phone is asked for: the spellings, and the start of long words so a slip still turns up. */
export function wordsToLookFor(parts: NamePart[]): string[] {
  const out = new Set<string>();
  for (const p of parts.filter(x => !x.soft)) {
    for (const n of [...p.names, ...(p.also ?? [])]) {
      if (n.length >= 6) out.add(n.slice(0, 4));
      else if (n.length >= 5) out.add(n.slice(0, 3));
      else out.add(n);
    }
  }
  return [...out];
}

const LIMIT = 3000;

export async function searchFiles(ask: FileAsk, look: FileLook): Promise<FileResult> {
  const exts = ask.type ? EXTENSIONS[ask.type] : ANY_FILE;
  const base = { label: ask.label, type: ask.type, place: ask.place, when: ask.when?.label ?? null, from: ask.from };
  const inPlace = (f: PhoneFile) => !ask.place || isIn(f.path, ask.place);
  const inTime = (f: PhoneFile) => !ask.when || (f.modified >= ask.when.start && f.modified < ask.when.end);
  const done = (how: FoundHow, files: PhoneFile[]): FileResult => ({ ...base, how: files.length ? how : 'none', files: withoutCopies(files).slice(0, MOST) });
  const newestFirst = (files: PhoneFile[]) => [...files].sort((a, b) => b.modified - a.modified);

  // A sender's name is sometimes in the file's own name ("Ravi_resume.pdf"): those first.
  const sender: NamePart | null = ask.from && !ask.from.startsWith('your ') ? { said: ask.from, names: ask.from.split(/\s+/).map(squeeze).filter(w => w.length > 2) } : null;
  if (sender?.names.length && !ask.parts.length) {
    const byName = await searchFiles({ ...ask, from: null, label: ask.from ?? '', parts: [sender] }, look);
    if (byName.how === 'named') return byName;
  }
  if (ask.parts.length) {
    // Asked once for every type, folder and time, so "not a PDF, but this Word file" needs no second look.
    const found = rank(await look({ words: wordsToLookFor(ask.parts), exts: ANY_FILE, since: 0, until: 0, limit: LIMIT }), {
      ...ask,
      parts: sender?.names.length ? [...ask.parts, { ...sender, soft: true }] : ask.parts,
    });
    const whole = found.filter(f => f.whole).map(f => f.file);
    const right = whole.filter(f => exts.includes(extOf(f.name)) && inPlace(f) && inTime(f));
    if (right.length) return done('named', right);
    if (whole.length) return done('other', whole);
    // Two words or more, and one of them is a file's name: worth showing, said plainly.
    const close = ask.parts.filter(p => !p.soft).length > 1 ? found.filter(f => !f.whole && f.score >= 0.3).map(f => f.file) : [];
    if (close.length) return done('close', close.slice(0, 10));
  }
  // The newest of that type, when nothing has the name or none was given.
  const plain = ask.type ? exts : EXTENSIONS.document;
  const listed = ask.place === 'downloads' && !ask.type ? [...ANY_FILE] : plain;
  const chat = ask.from && !ask.place ? (f: PhoneFile) => isIn(f.path, 'whatsapp') || isIn(f.path, 'telegram') || isIn(f.path, 'downloads') : inPlace;
  const latest = newestFirst(await look({ words: [], exts: listed, since: ask.when?.start ?? 0, until: ask.when?.end ?? 0, limit: LIMIT })).filter(f => chat(f) && inTime(f));
  // Not what they themselves sent, when it is about what someone sent them.
  const theirs = ask.from ? latest.filter(f => !/\/sent\//i.test(f.path)) : latest;
  if (ask.parts.length) return done('newest', theirs.slice(0, 5));
  return done('list', theirs);
}

const NAMES: Record<FileType, [string, string]> = {
  pdf: ['PDF', 'PDFs'],
  word: ['Word file', 'Word files'],
  excel: ['Excel file', 'Excel files'],
  slides: ['presentation', 'presentations'],
  text: ['text file', 'text files'],
  zip: ['zip file', 'zip files'],
  book: ['e-book', 'e-books'],
  image: ['picture', 'pictures'],
  audio: ['audio file', 'audio files'],
  video: ['video', 'videos'],
  document: ['document', 'documents'],
};
const PLACES: Record<FilePlace, string> = { downloads: 'Downloads', documents: 'Documents', whatsapp: 'WhatsApp', telegram: 'Telegram' };

const typeOfFile = (name: string): FileType | null =>
  (['pdf', 'word', 'excel', 'slides', 'text', 'zip', 'image', 'audio', 'video'] as const).find(t => EXTENSIONS[t].includes(extOf(name))) ?? null;

export function fileKind(name: string): string {
  const t = typeOfFile(name);
  return t ? NAMES[t][0] : 'file';
}

/** The reply. It says what was looked for and what was not there. */
export function sayFound(r: FileResult): string {
  const n = r.files.length;
  const [one, many] = r.type ? NAMES[r.type] : ['file', 'files'];
  const where = r.place ? ` in ${PLACES[r.place]}` : '';
  const when = r.when ? ` from ${r.when.replace(/^on /, '')}` : '';
  const sender = r.from ? `Files don’t say who sent them, so I can’t pick out the ones from ${r.from}. ` : '';
  const tap = n === 1 ? 'Tap it to open it.' : 'Tap one to open it.';
  switch (r.how) {
    case 'named':
      return n === 1
        ? `${sender}Found **${plainName(r.files[0].name)}** in ${placeLabel(r.files[0].path)}. ${tap}`
        : `${sender}Found ${n >= MOST ? 'many' : n} ${many} named like “${r.label}”${where}${when}. ${tap}`;
    case 'other':
      return `No ${one} named like “${r.label}”${where}${when}, but ${n === 1 ? `there is **${plainName(r.files[0].name)}** in ${placeLabel(r.files[0].path)}` : `these ${n} files have that name`}. ${tap}`;
    case 'close':
      return `No file has all of “${r.label}” in its name. ${n === 1 ? 'This one comes' : 'These come'} closest.`;
    case 'newest':
      return `I looked through the file names on this phone, and none is like “${r.label}”. It may be saved under another name: ${n === 1 ? 'this is your only recent' : 'these are your newest'} ${r.type ? (n === 1 ? one : many) : n === 1 ? 'document' : 'documents'}${where}${when}.`;
    case 'list':
      return r.from
        ? `${sender}${n === 1 ? 'This is the only' : 'These are the newest'} ${r.type ? (n === 1 ? one : many) : n === 1 ? 'document' : 'documents'} from WhatsApp, Telegram and Downloads${when}.`
        : `${n === 1 ? 'There is one' : `Your newest`} ${r.type ? (n === 1 ? one : many) : r.place ? (n === 1 ? 'file' : 'files') : n === 1 ? 'document' : 'documents'}${where}${when}${n === 1 ? '' : ', the latest first'}. ${tap}`;
    default:
      return r.label
        ? `I looked through the file names on this phone, and none is like “${r.label}”${r.type ? `, and there is no other ${one}${where}${when} either` : ''}.`
        : `There are no ${r.type ? many : r.place ? 'files' : 'documents'}${where}${when} on this phone.`;
  }
}

/** A file name inside a reply: no Markdown of its own. */
export const plainName = (name: string): string => name.replace(/[*_`~[\]<>|\\]/g, m => (m === '_' ? '_' : ' '));
