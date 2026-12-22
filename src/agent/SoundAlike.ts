/**
 * How alike two names or words sound, for what a microphone gets slightly
 * wrong: "you Jendher" and "Yugendher", "Swidi" and "Swiggy". Spelling does
 * not count, only sounds: 0 is the same, 1 nothing alike.
 */

const VOWEL = /[aeiou]/;

const known = new Map<string, string>();

/** One letter a sound, the way names are said in India: th is t, w is v. */
export function sounds(word: string): string {
  const before = known.get(word);
  if (before !== undefined) return before;
  const now = spell(word);
  // A phone holds a few thousand names; a sentence brings a handful of words.
  if (known.size > 6000) known.clear();
  known.set(word, now);
  return now;
}

function spell(word: string): string {
  return word
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]/g, '')
    .replace(/ph/g, 'f')
    .replace(/tion|sion/g, 'Sn')
    .replace(/sch|sh/g, 'S')
    .replace(/tch|ch/g, 'C')
    .replace(/dge|dg/g, 'j')
    .replace(/ck|q/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/(?<=[bdgjkpt])h/g, '')
    .replace(/w/g, 'v')
    .replace(/z/g, 's')
    .replace(/ee|ea|ie|ey|y(?=$|[^aeiou])/g, 'i')
    .replace(/oo|ou/g, 'u')
    .replace(/(.)\1+/g, '$1');
}

/** Sounds a microphone mixes up. */
const NEAR = ['bpvf', 'dt', 'gk', 'gj', 'jy', 'jC', 'sSC', 'jS', 'mn', 'lr', 'dr', 'dj', 'dg'];

function swap(a: string, b: string): number {
  if (a === b) return 0;
  const va = VOWEL.test(a);
  const vb = VOWEL.test(b);
  if (va && vb) return 0.3;
  if (va !== vb) return a === 'y' || b === 'y' || a === 'h' || b === 'h' ? 0.6 : 1;
  return NEAR.some(set => set.includes(a) && set.includes(b)) ? 0.45 : 1;
}

/** Leaving a sound out: a vowel or an h is hardly heard. */
const drop = (c: string): number => (VOWEL.test(c) ? 0.4 : c === 'h' || c === 'y' ? 0.35 : c === 'n' || c === 'r' ? 0.7 : 0.9);

/** `limit`: past this the exact answer no longer matters, and it says 1. */
export function soundDistance(a: string, b: string, limit = 1): number {
  const x = sounds(a);
  const y = sounds(b);
  if (!x || !y) return 1;
  if (x === y) return 0;
  const size = Math.max(x.length, y.length);
  const most = limit * size;
  if (Math.abs(x.length - y.length) * 0.35 > most) return 1;
  let row = [0];
  for (const c of y) row.push(row[row.length - 1] + drop(c));
  for (const c of x) {
    const gone = drop(c);
    const next = [row[0] + gone];
    let least = next[0];
    for (let j = 1; j <= y.length; j += 1) {
      const d = Math.min(row[j] + gone, next[j - 1] + drop(y[j - 1]), row[j - 1] + swap(c, y[j - 1]));
      next[j] = d;
      if (d < least) least = d;
    }
    if (least > most) return 1;
    row = next;
  }
  return Math.min(1, row[y.length] / size);
}

/**
 * The one name in the list that this sounds like, or null when none is close
 * or two are about as close: a guess between two people is no guess at all.
 */
export function soundsLike<T>(heard: string, all: T[], nameOf: (t: T) => string, limit: number, margin = 0.08): { item: T; distance: number } | null {
  let best: { item: T; distance: number } | null = null;
  let second = 1;
  for (const item of all) {
    const name = nameOf(item);
    const d = soundDistance(heard, name, limit + margin);
    if (!best || d < best.distance) {
      if (best && sounds(nameOf(best.item)) !== sounds(name)) second = best.distance;
      best = { item, distance: d };
    } else if (d < second && sounds(nameOf(best.item)) !== sounds(name)) second = d;
  }
  return best && best.distance <= limit && second - best.distance >= margin ? best : null;
}
