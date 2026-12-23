/**
 * Reminders by place: "remind me to buy milk when I leave office". The place is
 * saved by saying "this is my office" there. The phone itself notices leaving or
 * reaching it; Dex sends the location nowhere.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { PlacesNative } from '../native/Places';
import { digits } from '../agent/Numbers';
import { loadJson, saveJson } from './keep';
import { midnight } from './spending';

export interface Place {
  /** "home", "office", "Ravi's house". */
  name: string;
  lat: number;
  lng: number;
  at: number;
}

export interface PlaceReminder {
  id: string;
  title: string;
  /** Empty: the place where it was asked. */
  place: string;
  on: 'enter' | 'leave';
  every?: boolean;
  /** Not before this time ("when I leave office tomorrow"). */
  from?: number;
  at: number;
  /** Missing until the place is known. */
  lat?: number;
  lng?: number;
  rangAt?: number;
  doneAt?: number;
}

export type PlaceAsk =
  | { kind: 'remind'; title: string; place: string; on: 'enter' | 'leave'; every?: true; tomorrow?: true; /** "before I leave": only known as it happens. */ before?: true }
  | { kind: 'here'; name: string }
  | { kind: 'list' }
  | { kind: 'forget'; name: string };

// ------------------------------------------------------------------ reading

const KNOWN = String.raw`(?:home|house|office|work|work\s?place|gym|college|school|university|campus|hostel|pg|room|flat|apartment|shop|store|market|super\s?market|clinic|hospital|temple|church|mosque|gurudwara|library|farm|village|native(?:\s+place)?|bus\s+(?:stop|stand)|(?:metro|railway|train)?\s?station|airport|tuition|coaching|cent(?:er|re)|bank|pharmacy|medical\s+shop|park|ground)`;
const NAMED = String.raw`(?:[\p{L}][\p{L}\p{N}.]*\s+){0,2}${KNOWN}|[\p{L}]+['’]s(?:\s+(?:place|shop))?`;
const KNOWN_RE = new RegExp(`^(?:${NAMED})$`, 'iu');
/** "When I get up", "when I reach level 5", "when I leave the job": not places. */
const NO_PLACE = /^(?:up|down|paid|time|free|sleep|bed|to\s+bed|married|ready|done|sick|angry|back|online|offline|live|here|there|out|it|that|this|him|her|them|older|bored|hungry|tired|job|message|call|notification|reply|salary|money|otp|change|on|off|a|an|some|any|level|age|the\s+(?:job|call|meeting|bus|train|car)|(?:a|an|some|any|level|age)\s.*|.*\b(?:message|call|reply|notification|salary|email|mail|sms)\b.*)$/i;

const CONN = String.raw`(when(?:ever)?|once|as\s+soon\s+as|the\s+moment|after|before|(?:every|each)\s+time|any\s?time|if)`;
const LEAVE = String.raw`leav(?:e|ing)(?:\s+from)?|exit|(?:get|go|come|step|move|walk)\s+out\s+(?:of|from)|start\s+from|(?:am\s+)?out\s+of`;
const ENTER = String.raw`reach(?:ing)?(?:\s+(?:back|to|at))?|arriv(?:e|ing)(?:\s+(?:at|in|to))?|(?:get|go|come|am|return)(?:\s+back)?\s+(?:to|at|into|in|near)|(?:get|go|come|return|am)(?:\s+back)?(?=\s+(?:my\s+)?home\b)|enter|pass(?:\s+by)?|visit`;
const VERB = String.raw`(${LEAVE}|${ENTER})`;
const PLACE = String.raw`((?:the\s+|my\s+|our\s+)?[\p{L}][\p{L}\p{N}.'’ ]{1,34}?)`;
const REMIND = String.raw`(?:please\s+)?(?:remind\s+me|remember|(?:don['’]?t|do\s+not)(?:\s+let\s+me)?\s+forget|make\s+sure\s+i(?:\s+remember)?|(?:set|add|create|make)\s+(?:a\s+)?reminder|alert\s+me|notify\s+me|tell\s+me|ask\s+me)`;
const WHEN_TAIL = String.raw`(?:\s+(today|tomorrow|tonight|this\s+evening|next\s+time|again|every\s?day|daily))?`;
const re = (s: string) => new RegExp(s, 'iu');

