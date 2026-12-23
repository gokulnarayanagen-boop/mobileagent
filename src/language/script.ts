/**
 * Which language something is written in, and how its words sound.
 *
 * The Indian scripts share one layout in Unicode, so one table reads them all
 * in Latin letters. Sounds are then compared loosely: "చెయ్యి", "cheyyi" and
 * "cheyi" are the same word.
 */

export type LangId = 'te' | 'hi' | 'mr' | 'ta' | 'kn' | 'bn' | 'gu' | 'ur';

export interface Lang {
  id: LangId;
  /** In English, and as its own readers write it. */
  name: string;
  own: string;
  /** For listening and speaking. */
  tag: string;
}

export const LANGS: Lang[] = [
  { id: 'te', name: 'Telugu', own: 'తెలుగు', tag: 'te-IN' },
  { id: 'hi', name: 'Hindi', own: 'हिन्दी', tag: 'hi-IN' },
  { id: 'ta', name: 'Tamil', own: 'தமிழ்', tag: 'ta-IN' },
  { id: 'kn', name: 'Kannada', own: 'ಕನ್ನಡ', tag: 'kn-IN' },
  { id: 'mr', name: 'Marathi', own: 'मराठी', tag: 'mr-IN' },
  { id: 'bn', name: 'Bengali', own: 'বাংলা', tag: 'bn-IN' },
  { id: 'gu', name: 'Gujarati', own: 'ગુજરાતી', tag: 'gu-IN' },
  { id: 'ur', name: 'Urdu', own: 'اردو', tag: 'ur-IN' },
];

export const langOf = (id: string | null | undefined): Lang | null => LANGS.find(l => l.id === id) ?? null;

/** Where each script starts. Malayalam, Punjabi and Odia can be read, not translated. */
const BLOCKS: Array<[start: number, lang: LangId | null]> = [
  [0x0900, 'hi'],
  [0x0980, 'bn'],
  [0x0a00, null],
  [0x0a80, 'gu'],
  [0x0b00, null],
  [0x0b80, 'ta'],
  [0x0c00, 'te'],
  [0x0c80, 'kn'],
  [0x0d00, null],
];

const INDIAN = /[\u0900-\u0d7f\u0600-\u06ff]/;
export const inIndianScript = (text: string): boolean => INDIAN.test(text);

/**
 * The language of a message, by its letters. Hindi and Marathi share theirs,
 * so the one the user picked decides. Null for English, and for a message
 * with only a word or a name in another script.
 */
export function langIn(text: string, picked?: LangId | null): LangId | null {
  const seen = new Map<LangId, number>();
  let latin = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (/[A-Za-z]/.test(ch)) latin += 1;
    if (code >= 0x0600 && code <= 0x06ff) seen.set('ur', (seen.get('ur') ?? 0) + 1);
    const block = code >= 0x0900 && code < 0x0d80 ? BLOCKS[Math.floor((code - 0x0900) / 0x80)] : null;
    if (block?.[1]) seen.set(block[1], (seen.get(block[1]) ?? 0) + 1);
  }
  const top = [...seen].sort((a, b) => b[1] - a[1])[0];
  if (!top || top[1] * 3 < latin) return null;
  return top[0] === 'hi' && picked === 'mr' ? 'mr' : top[0];
}

const VOWELS: Record<number, string> = {
  0x05: 'a', 0x06: 'aa', 0x07: 'i', 0x08: 'i', 0x09: 'u', 0x0a: 'u', 0x0b: 'ri', 0x0d: 'e', 0x0e: 'e', 0x0f: 'e', 0x10: 'ai', 0x11: 'o', 0x12: 'o', 0x13: 'o', 0x14: 'au',
};
const SIGNS: Record<number, string> = {
  0x3e: 'aa', 0x3f: 'i', 0x40: 'i', 0x41: 'u', 0x42: 'u', 0x43: 'ri', 0x45: 'e', 0x46: 'e', 0x47: 'e', 0x48: 'ai', 0x49: 'o', 0x4a: 'o', 0x4b: 'o', 0x4c: 'au',
};
const CONSONANTS: Record<number, string> = {
  0x15: 'k', 0x16: 'kh', 0x17: 'g', 0x18: 'gh', 0x19: 'n', 0x1a: 'ch', 0x1b: 'ch', 0x1c: 'j', 0x1d: 'jh', 0x1e: 'n', 0x1f: 't', 0x20: 'th', 0x21: 'd', 0x22: 'dh', 0x23: 'n',
  0x24: 'th', 0x25: 'th', 0x26: 'd', 0x27: 'dh', 0x28: 'n', 0x29: 'n', 0x2a: 'p', 0x2b: 'ph', 0x2c: 'b', 0x2d: 'bh', 0x2e: 'm', 0x2f: 'y', 0x30: 'r', 0x31: 'r', 0x32: 'l', 0x33: 'l',
  0x34: 'zh', 0x35: 'v', 0x36: 'sh', 0x37: 'sh', 0x38: 's', 0x39: 'h', 0x58: 'k', 0x59: 'kh', 0x5a: 'g', 0x5b: 'z', 0x5c: 'd', 0x5d: 'dh', 0x5e: 'f', 0x5f: 'y',
};
/** Northern scripts drop the "a" at the end of a word: राम is "Ram". */
const DROPS_A = new Set([0x0900, 0x0980, 0x0a00, 0x0a80]);

