/** What a payment was for, from the name of the shop. Follows the Spencheck app (merchant_category_map.dart). */
import { businessWords, CATEGORIES, shopWords, type ExpenseCategory } from './shopWords';

export { CATEGORIES, type ExpenseCategory };

const LEGAL = ['private limited', 'pvt ltd', 'ltd', 'limited', 'llp', 'inc', 'pvt', 'private'];

/** "SWIGGY", "Swiggy Pvt. Ltd." and "swiggy@ybl" are all "swiggy". */
export function plainShop(name: string): string {
  let s = name.trim().toLowerCase();
  const at = s.indexOf('@');
  if (at > 0) s = s.slice(0, at);
  s = s.replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  for (const end of LEGAL) {
    if (s.endsWith(` ${end}`)) s = s.slice(0, -end.length - 1).trim();
    else if (s === end) s = '';
  }
  return s;
}

/** The name a shop is remembered by; empty when the message named none. A UPI ID is one person's own, so it stays whole. */
export function shopKey(name: string): string {
  const s = name.trim().toLowerCase();
  if (!s || s === 'upi payment' || s === 'online purchase' || /^[a-z]{2}-[a-z0-9]{4,9}(?:-[stpg])?$/.test(s)) return '';
  return /^[^@\s]+@[a-z0-9.-]+$/.test(s) ? s : plainShop(s);
}

/** Its words, and each one without its plural: "bakeries" finds "bakery". */
function wordsOf(plain: string): Set<string> {
  const words = plain.split(/\s+/).filter(Boolean);
  return new Set([
    ...words,
    ...words.flatMap(w => (w.length >= 6 && w.endsWith('ies') ? [`${w.slice(0, -3)}y`] : w.length >= 5 && w.endsWith('s') ? [w.slice(0, -1)] : [])),
  ]);
}

/** The kind whose words cover most of the name. */
function best(score: (word: string) => boolean): ExpenseCategory | null {
  let top: ExpenseCategory | null = null;
  let most = 0;
  for (const [category, words] of shopWords) {
    const sum = words.reduce((n, w) => (score(w) ? n + w.length : n), 0);
    if (sum > most) {
      most = sum;
      top = category;
    }
  }
  return top;
}

function looksLikePerson(name: string): boolean {
  const words = name.trim().split(/\s+/);
  return words.length >= 2 && words.length <= 4 && words.every(w => /^[A-Za-z][A-Za-z'.-]*$/.test(w) && !businessWords.has(w.toLowerCase()));
}

const known = new Map<string, ExpenseCategory | null>();
/** From whole words only; null when none fits. */
function fromWords(name: string): ExpenseCategory | null {
  const plain = plainShop(name);
  let hit = known.get(plain);
  if (hit === undefined) {
    const words = wordsOf(plain);
    hit = plain ? best(w => (w.includes(' ') ? plain.includes(w) : words.has(w))) : null;
    if (known.size > 2000) known.clear();
    known.set(plain, hit);
  }
  return hit;
}

/** The best guess, for someone to look at. `person`: two or three plain words may be a name. */
export function guessCategory(name: string, person = true): ExpenseCategory | null {
  const plain = plainShop(name);
  if (!plain) return null;
  // Card machines run words together: "SWIGGYINSTAMART".
  return fromWords(name) ?? best(w => w.length >= 6 && !w.includes(' ') && plain.includes(w)) ?? (person && looksLikePerson(name) ? 'Friends & Family' : null);
}

/** Sure enough to use without asking. Amazon or "… Stores" sell all sorts of things, so they are asked about once. */
export function sureCategory(name: string): ExpenseCategory | null {
  const plain = plainShop(name);
  const hit = fromWords(name);
  if (hit === 'Other' || plain === 'bbps' || plain === 'bill payment') return null;
  return hit === 'Shopping' && /\b(?:amazon|flipkart|store|stores|mall)\b/.test(plain) ? null : hit;
}

const SAID: Array<[RegExp, ExpenseCategory]> = [
  [/^(?:food|eating(?: out)?|restaurants?|dining|meals?)$/, 'Food'],
  [/^(?:groceries|grocery|vegetables|kirana)$/, 'Groceries'],
  [/^(?:transport|travelling|commute|commuting|fuel|petrol|cabs?|autos?|taxis?)$/, 'Transport'],
  [/^(?:shopping|clothes|online shopping)$/, 'Shopping'],
  [/^(?:bills?|utilities|recharges?|subscriptions?)$/, 'Bills'],
  [/^(?:friends?(?: (?:and|&) family)?|family|people|transfers?)$/, 'Friends & Family'],
  [/^(?:health|medicines?|doctors?|medical)$/, 'Health'],
  [/^(?:entertainment|movies?|fun|games?)$/, 'Entertainment'],
  [/^(?:rent|house|housing|home)$/, 'Housing & Rent'],
  [/^(?:education|school|college|studies|courses?)$/, 'Education'],
  [/^(?:travel|trips?|flights?|stays|hotels)$/, 'Travel & Stays'],
  [/^insurance$/, 'Insurance'],
  [/^(?:personal care|salon|grooming|beauty)$/, 'Personal Care'],
  [/^(?:bank )?(?:fees|charges)$/, 'Bank Fees & Charges'],
];

/** The kind somebody asks for: "food", "rent", "friends and family". */
export function categoryNamed(said: string): ExpenseCategory | null {
  const s = said.trim().toLowerCase();
  return SAID.find(([re]) => re.test(s))?.[1] ?? null;
}
