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

/** Polite words around a name that aren't saved in contacts: "Yugendher sir" → "Yugendher". */
const HONORIFIC_BEFORE = /^(?:mr|mrs|ms|miss|dr|prof|sri|shri|smt|thiru|thirumathi)\.?\s+/i;
const HONORIFIC_AFTER =
  /\s+(?:sir|madam|mam|maam|ma'am|ji|garu|gaaru|avargal|saab|sahab|uncle|aunty|auntie|anna|akka|bhai|bhaiya|didi|bro|sis)$/i;

export function stripHonorifics(name: string): string {
  let n = name.trim();
  // Only when a name is left: "Anna" alone is a person (or a family word).
  for (let i = 0; i < 2; i++) {
    const before = n.replace(HONORIFIC_BEFORE, '');
    if (before && before !== n) n = before;
    const after = n.replace(HONORIFIC_AFTER, '');
    if (after && after !== n) n = after;
  }
  return n.trim();
}

function cleanRecipient(s: string): string {
  return stripHonorifics(
    clean(s)
      .replace(/^(?:my|our)\s+/i, '')
      .replace(/\s+(?:please|pls|now|right now)$/i, '')
      .trim(),
  );
}

/** "Call to Yugendher sir", "ring amma", "phone Ravi now" → who to call. */
export function parseCallRequest(prompt: string): { recipient: string } | null {
  const text = prompt
    .trim()
    .replace(/[?.!]+$/, '')
    .replace(/^(?:hey\s+dex[,\s]+)?/i, '')
    .replace(/^(?:can|could|would|will)\s+(?:you|u)\s+(?:please\s+|pls\s+)?/i, '')
    .replace(/^(?:please|pls)\s+/i, '')
    .trim();
  const m = text.match(
    /^(?:make\s+a\s+)?(?:call|ring|dial)\s+(?:to\s+)?(.+?)(?:\s+(?:on|via|using)\s+(?:whats\s?app|phone|mobile))?$/i,
  );
  if (!m) return null;
  const recipient = cleanRecipient(m[1]);
  if (!recipient || NOT_A_PERSON.test(recipient) || /^(?:me|us|it|back)\b/i.test(recipient)) return null;
  if (/^(?:a\s+)?(?:taxi|cab|uber|ola|ambulance|meeting)$/i.test(recipient)) return null;
  if (/^(?:(?:this|my|the)\s+)?phone$/i.test(recipient)) return null;
  if (recipient.split(/\s+/).length > 4) return null;
  return { recipient };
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

/**
 * Spelling-free form of a name, so Yugendher, Yugender and Yugandher meet:
 * no h after a consonant, one of each doubled letter, ee→i, oo→u, w→v, and
 * a/e in the middle treated alike.
 */
export function nameKey(word: string): string {
  return word
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z]/g, '')
    .replace(/([bcdgjkpstz])h/g, '$1')
    .replace(/ee|ea|ie/g, 'i')
    .replace(/oo|ou/g, 'u')
    .replace(/w/g, 'v')
    .replace(/(.)\1+/g, '$1')
    .replace(/(?<=.)[ae](?=.)/g, 'a');
}

function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return dp[a.length][b.length];
}

/**
 * Contacts whose name sounds like the one asked for (score 5), for when the
 * exact spelling found nothing. Every word asked for must match a word.
 */
