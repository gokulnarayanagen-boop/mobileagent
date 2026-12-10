/**
 * "Send hi to Amma on WhatsApp" → who, what and how, read straight from the
 * words, so a small model never has to guess (or invent) a phone number.
 */

export type MessageChannel = 'SMS' | 'WhatsApp' | 'Telegram';

export interface MessageRequest {
  recipient: string;
  body: string;
  /** Null when the user didn't say; the card lets them pick. */
  channel: MessageChannel | null;
}

const CHANNEL_WORDS: Record<string, MessageChannel> = {
  whatsapp: 'WhatsApp',
  'whats app': 'WhatsApp',
  wa: 'WhatsApp',
  sms: 'SMS',
  text: 'SMS',
  'text message': 'SMS',
  telegram: 'Telegram',
};

/** Not messages Dex can send: money, email, files. */
const NOT_A_MESSAGE = /\b(money|payment|pay|rs\.?|rupees|₹|\$|email|e-mail|mail|file|files|invoice)\b/i;
const NOT_A_PERSON = /^(me|myself|you|yourself|it|them|this|that|everyone)$/i;
const VERB = '(?:send|text|message|msg|whatsapp|tell|ping)';

function clean(s: string): string {
  return s
    .trim()
    .replace(/^["“'‘]+|["”'’]+$/g, '')
    .replace(/[.!?]+$/, '')
    .trim();
}

function cleanRecipient(s: string): string {
  return clean(s)
    .replace(/^(?:my|our)\s+/i, '')
    .replace(/\s+(?:please|pls|now|right now)$/i, '')
    .trim();
}

export function parseMessageRequest(prompt: string): MessageRequest | null {
  let text = prompt
    .trim()
    .replace(/[?.!]+$/, '')
    .replace(/^(?:hey\s+dex[,\s]+)?/i, '')
    .replace(/^(?:can|could|would|will)\s+(?:you|u)\s+(?:please\s+|pls\s+)?/i, '')
    .replace(/^(?:please|pls)\s+/i, '')
    .replace(/\s+(?:please|pls)$/i, '')
    .trim();
  if (!new RegExp(`^${VERB}\\b`, 'i').test(text)) return null;
  if (NOT_A_MESSAGE.test(text)) return null;

  // "on WhatsApp" / "via SMS" / "a WhatsApp message"
  let channel: MessageChannel | null = null;
  text = text.replace(
    /\s+(?:on|via|in|through|over|using|by)\s+(whats\s?app|sms|text message|text|telegram|wa)\b/i,
    (_m, w: string) => {
      channel = CHANNEL_WORDS[w.toLowerCase()] ?? null;
      return '';
    },
  );
  text = text.replace(/\b(?:a\s+)?(whats\s?app|telegram|sms)\s+(?:message|msg)\b/i, (_m, w: string) => {
    channel = channel ?? CHANNEL_WORDS[w.toLowerCase()] ?? null;
    return 'message';
  });
  if (/^whatsapp\b/i.test(text)) channel = channel ?? 'WhatsApp';

  const lead = `^${VERB}\\s+(?:a\\s+|an\\s+)?(?:message\\s+|text\\s+|msg\\s+)?`;
  const patterns: Array<{ re: RegExp; to: number; body: number }> = [
    // "send a message to Amma saying hi", "message Amma that I'm late"
    { re: new RegExp(`${lead}(?:to\\s+)?(.+?)(?:\\s+(?:saying|that)\\s+|\\s*:\\s*)(.+)$`, 'i'), to: 1, body: 2 },
    // "send a message saying hi to Amma"
    { re: new RegExp(`${lead}(?:saying\\s+)(.+?)\\s+to\\s+(.+)$`, 'i'), to: 2, body: 1 },
    // "send a message to Amma"
    { re: new RegExp(`^${VERB}\\s+(?:a\\s+|an\\s+)?(?:message|text|msg)\\s+to\\s+(.+)$`, 'i'), to: 1, body: 0 },
    // "send hi message to Amma", "send 'good morning' to Dad"
    { re: new RegExp(`^${VERB}\\s+(.+?)\\s+(?:message\\s+|msg\\s+|text\\s+)?to\\s+(.+)$`, 'i'), to: 2, body: 1 },
    // "whatsapp Amma", "text Ravi"
    { re: new RegExp(`^${VERB}\\s+([^\\s]+(?:\\s+[^\\s]+)?)$`, 'i'), to: 1, body: 0 },
  ];

  for (const p of patterns) {
    const m = text.match(p.re);
    if (!m) continue;
    const recipient = cleanRecipient(m[p.to] ?? '');
    let body = p.body ? clean(m[p.body] ?? '') : '';
    if (/^(?:a\s+|an\s+)?(?:message|text|msg)$/i.test(body)) body = '';
    // Not a person: another reading of the sentence may still fit.
    if (!recipient || recipient.split(/\s+/).length > 4) continue;
    if (/^(?:(?:a|an)\s+)?(?:message|text|msg)$/i.test(recipient)) continue;
    if (NOT_A_PERSON.test(recipient)) return null;
    return { recipient, body, channel };
  }
  return null;
}

export function digitsOf(s: string): string {
  return s.replace(/\D/g, '');
}

export function looksLikePhoneNumber(s: string): boolean {
  return /^[+\d\s().-]{6,}$/.test(s.trim()) && digitsOf(s).length >= 6;
}

/**
 * Did the user write this number themselves (in this chat)? A number they
 * never typed came from the model and must not be used.
 */
export function numberCameFromUser(number: string, userTexts: string[]): boolean {
  const d = digitsOf(number);
  if (d.length < 6) return false;
  const tail = d.slice(-10);
  return userTexts.some(t => digitsOf(t).includes(tail));
}

export interface ContactLike {
  name: string;
  phoneNumber: string;
}

/** Best contact for a name: exact name first, then starts-with, then the first. */
export function pickContact(name: string, matches: ContactLike[]): ContactLike | null {
  const usable = matches.filter(m => m && m.phoneNumber);
  if (usable.length === 0) return null;
  const n = name.trim().toLowerCase();
  return (
    usable.find(m => m.name.trim().toLowerCase() === n) ??
    usable.find(m => m.name.trim().toLowerCase().startsWith(n)) ??
    usable[0]
  );
}

/** Several different people match the name (not one person with two numbers). */
export function isAmbiguous(name: string, matches: ContactLike[]): boolean {
  const n = name.trim().toLowerCase();
  const usable = matches.filter(m => m && m.phoneNumber);
  if (usable.some(m => m.name.trim().toLowerCase() === n)) return false;
  return new Set(usable.map(m => m.name.trim().toLowerCase())).size > 1;
}

/**
 * The same person under the names people save them as: "amma" may be saved
 * as Mom, Mummy or Maa. Words of 3+ letters only (short ones match too much).
 */
const RELATION_GROUPS: string[][] = [
  ['amma', 'mom', 'mummy', 'mumma', 'mommy', 'mother', 'maa', 'ammi', 'aai', 'mamma', 'mum'],
  ['appa', 'dad', 'daddy', 'papa', 'pappa', 'father', 'nanna', 'abba', 'baba', 'pitaji'],
  ['akka', 'didi', 'sister', 'chechi', 'sis'],
  ['anna', 'bhaiya', 'bhai', 'brother', 'chetta', 'annan', 'bro'],
  ['paati', 'ammamma', 'nani', 'dadi', 'grandma', 'ajji', 'ammachi', 'granny'],
  ['thatha', 'nana', 'dada', 'grandpa', 'ajja', 'appachan', 'grandad'],
  ['wife', 'wifey', 'mrs'],
  ['husband', 'hubby'],
];

export function relationAliases(name: string): string[] {
  const n = name.trim().toLowerCase();
  const group = RELATION_GROUPS.find(g => g.includes(n));
  return group ? group.filter(w => w !== n && w.length >= 3) : [];
}

function words(s: string): string[] {
  return s
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

export interface RankedContact extends ContactLike {
  /** 0 exact · 1 a whole word · 2 starts with · 3 family word · 4 contains. */
  score: number;
}

/** Best first, one entry per person and number; weak family-word hits dropped. */
export function rankContacts(
  name: string,
  matches: ContactLike[],
  aliases: string[] = [],
): RankedContact[] {
  const n = name.trim().toLowerCase();
  const seen = new Set<string>();
  const out: RankedContact[] = [];
  for (const m of matches) {
    if (!m?.phoneNumber) continue;
    const key = `${m.name.trim().toLowerCase()}|${digitsOf(m.phoneNumber).slice(-10)}`;
    if (seen.has(key)) continue;
    const full = m.name.trim().toLowerCase();
    const ws = words(m.name);
    let score: number;
    if (full === n) score = 0;
    else if (ws.includes(n)) score = 1;
    else if (full.startsWith(n)) score = 2;
    else if (ws.some(w => aliases.includes(w))) score = 3;
    else if (full.includes(n)) score = 4;
    else continue; // only came from a family-word search, and not as a word
    seen.add(key);
    out.push({ ...m, score });
  }
  return out.sort((a, b) => a.score - b.score || a.name.localeCompare(b.name));
}
