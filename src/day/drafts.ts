/**
 * Three short replies to a message, ready at once and without the model.
 * They only offer; nothing goes out until the user taps Send.
 */
import type { PlanLine } from './dayPlan';
import { dayTime, saidTime } from './dayPlan';

const TIME = /\b(?:at|by|for|around|before)\s+(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\b/i;

/** Late or very early: not a time to call someone. */
const isNight = (now: number): boolean => {
  const h = new Date(now).getHours();
  return h >= 22 || h < 7;
};

const timeIn = (says: string): string | null => {
  const m = says.match(TIME);
  return m && Number(m[1]) >= 1 && Number(m[1]) <= 12 ? `${m[1]}${m[2] ? `:${m[2]}` : ''}${m[3] ? ` ${m[3].toLowerCase()}` : ''}` : null;
};

/** The next moment without a plan: "now", or when the current one is likely over. */
export function freeAt(plans: PlanLine[], now: number): string {
  const busy = plans.filter(p => p.timed && p.kind === 'event' && !p.done);
  let t = now;
  for (const p of busy) {
    const mins = Number(p.from.match(/(\d+)\s*min/)?.[1] ?? 0) + 60 * Number(p.from.match(/(\d+)\s*h/)?.[1] ?? 0) || 60;
    if (p.at - 10 * 60000 <= t && p.at + mins * 60000 > t) t = p.at + mins * 60000;
  }
  return t === now ? 'now' : saidTime(Math.ceil(t / 900000) * 900000);
}

export function draftReplies(says: string, plans: PlanLine[] = [], now = Date.now()): string[] {
  const p = says.trim().toLowerCase();
  const at = timeIn(says);
  const evening = new Date(now).getHours() >= 17;
  const later = evening ? 'tomorrow' : 'this evening';
  // Another script: words the app would get wrong are worse than few words.
  if (!/[a-z]/i.test(says)) return ['👍', 'Okay', 'I will call you'];
  if (/^missed (?:voice|video) call/.test(p)) return ['Sorry, I missed your call. Calling you back soon.', `Busy now. Can I call you ${later}?`, 'Tell me here, I am in a meeting.'];
  if (/\b(?:call|phone|ring)\s+me\b|\bgive me a (?:call|ring)\b|\bcan (?:you|u) call\b|\bfree to talk\b|\bcall (?:when|once|if)\b/.test(p)) {
    const free = freeAt(plans, now);
    if (isNight(now)) return ['It is late now, I will call you in the morning.', 'Calling you in 5 minutes.', 'Is it urgent? Tell me here.'];
    return [free === 'now' ? 'Calling you in 5 minutes.' : `I will call you at ${free}.`, `In a meeting, I will call ${later}.`, 'Is it urgent? Tell me here.'];
  }
  if (/\b(?:still on|are we (?:meeting|on)|see you (?:at|today|tomorrow)|shall we meet|can we meet|meet (?:at|today|tomorrow))\b/.test(p)) return [at ? `Yes, see you at ${at}.` : 'Yes, see you then.', 'Can we do it a little later?', /\b(?:tomorrow|tmrw|tmr|(?:mon|tues|wednes|thurs|fri|satur|sun)day|weekend)\b/.test(p) ? 'Not that day, sorry. Another day?' : 'Not today, sorry. Tomorrow?'];
  if (/\b(?:where are (?:you|u)|where r u|reached|did (?:you|u) reach|on the way|how far|are (?:you|u) home|coming\?|left\?)/.test(p)) return ['Reached.', 'On the way, 10 more minutes.', 'Not yet, I will tell you.'];
  if (/\b(?:can|could|will|would) (?:you|u)\b|\b(?:please|pls|plz|kindly)\b|\bsend (?:me|the|it)\b|\bshare\b/.test(p)) return [at ? `Yes, you will have it by ${at}.` : 'Yes, I will do it.', 'Can I do it later today?', 'Sorry, I can’t this time.'];
  if (/\b(?:happy (?:birthday|new year|diwali|dussehra|holi|anniversary|christmas|sankranti|ugadi)|merry christmas|congrats|congratulations|eid mubarak)\b/.test(p)) return ['Thank you so much!', 'Thank you! Same to you.', 'Thanks! That is kind of you.'];
  if (/\b(?:thanks|thank you|thank u|thx|ty)\b/.test(p) && !p.includes('?')) return ['You’re welcome!', 'Any time.', '👍'];
  if (/\bgood (morning|night|evening|afternoon)\b/.test(p)) return [`Good ${p.match(/good (morning|night|evening|afternoon)/)![1]}!`, 'Hi! How are you?', '😊'];
  if (/\bhow (?:are|r) (?:you|u)\b|\bhow is it going\b|\bhow'?s (?:everything|life)\b/.test(p)) return ['I am good. How are you?', 'All fine here. What about you?', 'Busy, but good. You?'];
  if (/^(?:hi+|hello+|hey+|hii+|yo|bro|da|ra)\b[\s!.]*\S*[\s!.]*$/.test(p)) return ['Hi! How are you?', 'Hey, tell me.', `Hi! Busy now, can we talk ${later}?`];
  if (/\b(?:when|what time|which day)\b.*\?|^when\b/.test(p)) return ['Let me check and tell you.', evening ? 'Tomorrow morning is good for me.' : 'This evening is good for me.', 'Tomorrow works better.'];
  if (/\?\s*$/.test(p) || /^(?:is|are|do|does|did|have|has|was|were|will|shall|should)\b/.test(p)) return ['Yes.', 'No, sorry.', 'Let me check and tell you.'];
  return ['Okay.', 'Thanks for telling me.', 'I will get back to you soon.'];
}

/** What the plans say about it: "It is in your plans at 11:00", "You are free now". */
export function noteFor(says: string, plans: PlanLine[], now = Date.now()): string | null {
  const at = timeIn(says);
  if (at) {
    const hit = plans.find(p => p.timed && p.kind !== 'bill' && saidTime(p.at) === at.replace(/ [ap]m$/, '').replace(/:00$/, ''));
    if (hit) return `${hit.what} is in your plans at ${dayTime(hit.at)}`;
  }
  if (!isNight(now) && /\b(?:call|talk|phone|meet)\b/i.test(says)) {
    const free = freeAt(plans, now);
    return free === 'now' ? 'You are free now' : `You are free at ${free.includes(':') ? free : `${free}:00`}`;
  }
  return null;
}

/** For the model: one more reply, in the words of the person asking for it. */
export const draftPrompt = (name: string, says: string): Array<{ role: 'system' | 'user'; content: string }> => [
  { role: 'system', content: 'You write short text messages. Reply with only the message to send: one or two short sentences, friendly and natural, in the same language as the message. No quotes, no explanation, no names of other people, no promises about money.' },
  { role: 'user', content: `${name} wrote to me: "${says.slice(0, 500)}"\nWrite my reply.` },
];

/** The model's reply made fit to send, or null when it is not one. */
export function cleanDraft(text: string): string | null {
  const t = text
    .replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '')
    .replace(/^\s*(?:reply|message|me|here(?:'s| is)[^:\n]*)\s*:\s*/i, '')
    .trim()
    .replace(/^["“'‘](.*)["”'’]$/s, '$1')
    .split(/\n{2,}/)[0]
    .trim();
  return t && t.length <= 300 && !/[{}<>]|\bas an ai\b|\bi (?:can(?:no|')t|am unable to) (?:assist|help|reply)/i.test(t) ? t : null;
}