export function fuzzyContacts(name: string, all: ContactLike[]): RankedContact[] {
  const want = name.split(/\s+/).map(nameKey).filter(k => k.length >= 3);
  if (want.length === 0) return [];
  const out: RankedContact[] = [];
  const seen = new Set<string>();
  for (const c of all) {
    if (!c?.phoneNumber) continue;
    const have = words(c.name).map(nameKey).filter(Boolean);
    const ok = want.every(w =>
      have.some(h => h === w || (w.length >= 5 && h.length >= 4 && editDistance(w, h) <= 1) || (w.length >= 4 && h.startsWith(w))),
    );
    if (!ok) continue;
    const key = `${c.name.toLowerCase()}|${digitsOf(c.phoneNumber).slice(-10)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...c, score: 5 });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name)).slice(0, 6);
}

const NOT_A_READ_PERSON = /^(?:sms|texts?|text\s+messages?|messages?|inbox|notifications?|my\s+phone|phone|here)$/i;

/** "What did Amma say?", "read previous messages from Amma", "show old sms from HDFC" → whose messages. */
export function parseReadRequest(prompt: string): { from: string } | null {
  const text = prompt
    .trim()
    .replace(/^(?:(?:hey|ok|okay|hi)\s+dex[\s,:.-]+|dex[,:;-]\s+)/i, '')
    .replace(/[?.!]+$/, '')
    .replace(/\s+(?:on|in|via)\s+(?:whats\s?app|telegram|sms|texts?)$/i, '')
    .trim();
  const adj = '(?:(?:new|the|my|all|recent|latest|last|previous|old|past|earlier|unread)\\s+)*';
  const noun = '(?:messages?|texts?|text\\s+messages?|sms|chats?)';
  const patterns = [
    /^what\s+(?:did|has|have)\s+(.+?)\s+(?:say|said|sent|send|message|messaged|text|texted|write|written)(?:\s+(?:me|to me))?$/i,
    new RegExp(`^(?:any|show(?:\\s+me)?|read(?:\\s+me)?|check|get|find|list)\\s+${adj}${noun}\\s+from\\s+(.+)$`, 'i'),
    new RegExp(`^(?:read|show(?:\\s+me)?|check|get)\\s+(.+?)['’]s\\s+${adj}${noun}$`, 'i'),
    /^did\s+(.+?)\s+(?:message|text|reply|write)(?:\s+(?:me|back))?$/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (!m) continue;
    const from = stripHonorifics(m[1].replace(/^(?:my|our)\s+/i, '').trim());
    if (!from || NOT_A_PERSON.test(from) || NOT_A_READ_PERSON.test(from) || from.split(/\s+/).length > 4) {
      return null;
    }
    return { from };
  }
  return null;
}

export interface InboxOrSmsRequest {
  mode: 'sms' | 'inbox';
  limit: number;
  query?: string;
}

/**
 * Direct intent parser for reading recent/previous SMS, unread messages, or notifications
 * ("read my previous messages", "show old sms", "summarize my unread messages", "catch me up").
 */
export function parseInboxOrSmsIntent(prompt: string): InboxOrSmsRequest | null {
  const cleanPrompt = prompt
    .trim()
    .replace(/^(?:(?:hey|ok|okay|hi)\s+dex[\s,:.-]+|dex[,:;-]\s+)/i, '')
    .replace(/^(?:can|could|would|will)\s+(?:you|u)\s+(?:please\s+|pls\s+)?/i, '')
    .replace(/^(?:please|pls)\s+/i, '')
    .replace(/[?.!]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleanPrompt) return null;

  if (
    /^(?:what\s+(?:is|are|was|were)|how\s+(?:do|does|did|to)|explain|define|why)\b/i.test(cleanPrompt) ||
    /\bscreen\b/i.test(cleanPrompt) ||
    /^(?:send|reply|answer|respond|whatsapp|telegram)\b/i.test(cleanPrompt) ||
    /^(?:text|message|msg)\s+(?!messages?\b)(?!from\b)\S+/i.test(cleanPrompt) ||
    /\b(?:otp|verification\s+code|expense|expenses|spend|spent|spending|remind|reminders?|alarm|alarms?|timer|timers?)\b/i.test(cleanPrompt)
  ) {
    return null;
  }

  const countMatch = cleanPrompt.match(/\b(?:last|recent|previous|past|top|latest)\s+(\d{1,2})\b/i);
  const parsedCount = countMatch ? Number(countMatch[1]) : 10;
  const limit = Math.max(1, Math.min(30, Number.isFinite(parsedCount) && parsedCount > 0 ? parsedCount : 10));

  // Search SMS/messages by topic/keyword: "search sms about airtel", "check previous messages for flight"
  const searchMatch = cleanPrompt.match(
    /^(?:search|find|check|read(?:\s+me)?|show(?:\s+me)?|get)\s+(?:my\s+|the\s+|all\s+)?(?:(?:previous|old|past|earlier|recent|latest)\s+)*(?:sms|texts?|text\s+messages?|messages?)\s+(?:about|for|containing|with|regarding)\s+(.+)$/i,
  );
  if (searchMatch) {
    const query = clean(searchMatch[1]);
    if (query) {
      return { mode: 'sms', limit: Math.max(limit, 15), query };
    }
  }

  const explicitSms =
    /^(?:read(?:\s+me|\s+out)?|show(?:\s+me)?|check|get|summari[sz]e|list|open|view|any|what(?:'s|\s+are|\s+were))\s+(?:the\s+|my\s+|all\s+|any\s+)?(?:(?:recent|latest|last|previous|old|past|earlier|unread|new|\d{1,2})\s+)*(?:sms|text\s+messages?|texts)\b/i.test(
      cleanPrompt,
    ) ||
    /^(?:read(?:\s+me|\s+out)?|show(?:\s+me)?|check|get|summari[sz]e|list|any)\s+(?:the\s+|my\s+|all\s+)?(?:previous|old|past|earlier)\s+(?:sms|messages?|texts?)\b/i.test(
      cleanPrompt,
    ) ||
    /^(?:(?:my|the|all|recent|latest|last|previous|old|past|earlier)\s+)+(?:sms|texts?)$/i.test(cleanPrompt) ||
    /^(?:(?:my|all)\s+)?(?:previous|old|past|earlier)\s+messages?$/i.test(cleanPrompt) ||
    /^sms$/i.test(cleanPrompt);

  if (explicitSms) {
    return { mode: 'sms', limit };
  }

  const inboxMatch =
    /^(?:catch\s+me\s+up|what\s+did\s+i\s+miss)$/i.test(cleanPrompt) ||
    /\b(?:unread\s+(?:messages?|texts?|notifications?|inbox|alerts?)|summari[sz]e\s+(?:my\s+)?(?:unread|recent|latest|new)?\s*(?:messages?|notifications?|inbox))\b/i.test(
      cleanPrompt,
    ) ||
    /^(?:read(?:\s+me)?|show(?:\s+me)?|check|get|list|any)\s+(?:the\s+|my\s+|all\s+|any\s+)?(?:(?:recent|latest|last|new|unread|\d{1,2})\s+)*(?:messages?|notifications?|inbox|alerts?)$/i.test(
      cleanPrompt,
    );

  if (inboxMatch) {
    return { mode: 'inbox', limit };
  }

  return null;
}

/** "Reply to Amma: I'll call in 10 minutes", "reply: ok" (to whoever we just read). */
export function parseReplyRequest(prompt: string): { to: string | null; body: string } | null {
  const text = prompt.trim().replace(/^(?:please\s+)?/i, '');
  const named = text.match(/^reply\s+(?:to\s+)?(.+?)\s*(?::|\s+saying\s+|\s+that\s+|\s+with\s+)\s*(.+)$/i);
  if (named) {
    const to = stripHonorifics(named[1].replace(/^(?:my|our)\s+/i, '').trim());
    const body = clean(named[2]);
    if (to && body && !NOT_A_PERSON.test(to) && to.split(/\s+/).length <= 4) return { to, body };
  }
  const bare = text.match(/^(?:reply|answer|respond)\s*(?::|saying|with)\s*(.+)$/i);
  if (bare) {
    const body = clean(bare[1]);
    return body ? { to: null, body } : null;
  }
  return null;
}

/** Is this notification from that person? Names, spellings and family words all count. */
export function noticeFrom(name: string, title: string): boolean {
  const who = title.replace(/\s*\(\d+ (?:new )?messages?\)$/i, '').trim().toLowerCase();
  const n = name.trim().toLowerCase();
  if (!who || !n) return false;
  if (who === n || who.includes(n)) return true;
  const titleWords = words(who);
  const keys = titleWords.map(nameKey);
  const wanted = [n, ...relationAliases(n)];
  return wanted.some(w => titleWords.includes(w) || keys.includes(nameKey(w)));
}
