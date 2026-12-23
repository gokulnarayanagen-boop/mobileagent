/**
 * Who is waiting for an answer: people who wrote in a chat app or by SMS and
 * have not been answered. Shops, banks, OTPs and groups never count.
 */
import type { CapturedNotificationInfo, SmsMessageInfo } from '../native/DeviceAgent';
import { nameKey as latinKey } from '../agent/MessageRequest';

/** A name in Telugu letters, say, has nothing left as Latin sounds: then it is itself. */
const nameKey = (name: string): string => latinKey(name) || name.toLowerCase().trim();

export interface WaitingPerson {
  /** Stays the same while they wait: app and name. */
  id: string;
  name: string;
  says: string;
  /** When they last wrote. */
  at: number;
  app: string;
  /** Messages waiting, when more than one is known. */
  count: number;
  /** Notification to answer straight from, if there is one. */
  key?: string;
  number?: string;
}

const CHATS: Record<string, string> = {
  'com.whatsapp': 'WhatsApp',
  'com.whatsapp.w4b': 'WhatsApp',
  'org.telegram.messenger': 'Telegram',
  'org.telegram.messenger.web': 'Telegram',
  'org.thunderdog.challegram': 'Telegram',
  'org.thoughtcrime.securesms': 'Signal',
  'com.facebook.orca': 'Messenger',
  'com.instagram.android': 'Instagram',
  'com.aratai.chat': 'Arattai',
};

/** The chat app a notification is from, or null when it is not one. */
export const chatApp = (packageName: string): string | null => CHATS[packageName] ?? null;

const WAITS_MS = 3 * 86400000;

const NOT_A_PERSON =
  /^(?:\d+\s+(?:new\s+)?(?:messages?|chats?|notifications?)|new messages?|whatsapp(?: web| business)?|telegram|signal|instagram|messenger|you|checking for new messages|backup.*|updates?|channels?)$/i;
const NOT_A_MESSAGE =
  /^(?:\d+\s+(?:new\s+)?messages?(?:\s+from\s+\d+\s+chats?)?|checking for new messages|backup in progress.*|.*\bis (?:typing|calling)\b.*|incoming (?:voice|video) call|ongoing (?:voice|video) call|calling…?|ringing…?|you may have new messages|waiting for this message.*|this message was deleted|.* (?:liked|reacted|started following|mentioned you|added to (?:her|his|their) story)\b.*)$/i;

/** "Amma (3 messages)" → Amma, 3. */
export function splitCount(title: string): { name: string; count: number } {
  const m = title.match(/^(.*?)\s*\((\d+)\s+(?:new\s+)?(?:messages?|unread)\)(?::.*)?$/i);
  return m ? { name: m[1].trim(), count: Number(m[2]) } : { name: title.trim(), count: 1 };
}

/** "Family: Ravi", "Ravi @ Family", or a text that starts with who wrote it. */
function looksLikeGroup(title: string, text: string): boolean {
  if (/\s@\s|\S:\s\S|~\s/.test(title)) return true;
  const lines = text.split('\n').filter(Boolean);
  return lines.length > 0 && lines.every(l => /^[^:\n]{2,30}:\s\S/.test(l)) && !/^https?:/i.test(text);
}

const BUSINESS_SENDER = /[a-z]/i;
const BUSINESS_TEXT =
  /\b(?:otp|one[- ]time|verification code|a\/c|acct|debited|credited|avl\.? bal|upi|txn|transaction|recharge|validity|emi|loan|offer|% off|cashback|coupon|t&c|unsubscribe|kyc|invoice|bill|due date|order (?:id|no)|delivered|dispatched|tracking|click|http)\b|https?:/i;

/** Sent by a person: someone in the contacts, or a plain number with an ordinary message. */
export function fromAPerson(m: Pick<SmsMessageInfo, 'address' | 'contactName' | 'body'>): boolean {
  if (BUSINESS_SENDER.test(m.address ?? '') && !m.contactName) return false;
  if (/\b(?:otp|one[- ]time password|verification code)\b/i.test(m.body)) return false;
  if (m.contactName) return true;
  return (m.address ?? '').replace(/\D/g, '').length >= 10 && !BUSINESS_TEXT.test(m.body);
}

