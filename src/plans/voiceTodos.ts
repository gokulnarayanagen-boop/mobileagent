/**
 * Turns a spoken note ("need to call the bank, buy milk and eggs, send the
 * report to Ravi by 3 and then gym in the evening") into separate to-dos.
 *
 * The rules here always work, with no model and no network. When a chat model
 * is loaded it may tidy up a rambling note, but its list is only used if every
 * line comes from words that were really said.
 */
import { parseReminderRequest, startOfDay, type RepeatKind } from './timeParser';

export interface TodoDraft {
  text: string;
  /** Midnight of the day it belongs to. */
  day: number;
  /** Set when a time was said: it also gets a reminder. */
  dueAt?: number;
  repeat?: RepeatKind;
}

const MAX_TODOS = 30;

const FILLERS =
  /\b(?:um+|uh+|erm+|hmm+|you know|i mean|let me (?:see|think)|basically|okay|ok|alright|all right)\b[,.]?/gi;

/** "I need to", "don't forget to"… said before the task itself. */
const STARTER =
  /^(?:(?:and|so|then|also|plus|but|first|firstly|second|secondly|third|next|finally|lastly|after that|maybe|probably|oh|yeah|please|today|well)[\s,]+)*(?:(?:today|tomorrow|tonight)[\s,]+)?(?:(?:i|we)(?:['’]ve| have)? (?:also |still |really |just )?(?:need to|needs to|have to|got to|gotta|must|should|want to|wanna|will|have|need)|i['’]ll|we['’]ll|i(?:['’]m| am) (?:going to|gonna)|(?:also )?(?:need to|have to|got to|gotta|must)|(?:don['’]?t|do not|not to) forget(?: to)?|(?:i )?(?:have to |need to )?remember to|remind me (?:to|about)|make sure (?:to|i|that i)|let['’]?s)\s+(?:also\s+)?/i;

const LEAD_WORDS =
  /^(?:(?:and|so|then|also|plus|but|first|firstly|secondly|next|finally|lastly|after that|maybe|probably|oh|yeah|please|well)\b[\s,]*)+/i;

const VERBS = new Set(
  (
    'add apply arrange ask attend back bake book bring buy call cancel change charge check clean clear close collect ' +
    'complete confirm contact cook copy create cut deliver deposit discuss do download draft drink drop eat email ' +
    'exercise file fill find finish fix follow get give go grab help install iron join learn leave make mail meet ' +
    'message move open order organise organize pack paint pay pick plan practice practise prepare print publish push ' +
    'put read record refill register renew repair reply research reserve return review ring run schedule sell send set ' +
    'share shop sign sleep sort speak start stop study submit switch take talk test text throw tidy top transfer try ' +
    'turn update upload visit walk wash watch water whatsapp withdraw work workout wrap write'
  ).split(' '),
);

/** Verbs that are followed by a list of things: "buy milk, eggs and bread". */
const LIST_VERBS = /^(?:buy|get|order|bring|pick up|grab|pack|call|email|message|text|invite|ask)\b/i;

const CHATTER =
  /^(?:that(?:['’]s| is) (?:it|all|about it|everything)|(?:good|happy) \w+|hi|hello|hey|hey dex|thanks?(?: you)?|bye|yes|no|yeah|it(?:['’]s| is|['’]ll| will| was) .+|(?:this|that|there|today|yesterday) (?:is|was|are|were|will be)\b.*|(?:i|we) (?:think|guess|feel|felt|was|were|am|don['’]?t (?:need|have|want)|had|did|went)\b.*|here(?:['’]s| is) .+|(?:my )?(?:to-?do|task)s?(?: list)?(?: for (?:today|tomorrow|the day))?|(?:what|how|why|who)\b.*|(?:a )?(?:busy|long) day\b.*|etc(?:etera)?)$/i;

const TIME_WORDS =
  /\b(?:today|tonight|tomorrow|tmrw|morning|afternoon|evening|noon|midday|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b|\b(?:at|by|around)\s+\d{1,2}\b|\b\d{1,2}(?:[:.]\d{2})?\s*[ap]\.?m\b|\b(?:in|after)\s+(?:\d+|an?|half an|one|two|three|ten|fifteen|twenty|thirty)\s*(?:min|hour|hr|day)/i;

const DAY_WORDS =
  /\b(?:day after tomorrow|tomorrow|tmrw|tmr|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i;

/** Names its own day, or counts from this moment. */
const OWN_DAY =
  /\b(?:today|tonight|day after tomorrow|tomorrow|tmrw|tmr|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b|\b(?:in|after)\s+(?:\d+|an?|half an|one|two|three|four|five|six|ten|fifteen|twenty|thirty)\s*(?:min|hour|hr|h\b|day)/i;

function startsTask(piece: string): boolean {
  if (STARTER.test(piece)) return true;
  const first = piece.replace(LEAD_WORDS, '').match(/^[a-z]+/i)?.[0].toLowerCase();
  return !!first && VERBS.has(first);
}

/** "call mom and buy milk" is two tasks; "buy milk and eggs" is one. */
function splitOnAnd(sentence: string): string[] {
  const parts = sentence.split(/\s+and\s+/i);
  const out: string[] = [parts[0]];
  for (const p of parts.slice(1)) {
    const prev = out[out.length - 1];
    const ownTime = TIME_WORDS.test(p) && TIME_WORDS.test(prev);
    if (startsTask(p) || ownTime) out.push(p);
    else out[out.length - 1] = `${prev} and ${p}`;
  }
  return out;
}

function splitOnCommas(sentence: string): string[] {
  const out: string[] = [];
  for (const raw of sentence.split(/\s*,\s*/)) {
    const hadAnd = /^and\s+/i.test(raw);
    const p = raw.replace(/^and\s+/i, '').trim();
    if (!p) continue;
    const prev = out[out.length - 1];
    if (prev === undefined || startsTask(p)) {
      out.push(p);
      continue;
    }
    const prevTask = prev.replace(STARTER, '').replace(LEAD_WORDS, '');
    // "milk, gym at 6" is two tasks; "milk, eggs and bread tomorrow" is one.
    const endsList = hadAnd || /\sand\s/i.test(p) || !TIME_WORDS.test(p);
    const listing = LIST_VERBS.test(prevTask) && !TIME_WORDS.test(prev) && endsList;
    // "eggs", "Ravi and Kiran": more of the same task, unless it has its own time.
    if (listing || (!TIME_WORDS.test(p) && startsTask(prev))) {
      out[out.length - 1] = `${prev}${hadAnd ? ' and' : ','} ${p}`;
    } else {
      out.push(p);
    }
  }
  return out;
}

function pieces(transcript: string): string[] {
  const text = transcript
    .replace(/\b([ap])\.\s?m\.?(?=\s|,|$)/gi, '$1m')
    .replace(FILLERS, ' ')
    .replace(/(\d)\.(\d)/g, '$1:$2')
    .replace(/[ \t]+/g, ' ');
  return text
    .split(/[.?!;।\n•]+|\s[-–—]\s/)
    .flatMap(s => s.split(/[\s,]+(?:and then|and after that|after that|and also|then|also|plus)\s+/i))
    .flatMap(splitOnCommas)
    .flatMap(splitOnAnd)
    .map(s => s.replace(/^[\s,:-]+|[\s,:-]+$/g, ''))
    .filter(Boolean);
}

function words(s: string): string[] {
  return s.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}

/** One spoken task → a clean title, its day, and a time if one was said. */
export function toDraft(piece: string, now = new Date(), defaultDay?: number): TodoDraft | null {
  const stated = piece.match(/^\W*(?:today|tomorrow|tonight)\b/i)?.[0] ?? '';
  let body = piece.replace(STARTER, '').replace(LEAD_WORDS, '').trim();
  if (!body) return null;
  // The starter may have carried the day away: "tomorrow I need to…".
  if (stated && !TIME_WORDS.test(body)) body = `${body} ${stated.trim()}`;
  const today = startOfDay(now).getTime();
  // Said for another day ("gym at 6" on the Tomorrow tab), unless a day was named.
  const shifted = defaultDay !== undefined && defaultDay > today && !OWN_DAY.test(body);
  const from = shifted ? new Date(new Date(defaultDay).setHours(7, 0, 0, 0)) : now;
  const parsed = parseReminderRequest(body, from);
  const text = parsed.title;
  if (!text || text === 'Reminder' || !words(text).length) return null;

  if (parsed.hadTime) {
    let dueAt = parsed.dueAt;
    const d = new Date(dueAt);
    // "by 3" said late in the day means 3 in the afternoon, never 3 at night.
    const vague = !/\b[ap]\.?m\b|\bmorning\b|\bnight\b|\b\d{1,2}:\d{2}\b|\b(?:in|after)\s+(?:\d|an?\b|half)/i.test(body);
    if (vague && d.getHours() < 6) dueAt += 12 * 3600000;
    return {
      text,
      day: startOfDay(new Date(dueAt)).getTime(),
      dueAt,
      ...(parsed.repeat !== 'none' ? { repeat: parsed.repeat } : {}),
    };
  }
  return {
    text,
    day: DAY_WORDS.test(body) ? startOfDay(new Date(parsed.dueAt)).getTime() : startOfDay(from).getTime(),
  };
}

function dedupe(list: TodoDraft[]): TodoDraft[] {
  const seen = new Set<string>();
  return list
    .filter(t => {
      const key = words(t.text).join(' ');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_TODOS);
}

/** The offline rules: no model needed. */
export function splitIntoTodos(transcript: string, now = new Date(), defaultDay?: number): TodoDraft[] {
  const out: TodoDraft[] = [];
  for (const p of pieces(transcript)) {
    const bare = p.replace(LEAD_WORDS, '').trim();
    if (!bare) continue;
    const task = startsTask(p);
    if (!task) {
      if (CHATTER.test(bare)) continue;
      // Short noun phrases are tasks ("dentist at 4"); long ones are just talk.
      // Other scripts can't be checked against the English verbs: keep them.
      const latin = /^[\x20-\x7e‘’“”]+$/.test(bare);
      if (latin && words(bare).length > 5 && !TIME_WORDS.test(bare)) continue;
    }
    const draft = toDraft(p, now, defaultDay);
    if (draft) out.push(draft);
  }
  return dedupe(out);
}

// ---------------------------------------------------------------- with a model

interface TodoLlm {
  isLoaded(): boolean;
  generate(
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
    maxTokens: number,
  ): Promise<string>;
  stop(): Promise<void>;
}

const SMALL = new Set(
  'the a an to of for on in at by with and or my me i it is be from up then also this that about'.split(' '),
);

/** Every to-do must be made of words that were said, so nothing is invented. */
export function groundedIn(line: string, transcript: string): boolean {
  const said = new Set(words(transcript));
  const mine = words(line).filter(w => !SMALL.has(w));
  if (!mine.length) return false;
  const hit = mine.filter(w => said.has(w) || said.has(`${w}s`) || said.has(w.replace(/s$/, ''))).length;
  // Numbers (times, amounts) must match exactly.
  if (mine.some(w => /^\d+$/.test(w) && !said.has(w))) return false;
  return hit / mine.length >= 0.75;
}

export function parseModelTodos(
  reply: string,
  transcript: string,
  now = new Date(),
  defaultDay?: number,
): TodoDraft[] | null {
  const lines = reply
    .split('\n')
    .map(l => l.match(/^\s*(?:[-*•]|\d+[.)])\s+(?:\[[ x]?\]\s*)?(.+)$/i)?.[1]?.replace(/\*\*/g, '').trim())
    .filter((l): l is string => !!l);
  if (!lines.length || lines.some(l => !groundedIn(l, transcript))) return null;
  const drafts = lines.map(l => toDraft(l, now, defaultDay)).filter((d): d is TodoDraft => !!d);
  return drafts.length ? dedupe(drafts) : null;
}

const TODO_PROMPT =
  'You turn a spoken note into a to-do list. Write one line per task, each starting with "- ". ' +
  'Keep the speaker\'s own words, names and times. Do not add tasks, advice or anything that was not said. ' +
  'Leave out small talk and anything the speaker took back. Write only the list.';

/**
 * The note as to-dos: the model's list when one is loaded and it stuck to
 * what was said, else the rules.
 */
export async function todosFromNote(
  transcript: string,
  llm: TodoLlm | null,
  opts: { now?: Date; timeoutMs?: number; defaultDay?: number } = {},
): Promise<TodoDraft[]> {
  const now = opts.now ?? new Date();
  const ruled = splitIntoTodos(transcript, now, opts.defaultDay);
  // Short, clear notes don't need a model; very long ones would take too long.
  const count = words(transcript).length;
  if (!llm?.isLoaded() || count < 15 || count > 450) return ruled;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<null>(resolve => {
      timer = setTimeout(() => {
        llm.stop().catch(() => {});
        resolve(null);
      }, opts.timeoutMs ?? 25000);
    });
    const reply = await Promise.race([
      llm.generate(
        [
          { role: 'system', content: TODO_PROMPT },
          { role: 'user', content: transcript },
        ],
        320,
      ),
      timeout,
    ]);
    const smart = reply ? parseModelTodos(reply, transcript, now, opts.defaultDay) : null;
    // A much shorter list means it dropped things: losing a task is worse
    // than an untidy one.
    if (smart && smart.length * 2 >= ruled.length) return smart;
  } catch {
    // Busy or failed: the rules are enough.
  } finally {
    if (timer) clearTimeout(timer);
  }
  return ruled;
}

// ---------------------------------------------------------------- asked in chat

export type TodoRequest =
  | { kind: 'show'; tomorrow: boolean }
  | { kind: 'add'; note: string; tomorrow?: boolean }
  | { kind: 'done'; title: string };

const LIST = '(?:to[- ]?dos?|task)(?: ?list)?';
/** "Add milk to my list": there is only one list to put it on. */
const SHOPPING = '(?:shopping|grocery|groceries|buying)[- ]?list';

export function parseTodoRequest(prompt: string): TodoRequest | null {
  const p = prompt.trim().replace(/[.?!]+$/, '');
  const item = p.match(new RegExp(`^(?:please )?(?:add|put|note|write) ([\\s\\S]+?) (?:to|on|in|into|down on) (?:my |the |our )?(?:(${SHOPPING})|list)$`, 'i'));
  if (item && !/^(?:this|that|it|these|those|them)$/i.test(item[1])) {
    // "Milk" on a shopping list is something to buy.
    return { kind: 'add', note: item[2] && !startsTask(item[1]) ? `buy ${item[1].trim()}` : item[1].trim() };
  }
  const m =
    p.match(new RegExp(`^(?:please )?(?:add|put) ([\\s\\S]+?) (?:to|on|in|into) (?:my |the |today['’]?s )?${LIST}$`, 'i')) ??
    p.match(
      new RegExp(
        `^(?:please )?(?:(?:make|create|write|add|turn|convert)\\b[^:\\n]{0,40}?)?(?:a |my |the )?(?:to[- ]?do(?: ?list)?|task list)(?: (?:for|from) (?:me|today|this|the day|my day))?\\s*[:\\n]\\s*([\\s\\S]+)$`,
        'i',
      ),
    ) ??
    p.match(new RegExp(`^(?:make|turn|convert) (?:this )?(?:in)?to a ${LIST}[,\\s]+([\\s\\S]{8,})$`, 'i'));
  if (m) return { kind: 'add', note: m[1].trim() };

  // Spoken, so without a colon: "make a to-do list, call the bank, buy milk".
  const said = p.match(
    new RegExp(
      `^(?:please )?(?:(?:make|create|start|write)(?: me)? (?:a |my )|(?:add|put)(?: this| these)? (?:to|on|in) (?:my |the ))${LIST}(?: for (?:me|today|the day|(tomorrow)))?[\\s,.:]+([\\s\\S]+)$`,
      'i',
    ),
  );
  if (said && startsTask(said[2])) {
    return { kind: 'add', note: said[2].trim(), ...(said[1] ? { tomorrow: true } : {}) };
  }

  const done =
    p.match(new RegExp(`^(?:mark|tick off|check off|cross off) (.+?)(?: (?:as )?(?:done|complete|completed|finished))?(?: (?:on|from|off|in) my ${LIST})?$`, 'i'));
  if (done && !/\b(?:read|unread|message|notification)s?\b/i.test(p)) return { kind: 'done', title: done[1].trim() };

  if (
    new RegExp(
      `^(?:(?:show|open|see|read|check|give)(?: me)?|what(?:['’]?s| is| are)?(?: left)?(?: on| in)?)?\\s*(?:my |the |today['’]?s |tomorrow['’]?s )?(?:to[- ]?dos?(?: ?list)?|task list|tasks for (?:today|tomorrow))(?: (?:for )?(?:today|tomorrow))?$`,
      'i',
    ).test(p) ||
    new RegExp(`^(?:show(?: me)?|open|see|read(?: me)?|check|what(?:['’]?s| is)(?: left)? on) my (?:${SHOPPING}|list)(?: (?:for )?(?:today|tomorrow))?$`, 'i').test(p)
  ) {
    return { kind: 'show', tomorrow: /\btomorrow\b/i.test(p) };
  }
  return null;
}
