/**
 * Questions about the world ("how tall is Everest", "who wrote the Ramayana"):
 * how to tell them from questions about the user or the phone, what to look
 * up, and which parts of the pages found answer them.
 */
import { webWords } from '../agent/AppSearch';
import type { ChatMessage } from '../types/ui';

const HELLO = /^(?:(?:hey|hi|hello|ok|okay|so|and|also|but|well|please|btw|by\s+the\s+way|dex)[\s,]+)+/i;
const LEAD =
  /^(?:(?:can|could|would|will)\s+you\s+)?(?:please\s+)?(?:(?:tell|let)\s+me(?:\s+know)?|do\s+you\s+know|i\s+(?:want|need|would\s+like|['’]d\s+like)\s+to\s+know|find\s+out|explain\s+to\s+me)\s+(?=\S+\s*\S)/i;

/** The question itself, without "can you tell me" and "please". */
export function bareQuestion(prompt: string): string {
  return prompt
    .trim()
    .replace(HELLO, '')
    .replace(LEAD, '')
    .replace(/^about\s+/i, '')
    .replace(/[\s,]+(?:please|dex|bro|buddy|da|yaar)[\s.!?]*$/i, '')
    .trim();
}

const ASKS =
  /^(?:(?:who|what|which|whose|when|where|why|how)(?:['’]?s)?\b\s+\S|(?:is|are|was|were|did|does|do|has|have|had|can)\s+\S+\s+\S|(?:explain|define|describe)\s+\S)/i;
/** "Capital of France", "Virat Kohli age", "longest river in the world". */
const ASKS_BARE = [
  /^(?:the\s+)?(?:capital|population|currency|president|prime\s+minister|chief\s+minister|founder|ceo|owner|inventor|author|director|height|age|area|size|length|depth|distance|weight|speed|history|meaning|definition|full\s*form|national\s+\w+|boiling\s+point|melting\s+point|difference|causes?|symptoms?|birthday|birth\s+place|religion|official\s+language)\s+(?:of|between|from|in)\s+\S/i,
  /^\S.*\s(?:full\s*form|meaning|definition|population|capital|height|age|date\s+of\s+birth|net\s+worth|history|biography)\s*\??$/i,
  /^(?:the\s+)?(?:first|\w{3,}est|most\s+\w+)\s+.+\b(?:in|on|of)\s+(?:the\s+)?\S/i,
];

/** About the person asking, or about something said before: not for looking up. */
const OWN = /\b(?:i|i['’]m|i['’]ve|me|my|mine|myself|we|us|our|ours|you|your|yours|u|ur)\b/i;
const POINTS = /\b(?:he|she|him|her|his|hers|they|them|their|theirs|this|these|those|here|above|below|earlier|same|other\s+one|next\s+one)\b|\b(?:it|its|that)\b/i;
/** Ways of saying "it" and "that" that point at nothing. */
const LOOSE = /\bthis\s+year\b|\b(?:does|did|will|would)\s+it\s+take\b|\bis\s+it\s+(?:true|possible|legal|safe|healthy)\b|\bit\s+called\b|(?<=\b(?:the|an?|\w+est)\s+[\w-]+\s+)that\s+(?=\w)/gi;

/** Things on this phone, in the house, or of this day. */
const HERE =
  /\b(?:messages?|texts?|texted|sms|chats?|calls?|called|missed|unread|notifications?|calendar|meetings?|appointments?|reminders?|alarms?|timers?|to-?dos?|to-?do\s+list|tasks?|schedule|agenda|plans?|battery|storage|screen|screenshots?|gallery|photos?|pictures?|pics?|files?|folders?|downloads?|apps?|installed|contacts?|otp|passwords?|bills?|expenses?|spent|spending|balance|payments?|paid|bank\s+account|volume|brightness|wi-?fi|bluetooth|hotspot|torch|flashlight|playing|clipboard|settings?|ringtone|today|tomorrow|tonight|yesterday|nearby|nearest|near\s+by|closest)\b|\b(?:the|a)\s+(?:phone|mobile|tablet|tab|tv|ac|car|door|room|fan|lights?)\b|\bnext\s+(?:week|month|mon|tue|wed|thu|fri|sat|sun)/i;
/** Wants a view, a piece of writing, steps or a sum: the AI's own work. */
const OWN_WORK =
  /\b(?:should|best|better|worth|good|nice|cool|funny|ideas?|suggest\w*|recommend\w*|advice|tips?|joke|riddle|poem|story|song|essay|lyrics|recipe|write|writing|code|coding|function|script|regex|formula|translate|rewrite|rephrase|summari[sz]e|sentence|paragraph|spell|spelled|pronounce|synonyms?|antonyms?|rhymes?|opinion|favou?rite|percent|plus|minus|divided|multiplied|if)\b|[%+*/=]\s*\d|^(?:what|how)\s+(?:about|to|else|next|can|could|would|now|up)\b|^(?:what|how|why)['’]?s?\s+(?:up|new|not|so)\b|\b(?:days?|weeks?|months?|hours?|minutes?)\s+(?:until|till|to|left|before|since|from)\b/i;
const SWITCH = /^(?:is|are)\s+(?:the\s+)?\S+(?:\s+\S+)?\s+(?:on|off|open|closed|locked|charging|charged|connected|running|working|ready|full|empty|free|busy|online|there|home|up|done)\s*\??$/i;

const EMPTY =
  /^(?:who|what|which|whose|when|where|why|how|is|are|was|were|did|does|do|has|have|had|can|the|a|an|of|in|on|at|for|to|about|many|much|tall|old|far|big|long|explain|define|describe|name|time|date|day|thing|things|one|ones|happening|happened|going|wrong|matter|problem|there|not|yes|no|ok)$/i;

/** A question about the world, which can be looked up. */
export function asksFact(prompt: string): boolean {
  const q = bareQuestion(prompt);
  const words = q.split(/\s+/);
  const about = /\b(?:tell\s+me|know)\s+about\s+\S/i.test(prompt);
  if ((words.length < 2 && !about) || words.length > 22 || /\n|https?:/i.test(q)) return false;
  if (!about && !ASKS.test(q) && !ASKS_BARE.some(re => re.test(q))) return false;
  const loose = q.replace(LOOSE, ' ');
  if (OWN.test(loose) || POINTS.test(loose) || HERE.test(q) || OWN_WORK.test(q) || SWITCH.test(q)) return false;
  return words.some(w => {
    const bare = w.replace(/[^\p{L}\p{N}-]/gu, '');
    return bare.length > 1 && !EMPTY.test(bare);
  });
}

const LOOK_FOR =
  /^(?:(?:can|could|would|will)\s+you\s+)?(?:please\s+)?(?:i\s+(?:want|need)\s+to\s+)?((?:search|google|browse)(?:\s+(?:up|for|about))*|(?:check|look)(?:\s+(?:up|for|about))+|(?:find|get|give|show)\s+(?:me\s+)?(?:out\s+)?(?:(?:some|more|the|all)\s+)*(?:(?:details?|info(?:rmation)?)\s+(?:about|on|of|for)|about))\s+(.+)$/i;
/** Looked for on the phone or in the text at hand, or no thing at all. */
const NOT_A_THING =
  /\b(?:updates?|errors?|bugs?|mistakes?|typos?|spelling|grammar|virus(?:es)?|malware|signals?|networks?|internet|devices?|songs?|music|videos?|something|anything|more|numbers?|emails?|mails?|address|name)\b|^(?:if|whether|that|what|who|when|where|how|why|in|on|at|to)\b/i;

/** "Check for Virat Kohli", "search black holes": the thing to look up, or null when it is something here. */
export function lookFor(prompt: string): string | null {
  const m = prompt.trim().replace(HELLO, '').match(LOOK_FOR);
  if (!m) return null;
  const what = m[2].replace(/\s+(?:please|(?:in|on|from)\s+(?:the\s+)?(?:web|internet|net|google))\s*$/i, '').replace(/[\s.!?]+$/, '').trim();
  const words = what.split(/\s+/);
  if (words.length > 10 || !/\p{L}{2}/u.test(what) || /\n|https?:/i.test(what)) return null;
  if (OWN.test(what) || POINTS.test(what) || HERE.test(what) || NOT_A_THING.test(what)) return null;
  return OWN_WORK.test(what) && !/^(?:search|google|browse)/i.test(m[1]) ? null : what;
}

const SMALL_TALK =
  /^(?:hi+|hey+|hello|yo|ok(?:ay)?|thanks?|thank\s+you|good\s+(?:morning|night|evening|afternoon)|bye|yes|no|yeah|nope|sure|great|nice|cool|wow|lol|h+m+|stop|continue|go\s+on|more|again|sorry)(?:[\s,]+(?:dex|bro|buddy|there|so\s+much|a\s+lot|please|that['’]?s\s+(?:good|great|nice|all)))*[\s.!?]*$/i;
const WRITING = /\b(?:write|rewrite|rephrase|translate|summari[sz]e|poem|essay|joke|riddle|code|script|regex|story)\b|\d\s*[%+*/=x-]\s*\d/i;

/** With the globe on, everything goes to the web but small talk, what is the user's own, and writing. */
export function forTheWeb(prompt: string): boolean {
  const q = bareQuestion(prompt.trim().replace(/^(?:(?:can|could|would|will)\s+you\s+)?(?:please\s+)?(?:(?:show|tell|give|find|get)\s+me\s+)?/i, ''));
  if (SMALL_TALK.test(prompt.trim()) || SMALL_TALK.test(q) || WRITING.test(q) || !asked(q).length) return false;
  return !/\b(?:my|mine|our|ours|you|your|yours|u|ur)\b/i.test(q) && !POINTS.test(q.replace(LOOSE, ' ').replace(/\b(?:this|these)\s+(?:week|month|season|days|time)\b/gi, ' '));
}

const SOMEONE = /\b(?:he|she|him|his|hers|her)\b/i;
const THING = /\b(?:it|its)\b/i;
const OF_THEM =
  /^(?:(?:and|also|what\s+about|how\s+about|all|total|full|list|details?|info(?:rmation)?|of|the|current|latest|recent|search|check|look|up|for|google|show|give|get|me|about)\s+)*(?:his|her|its)\s+\p{L}/iu;
/** Somebody's own number or home: never for the web. */
const PRIVATE = /\b(?:phone|mobile|contact|whatsapp|email|address)\b|\bnumber\b(?!\s+of)/i;
const SMALL =
  /^(?:he|she|him|his|hers|her|it|its|all|total|full|list|details?|info|information|of|the|a|an|and|also|current|currently|latest|recent|now|so|far|till|until|date|many|much|number|how|what|whats|who|whos|when|where|which|why|is|are|was|were|did|does|do|has|have|had|any|me|show|give|get|tell|check|search|look|up|for|google|about|old|tall|please)$/i;

/** Who or what a question was about: "who is Virat Kohli" → "Virat Kohli". */
function subjectOf(text: string): string | null {
  const looked = webWords(text) ?? lookFor(text);
  const q = bareQuestion(text).replace(/[?.!\s]+$/, '');
  const m =
    looked ??
    (!asksFact(text)
      ? null
      : /\b(?:did|does)\b/i.test(q)
        ? q.match(/\b(?:did|does)\s+((?:\p{Lu}[\p{L}.'’-]*(?:\s+|$))+)/u)?.[1]
        : (q.match(/^(?:who|what|where|when|how\s+\w+)(?:['’]?s|\s+(?:is|was|are|were))\s+(.+?)(?:\s+(?:born|from|living|married|doing|now))*$/i)?.[1] ??
          q.match(/^(.+?)(?:['’]s)?\s+(?:age|height|net\s+worth|biography|history|date\s+of\s+birth)$/i)?.[1] ??
          (/\b(?:tell\s+me|know)\s+about\s/i.test(text) ? q : null)));
  const who = m?.trim().replace(/(?:['’]s)$/, '');
  return who && who.split(/\s+/).length <= 6 ? who : null;
}

export interface Meant {
  /** The question with the name in it. */
  prompt: string;
  /** What to search for. */
  look: string;
  who: string;
}

/** "All of his centuries", after "check for Virat Kohli": the question with his name in it. */
export function whoIsMeant(prompt: string, history: ChatMessage[]): Meant | null {
  const q = bareQuestion(prompt);
  const loose = q.replace(LOOSE, ' ');
  const person = SOMEONE.test(loose);
  if (!person && !THING.test(loose)) return null;
  const asks = ASKS.test(q) || OF_THEM.test(q) || LEAD.test(prompt.trim().replace(HELLO, ''));
  const rest = q.replace(/^(?:(?:and|also|(?:what|how)\s+about)\s+)+/i, '');
  if (!asks || q.split(/\s+/).length > 22 || OWN.test(loose) || HERE.test(q) || OWN_WORK.test(rest) || SWITCH.test(q) || PRIVATE.test(q)) return null;
  // The last thing the user named; questions that only say "his" are about the same one.
  let who: string | null = null;
  for (let i = history.length - 1; i >= 0 && !who; i -= 1) {
    const m = history[i];
    if (m.role !== 'user') continue;
    if (m.attachments?.length) return null;
    who = subjectOf(m.text);
    // "It" can be anything: only what was just looked up.
    if (!person && !(who && history[i + 1]?.sources?.length)) return null;
    if (!who && !SOMEONE.test(m.text)) return null;
  }
  if (!who) return null;
  const name = who;
  const told = q.replace(person ? SOMEONE : THING, (w, at: number, all: string) =>
    /^(?:his|hers|its)$/i.test(w) || (/^her$/i.test(w) && /^\s+\p{L}/u.test(all.slice(at + w.length))) ? `${name}’s` : name,
  );
  const more = q.replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter(w => w && !SMALL.test(w));
  return { prompt: told, look: [name, ...more].join(' ').slice(0, 160), who };
}

/** "What is the college?", "who is the sender": something in this chat, not the world. */
const DEFINITE = /^(?:who|what|which|when|where|how\s+\w+)(?:['’]?s|\s+(?:is|are|was|were|does|did))?\s+(?:the|there)\s+(?:\S+\s*){1,3}\??$/i;

const saysOnlyThe = (q: string): boolean => DEFINITE.test(bareQuestion(q)) && !/\b(?:of|in|on|between|for)\s+\S/i.test(q);

/**
 * The question may be about what this chat holds of the user. After a file
 * Dex found on the phone: when it uses a word of that file, or of what was
 * said about it. After a photo, messages or payments: "what is the total".
 */
export function mayBeAboutChat(prompt: string, history: ChatMessage[], personal: Set<number>): boolean {
  const file = new Set<string>();
  const inFile = (q: string) => asked(q).some(w => file.has(w));
  let started = false;
  let world = false;
  for (const m of history) {
    const found = m.attachments?.filter(a => a.staysHere) ?? [];
    if (found.length) started = true;
    if (!started) continue;
    found.forEach(a => wordsIn(`${a.name} ${a.text ?? ''}`).forEach(w => file.add(w)));
    // Another question in between, and its answer, are not about the file.
    if (m.role === 'user') world = !found.length && asksFact(m.text) && !saysOnlyThe(m.text) && !inFile(m.text);
    if (!world) wordsIn(m.text).forEach(w => file.add(w));
  }
  if (inFile(prompt) || (started && saysOnlyThe(prompt))) return true;
  const recent = history.slice(-4);
  const near = recent.some((m, i) => m.attachments?.length || personal.has(history.length - recent.length + i));
  return near && saysOnlyThe(prompt);
}

const QUESTION_WORDS =
  /^(?:explain|define|describe|(?:what|who|whose|where|when|which|why|how)(?:['’]?s)?(?:\s+(?:tall|old|far|big|deep|long|high|many|much|fast|heavy|large|hot|cold|wide)(?=\s))?(?:\s+(?:is|are|was|were|did|does|do|causes|has|have|had))?|(?:is|are|was|were|did|does|do|has|have|had|can)|full\s*form\s+of|(?:the\s+)?(?:meaning|definition)\s+of)\s+(?:(?:the|a|an)\s+)?/i;

/** What to search the encyclopedia for: the question without its question words. */
export function factQuery(prompt: string): string {
  const q = bareQuestion(prompt).replace(/[?!.]+$/, '').replace(/\s+/g, ' ').trim();
  // Why and how something is: the whole question finds the page about that.
  if (/^(?:why|how\s+(?:do|does|did))\b/i.test(q)) return q.slice(0, 160);
  if (/^how\s+far\b/i.test(q)) return `${q.replace(/^how\s+far\s+(?:is|are)\s+/i, '')} distance`.slice(0, 160);
  const bare = q.replace(QUESTION_WORDS, '').replace(/\s+(?:mean|full\s*form|meaning|definition|there)$/i, '').trim();
  return (bare.length > 1 ? bare : q).slice(0, 160);
}

// ---------------------------------------------------------------------------
// The pages found

export interface FactPage {
  title: string;
  url: string;
  text: string;
  image?: string;
}

/** One request: the pages found, how each begins, its address and its photo. */
export const wikiSearchUrl = (query: string): string =>
  'https://en.wikipedia.org/w/api.php?action=query&format=json&utf8=1&redirects=1&generator=search&gsrlimit=5' +
  `&gsrsearch=${encodeURIComponent(query)}&prop=extracts%7Cpageimages%7Cinfo%7Cpageprops&exintro=1&explaintext=1&exlimit=max` +
  '&piprop=thumbnail&pithumbsize=640&pilimit=max&inprop=url&ppprop=disambiguation';

/** Pages of a Wikipedia search with how each begins, in the order found. */
export function parseWikiPages(json: unknown): FactPage[] {
  const pages = (json as {
    query?: { pages?: Record<string, { title?: string; index?: number; extract?: string; fullurl?: string; thumbnail?: { source?: string }; pageprops?: { disambiguation?: string } }> };
  })?.query?.pages;
  return Object.values(pages ?? {})
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .filter(p => p.title && p.extract?.trim() && p.pageprops?.disambiguation === undefined)
    .map(p => ({
      title: p.title!,
      url: p.fullurl ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title!.replace(/ /g, '_'))}`,
      text: p.extract!.trim(),
      image: p.thumbnail?.source,
    }));
}

const FILLER = new Set(
  ('what whats when where which who whom whose why how the and for from with that are was were does did can could has have had much many any some there about into out over ' +
    'tell show give know get make made mean meaning name called tall old far big long high deep there full form definition explain define describe work works').split(' '),
);
const stem = (w: string) => w.replace(/(?<=\p{L}{3})(?:s|es)$/u, '');
const wordsIn = (t: string): string[] => (t.toLowerCase().replace(/['’]/g, '').match(/[\p{L}\p{N}]{2,}/gu) ?? []).map(stem);
const asked = (q: string): string[] => [...new Set(wordsIn(q).filter(w => !FILLER.has(w)))];
/** "How far", "how tall": the word pages use for it. */
const MEASURE: Array<[RegExp, string]> = [
  [/\bhow\s+far\b/i, 'distance'],
  [/\bhow\s+(?:tall|high)\b/i, 'height'],
  [/\bhow\s+(?:big|large)\b/i, 'area'],
  [/\bhow\s+long\b/i, 'length'],
  [/\bhow\s+deep\b/i, 'depth'],
  [/\bhow\s+heavy\b/i, 'mass'],
  [/\bhow\s+fast\b/i, 'speed'],
  [/\bhow\s+(?:hot|cold)\b/i, 'temperature'],
  [/\bhow\s+old\b|\bage\b/i, 'born'],
];
const measure = (q: string): string | undefined => MEASURE.find(([re]) => re.test(q))?.[1];

/** How well a page fits: the question's words in its title and beginning, and nothing odd in the title. */
function fit(page: FactPage, want: string[], place: number): number {
  const title = wordsIn(page.title);
  const text = new Set(wordsIn(page.text));
  const inTitle = want.filter(w => title.includes(w)).length;
  const inText = want.filter(w => text.has(w)).length;
  const extra = title.filter(w => !want.includes(w) && !FILLER.has(w) && !/^(?:list|of|by|in|on|at|to|or)$/.test(w)).length;
  // "List of international cricket centuries by Virat Kohli": about exactly this.
  const whole = want.length > 2 && inTitle === want.length ? 0.35 : 0;
  // "Ramayana (2026 film)", when no film was asked for.
  const other = /\((?!.*\b(?:india|country|city|state|planet)\b)[^)]+\)$/i.test(page.title) && wordsIn(page.title.replace(/^.*\(/, '')).every(w => !want.includes(w));
  return whole + (inTitle * 1.5 + inText) / want.length + (extra ? 0 : 0.25) - Math.min(extra, 4) * 0.2 - place * 0.12 - (other ? 0.4 : 0);
}

/** The pages that are about the question, the best first. */
export function bestPages(prompt: string, pages: FactPage[]): FactPage[] {
  const want = asked(prompt);
  if (!want.length) return [];
  return pages
    .map((page, i) => {
      const all = new Set([...wordsIn(page.title), ...wordsIn(page.text)]);
      return { page, score: fit(page, want, i), has: want.filter(w => all.has(w)).length };
    })
    // Half of what is asked about has to be in it.
    .filter(x => x.has >= Math.ceil(want.length / 2))
    .sort((a, b) => b.score - a.score)
    .map(x => x.page);
}

const sentences = (t: string): string[] =>
  t
    .replace(/\n+/g, ' ')
    .match(/[^.!?]+(?:[.!?](?!\s+\p{Lu}|\s*$)[^.!?]*)*[.!?]*/gu)
    ?.map(s => s.trim())
    .filter(s => s.length > 1) ?? [];

const FIGURES = /\b(?:how\s+(?:tall|old|far|big|deep|long|high|many|much|fast|heavy|large|hot|cold|wide)|when|what\s+year|population|height|age|distance|speed|date|born|died|number)\b/i;

/** The sentences of a page that tell most about the question, in their order, after its first one. */
export function partFor(prompt: string, page: FactPage, max: number): string {
  const all = sentences(page.text);
  const noun = measure(prompt);
  const want = [...asked(prompt), ...(noun ? [noun] : [])];
  const title = wordsIn(page.title);
  const figures = FIGURES.test(prompt);
  const score = all.map(s => {
    const has = new Set(wordsIn(s));
    // What the page is about is in every sentence: the rest of the question counts more.
    const hit = want.reduce((n, w) => n + (has.has(w) ? (title.includes(w) ? 0.4 : 1) : 0), 0);
    return hit + (figures && /\d/.test(s) ? 0.5 : 0);
  });
  const inTurn = [0, ...all.map((_, i) => i).filter(i => i > 0).sort((a, b) => score[b] - score[a] || a - b)];
  const keep: number[] = [];
  let used = 0;
  for (const i of inTurn) {
    if (all[i] === undefined || used + all[i].length > max) continue;
    keep.push(i);
    used += all[i].length + 1;
  }
  if (!keep.length) return `${page.text.slice(0, max).trimEnd()}…`;
  return keep.sort((a, b) => a - b).map(i => all[i]).join(' ');
}

const MONTH = 'January|February|March|April|May|June|July|August|September|October|November|December';
/** "How old is she": worked out here from the day of birth, as a small AI gets sums wrong. */
export function ageFrom(prompt: string, page: FactPage | undefined, now = new Date()): string | null {
  if (!page || measure(prompt) !== 'born') return null;
  const start = page.text.slice(0, 600);
  // Someone who has died has two dates.
  if (/\d{4}\s*[–-]\s*(?:\d{1,2}\s+)?(?:\w+\s+)?(?:\d{1,2},\s*)?\d{4}/.test(start.slice(0, 200))) return null;
  const m = start.match(new RegExp(`\\bborn\\s+(?:[^)]{0,60}?\\b)?(?:(\\d{1,2})\\s+(${MONTH})|(${MONTH})\\s+(\\d{1,2}),?)\\s+(\\d{4})`, 'i'));
  if (!m) return null;
  const month = MONTH.split('|').findIndex(x => x.toLowerCase() === (m[2] ?? m[3]).toLowerCase());
  const day = Number(m[1] ?? m[4]);
  const age = now.getFullYear() - Number(m[5]) - (now.getMonth() < month || (now.getMonth() === month && now.getDate() < day) ? 1 : 0);
  return age >= 0 && age < 120 ? `${page.title} is ${age} years old (born ${day} ${MONTH.split('|')[month]} ${m[5]}).` : null;
}

/** The best parts of up to three pages, numbered like the sources. */
export const factText = (prompt: string, pages: FactPage[], answer?: string): string =>
  [answer ?? '', ...pages.slice(0, 3).map((p, i) => `[${i + 1}] ${p.title}: ${partFor(prompt, p, i === 0 ? 1100 : 500)}`)].filter(Boolean).join('\n');

/** What the AI answers from. */
export function factsForModel(prompt: string, pages: FactPage[], answer?: string): string {
  const text = factText(prompt, pages, answer);
  // The question comes last: a small AI follows what it read last.
  return `Looked up just now:
${text}

Answer this in one to three short sentences: ${prompt}
Use the names, numbers and dates in the text above, not your memory, and end with the number of the text used, like [1].`;
}

/** The AI said the pages don't answer it. */
export const saysNotFound = (reply: string): boolean =>
  /^[^.]{0,80}\b(?:(?:do|does|did)\s*(?:not|n['’]t)|doesn['’]?t|don['’]?t|no)\s+(?:\w+\s+){0,2}(?:answer|mention|provide|contain|say|specify|include|state|give|information)\b/i.test(reply.trim());

const A_QUESTION = /^(?:who|what|which|whose|when|where|why|how|is|are|was|were|do|does|did|can|could|should|will|explain|define|describe|meaning|difference)\b/i;
/** To Dex or about the user: Google can't know. */
const TO_DEX = /\b(?:my|mine|we|our|you|your|yours|u|ur|dex)\b/i;

/** The words for the "Google it" button under a reply, or null when the question isn't one for the web. */
export function googleWords(question: Pick<ChatMessage, 'text' | 'attachments'> | undefined, reply: Pick<ChatMessage, 'toolCalls' | 'sources'>, isPersonal: (tool: string) => boolean, before: ChatMessage[] = []): string | null {
  if (!question?.text || question.attachments?.length || reply.toolCalls?.some(t => isPersonal(t.toolName))) return null;
  const did = reply.toolCalls?.some(t => t.status === 'success' && !/^(?:web_search|summarize_chat|needle_pick)$/.test(t.toolName));
  const named = did && !reply.sources?.length ? null : webWords(question.text) ?? lookFor(question.text) ?? whoIsMeant(question.text, before)?.prompt;
  if (named) return named.slice(0, 200);
  const q = bareQuestion(question.text).replace(/\s+/g, ' ').slice(0, 200);
  if (q.length < 3 || /https?:/i.test(q)) return null;
  if (reply.sources?.length || asksFact(q)) return q;
  if (did) return null;
  const asks = A_QUESTION.test(q) || (/\?\s*$/.test(question.text) && q.split(' ').length > 2);
  return asks && q.split(' ').length > 1 && !TO_DEX.test(q) && !HERE.test(q) && !SWITCH.test(q) && !POINTS.test(q.replace(LOOSE, ' ')) ? q : null;
}

/** Goes above a reply that nobody looked up. */
export const notChecked = (why: string): string => `_Not checked online: ${why}. It may be wrong._\n\n`;
