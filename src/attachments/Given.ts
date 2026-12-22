/**
 * A question and the text it is about: something shared to Dex, or the page
 * that was on the screen. They travel as one prompt and are told apart again
 * before anything looks for a command. So "meeting on Sunday at 11" in a
 * shared message is never read as a request, and "set a timer for 5 minutes"
 * said over a page is not answered from the page.
 */
import { wantsAction } from '../agent/Honest';
import { parseQuickActionIntent } from '../agent/LocalAnswers';
import { parseMessageRequest, type MessageRequest } from '../agent/MessageRequest';
import { tidyRequest } from '../agent/Normalize';
import { understands } from '../agent/Understand';
import type { Attachment, ChatMessage } from '../types/ui';
import { needsWebSearch } from '../web/WebSearch';
import { askedFor, wordsOf } from './Attachments';

export interface Given {
  ask: string;
  text: string;
  /** What it is called on its chip and to the model. */
  name: string;
}

const MAX_CHARS = 6000;
const BLOCK = /^([\s\S]*?)\n\nHere is (?:the text|what is on the user's screen in ([^\n]+)):\n"""\n([\s\S]*?)\n"""\s*$/;
const LINK = /https?:\/\/[^\s<>"')]+/i;

export const withText = (ask: string, text: string): string => `${ask.trim()}\n\nHere is the text:\n"""\n${text.trim().slice(0, MAX_CHARS)}\n"""`;

export function takeGiven(prompt: string): Given | null {
  const m = prompt.match(BLOCK);
  return m && { ask: m[1].trim(), text: m[3], name: m[2] ? `On the screen in ${m[2]}` : 'Shared text' };
}

/** The same, for a chat where the text is already on a chip. */
export function givenWith(ask: string, atts: Attachment[] | undefined): Given | null {
  const only = atts?.length === 1 && atts[0].kind === 'text' && !atts[0].path ? atts[0] : null;
  return only && { ask, text: only.text ?? '', name: only.name };
}

let made = 0;
export function asAttachment({ name, text }: Pick<Given, 'name' | 'text'>): Attachment {
  made += 1;
  return { id: `given_${Date.now()}_${made}`, kind: 'text', name, path: '', text };
}

/** Said of any page or of the clock, so they don't tell what a question is about. */
const PLAIN = new Set(
  ('today tomorrow tonight yesterday now time date day week month year morning evening price cost total amount address phone number name due start end begin happening').split(' '),
);

/** How much of what a question names is in the text: 1 all of it, 0 none, null when it names nothing. */
export function named(ask: string, text: string): number | null {
  const about = askedFor(ask).filter(w => !PLAIN.has(w));
  if (!about.length) return null;
  const known = new Set(wordsOf(text));
  return about.filter(w => known.has(w)).length / about.length;
}

const ASKS = /^(?:who|whom|whose|what|when|where|which|why|how|is|are|am|was|were|do|does|did|has|have|had|will|would|can|could|should|any)(?:['’]?s)?\b/i;
/** The phone's own things: never looked for in a page. */
const OWN =
  /\bmy\s+(?:plans?|day|week|schedule|calendar|agenda|reminders?|messages?|notifications?|alarms?|timers?|battery|phone|tasks?|to-?\s?dos?|list|expenses?|spending)\b|\bam\s+i\s+free\b|\bdid\s+i\s+spend\b/i;

/**
 * Whether what was asked is about the text it came with. False for a request
 * of its own ("open YouTube", "what's my plan for tomorrow").
 * `shared`: they picked the text themselves, so a question is about it.
 */
export function aboutText(ask: string, text: string, shared = false): boolean {
  const p = tidyRequest(ask);
  const kind = understands(p);
  if (kind === 'list' || parseQuickActionIntent(p)?.kind === 'read_screen') return true;
  if (kind === 'sum' || kind === 'greeting') return false;
  if (kind && !ASKS.test(p)) return false;
  if (OWN.test(p)) return false;
  if (shared) return true;
  const share = named(p, text);
  if (kind) return share !== null && share > 0.5;
  return !needsWebSearch(p) || share === null || share > 0.5;
}

/** What was given with one of the last two questions: "when is it?" can still be about that. */
export function givenBefore(history: ChatMessage[]): string {
  const asked = history.filter(m => m.role === 'user').slice(-2);
  return asked.map(m => [takeGiven(m.text)?.text, ...(m.attachments ?? []).map(a => a.text)].filter(Boolean).join('\n')).join('\n').trim();
}

/** A question right after a text about the same thing: answered from the text, not from the calendar. */
export function stillAbout(ask: string, before: string): boolean {
  const p = tidyRequest(ask);
  return !!before && ASKS.test(p) && !OWN.test(p) && (named(p, before) ?? 0) > 0.5;
}

const IT = '(?:this|it|that|these|them)(?:\\s+(?:text|message|link|page|article|post|bill|one))?';

/** "Send this to Amma on WhatsApp": who to. An empty name when they didn't say. */
export function sendsIt(ask: string): Pick<MessageRequest, 'recipient' | 'channel'> | null {
  const m = tidyRequest(ask).match(new RegExp(`^(?:send|forward|share|text|whatsapp)\\s+${IT}(?:\\s+(?:to|with)\\s+(.+?))?[.!?]*$`, 'i'));
  if (!m) return null;
  const to = m[1] && !/^(?:some(?:one|body)|a\s+friend|my\s+friends?)$/i.test(m[1]) ? parseMessageRequest(`send a message to ${m[1]}`) : null;
  return { recipient: to?.recipient ?? '', channel: to?.channel ?? (/^whatsapp/i.test(m[0]) ? 'WhatsApp' : null) };
}

/** "Add this to my list". */
export const listsIt = (ask: string): boolean => new RegExp(`^(?:add|put|save)\\s+${IT}\\s+(?:to|in|on)\\s+(?:my\\s+|the\\s+)?(?:to-?\\s?do(?:s|\\s+list)?|list|tasks)[.!]*$`, 'i').test(tidyRequest(ask));

/** "Remember this", "save this for later". */
export const keepsIt = (ask: string): boolean => new RegExp(`^(?:remember|save|keep|note)\\s+${IT}(?:\\s+(?:for\\s+(?:me|later)|(?:to|in)\\s+(?:my\\s+|your\\s+)?memory|down))?[.!]*$`, 'i').test(tidyRequest(ask));

/** "Remind me to pay this on Friday": what to do with it ("Pay"), or an empty string for "about this". */
export function remindsOfIt(ask: string): string | null {
  const m = tidyRequest(ask).match(new RegExp(`^(?:remind\\s+me|set\\s+(?:a\\s+)?reminder)\\s+(?:(?:about|of|for)\\s+|to\\s+(\\w+(?:\\s+(?:at|to|up))?)\\s+)?${IT}\\b`, 'i'));
  return m && (m[1] ? m[1][0].toUpperCase() + m[1].slice(1).toLowerCase() : '');
}

/** The first line or sentence, short enough for a title. */
export function titleOf(text: string, max = 80): string {
  const line = text.trim().split('\n').find(l => l.trim()) ?? '';
  const first = line.split(/(?<=[.!?])\s/)[0].trim().replace(/[.,;:]+$/, '');
  return first.length <= max ? first : `${first.slice(0, max).replace(/\s+\S*$/, '')}…`;
}

/** A link and what was asked about it. Null when there is none, or it is only to be opened or sent. */
export function asksOfLink(prompt: string): { url: string; ask: string } | null {
  const url = prompt.match(LINK)?.[0].replace(/[.,;!?]+$/, '');
  if (!url) return null;
  const ask = prompt.replace(url, ' ').replace(/\s+/g, ' ').replace(/^[\s:,-]+|[\s:,.-]+$/g, '');
  if (ask && (wantsAction(ask) || !aboutText(ask, '', true))) return null;
  return { url, ask };
}