const REMIND_LAST = re(`^${REMIND}\\s+(?:to\\s+|about\\s+|that\\s+|for\\s+)?(.{2,90}?),?\\s+${CONN}\\s+(?:i|we)(?:['’]?m|\\s+will|\\s+am)?\\s+${VERB}(?:\\s+${PLACE})?${WHEN_TAIL}$`);
const REMIND_FIRST = re(`^${CONN}\\s+(?:i|we)(?:['’]?m|\\s+will|\\s+am)?\\s+${VERB}(?:\\s+${PLACE})?${WHEN_TAIL},?\\s+${REMIND}\\s+(?:to\\s+|about\\s+|that\\s+|for\\s+)?(.{2,90})$`);
const REMIND_MIDDLE = re(`^${REMIND}\\s+${CONN}\\s+(?:i|we)(?:['’]?m|\\s+will|\\s+am)?\\s+${VERB}(?:\\s+${PLACE})?${WHEN_TAIL},?\\s+(?:to|about|that)\\s+(.{2,90})$`);

/** "my Office" → "office"; "Ravi's house" stays. */
export function placeName(said: string): string {
  const n = said.trim().replace(/^(?:the|my|our)\s+/i, '').replace(/[\s.,]+$/, '').replace(/\s+/g, ' ');
  if (/^(?:house|room|flat|apartment)$/i.test(n)) return 'home';
  if (/^(?:work|work\s?place)$/i.test(n)) return 'office';
  return re(`^(?:${KNOWN})$`).test(n) ? n.toLowerCase() : n;
}

const cap = (t: string) => t[0].toUpperCase() + t.slice(1);

