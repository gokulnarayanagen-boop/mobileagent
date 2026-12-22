/**
 * Puts right what the microphone got slightly wrong. "Cybertimer for ten
 * minutes" is a timer, and "open Swidi" is Swiggy, because nothing else Dex
 * does, and no other app here, sounds like that.
 *
 * Only a sentence that makes no sense as heard is touched, and only when the
 * mended one does. A person found by sound is remembered as a guess, so
 * nothing is sent to them, and no call made, without the user's tap.
 */
import { matchAppName } from '../agent/AppNames';
import { parseQuickActionIntent } from '../agent/LocalAnswers';
import { nameKey, parseCallRequest, parseMessageRequest, relationAliases } from '../agent/MessageRequest';
import { tidyRequest } from '../agent/Normalize';
import { soundDistance, sounds, soundsLike } from '../agent/SoundAlike';
import { understands } from '../agent/Understand';

/** The names on this phone. They stay on it. */
export interface KnownNames {
  apps: string[];
  people: string[];
}

// ------------------------------------------------- people found by sound

const GUESS_LASTS_MS = 3 * 60000;
const guesses = new Map<string, number>();

/** This name was worked out from a sound, a moment ago: check before acting on it. */
export function wasGuessed(name: string, now = Date.now()): boolean {
  const words = (n: string) => n.toLowerCase().split(/\s+/).filter(Boolean);
  const asked = words(name);
  for (const [guess, at] of guesses) {
    if (now - at >= GUESS_LASTS_MS) guesses.delete(guess);
    else if (words(guess).some(w => asked.includes(w))) return true;
  }
  return false;
}

// --------------------------------------------------------- what is said

/** Asked of the web or the model, so no reader claims them, but clear all the same. */
const ALSO_CLEAR =
  /^(?:what|how|will|is|tell|show|check|do|does|should)\b.*\b(?:weather|rain(?:ing)?|forecast|temperature|umbrella)\b|^(?:weather|forecast|temperature)(?:\s+(?!to\b|or\b|you\b|i\b|he\b|she\b|they\b|we\b|it\b)\S+){0,4}$|^summari[sz]e\s+(?:this|the|my)\b|^what\b.*\bon\s+my\s+screen\b|^(?:gold|petrol|silver)\s+(?:rate|price)\b/i;