const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();

export interface WaitingOptions {
  now?: number;
  /** Answered or put aside from Dex: person id → when. */
  handled?: Record<string, number>;
  /** Names the user never wants here. */
  hidden?: string[];
}

export const personId = (app: string, name: string): string => `${app}:${nameKey(name)}`;

/** People waiting, the longest wait first. */
export function waitingPeople(notices: CapturedNotificationInfo[], sms: SmsMessageInfo[], opts: WaitingOptions = {}): WaitingPerson[] {
  const now = opts.now ?? Date.now();
  const hidden = new Set((opts.hidden ?? []).map(nameKey));
  const found = new Map<string, WaitingPerson>();
  const add = (p: WaitingPerson) => {
    if (now - p.at > WAITS_MS || hidden.has(nameKey(p.name))) return;
    if ((opts.handled?.[p.id] ?? 0) >= p.at) return;
    const have = found.get(p.id);
    if (!have || p.at > have.at) found.set(p.id, { ...p, count: Math.max(p.count, have?.count ?? 1) });
  };

  for (const n of notices) {
    const app = chatApp(n.packageName);
    if (!app || n.isGroup) continue;
    const missed = n.title.match(/^missed (voice|video) call$/i);
    const { name, count } = splitCount(missed ? n.text : n.title);
    // Several messages come as one text, the newest last.
    const says = missed ? `Missed ${missed[1].toLowerCase()} call` : tidy(n.text.split('\n').filter(Boolean).pop() ?? '');
    if (!name || !says || NOT_A_PERSON.test(name) || NOT_A_MESSAGE.test(says) || (!missed && looksLikeGroup(n.title, n.text))) continue;
    add({ id: personId(app, name), name, says, at: n.timestamp, app, count: Math.max(count, n.count ?? 1), ...(n.canReply ? { key: n.key } : null) });
  }

  // By SMS: whoever wrote last in a conversation, unless it was the user.
  const talks = new Map<string, SmsMessageInfo[]>();
  for (const m of sms) {
    const id = (m.address ?? '').replace(/\D/g, '').slice(-10) || m.address;
    talks.set(id, [...(talks.get(id) ?? []), m]);
  }
  for (const talk of talks.values()) {
    const newest = [...talk].sort((a, b) => b.timestamp - a.timestamp);
    if (!newest[0]?.isInbox || !fromAPerson(newest[0])) continue;
    let count = 0;
    while (count < newest.length && newest[count].isInbox) count += 1;
    const name = newest[0].contactName || newest[0].address;
    add({ id: personId('SMS', name), name, says: tidy(newest[0].body), at: newest[0].timestamp, app: 'SMS', count, number: newest[0].address });
  }

  // The same person in two apps waits once, in the app they wrote in last.
  const byName = new Map<string, WaitingPerson>();
  for (const p of found.values()) {
    const have = byName.get(nameKey(p.name));
    if (!have || p.at > have.at) byName.set(nameKey(p.name), p);
  }
  return [...byName.values()].sort((a, b) => a.at - b.at);
}

/** "2 h", "40 min", "Yesterday". */
export function howLong(at: number, now = Date.now(), long = false): string {
  const mins = Math.max(0, Math.floor((now - at) / 60000));
  if (mins < 1) return 'just now';
  const say = (n: number, short: string, word: string) => (long ? `${n} ${word}${n === 1 ? '' : 's'} ago` : `${n} ${short}`);
  if (mins < 60) return say(mins, 'min', 'minute');
  const today = new Date(now).setHours(0, 0, 0, 0);
  if (at >= today || mins < 360) return say(Math.floor(mins / 60), 'h', 'hour');
  if (at >= today - 86400000) return long ? 'yesterday' : 'Yesterday';
  return say(Math.round((today - new Date(at).setHours(0, 0, 0, 0)) / 86400000), 'days', 'day');
}