/** Null when it is not about a place. */
export function parsePlace(prompt: string): PlaceAsk | null {
  const p = digits(prompt).replace(/\s+/g, ' ').trim().replace(/[?.!\s]+$/, '');
  if (!p || p.length > 200) return null;

  // "When I'm at home", "once I'm home": the same as reaching it.
  const q = p.replace(/\b(when(?:ever)?|once|if|the\s+moment|as\s+soon\s+as)\s+i(?:['’]?m|\s+am)\s+(?:(?:back\s+)?(?:at|in|near)\s+|(?:back\s+)?(?=home\b))/i, '$1 i reach ');
  const last = q.match(REMIND_LAST);
  const first = last ? null : q.match(REMIND_FIRST);
  const middle = last || first ? null : q.match(REMIND_MIDDLE);
  const [title, conn, verb, place, tail] = last ? [last[1], last[2], last[3], last[4], last[5]] : first ? [first[5], first[1], first[2], first[3], first[4]] : middle ? [middle[5], middle[1], middle[2], middle[3], middle[4]] : [];
  if (title && conn && verb) {
    const leave = re(`^(?:${LEAVE})$`).test(verb.trim());
    const where = place ? placeName(place) : '';
    // "When I get home": the verb took no place. "When I leave": the place is here.
    if ((!where && !leave) || (where && NO_PLACE.test(where)) || where.split(' ').length > 4) return null;
    const what = title.replace(/^(?:to|about|that)\s+/i, '').replace(/[,\s]+$/, '');
    if (!what || /^(?:me|it|this)$/i.test(what)) return null;
    return {
      kind: 'remind', title: cap(what), place: where, on: leave ? 'leave' : 'enter',
      ...(/^(?:whenever|every|each|any)/i.test(conn) || /^(?:every|daily)/i.test(tail ?? '') ? { every: true as const } : null),
      ...(/^tomorrow$/i.test(tail ?? '') ? { tomorrow: true as const } : null),
      ...(/^before$/i.test(conn) ? { before: true as const } : null),
    };
  }

  let m = p.match(re(`^(?:this|here|it)(?:\\s+place)?(?:['’]?s|\\s+is)\\s+((?:my\\s+|the\\s+|our\\s+)?(?:${NAMED}))$`)) ?? p.match(re(`^(?:i\\s+am|i['’]?m)\\s+(?:at|in)\\s+((?:my\\s+|the\\s+)?(?:${NAMED}))(?:\\s+(?:now|right\\s+now))?[\\s,]+(?:so\\s+)?(?:please\\s+)?(?:save|remember|note)\\b.{0,25}$`));
  if (m && KNOWN_RE.test(placeName(m[1]))) return { kind: 'here', name: placeName(m[1]) };
  m = p.match(re(`^(?:please\\s+)?(?:save|remember|mark|set|note|store|add)\\s+(?:this|here|(?:this|the|my)\\s+(?:current\\s+)?(?:place|location|spot)|current\\s+(?:place|location)|where\\s+i\\s+am(?:\\s+now)?)\\s+(?:as|like)\\s+((?:my\\s+|the\\s+|our\\s+)?[\\p{L}][\\p{L}\\p{N}.'’ ]{1,30})$`)) ?? p.match(re(`^(?:please\\s+)?(?:save|set)\\s+((?:my\\s+|the\\s+)?(?:${KNOWN}))\\s+(?:here|as\\s+(?:this|my\\s+current)\\s+(?:place|location)|location(?:\\s+(?:here|now))?)$`));
  // "Save this as a pdf", "save this as my note": a file or a memory.
  if (m && !/\b(?:pdf|file|note|draft|photo|image|contact|template|reminder|task|favou?rite|doc(?:ument)?|name|number|word|excel)\b/i.test(m[1])) return { kind: 'here', name: placeName(m[1]) };
  if (/^(?:(?:show|list|see|what\s+are|which\s+are|open)\s+)?(?:me\s+)?(?:(?:all|my|the|saved)\s+)*(?:places|place\s+reminders?|reminders?\s+by\s+place|location\s+reminders?|reminders?\s+(?:for|at|by)\s+(?:places|locations?))$/i.test(p) || /^(?:what|which)\s+places\s+(?:do\s+you\s+(?:know|have)|(?:are|have\s+i)\s+saved)$/i.test(p)) return { kind: 'list' };
  m = p.match(re(`^(?:forget|delete|remove|clear)\\s+(?:the\\s+|my\\s+)?(${NAMED}|[\\p{L} ]{2,25}?)\\s+(?:place|location)$`)) ?? p.match(re(`^(?:forget|delete|remove)\\s+(?:the\\s+)?(?:place|location)\\s+(?:of\\s+|called\\s+)?(?:my\\s+)?(${NAMED}|[\\p{L} ]{2,25})$`));
  return m && placeName(m[1]) && !/^(?:this|that|the|my)$/i.test(m[1].trim()) ? { kind: 'forget', name: placeName(m[1]) } : null;
}

const WITH_THE = /^(?:gym|hostel|shop|store|(?:super\s?)?market|clinic|hospital|temple|church|mosque|gurudwara|library|farm|village|bus\s+(?:stop|stand)|(?:(?:metro|railway|train)\s?)?station|airport|cent(?:er|re)|bank|pharmacy|medical\s+shop|park|ground)$/i;

/** "the market", "home", "Ravi's house". */
export const thePlace = (place: string): string => (WITH_THE.test(place) ? `the ${place}` : place);

/** "when you leave office", "when you reach the market", "every time you reach home", "when you leave this place". */
export const placeWhen = (r: Pick<PlaceReminder, 'on' | 'place' | 'every'>): string =>
  `${r.every ? 'every time' : 'when'} you ${r.on === 'leave' ? 'leave' : 'reach'} ${thePlace(r.place) || 'this place'}`;

// ------------------------------------------------------------------ keeping

const KEY = 'mobileagent.day.places.v1';
let places: Place[] = [];
let reminders: PlaceReminder[] = [];
let snapshot: { places: Place[]; reminders: PlaceReminder[] } = { places, reminders };
let loaded = false;
let seq = 0;
const listeners = new Set<() => void>();
const tell = () => {
  snapshot = { places, reminders };
  listeners.forEach(l => l());
};
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const readReminders = async (): Promise<PlaceReminder[]> => {
  try {
    const list = JSON.parse(await PlacesNative.list()) as PlaceReminder[];
    return Array.isArray(list) ? list.filter(r => r && r.id && r.title) : [];
  } catch {
    return reminders;
  }
};

/** Kept on the Android side, which rings them; resolves with why it can't. */
async function keep(next: PlaceReminder[]): Promise<string | null> {
  // The ones that rang stay a month, to look back.
  reminders = next.filter(r => !r.doneAt || r.doneAt > Date.now() - 30 * 86400000);
  tell();
  return PlacesNative.save(JSON.stringify(reminders)).catch(() => 'failed');
}

export const PlacesStore = {
  get: () => snapshot,
  places: (): Place[] => places,
  /** Still to ring. */
  open: (): PlaceReminder[] => reminders.filter(r => !r.doneAt),
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  async load(): Promise<void> {
    if (!loaded) {
      places = await loadJson<Place[]>(KEY, []);
      loaded = true;
    }
    // Some may have rung since.
    reminders = await readReminders();
    tell();
  },
  find: (name: string): Place | undefined => places.find(p => same(p.name, name)),

  async add(input: { title: string; place: string; on: 'enter' | 'leave'; every?: boolean; from?: number; at?: { lat: number; lng: number } }): Promise<{ item: PlaceReminder; why: string | null }> {
    await PlacesStore.load();
    seq += 1;
    const known = input.at ?? PlacesStore.find(input.place);
    const item: PlaceReminder = {
      id: `place_${Date.now()}_${seq}`, title: input.title, place: PlacesStore.find(input.place)?.name ?? input.place, on: input.on, at: Date.now(),
      ...(input.every ? { every: true } : null), ...(input.from ? { from: input.from } : null), ...(known ? { lat: known.lat, lng: known.lng } : null),
    };
    return { item, why: await keep([...reminders, item]) };
  },

  /** Where the phone is now becomes "office"; the reminders that waited for it start to work. */
  async savePlace(name: string, at: { lat: number; lng: number }): Promise<{ waiting: number; why: string | null }> {
    await PlacesStore.load();
    places = [...places.filter(p => !same(p.name, name)), { name, lat: at.lat, lng: at.lng, at: Date.now() }];
    await saveJson(KEY, places);
    const mine = (r: PlaceReminder) => !r.doneAt && same(r.place, name);
    const why = await keep(reminders.map(r => (mine(r) ? { ...r, lat: at.lat, lng: at.lng } : r)));
    return { waiting: reminders.filter(mine).length, why };
  },
  async forgetPlace(name: string): Promise<void> {
    await PlacesStore.load();
    places = places.filter(p => !same(p.name, name));
    await saveJson(KEY, places);
    // Its reminders wait until the place is saved again.
    await keep(reminders.map(r => (same(r.place, name) && !r.doneAt ? { ...r, lat: undefined, lng: undefined } : r)));
  },
  async remove(id: string): Promise<void> {
    await PlacesStore.load();
    await keep(reminders.filter(r => r.id !== id));
  },

  /** For tests. */
  reset(): void {
    places = [];
    reminders = [];
    loaded = false;
    tell();
  },
};

export const tomorrowStart = (now = Date.now()): number => midnight(now, 1);

export function usePlaces() {
  useEffect(() => {
    PlacesStore.load();
  }, []);
  return useSyncExternalStore(PlacesStore.subscribe, PlacesStore.get, PlacesStore.get);
}