/** Words that open a request a microphone often gets wrong, with what they were. */
const MISHEARD: Array<[RegExp, string]> = [
  [/^(?:go|cool|goal|col+|coal|hall|kol|called|calling|paul|tall|core)[,.]?\s+(?=\S)/i, 'call '],
  [/^(?:call|go|cool)\s+you[,.]?\s+(?=[a-z])/i, 'call you'],
  [/^(?!(?:stop|cancel|pause|resume|delete|clear|show|open|check|how|what|is|add)\b)(?:\S+\s+){0,2}?(?:a\s+)?\S*timer\b(?:\s+(?:for|of))?/i, 'set a timer for'],
  [/\b(?:a|the)\s+time\s+(?:of|for)\s+(?=(?:\d+|\w+)\s+(?:seconds?|minutes?|hours?)\b)/i, 'a timer for '],
  [/^(?!(?:stop|cancel|pause|snooze|delete|clear|show|open|check|how|what|is|turn|switch|dismiss)\b)(?:\S+\s+){0,2}?(?:an?|the|and|in)\s+(?:alarm|a\s+lamp|the\s+lamp|lamb)\s+(?=for\b|at\b)/i, 'set an alarm '],
  [/^(?:wait|way|work|week|weak|make|wakes?|waiting|bake|vague|with|walk|woke)\b(?:\s+for)?(?:\s+(?:me|my|be|knee))?(?:\s+(?:up|about|but|a\s*bout|of))?\s+(?:at\s+|@\s*)?(?=\d|half|quarter)/i, 'wake me up at '],
  [/^(?:dot|that|work|both|bot|watt|but|what\s+does|walking)(?:\s+is|['’]s)\s+/i, 'what is '],
  [/(?<=\b(?:the|is|what|check|show|today['’]?s|tomorrow['’]?s)\s)(?:waiter|whether|wetter|leather|feather|vedder|vether|bether)\b|^(?:waiter|whether|wetter|leather|feather|vedder|vether|bether)(?=\s+(?:today|tomorrow|tonight|now|in|forecast|report)\b)/i, 'weather'],
  [/\b(?:100|hundred|unreacted|unrated|on\s*red|and\s*read|unbeach|in\s*red|unready|own\s*red|an\s*red|unrest|unlit|under|unwed|undread)\s+(?=mess|may\b)/i, 'unread '],
  [/\bmay\s+(?:see|say)\s+you\w*/i, 'messages'],
  [/^(?:summary['’]?s?|summaries|some\s*rise|samaras|summarised|summer\s*ice|submarines?|some\s+arise|samurais?)\s+(?:of\s+)?(?=(?:this|the|his)\s)/i, 'summarise '],
  [/^(summari[sz]e)\s+(?:this|the|his)\s+(?:pace|paid|pays|peach|pays|bage|beach|age|patch|bag)$/i, '$1 this page'],
  [/^(?!(?:open|show|delete|find|send|share|edit)\b)(?:\S+\s+){0,3}screen\s?shots?$/i, 'take a screenshot'],
  [/^(?:who['’]?s|pose|paws|pours?|boss|pass|cause|pulse|post|paul['’]?s|force|house|both|boys|pause)\s+(?:the\s+|a\s+)?(?=(?:music|song|video)$)/i, 'pause the '],
  [/^(?:at|admit|aad|had|and|ad|dad|art|adam|odd)\s+(?=.+\blist$)/i, 'add '],
  [/\b(?:hard\s*(?:split|spot)|hot\s*(?:sport|spark|part|spots|spat)|heart\s*(?:spot|sport)|hots\s*pot|art\s*spot|what\s*spot|hearts?\s*port)\b/i, 'hotspot'],
  [/^(?:don['’]?t|down|done|dawn|tern|turned|torn|turning|on)\s+do\s+not\s+disturb$/i, 'turn on do not disturb'],
  [/^don['’]?t\s+(?:(?:know|own|run|go|want)\s+)?(?:on|own|one|run)\s+(?=(?:the\s+)?(?:hot|tor|tou|wi|blue|flash|mobile|do\s+not))/i, 'turn on '],
  [/^don['’]?t\s+(?:book|walk|\S*(?:f+e?|ve|p|b))\s+(?=(?:the\s+)?(?:hot|tor|tou|wi|blue|flash|mobile|do\s+not))/i, 'turn off '],
  [/^(?:turned|tern|torn|term|done|down|don|dawn|ton|town|done|john|tone)\s+(on|off|of)\b/i, 'turn $1'],
  [/^(turn|switch)\s+of\b/i, '$1 off'],
  [/^((?:turn|switch)\s+(?:on|off))\s+(?:the\s+)?(?:touch|church|porch|taught|torque|torches|coach|tort|dodge|tosh|tot|dorch|torture)$/i, '$1 the torch'],
  [/^((?:turn|switch)\s+(?:on|off))\s+(?:the\s+)?(?:vp|v5|wife(?:y|ie)?|why\s*f\w*|by\s*fi|wi|white?\s*f\w+|y\s*fi|vi\s*fi|wai\s*fai|five)$/i, '$1 Wi-Fi'],
  [/^((?:turn|switch)\s+(?:on|off))\s+(?:the\s+)?blue\s*\w+$/i, '$1 Bluetooth'],
  [/^(?:who|her|how|hour)\s+(?:much|match|mush)\s+(?:did|do|deed|the)\s+(?:i|eye)\s+(?:spend|spent|send|friend|stand)\b/i, 'how much did I spend'],
  [/^(?:open|upon|oben|a\s*pen|opened|opening|hope\s*in|hoping)\s+(?:the\s+|up\s+)?(?=\S)/i, 'open '],
  [/^(?:win|wing|wring|bring|green|grin|king|thing|sing|rink|rings|wink)\s+(?=\S+(?:\s+\S+)?$)/i, 'ring '],
  [/^help\s+(?=\S+(?:\s\S+)?\s+to\b)/i, 'tell '],
  [/^(?:hots?|hearts?|hats?|wads?|what|watt?s?|words?|what['’]?s)[\s-]*(?:app|apps|up|ab)\b[,.]?\s+(?=\S)/i, 'WhatsApp '],
  [/^(?:remain|remained|rewind|reminding|reminds?|remined|we\s*mind|demand)(?:ed)?\s+me\b/i, 'remind me'],
];

/** The words Dex acts on, to compare with what was heard in their place. */
const WORDS = [
  'set a timer for', 'set an alarm for', 'wake me up at', 'remind me to', 'message', 'open', 'turn on', 'turn off', 'what is the', 'weather',
  'unread messages', 'messages', 'torch', 'flashlight', 'hotspot', 'Bluetooth', 'Wi-Fi', 'do not disturb', 'brightness', 'increase the', 'reduce the', 'volume',
  'take a screenshot', 'screenshot', 'pause the music', 'music', 'next song', 'summarise this page', 'to my list', 'battery', 'percentage', 'percent',
  'expenses', 'how much did I spend', 'today', 'tomorrow', 'navigate to', 'find my phone', 'notifications', 'WhatsApp', 'silent', 'vibrate', 'minutes', 'seconds', 'time',
  'what are my plans', 'for tomorrow', 'read my',
];

/** Whole requests that are always said the same way. Compared with all that was heard. */
const FIXED = [
  'summarise this page', 'take a screenshot', 'read my unread messages', 'any new messages', 'any new WhatsApp messages', 'show my notifications', 'pause the music', 'stop the music', 'next song',
  'previous song', 'turn on the torch', 'turn off the torch', 'turn on Wi-Fi', 'turn off Wi-Fi', 'turn on Bluetooth', 'turn off Bluetooth', 'turn on the hotspot', 'turn off the hotspot',
  'turn on do not disturb', 'turn off do not disturb', 'increase the brightness', 'reduce the brightness', 'increase the volume', 'reduce the volume', 'turn the volume up', 'turn the volume down',
  'find my phone', 'how much did I spend today', 'how much did I spend this month', 'what are my plans for today', 'what are my plans for tomorrow', 'what is my battery percentage', 'what is on my screen',
  'put my phone on silent', 'put my phone on vibrate', 'brief me', 'will it rain today', 'will it rain tomorrow', 'what is the weather today', 'what is the weather tomorrow',
];

interface Sense {
  points: 0 | 1 | 2;
  person?: string;
  app?: string;
  /** The app is here, but under a slightly different spelling: "brae" for Brave. */
  loose?: boolean;
}

const label = (a: string) => a.split(/\s*[:|–—-]\s+/)[0].trim();

function knowsPerson(name: string, people: string[]): boolean {
  if (!people.length || relationAliases(name).length > 0) return true;
  const want = name.toLowerCase().split(/\s+/).map(nameKey).filter(Boolean);
  return want.length > 0 && people.some(p => {
    const have = p.split(/\s+/).map(nameKey);
    return want.every(w => have.some(h => h === w || (w.length >= 3 && h.startsWith(w))));
  });
}

function knowsApp(name: string, apps: string[]): boolean {
  if (!apps.length) return true;
  return matchAppName(name, apps.map(a => ({ label: label(a), packageName: a }))) !== null || /^(?:settings|camera|gallery|photos|maps?|clock|calendar|calculator|browser|files|contacts|phone|messages|play\s*store)$/i.test(name);
}

/** Said exactly: "Google Maps", or the "maps" of it. */
function namesApp(name: string, apps: string[]): boolean {
  const same = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const said = same(name);
  return apps.some(a => same(label(a)) === said || label(a).split(/\s+/).some(w => w.length > 2 && same(w) === said));
}

/** "…on my tablet": the rest is the request. */
const ELSEWHERE = /\s+(?:on|in)\s+(?:my\s+|the\s+)?(?:tab(?:let)?|ipad|other\s+phone|laptop)$/i;

/** 2: clear, and whoever or whatever it names is here. 1: clear, but not the name. 0: neither. */
function senseOf(sentence: string, known: KnownNames): Sense {
  const whole = tidyRequest(sentence);
  const p = whole.replace(ELSEWHERE, '');
  const kind = understands(p);
  if (!kind) return { points: ALSO_CLEAR.test(p) ? 2 : 0 };
  if (kind === 'call' || kind === 'message') {
    const to = kind === 'call' ? parseCallRequest(p) : parseMessageRequest(p);
    const person = to?.recipient?.trim();
    if (!person || /^\+?[\d\s-]{3,}$/.test(person)) return { points: 2 };
    return { points: knowsPerson(person, known.people) ? 2 : 1, person };
  }
  if (kind === 'open') {
    const quick = parseQuickActionIntent(p);
    const app = quick?.kind === 'open_app' ? quick.query : undefined;
    if (!app) return { points: 2 };
    // What is installed on the tablet isn't known here, so any name may be right.
    if (p === whole && !knowsApp(app, known.apps)) return { points: 1, app };
    return { points: 2, app, loose: known.apps.length > 0 && !namesApp(app, known.apps) };
  }
  return { points: 2 };
}

/** Short names leave little to go by, so they have to be closer. */
const near = (name: string, long: number, short: number): number => (sounds(name).length >= 6 ? long : short);

/** The sentence with its unknown person or app swapped for the one here that sounds like it. */
function withRealName(sentence: string, sense: Sense, known: KnownNames): string | null {
  const wrong = sense.person ?? sense.app;
  if (!wrong) return null;
  const at = sentence.toLowerCase().indexOf(wrong.toLowerCase());
  if (at < 0) return null;
  const put = (name: string) => sentence.slice(0, at) + name + sentence.slice(at + wrong.length);
  if (sense.app) {
    const hit = soundsLike(wrong, known.apps.map(label), a => a, near(wrong, 0.24, 0.18), 0.05);
    return hit ? put(hit.item) : null;
  }
  // A full name, or the one word of it people use.
  const names = known.people.flatMap(p => {
    const parts = p.split(/\s+/).filter(w => /^\p{L}{3,}/u.test(w));
    return parts.length > 1 ? [p, parts[0]] : [p];
  });
  // Always a card first, so a guess that is off costs one tap.
  const hit = soundsLike(wrong, [...new Set(names)], n => n, near(wrong, 0.25, 0.12), 0.05);
  return hit ? put(hit.item) : null;
}

/** Words that can stand in any request. A swap among other words is a coincidence, not a repair. */
const FILLER = new Set(
  `a an the my me i is are was to for at on off up in of and with this that it please now what how much many did do does have has any new all some from by turn set
  one two three four five six seven eight nine ten fifteen twenty thirty forty fifty sixty half quarter past am pm percent minute minutes second seconds hour hours
  morning evening night afternoon today tomorrow tonight phone mobile level left next last song music page screen`.split(/\s+/),
);
const KNOWN_WORDS = new Set([...FILLER, ...WORDS.flatMap(w => w.toLowerCase().split(/\s+/))]);
/** What follows these can be anything, so only the start has to be right. */
const FREE_TAIL = /^(?:set a timer for|set an alarm for|wake me up at|remind me to|open|navigate to)$/i;

/** The sentence with one stretch of it swapped for words Dex knows that sound the same. */
function swaps(sentence: string): string[] {
  const w = sentence.split(/\s+/);
  if (w.length > 12) return [];
  const known = (x: string) => /^\d/.test(x) || KNOWN_WORDS.has(x.toLowerCase().replace(/[^a-z-]/gi, ''));
  const out: Array<{ text: string; distance: number }> = [];
  for (let from = 0; from < w.length; from += 1) {
    for (let n = 1; n <= 5 && from + n <= w.length; n += 1) {
      const heard = w.slice(from, from + n).join(' ');
      const size = sounds(heard).length;
      if (size < 3 || size > 18) continue;
      const rest = [...w.slice(0, from), ...w.slice(from + n)];
      const strange = rest.filter(x => !known(x)).length;
      for (const word of WORDS) {
        const real = sounds(word).length;
        if (Math.abs(real - size) > 3 || heard.toLowerCase() === word.toLowerCase()) continue;
        if (strange > 0 && !(from === 0 && FREE_TAIL.test(word))) continue;
        const distance = soundDistance(heard, word);
        if (distance <= (real >= 6 ? 0.3 : 0.2)) out.push({ text: [...w.slice(0, from), word, ...w.slice(from + n)].join(' '), distance });
      }
    }
  }
  return out.sort((x, y) => x.distance - y.distance).slice(0, 8).map(o => o.text);
}

/** How alike the parts are that differ: "the loop" and "the torch" share only their "the". */
function whereTheyDiffer(a: string, b: string): number {
  const x = a.toLowerCase().split(/\s+/);
  const y = b.toLowerCase().split(/\s+/);
  while (x.length > 1 && y.length > 1 && x[0] === y[0]) {
    x.shift();
    y.shift();
  }
  while (x.length > 1 && y.length > 1 && x[x.length - 1] === y[y.length - 1]) {
    x.pop();
    y.pop();
  }
  return soundDistance(x.join(' '), y.join(' '));
}

/** The fixed request all of this sounds like, when no other is about as close: "for the music". */
function wholeRequest(sentence: string): string | null {
  const size = sounds(sentence).length;
  if (size < 6) return null;
  const hit = soundsLike(sentence, FIXED, f => f, 0.3, 0.06);
  if (!hit || Math.abs(sounds(hit.item).length - size) > 4) return null;
  return whereTheyDiffer(sentence, hit.item) <= 0.53 ? hit.item : null;
}

/** "Telhar Shah, I am on the way": tell Harsha, with the gap in the wrong place. */
function verbAndPerson(sentence: string, people: string[]): string | null {
  const w = sentence.split(/\s+/);
  // Heard as a word of its own, "tell" and "call" are already understood.
  if (w.length < 2 || /^(?:tell|call|message|text|ask)$/i.test(w[0])) return null;
  const firsts = [...new Set(people.map(p => p.split(/\s+/)[0]))].filter(n => /^\p{L}+$/u.test(n) && sounds(n).length >= 5);
  let best: { text: string; distance: number } | null = null;
  for (const verb of ['tell', 'call', 'message']) {
    const spoken = firsts.map(n => `${verb} ${n}`);
    for (let n = 1; n <= 3 && n <= w.length; n += 1) {
      const rest = w.slice(n);
      if (verb === 'call' ? rest.length > 0 : rest.length < 2) continue;
      const hit = soundsLike(w.slice(0, n).join(' '), spoken, x => x, 0.1, 0.05);
      if (hit && (!best || hit.distance < best.distance)) best = { text: [hit.item, ...rest].join(' '), distance: hit.distance };
    }
  }
  return best?.text ?? null;
}

/** "Except an alarm for 6:30": understood all the same, but its first word is wrong. */
const ODD_OPENING =
  /^(?!(?:please|hey|okay|ok|dex|can|could|will|would|set|start|create|make|put|add|give|run|begin|keep|schedule|fix|i|we|let|turn|switch|stop|cancel|pause|resume|snooze|delete|clear|dismiss|remove|show|open|check|how|what|when|is|are|do|did|for|in|at|on|another|new|one|my|the|an?|\d+|wake|remind|need|want|change|move|edit)\b)\S+\s+(?=(?:an?|the)\s+(?:timer|alarm)\s+(?:for|at|of)\b)/i;

/** Words that are wrong in a sentence that is understood all the same. */
const SLIPS: Array<[RegExp, string]> = [
  [ODD_OPENING, 'Set '],
  // "7v in" is 7 pm.
  [/^(?=.*\b(?:alarm|wake|remind))(.*\b\d{1,2}(?:[:.]\d{2})?)\s*(?:v|b|p|t|be|we)\s*(?:in|im|em|m|en|um)\b/i, '$1 pm'],
  [/^((?:please\s+)?(?:send|say|text))\s+(?:high|hie|hai|hay)\s+(?=(?:to|on)\b)/i, '$1 hi '],
];

const GROCERIES =
  `rice oil milk eggs bread butter curd paneer ghee sugar salt tea coffee flour atta dal lentils onions tomatoes potatoes garlic ginger chillies coriander carrots beans peas spinach cabbage cauliflower
  brinjal okra cucumber lemons bananas apples oranges grapes mangoes papaya coconut chicken fish mutton prawns cheese yogurt honey jam noodles pasta biscuits chips chocolate juice water soap shampoo
  detergent toothpaste tissues batteries turmeric pepper cumin masala pickle cornflakes oats almonds cashews dates raisins`.split(/\s+/);

/** "Add rise and Higgs to my list": in a list of things to buy, rice and eggs. */
function groceries(text: string): string {
  const m = text.match(/^((?:please\s+)?(?:add|put)\s+)(.+?)(\s+(?:to|on|in|into)\s+(?:my\s+|the\s+|our\s+)?(?:shopping\s+|grocery\s+|groceries\s+)?list[.!]?)$/i);
  if (!m) return text;
  const items = m[2].split(/(\s*,\s*(?:and\s+)?|\s+and\s+)/i).map(item => {
    const word = item.trim().toLowerCase();
    if (!/^[a-z]+$/.test(word) || GROCERIES.some(g => g === word || g === `${word}s` || `${g}s` === word)) return item;
    const hit = soundsLike(word, GROCERIES, g => g, sounds(word).length >= 4 ? 0.2 : 0.08, 0.03);
    return hit ? hit.item : item;
  });
  return m[1] + items.join('') + m[3];
}

const withoutSlips = (text: string): string => groceries(SLIPS.reduce((t, [re, to]) => t.replace(re, to), text));

/** Never reached by guessing: something would be lost or cost money. */
const TOO_RISKY = /\b(?:delete|clear|erase|remove|cancel|format|reset|uninstall|pay|transfer|112|911|100|108|emergency|police|ambulance)\b/i;

const plain = (s: string) => s.replace(/[.?!…]+$/, '').replace(/,?\s+please$/i, '').replace(/,(?=\s)/g, '').trim();

/**
 * The best reading of what was heard. `heard` holds the recogniser's guesses,
 * best first; most give only one.
 */
export function hearRight(heard: string[], known: KnownNames): string {
  const first = heard[0]?.trim() ?? '';
  if (!first) return '';
  const senses = heard.map(h => senseOf(h, known));
  if (senses[0].points === 2 && !senses[0].loose) return withoutSlips(first);
  // A later guess that names someone or something that is really here.
  const other = senses.findIndex(s => s.points === 2 && !s.loose);
  if (other > 0 && (senses[0].points < 2 || senses[other].app) && !TOO_RISKY.test(heard[other])) return heard[other].trim();
  if (senses[0].points === 2) {
    // "Open Somato": it would open Zomato, so say Zomato.
    const real = senses[0].loose && !ELSEWHERE.test(plain(first)) ? withRealName(plain(first), senses[0], known) : null;
    return real ?? first;
  }
  if (first.split(/\s+/).length > 16) return first;

  const tryIt = (text: string): string | null => {
    const s = senseOf(text, known);
    if (s.points === 2) return (s.loose && withRealName(text, s, known)) || text;
    if (s.points === 1) {
      const named = withRealName(text, s, known);
      if (named && senseOf(named, known).points === 2) return named;
    }
    return null;
  };
  const accept = (text: string, from: string): string | null => {
    if (TOO_RISKY.test(text) && !TOO_RISKY.test(from)) return null;
    const p = tidyRequest(text);
    const who = parseCallRequest(p)?.recipient ?? parseMessageRequest(p)?.recipient;
    if (who) {
      // Calling or writing to someone is guessed only when they are in the contacts.
      if (!known.people.length || !knowsPerson(who, known.people)) return null;
      guesses.set(who.trim().toLowerCase(), Date.now());
    }
    return withoutSlips(text.charAt(0).toUpperCase() + text.slice(1));
  };

  for (const h of heard.slice(0, 3)) {
    const base = plain(h);
    const mended = MISHEARD.reduce((t, [re, to]) => t.replace(re, to), base);
    const steps = [base, ...MISHEARD.filter(([re]) => re.test(base)).map(([re, to]) => base.replace(re, to)), mended];
    for (const t of [...new Set(steps)]) {
      const ok = tryIt(t);
      const kept = ok && accept(ok, base);
      if (kept) return kept;
    }
    // Only the name is unknown: the rest was heard well enough.
    if (senseOf(mended, known).points === 1) continue;
    const person = verbAndPerson(base, known.people);
    const toPerson = person && accept(person, base);
    if (toPerson) return toPerson;
    const whole = wholeRequest(base) ?? wholeRequest(mended);
    if (whole) return whole.charAt(0).toUpperCase() + whole.slice(1);
    for (const t of swaps(mended)) {
      const ok = tryIt(t);
      const kept = ok && accept(ok, base);
      if (kept) return kept;
    }
  }
  return first;
}

// ------------------------------------------------------ what to listen for

/**
 * Words people say to Dex. Never whole requests: read as an example, "set a
 * timer for 10 minutes" came back as the answer when 45 seconds was said.
 */
const SAMPLES =
  'timer, alarm, reminder, wake me up, hotspot, torch, Wi-Fi, Bluetooth, do not disturb, brightness, volume, battery percentage, unread messages, notifications, screenshot, shopping list, expenses, weather, summarise this page, pause the music, navigate to.';

/** Heard right without help: ordinary words. */
const PLAIN_APPS =
  /^(?:(?:google\s+)?(?:camera|clock|settings|phone|messages?|calculator|calendar|contacts|files?(?:\s+manager)?|photos?|albums?|gallery|notes?|recorder|weather|music|videos?|browser|compass|themes?|play\s*store|store|games?|health|maps?|drive|meet|mail|news|tips|support|help|wallet|backup|translate|assistant|search|tv|home|keep|lens|earth|fit|one|chat|email|radio|torch|flashlight))$/i;

/** Names and everyday requests, short enough for the model's memory (224 tokens). */
export function listenHint(known: KnownNames): string {
  const fit = (names: string[], room: number) => {
    const out: string[] = [];
    let used = 0;
    for (const n of names) {
      // People save numbers in names: those never go along.
      const name = label(n).replace(/[+\d][\d\s()-]{3,}/g, ' ').replace(/[^\p{L}\p{N}\s.'&-]/gu, '').replace(/\s+/g, ' ').trim();
      if (!/\p{L}{2}/u.test(name) || name.length < 3 || name.length > 24 || out.includes(name)) continue;
      used += name.length + 2;
      if (used > room) break;
      out.push(name);
    }
    return out.join(', ');
  };
  return [fit(known.people, 190), fit(known.apps.filter(a => !PLAIN_APPS.test(label(a))), 170)].filter(Boolean).map(s => `${s}.`).concat(SAMPLES).join(' ');
}
