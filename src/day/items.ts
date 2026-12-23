/** What kind of spending a thing written by hand is: "veg noodles", "2 kg rice", "auto to office". */
import { itemWords, looseWords } from './itemWords';
import { guessCategory, type ExpenseCategory } from './shops';

/** Its single form, near enough: only ever compared with others made the same way. */
export function single(word: string): string {
  const w = word.toLowerCase();
  if (w.length <= 3 || /(?:ss|us|is)$/.test(w)) return w;
  if (/ies$/.test(w)) return `${w.slice(0, -3)}y`;
  if (/ie$/.test(w)) return `${w.slice(0, -2)}y`;
  if (/(?:ss|x|zz|ch|sh)es$/.test(w) || (w.length > 5 && /oes$/.test(w))) return w.slice(0, -2);
  return w.endsWith('s') ? w.slice(0, -1) : w;
}

const wordsIn = (text: string): string[] => (text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).map(single);

interface Known {
  kind: ExpenseCategory;
  strong: boolean;
}

/** "ice cream" → Food, by the single forms of its words. Built when first asked for. */
let known: Map<string, Known> | null = null;
let longest = 1;
function things(): Map<string, Known> {
  if (known) return known;
  known = new Map();
  for (const [lists, strong] of [[itemWords, true], [looseWords, false]] as const) {
    for (const [kind, list] of Object.entries(lists) as Array<[ExpenseCategory, string]>) {
      for (const phrase of list.split(',')) {
        const words = wordsIn(phrase);
        if (!words.length) continue;
        const key = words.join(' ');
        if (!known.has(key)) known.set(key, { kind, strong });
        longest = Math.max(longest, words.length);
      }
    }
  }
  return known;
}

export interface ItemHit {
  kind: ExpenseCategory;
  /** The words that say so, in their single form: "noodle"; empty for a shop. */
  word: string;
  /** Not only a hint: no need to ask the AI. */
  sure: boolean;
}

interface Spot extends Known {
  word: string;
  size: number;
  at: number;
}

/** The longest phrase wins, then the last one: "egg curry" is a curry, "rice cooker" a cooker. */
function inList(words: string[], strong: boolean): Spot | null {
  const all = things();
  let best: Spot | null = null;
  for (let at = 0; at < words.length; at += 1) {
    for (let size = Math.min(longest, words.length - at); size > 0; size -= 1) {
      const word = words.slice(at, at + size).join(' ');
      const hit = all.get(word);
      if (!hit || hit.strong !== strong) continue;
      if (!best || size > best.size || (size === best.size && at > best.at)) best = { ...hit, word, size, at };
      break;
    }
  }
  return best;
}

/** Letters to add, drop, change or swap to get from one word to the other; stops counting past `most`. */
export function typos(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let before: number[] = [];
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    if (Math.min(...next) > most) return most + 1;
    before = row;
    row = next;
  }
  return row[b.length];
}

/** Real words and names one letter away from a thing: "Kiran" is not a misspelt kirana. */
const REAL = new Set(
  ('bindu chandan chandra chandu charan collin france grace heather sundar sweety ' +
    'better branch certain convert interested launch message multiple report simple simply').split(' '),
);

/** "noodels", "vegitables": one slip, or two in a long word, and only when just one kind is that close. */
function misspelt(words: string[]): (Known & { word: string }) | null {
  for (const w of [...words].reverse()) {
    if (w.length < 6 || /\d/.test(w) || REAL.has(w)) continue;
    const most = w.length >= 9 ? 2 : 1;
    let near = most + 1;
    let hits: Array<Known & { word: string }> = [];
    for (const [word, thing] of things()) {
      if (!thing.strong || word.length < 5 || word[0] !== w[0] || word.includes(' ')) continue;
      const n = typos(w, word, most);
      if (n > near || n > most) continue;
      hits = n < near ? [{ ...thing, word }] : [...hits, { ...thing, word }];
      near = n;
    }
    if (hits.length && hits.every(h => h.kind === hits[0].kind)) return hits[0];
  }
  return null;
}

/** "tea with Ravi", "gift for mom": the thing comes first. "A cup of tea": it comes after. */
function parts(note: string): string[] {
  const of = note.split(/\s+of\s+/i);
  const pieces = of.length > 1 ? [...of.slice(1), of[0]] : of;
  return pieces.flatMap(p => p.split(/\s+(?:for|with|at|from|in|on|to|near|before|after|by|during|via|using)\s+/i)).filter(p => p.trim());
}

const FILLER = new Set(
  'a an the some my our his her half full small big large new old one two three kg kilo g gm gram ml l ltr litre liter pc piece packet pack pkt plate dozen no of and'.split(' '),
);
/** The words that say what it is: "2 packets of" does not. */
const telling = (words: string[]): string[] => words.filter(w => !/^\d/.test(w) && !FILLER.has(w));

const asked = new Map<string, ItemHit | null>();
/** From the lists alone, at once and without a model; null when they do not know it. */
export function itemKind(note: string): ItemHit | null {
  let hit = asked.get(note);
  if (hit === undefined) {
    hit = look(note);
    if (asked.size > 2000) asked.clear();
    asked.set(note, hit);
  }
  return hit;
}

function look(note: string): ItemHit | null {
  const pieces = parts(note);
  const said = pieces.map(wordsIn);
  const hits = said.map(words => inList(words, true));
  for (const [i, hit] of hits.entries()) {
    if (!hit) continue;
    // In India a hotel is a place to eat, unless it is "in Ooty".
    const stay = hit.word === 'hotel' && hits.some(h => h?.kind === 'Travel & Stays');
    // "Fan repair": somebody came to the house. Phones and cars have phrases of their own.
    const fixed = hit.kind === 'Shopping' && hit.size === 1 && /^(?:repair|servic(?:e|ing)|fitting|installation)$/.test(said[i][said[i].length - 1]);
    return { kind: stay ? 'Travel & Stays' : fixed ? 'Housing & Rent' : hit.kind, word: hit.word, sure: true };
  }
  // "Swiggy", "Big Bazaar": a shop.
  for (const p of pieces) {
    const kind = guessCategory(p, false);
    if (kind) return { kind, word: '', sure: true };
  }
  for (const words of said) {
    const hint = inList(words, false);
    // "Bag" is a bag; in "theory test slot" the test is only a hint.
    if (hint) return { kind: hint.kind, word: hint.word, sure: telling(words).length <= hint.size };
    const near = misspelt(words);
    if (near) return { kind: near.kind, word: near.word, sure: telling(words).length === 1 };
  }
  return null;
}

const JOINS = new Set('for with at from in on to near before after by during via using'.split(' '));

/** What a thing is remembered by: "2 packets of Noodles" and "noodles" are the same. Cash is nothing in particular. */
export function itemKey(note: string): string {
  const key = telling(wordsIn(note)).filter(w => !JOINS.has(w)).join(' ').slice(0, 60);
  return key === 'cash' ? '' : key;
}