/** One word of an Indian script in Latin letters: "రవి" → "ravi", "खरीदने" → "kharidne". */
function readWord(word: string): string {
  const sounds: Array<{ c: string; v: string; own?: boolean }> = [];
  let drops = false;
  for (const ch of word) {
    const code = ch.codePointAt(0)!;
    if (code < 0x0900 || code >= 0x0d80) {
      if (/[\p{L}\p{N}.:]/u.test(ch)) sounds.push({ c: ch.toLowerCase(), v: '' });
      continue;
    }
    const base = 0x0900 + Math.floor((code - 0x0900) / 0x80) * 0x80;
    const at = code - base;
    drops ||= DROPS_A.has(base);
    const last = sounds[sounds.length - 1];
    if (CONSONANTS[at]) sounds.push({ c: at === 0x24 && drops ? 't' : CONSONANTS[at], v: 'a', own: true });
    else if (SIGNS[at] && last) {
      last.v = SIGNS[at];
      last.own = false;
    } else if (at === 0x4d && last) {
      last.v = '';
      last.own = false;
    } else if (VOWELS[at]) sounds.push({ c: '', v: VOWELS[at] });
    else if (at === 0x3c && last) last.c = ({ j: 'z', ph: 'f' } as Record<string, string>)[last.c] ?? last.c;
    else if ((at === 0x01 || at === 0x02) && last) sounds.push({ c: 'n', v: '' });
    else if (at >= 0x66 && at <= 0x6f) sounds.push({ c: String(at - 0x66), v: '' });
  }
  if (drops) {
    const end = sounds.length - 1;
    if (end > 0 && sounds[end].own) sounds[end].v = '';
    for (let i = end - 1; i > 0; i -= 1) {
      // Between two vowels, a short "a" is not said: कर-ना, not क-र-ना.
      if (sounds[i].own && sounds[i].v === 'a' && sounds[i - 1].v && sounds[i + 1].c && sounds[i + 1].v) sounds[i].v = '';
    }
  }
  return sounds
    .map(s => s.c + s.v)
    .join('')
    .replace(/n(?=[pb]|m)/g, 'm');
}

/** Any text with its Indian letters read as Latin ones, word by word. */
export const latin = (text: string): string => text.replace(/[\u200b-\u200d]/g, '').replace(/[\u0900-\u0d7f]+/g, readWord);

/** A name as it would be written in English: "రవి" → "Ravi". */
export const latinName = (text: string): string =>
  latin(text)
    .replace(/aa/g, 'a')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(^|\s)(\p{Ll})/gu, (_, gap: string, c: string) => gap + c.toUpperCase());

/** How a word sounds, with everything people spell differently taken out. */
export function sound(word: string): string {
  return latin(word)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[tc]?ch/g, 'C')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c|q/g, 'k')
    .replace(/C/g, 'c')
    .replace(/x/g, 'ks')
    .replace(/sh/g, 's')
    .replace(/zh/g, 'l')
    .replace(/ph|f/g, 'p')
    .replace(/([bdgjkt])h/g, '$1')
    .replace(/w/g, 'v')
    .replace(/z/g, 'j')
    .replace(/ee|ii/g, 'i')
    .replace(/oo|uu/g, 'u')
    .replace(/aa/g, 'a')
    .replace(/([a-z])\1+/g, '$1')
    .replace(/(?<=\p{L})h$/u, '');
}

/** Only the hard sounds, to find "YouTube" from "యూట్యూబ్". */
export const bones = (word: string): string =>
  sound(word)
    .replace(/(?<=.)[aeiouy]/g, '')
    .replace(/v/g, 'b')
    .replace(/m(?=[pb])/g, 'n');
