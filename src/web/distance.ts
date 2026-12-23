/**
 * "Distance between Sitapuram Basti and Ramapur", "where is Sitapuram Basti":
 * how to tell these questions, which of the places with that name is meant,
 * and how far they are by road. Names and roads come from OpenStreetMap.
 */
import { editDistance } from '../agent/AppNames';
import { NetSecrets } from '../native/NetSecrets';
import { asksFact, bareQuestion } from './facts';
import { type MapPoint, parseWay, type Way } from './route';
import { getJson, newsRegion, officialPlaceName } from './WebSearch';

export type MapAsk =
  /** `from` is empty for "from here". `sure`: surely about places, so also answered when nothing is found. */
  | { kind: 'distance'; from: string; to: string; sure: boolean; time?: true; walk?: true }
  /** `map`: a map or location was asked for; without it, "where is X" may also be for Wikipedia. */
  | { kind: 'where'; place: string; map: boolean }
  | { kind: 'me' }
  /** To put a pin on the map by hand. */
  | { kind: 'pick' };

// ------------------------------------------------------------------ reading

const re = (s: string) => new RegExp(s, 'iu');
const FAR = String.raw`(?:distances?|distence|distnce|distanc|distane|distace|dist|kms?|kilomet(?:er|re)s?|miles)`;
const DIST = String.raw`(?:(?:the|total|exact|road|driving|walking|actual|approximate|shortest)\s+)*(?:${FAR}|(?:travel(?:ling)?|driving|walking|journey)\s+time|time\s+(?:taken|needed|required))`;
const WAY = String.raw`(?:the\s+)?(?:(?:best|shortest|fastest)\s+)?(?:route|way|directions?)`;
const AND = String.raw`(?:and|to|till|until|up\s?to|&|-|–|→|->)`;
const HOW_FAR = String.raw`how\s+(?:far|many\s+${FAR}|much\s+(?:${FAR}|far))`;
const HOW_LONG = String.raw`how\s+(?:long|much\s+time|many\s+(?:hours?|hrs?|minutes?|mins?))`;
const FILL = String.raw`(?:(?:away|is|are|it|does|do|did|will|would|can|take|takes|taken|the|distance|journey|drive|trip|to|go|going|reach|get|travel|walk|there|be|for|needed?|required|i|we|you|one|me|us|by\s+(?:car|bike|bus|road|walk|auto|train|foot|metro))\s+)*`;
const GO_TO = String.raw`(?:reach|(?:go|get|travel|drive|walk|come|ride)\s+to)`;

const VERB = /^(?:(?:can|could|would|will)\s+you\s+)?(?:please\s+)?(?:(?:show|give|tell|get|find|check|search|calculate|measure|locate|look\s+up|google)(?:\s+(?:me|us|for|out|about|up))*\s+)?(?:what(?:['’]?s|\s+is|\s+will\s+be|\s+would\s+be)\s+)?(?:the\s+)?(?=\S)/i;
const BY = String.raw`(?:by|via|on|through)\s+(?:road|car|cab|taxi|bike|scooter|bus|train|metro|auto|walk(?:ing)?|foot|driving|flight|air)`;
const IN_KM = String.raw`in\s+(?:kms?|kilomet(?:er|re)s?|miles|minutes|hours)`;
const TAIL = re(String.raw`(?:[\s,]+(?:${BY}|${IN_KM}|please|exactly|approximately|approx|roughly|now|right\s+now|(?:on|in|from)\s+(?:the\s+)?(?:google\s+)?maps?))+$`);

const HERE = /^(?:here|me|us|my\s+(?:current\s+)?(?:location|place|position|side)|(?:the\s+)?current\s+(?:location|place)|where\s+(?:i|we)\s+(?:am|are)|this\s+place|this\s+location)$/i;
/** Their own home or office: known on the phone or not at all, and never sent. */
const OWN = /^(?:(?:my|our)\s+\S.*|home|house|office|work|work\s?place|hostel|room|flat|pg|native(?:\s+place)?)$/i;
const HOUSE = /['’]s\s+(?:house|home|room|flat|place|office|shop|apartment|village)\b/i;
/** Which one? The map can't know. */
const ANY = /^(?:an?\s+|the\s+)?(?:nearest\s+|closest\s+)?(?:airport|(?:railway|metro|train|bus|police|petrol)\s+(?:station|stop|stand|bunk|pump)|station|bus\s?stand|hospital|school|college|university|market|mall|bank|atm|temple|church|mosque|gym|park|beach|hotel|city|town|village)$/i;

const SKY = /^(?:the\s+)?(?:moon|sun|mars|jupiter|saturn|venus|mercury|neptune|uranus|pluto|earth|space|iss|international\s+space\s+station|galaxy|milky\s+way|andromeda|universe|(?:nearest|closest)\s+star|proxima\s+centauri|black\s+holes?|planets?|stars?|orbit)$/i;
const NO_PLACE =
  /^(?:two|2|any|some|different|these|those|both|each|every|all|this|that|it|he|she|they|him|her|them|what|which|who|when|how|if|a|an)\b|\b(?:i|me|my|mine|we|us|our|you|your|u|ur|his|their|want|need|please|send|call|message|remind|files?|apps?|songs?|messages?|contacts?|notifications?|level|formula|points?|lines?|atoms?|molecules?|electrons?|wheels?|eyes|pages?|remote|keys|wallet|laptop|charger|battery|live|gps)\b|^(?:now|today|tomorrow|yesterday|tonight|sleep|bed|success|time|the\s+end|start|end|open|mind|heat|road|site|google|world|my|share|shared|download|downloads|phone|mobile|tab|tablet|car|bike|beginner|scratch|zero|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|january|february|march|april|may|june|july|august|september|october|november|december|diwali|christmas|new\s+year)$|^\d+(?:\s*(?:am|pm|st|nd|rd|th|%|rs|km|kg|cm|mm|m))?$|https?:|[\n@{}[\]<>|]/i;

/** A place as the user put it, or null when it can't be one. */
function placeOf(said: string | undefined): string | null {
  const t = (said ?? '').replace(TAIL, '').replace(/^["'“‘]+|["'”’.,!?\s]+$/g, '').replace(/^(?:in|at|from|to|the\s+place|place)\s+/i, '').trim();
  if (HERE.test(t)) return '';
  if (OWN.test(t)) return t.split(/\s+/).length <= 5 ? t : null;
  const words = t.split(/\s+/);
  if (t.length < 2 || t.length > 70 || words.length > 8 || !/\p{L}{2}/u.test(t) || NO_PLACE.test(t) || SKY.test(t)) return null;
  return t.replace(/^the\s+/i, '');
}

function pair(from: string | undefined, to: string | undefined, sure: boolean, prompt: string, time = false): MapAsk | null {
  const a = placeOf(from);
  const b = placeOf(to);
  if (a === null || b === null || a.toLowerCase() === b.toLowerCase()) return null;
  // "From Ramapur to here" is as far as the other way round.
  const [f, t] = b ? [a, b] : [b, a];
  return { kind: 'distance', from: f, to: t, sure, ...(time ? { time: true as const } : null), ...(/\b(?:walk(?:ing)?|on\s+foot|by\s+foot)\b/i.test(prompt) ? { walk: true as const } : null) };
}

const BETWEEN = re(String.raw`^${DIST}\s+(?:is\s+)?(?:there\s+)?(?:in\s+)?(?:between|betwen|beetween|btw|b/w|bw|from|frm|of)\s+(.+?)\s+(${AND}|from)\s+(.+)$`);
const BETWEEN_COMMA = re(String.raw`^${DIST}\s+(?:between|btw|b/w|from)\s+([^,]+),\s*([^,]+)$`);
const DIST_TO = re(String.raw`^${DIST}\s+(?:to|till|up\s?to|for)\s+(.+?)(?:\s+from\s+(.+))?$`);
const LAST = re(String.raw`^(?:from\s+)?(.+?)\s+(?:to|and|till|-|–|→)\s+(.+?)[\s,]+(?:${DIST}|${HOW_FAR}|(${HOW_LONG}))(?:\s+(?:is\s+(?:it|there)|it\s+is|it\s+takes?|(?:will|does|would)\s+it\s+take|to\s+(?:go|reach|travel)|apart|away))*$`);
const FAR_FROM_TO = re(String.raw`^(?:${HOW_FAR}|(${HOW_LONG}))\s+${FILL}(?:from|between)\s+(.+?)\s+${AND}\s+(?:reach\s+|(?:go|get)\s+to\s+)?(.+)$`);
const FAR_IS = re(String.raw`^${HOW_FAR}(?:\s+away)?\s+(?:is|are|will\s+be)\s+(.+?)(?:\s+away)?\s+(from|to|and)\s+(.+)$`);
const FAR_AM_I = re(String.raw`^${HOW_FAR}\s+(?:am\s+i|are\s+we)(?:\s+away)?\s+from\s+(.+)$`);
const FAR_ONE = re(String.raw`^how\s+far(?:\s+away)?\s+(?:is|are)\s+(.+?)(?:\s+away)?$`);
const KM_TO = re(String.raw`^${HOW_FAR}\s+${FILL}(?:to|till|up\s?to)\s+(.+?)(?:\s+from\s+(.+))?$`);
const LONG_TO = re(String.raw`^${HOW_LONG}\s+${FILL}${GO_TO}\s+(.+?)(?:\s+from\s+(.+))?$`);
const WAY_FROM = re(String.raw`^(?:${WAY}|how\s+(?:to|(?:do|can|should)\s+(?:i|we))\s+(?:go|get|reach|travel|drive|come))\s+from\s+(.+?)\s+to\s+(.+)$`);
const WAY_TO = re(String.raw`^(?:${WAY}\s+(?:to|for)|how\s+(?:to|(?:do|can|should)\s+(?:i|we))\s+${GO_TO})\s+(.+?)\s+from\s+(.+)$`);
const IS_NEAR = re(String.raw`^is\s+(.+?)\s+(?:very\s+|too\s+)?(?:far\s+(?:away\s+)?from|near(?:\s+to)?|close\s+to)\s+(.+)$`);

const LOCATION = String.raw`(?:locations?|locaton|loction|loaction|locartion|lcoation)`;
const ON_MAP = String.raw`(?:on|in)\s+(?:the\s+|a\s+)?(?:google\s+)?maps?`;
const ME = re(String.raw`^(?:(?:my|our)\s+(?:current\s+|exact\s+)?${LOCATION}|(?:my\s+)?current\s+${LOCATION}|where\s+(?:am\s+i|are\s+we|i\s+am|we\s+are)(?:\s+(?:now|right\s+now|exactly))*)$`);
const AREA = String.raw`(?:area|city|district|state|mandal|taluk|taluka|town|country|locality|part\s+of\s+\S+)`;
const PIN = String.raw`(?:pin|postal|post|zip|area)\s?codes?`;
const WHERE: Array<[RegExp, boolean]> = [
  [re(String.raw`^${PIN}\s+(?:of|for|in)\s+(.+)$`), true],
  [re(String.raw`^(.+?)\s+${PIN}$`), true],
  [re(String.raw`^${LOCATION}\s+(?:of|for)\s+(.+)$`), true],
  [re(String.raw`^maps?\s+(?:of|for)\s+(.+)$`), true],
  [re(String.raw`^where(?:['’]?s|\s+(?:exactly\s+)?(?:is|are))\s+(.+?)(?:\s+(?:is|are|located|situated|exactly))*\s+${ON_MAP}$`), true],
  [re(String.raw`^(.+?)\s+${ON_MAP}$`), true],
  [re(String.raw`^(?:in\s+)?(?:which|what)\s+${AREA}\s+(?:is\s+|does\s+)?(.+?)\s+(?:is\s+)?(?:(?:located|situated|comes?|falls?|lies?)\s+)*(?:in|under)$`), false],
  [re(String.raw`^(?:in\s+|under\s+)?(?:which|what)\s+${AREA}\s+(?:is|does)\s+(.+?)\s+(?:located|situated|comes?|falls?|lies?)(?:\s+(?:in|under))?$`), false],
  [re(String.raw`^(.+?)\s+(?:is|comes?|falls?|lies)\s+(?:located\s+|situated\s+)?(?:in|under)\s+(?:which|what)\s+${AREA}$`), false],
  [re(String.raw`^where(?:['’]?s|\s+(?:exactly\s+)?(?:is|are))\s+(.+?)(?:\s+(?:is|are|located|situated|exactly))*$`), false],
  [re(String.raw`^(.+?)\s+(?:exact\s+)?${LOCATION}$`), true],
  [re(String.raw`^(.+?)\s+map$`), true],
];

const PICK = re(String.raw`^(?:(?:(?:can|could|may)\s+(?:i|you)|let\s+me|i\s+(?:want|need|would\s+like)\s+to|how\s+(?:to|(?:do|can)\s+i))\s+)?(?:please\s+)?(select|pick|choose|drop|put|place|set|mark|add)\s+(?:(?:a|an|the|my|one)\s+)?(pin\s?points?|pins?|points?|place|location|spot|position)(\s+(?:on|in|from)\s+(?:(?:a|the|google)\s+)*maps?)?$`);

/** Null when it isn't about places on the map. */
export function parseMapAsk(prompt: string): MapAsk | null {
  if (prompt.length > 200 || /\n/.test(prompt)) return null;
  const whole = bareQuestion(prompt.replace(/\s+/g, ' ')).replace(/[?.!,\s]+$/, '');
  // "Find Ramapur on the map" → "Ramapur on the map"; "is …" and "how …" keep their first word.
  const p = whole.replace(VERB, '');
  if (!p) return null;
  if (ME.test(p)) return { kind: 'me' };
  const pick = whole.match(PICK);
  // "Set a PIN" is about locking the phone.
  if (pick && (pick[3] || /^pin\s?points?$/i.test(pick[2]) || (/^pins?$/i.test(pick[2]) && /^(?:drop|put|place)$/i.test(pick[1])))) return { kind: 'pick' };

  const q = p.replace(TAIL, '');
  let m = q.match(BETWEEN);
  if (m) return /^from$/i.test(m[2]) ? pair(m[3], m[1], true, p, /\btime\b/i.test(q)) : pair(m[1], m[3], true, p, /\btime\b/i.test(q));
  if ((m = q.match(BETWEEN_COMMA))) return pair(m[1], m[2], true, p);
  if ((m = q.match(DIST_TO))) return pair(m[2] ?? 'here', m[1], !!m[2], p);
  if ((m = q.match(FAR_FROM_TO))) return pair(m[2], m[3], !m[1], p, !!m[1]);
  if ((m = q.match(FAR_AM_I))) return pair('here', m[1], true, p);
  if ((m = q.match(FAR_IS))) return /^from$/i.test(m[2]) ? pair(m[3], m[1], true, p) : pair(m[1], m[3], true, p);
  if ((m = q.match(FAR_ONE))) return pair('here', m[1], false, p);
  if ((m = q.match(LONG_TO))) return pair(m[2] ?? 'here', m[1], false, p, true);
  if ((m = q.match(KM_TO))) return pair(m[2] ?? 'here', m[1], !!m[2], p);
  if ((m = q.match(WAY_FROM))) return pair(m[1], m[2], false, p);
  if ((m = q.match(WAY_TO))) return pair(m[2], m[1], false, p);
  if ((m = q.match(IS_NEAR))) return pair(m[2], m[1], false, p);
  if ((m = q.match(LAST))) return pair(m[1], m[2], true, p, !!m[3] || /\btime\b/i.test(q));

  for (const [form, map] of WHERE) {
    m = p.match(form);
    if (!m) continue;
    const place = placeOf(m[1]);
    // "Where is the heart?" is not for a map, nor is anything on this phone.
    if (!place || OWN.test(place) || ANY.test(place) || HOUSE.test(place) || (!map && /^the\s/i.test(m[1])) || !asksFact(`where is ${place}`)) return null;
    return { kind: 'where', place, map };
  }
  return null;
}

/** "here", their own saved place, a kind of place without a name, or a name to look up. */
export const isOwnPlace = (place: string): boolean => OWN.test(place);
export const isAnyPlace = (place: string): boolean => ANY.test(place);
/** "Ravi's house": somebody's home, never for the web. */
export const isSomeonesPlace = (place: string): boolean => HOUSE.test(place);

const PLACE_WORD =
  /\b(?:basti|basthi|nagar|colony|puram|road|street|gate|gudem|guda|circle|x\s?roads?|cross\s?roads?|chowk|marg|gali|sector|phase|block|layout|enclave|hills?|lake|beach|fort|station|metro|airport|bus\s?(?:stop|stand)|junction|village|town|city|district|mandal|temple|mall|college|school|university|hospital|park|market|bazaa?r|flyover|bridge|dam|river|island|tower|complex|stadium)\b|\p{L}{2}(?:pur|puram|pura|pete?|peta|pally|palli|palle|nagar|abad|bad|guda|gudem|wada|vada|gaon|gram|konda|kota|ganj|garh|halli|patnam|pattinam|palem|varam|cheruvu|bagh|desh|land)\b/iu;
const CITY =
  /^(?:mumbai|delhi|new\s+delhi|bangalore|bengaluru|chennai|kolkata|pune|vizag|goa|surat|jaipur|lucknow|indore|bhopal|patna|agra|nashik|rajkot|varanasi|amritsar|ranchi|gwalior|coimbatore|madurai|mysore|mysuru|tirupati|warangal|guntur|nellore|kurnool|kochi|trivandrum|noida|gurgaon|gurugram|chandigarh|shimla|manali|ooty|dubai|london|paris|new\s+york|singapore|india|telangana|andhra(?:\s+pradesh)?|karnataka|kerala|tamil\s*nadu|maharashtra)$/i;
/** Surely a place, whatever the contacts are called ("Raju Ramapur"). */
export const surelyPlace = (place: string): boolean => !HOUSE.test(place) && !/\b(?:house|home|room|flat)$/i.test(place) && (PLACE_WORD.test(place) || CITY.test(place.trim()));

// ------------------------------------------------------------------ the map

export interface Spot {
  name: string;
  /** "Ramapur, Sitanagar, Telangana". */
  area: string;
  /** "area", "street", "station", "city". */
  what: string;
  lat: number;
  lng: number;
  country: string;
  /** "W821748910", to ask for its full address. */
  id?: string;
  /** How far the name is from the one asked for: 0 is the same. */
  named: number;
  /** The same, with what kind of place it is and where. */
  off: number;
  /** "Medak", when it is known. */
  district?: string;
  /** A city, state or country. */
  big: boolean;
  /** Something a "where is" can mean without "on the map": no shops or cafés. */
  known: boolean;
  /** A street, an area, a village or a station: only a map knows these. */
  small: boolean;
}

interface Raw {
  name?: string;
  key?: string;
  value?: string;
  parts: Array<string | undefined>;
  /** Said only when there is no city. */
  county?: string;
  city?: string;
  state?: string;
  district?: string;
  country?: string;
  countryName?: string;
  lat: number;
  lng: number;
  id?: string;
}

const SHORT: Record<string, string> = { rd: 'road', stn: 'station', jn: 'junction', jnc: 'junction', clg: 'college', hosp: 'hospital', apts: 'apartments', opp: 'opposite' };
const wordsOf = (s: string): string[] =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(w => w && !/^(?:the|of|in|at|near)$/.test(w)).map(w => SHORT[w] ?? w);
/** Says what it is, not which one. */
const KIND_WORD = /^(?:metro|railway|train|bus|station|stop|stand|village|town|city|area|district|state|mandal|road|street|colony|basti|basthi|locality|international|junction|main)$/;

/** The same word, also as people spell it: "basthi", "kookatpally". */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  if (/\d/.test(a + b) || a.length < 5 || b.length < 5 || a[0] !== b[0]) return false;
  return editDistance(a, b) / Math.max(a.length, b.length) <= 0.25;
}

/** How well a place on the map fits the words asked for; null when it is another place. */
export function fit(asked: string, name: string, around: string): number | null {
  const q = wordsOf(asked);
  const n = wordsOf(name);
  if (!q.length || !n.length) return null;
  if (q.join('') === n.join('')) return 0;
  const [jq, jn] = [q.join(''), n.join('')];
  if (!/\d/.test(jq + jn) && jq.length >= 5 && jq[0] === jn[0] && editDistance(jq, jn) / Math.max(jq.length, jn.length) <= 0.2) return 0.3;
  const near = wordsOf(around);
  let off = 0;
  let inName = 0;
  let real = 0;
  let missed = 0;
  for (const w of q) {
    const kind = KIND_WORD.test(w);
    if (!kind) real += 1;
    const hit = n.find(x => sameWord(x, w));
    if (hit) {
      if (!kind) inName += 1;
      if (hit !== w) off += 0.2;
    } else if (near.some(x => sameWord(x, w))) off += 0.05;
    else if (kind) off += 0.5;
    else {
      missed += 1;
      off += 0.8;
    }
  }
  if (real ? !inName || missed * 2 >= real : missed) return null;
  for (const w of n) if (!q.some(x => sameWord(x, w))) off += KIND_WORD.test(w) ? 0.2 : 0.5;
  return off;
}

const WHAT: Record<string, string> = {
  suburb: 'area', neighbourhood: 'area', quarter: 'area', locality: 'area', hamlet: 'village', residential: 'street', living_street: 'street', unclassified: 'street', tertiary: 'road', secondary: 'road', primary: 'road', trunk: 'road',
  motorway: 'road', service: 'street', footway: 'path', aerodrome: 'airport', administrative: 'area', bus_stop: 'bus stop', stop: 'station', halt: 'station', train_station: 'station', place_of_worship: 'place of worship', yes: 'place',
};
const KNOWN_KEYS = /^(?:place|boundary|highway|railway|aeroway|tourism|historic|natural|waterway|water|leisure|landuse|man_made|bridge|building)$/;
const KNOWN_VALUES = /^(?:hospital|university|college|school|place_of_worship|bus_station|marketplace|train_station|stadium)$/;

/** A bus station is not the railway station that was asked for. */
const WRONG = 9;

function typeOff(key: string, value: string, asked: string): number {
  if (key === 'place') return 0;
  if (key === 'boundary') return 0.1;
  const said = (words: RegExp) => words.test(asked);
  if (value === 'bus_stop' || value === 'bus_station') return said(/\b(?:railway|train|metro)\b/i) ? WRONG : said(/\b(?:bus|stop|stand|station|stn)\b/i) ? 0 : 1;
  if (key === 'railway' || value === 'train_station') return said(/\bbus\b/i) ? WRONG : said(/\b(?:station|metro|railway|train|stop|stn|junction)\b/i) ? 0 : 1;
  if (key === 'aeroway') return said(/\bairport\b/i) ? 0 : 1;
  if (key === 'highway') return said(/\b(?:road|street|rd|basti|basthi|flyover|gali|marg|lane)\b/i) ? 0 : 1.2;
  if (/^(?:tourism|historic|natural)$/.test(key) && value !== 'hotel' && value !== 'guest_house') return 0.2;
  if (key === 'building') return 0.4;
  if (key === 'shop' || key === 'office' || key === 'craft') return 2;
  return KNOWN_KEYS.test(key) || KNOWN_VALUES.test(value) ? 0.6 : 1.2;
}

const tidyArea = (s: string) => s.replace(/\s+(?:mandal|taluka?|tehsil|sub-?district)$/i, '').trim();

/** Names only the city's offices use. */
const OFFICE = /\bward\b|municipal|corporation|\bzone\b/i;
/** Still "near" a point on the map. */
const NEAR_KM = 0.5;

/** "Ramapur, Hyderabad, Telangana": from small to big, without repeating, wards and offices. */
function areaOf(raw: Raw, home: string, big = false): string {
  const out: string[] = [];
  const name = (raw.name ?? '').toLowerCase();
  const abroad = !!raw.country && raw.country !== home;
  // For a city its state is enough.
  for (const part of [...(big ? [] : [...raw.parts, raw.city ?? raw.county]), raw.state, abroad ? raw.countryName : undefined]) {
    const t = tidyArea(part ?? '');
    if (!t || OFFICE.test(t) || /\d{3}/.test(t) || t.toLowerCase() === name || out.some(o => o.toLowerCase() === t.toLowerCase())) continue;
    out.push(t);
  }
  // The smallest two and the biggest say enough.
  return (out.length > 3 ? [...out.slice(0, 2), ...out.slice(abroad ? -2 : -1)] : out).join(', ');
}

function spotsOf(asked: string, all: Raw[], home: string): Spot[] {
  const out: Spot[] = [];
  all.forEach((raw, rank) => {
    if (!raw.name || !Number.isFinite(raw.lat) || !Number.isFinite(raw.lng)) return;
    const named = fit(asked, raw.name, [...raw.parts, raw.city, raw.county, raw.state].filter(Boolean).join(' '));
    if (named === null) return;
    const [key, value] = [raw.key ?? '', raw.value ?? ''];
    const kindOff = typeOff(key, value, asked);
    if (kindOff === WRONG) return;
    const big = key === 'place' && /^(?:city|state|country|province)$/.test(value) && named === 0;
    out.push({
      name: raw.name.replace(/\s+/g, ' ').replace(/\s+([,)])/g, '$1').replace(/\(\s+/g, '(').trim(),
      area: areaOf(raw, home, big),
      what: WHAT[value] ?? (value.replace(/_/g, ' ') || 'place'),
      lat: raw.lat,
      lng: raw.lng,
      country: raw.country ?? '',
      id: raw.id,
      district: raw.district,
      named,
      off: named + kindOff + rank * 0.15 + (raw.country && raw.country !== home ? 1 : 0),
      big,
      known: KNOWN_KEYS.test(key) || KNOWN_VALUES.test(value),
      small: key === 'highway' || key === 'railway' || (key === 'place' && /^(?:suburb|neighbourhood|quarter|locality|hamlet|village)$/.test(value)),
    });
  });
  return out;
}

type Json = Record<string, any>;

export function parsePhoton(json: unknown): Raw[] {
  const list = (json as Json)?.features;
  return (Array.isArray(list) ? list : []).map((f: Json) => {
    const p: Json = f?.properties ?? {};
    const [lng, lat] = f?.geometry?.coordinates ?? [];
    return {
      name: p.name, key: p.osm_key, value: p.osm_value, parts: [p.locality, p.district], city: p.city, county: p.county, state: p.state, country: p.countrycode?.toUpperCase(), countryName: p.country, lat: Number(lat), lng: Number(lng),
      ...(p.osm_type && p.osm_id ? { id: `${p.osm_type}${p.osm_id}` } : null),
    };
  });
}

export function parseNominatim(json: unknown): Raw[] {
  return (Array.isArray(json) ? json : []).map((r: Json) => {
    const a: Json = r?.address ?? {};
    return {
      name: r?.name || String(r?.display_name ?? '').split(',')[0], key: r?.category ?? r?.class, value: /^(?:city|town|village|suburb|state|country)$/.test(r?.addresstype ?? '') ? r.addresstype : r?.type,
      parts: [a.neighbourhood, a.suburb, a.village], city: a.city ?? a.town, county: a.county, state: a.state, district: a.state_district, country: a.country_code?.toUpperCase(), countryName: a.country, lat: Number(r?.lat), lng: Number(r?.lon),
      ...(r?.osm_type && r?.osm_id ? { id: `${String(r.osm_type)[0].toUpperCase()}${r.osm_id}` } : null),
    };
  });
}

/** As people write them; the map only knows the full name. */
const SPELLED: Record<string, string> = { hyd: 'Hyderabad', secbad: 'Secunderabad', secundrabad: 'Secunderabad', secundarabad: 'Secunderabad', secunderbad: 'Secunderabad', sikandrabad: 'Secunderabad', vizag: 'Visakhapatnam' };
/** Nobody says the full name of an airport. */
const AIRPORTS: Array<[RegExp, string]> = [
  [/^(?:hyderabad|hyd|shamshabad|rajiv\s+gandhi|rgia?)(?:\s+international)?\s+airport$|^rgia$/i, 'Rajiv Gandhi International Airport'],
  [/^(?:bangalore|bengaluru|blr|kempegowda|devanahalli)(?:\s+international)?\s+airport$/i, 'Kempegowda International Airport'],
  [/^(?:mumbai|bombay)(?:\s+international)?\s+airport$/i, 'Chhatrapati Shivaji Maharaj International Airport'],
  [/^(?:new\s+)?delhi(?:\s+international)?\s+airport$/i, 'Indira Gandhi International Airport'],
  [/^(?:chennai|madras)\s+airport$/i, 'Chennai International Airport'],
  [/^(?:kolkata|calcutta)(?:\s+international)?\s+airport$/i, 'Netaji Subhas Chandra Bose International Airport'],
];
const spelled = (name: string): string => AIRPORTS.find(([said]) => said.test(name.trim()))?.[1] ?? officialPlaceName(name).split(' ').map(w => SPELLED[w.toLowerCase()] ?? w).join(' ');

/** The result, or an error when it takes too long. */
export const within = <T>(work: Promise<T>, ms: number): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the internet is too slow right now')), ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
/** These services are free and sometimes slow: then the other one is asked. */
const PATIENCE_MS = 3_500;

const NOMINATIM = 'https://nominatim.openstreetmap.org';
const found = new Map<string, Spot[]>();
/** Where the last answers were, so that "Hitech City" after "Ramapur" is the one near it. Only used here. */
let lately: Array<{ lat: number; lng: number }> = [];

let lastName = '';
/** The last place shown, to offer it again. */
export const lastPlace = (): string => lastName;

export const forgetMaps = (): void => {
  found.clear();
  lately = [];
  lastName = '';
};

/** From the SIM; a tablet without one still has its time zone, which says more than the language. */
export async function homeCountry(): Promise<string> {
  const sim = await NetSecrets.getCountry();
  let zone = '';
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    // Then the language has to do.
  }
  return newsRegion(undefined, sim || (/^Asia\/(?:Kolkata|Calcutta)$/.test(zone) ? 'IN' : undefined)).gl;
}

/** Every place of that name. Only the name is sent. */
export async function findSpots(asked: string, home: string): Promise<Spot[]> {
  const key = asked.toLowerCase();
  const before = found.get(key);
  if (before) return before;
  const q = spelled(asked);
  const photon = async (only: string) => spotsOf(q, parsePhoton(await getJson(`https://photon.komoot.io/api/?limit=10&lang=en&q=${encodeURIComponent(q)}${only}`)), home);
  const nominatim = async () => spotsOf(q, parseNominatim(await getJson(`${NOMINATIM}/search?format=jsonv2&addressdetails=1&accept-language=en&limit=8&q=${encodeURIComponent(q)}`)), home);
  let spots: Spot[] = [];
  let failed: unknown = null;
  const or = (work: Promise<Spot[]>) => work.catch(e => { failed = e; return [] as Spot[]; });
  spots = await or(within(photon(''), PATIENCE_MS));
  if (!spots.length) {
    // The other map, and this one for this country only: side by side, or it takes long.
    const busy = !!failed;
    failed = null;
    const [ours, other] = await Promise.all([busy ? [] : or(photon(`&countrycode=${encodeURIComponent(home)}`)), or(nominatim())]);
    spots = [...ours, ...other];
  } else if (!spots[0].big && !spots.some(s => s.country === home)) spots = [...spots, ...(await photon(`&countrycode=${encodeURIComponent(home)}`).catch(() => []))];
  if (failed && !spots.length) throw failed;
  // A city here is meant before any other place of that name.
  const city = spots.find(s => s.big && s.country === home);
  if (city) spots = [city];
  if (spots.length) found.set(key, spots);
  return spots;
}

const RAD = Math.PI / 180;
/** In a straight line, in km. */
export function straightKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const h = Math.sin(((b.lat - a.lat) * RAD) / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(((b.lng - a.lng) * RAD) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Only those that carry the name best: "Taj Mahal" before "Taj Mahal Palace", also when that one is nearer. */
const namesakes = (spots: Spot[]): Spot[] => {
  const best = Math.min(...spots.map(s => s.named));
  return spots.filter(s => s.named <= best + 0.35);
};

/** The two that belong together: near each other, and what was asked for. */
export function pickPair(from: Spot[], to: Spot[]): [Spot, Spot] | null {
  let best: [Spot, Spot] | null = null;
  let least = Infinity;
  for (const a of namesakes(from)) {
    for (const b of namesakes(to)) {
      const score = (straightKm(a, b) + 5) * (1 + a.off + b.off);
      if (score < least) {
        least = score;
        best = [a, b];
      }
    }
  }
  return best;
}

/** The one meant: what fits best, and near the places the phone knows. */
export function pickOne(spots: Spot[], near: Array<{ lat: number; lng: number }> = []): Spot | null {
  const around = [...near, ...lately];
  const score = (s: Spot) => (1 + s.off) * (1 + (around.length ? Math.min(500, Math.min(...around.map(n => straightKm(n, s)))) / 100 : 0));
  return namesakes(spots).sort((a, b) => score(a) - score(b))[0] ?? null;
}

export const remember = (...spots: Array<{ name: string; lat: number; lng: number }>): void => {
  lately = [...spots, ...lately].slice(0, 4);
  lastName = spots[spots.length - 1]?.name ?? lastName;
};

/** "Ramapur, Hyderabad, Telangana 500001", in full, and its district; the short form when that can't be had. */
export async function fullArea(s: Spot, home: string): Promise<{ area: string; district?: string }> {
  if (!s.id) return s;
  try {
    const json = await getJson(`${NOMINATIM}/lookup?format=jsonv2&addressdetails=1&accept-language=en&osm_ids=${encodeURIComponent(s.id)}`);
    const raw = parseNominatim(json)[0];
    const code = String((json as Json[])[0]?.address?.postcode ?? '');
    const area = raw ? areaOf({ ...raw, name: s.name }, home, s.big) : '';
    if (!area) return s;
    const district = raw.district ? tidyArea(raw.district).replace(/\s+district$/i, '') : undefined;
    // A city has many codes.
    return /^\d{5,6}$/.test(code) && !s.big && s.country === home && /^(?:area|street|road|village|station)$/.test(s.what) ? { area: `${area} ${code}`, district } : { area, district };
  } catch {
    return s;
  }
}

const ROADS = {
  car: ['https://router.project-osrm.org/route/v1/driving/', 'https://routing.openstreetmap.de/routed-car/route/v1/driving/'],
  foot: ['https://routing.openstreetmap.de/routed-foot/route/v1/foot/'],
};

type Place = Pick<MapPoint, 'name' | 'lat' | 'lng'>;

/** By road or on foot, with its turns; null when there is no way, or it can't be had. */
export async function wayBetween(a: Place, b: Place, how: 'car' | 'foot'): Promise<Way | null> {
  const at = (s: Place) => `${s.lng.toFixed(5)},${s.lat.toFixed(5)}`;
  for (const host of ROADS[how]) {
    try {
      const json = (await within(getJson(`${host}${at(a)};${at(b)}?overview=false&steps=true&geometries=polyline`), how === 'car' ? PATIENCE_MS + 1000 : PATIENCE_MS * 2)) as Json;
      if (json?.code === 'NoRoute') return null;
      const way = parseWay(json, how, b.name);
      if (way) return way;
    } catch {
      // The next one, or a straight line.
    }
  }
  return null;
}

/** All of one lookup: the first service, and the other when that one is slow. */
export const WAIT_MS = 10_000;

/** By car, and on foot when it is near enough to walk. Empty when there is no way. */
export async function waysBetween(a: Place, b: Place, walk = false): Promise<Way[]> {
  const straight = straightKm(a, b);
  const ways = await Promise.all([
    within(wayBetween(a, b, 'car'), WAIT_MS).catch(() => null),
    straight < 12 || (walk && straight < 100) ? within(wayBetween(a, b, 'foot'), WAIT_MS).catch(() => null) : null,
  ]);
  return ways.filter((w): w is Way => !!w);
}

/** The street or area a pin is in. Only that point is sent. Null when the map has no name for it. */
export async function placeAt(lat: number, lng: number): Promise<{ name: string; area: string } | null> {
  const home = await homeCountry();
  const at = `lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}`;
  // 17: streets, not the nearest shop.
  const json = (await within(getJson(`${NOMINATIM}/reverse?format=jsonv2&addressdetails=1&accept-language=en&zoom=17&${at}`), 6000)) as Json;
  if (!json || json.error || !json.address) return null;
  const a: Json = json.address;
  const raw = parseNominatim([json])[0];
  const first = (names: unknown[]) => names.find((n): n is string => typeof n === 'string' && /\p{L}{2}/u.test(n) && !OFFICE.test(n));
  let name = first([json.name, a.road, a.neighbourhood, a.suburb, a.village]);
  if (!name) {
    // A lane without a name: the nearest street or colony that has one.
    const near = await within(getJson(`https://photon.komoot.io/reverse?lang=en&limit=5&radius=1&layer=street&layer=locality&${at}`), PATIENCE_MS)
      .then(parsePhoton)
      .catch(() => []);
    const close = near.filter(n => first([n.name]) && straightKm({ lat, lng }, n) < NEAR_KM);
    name = close.length ? `Near ${close[0].name}` : first([a.town, a.city, a.county, a.state]);
  }
  if (!name) return null;
  // Some roads are only called "Number 4A" there.
  if (/^(?:no\.?|number)\s*\d/i.test(name)) name = `Road ${name}`;
  const code = String(a.postcode ?? '');
  const area = areaOf({ ...raw, name }, home);
  return { name, area: area && raw.country === home && /^\d{5,6}$/.test(code) ? `${area} ${code}` : area };
}

/** For Google Maps: the name with where it is, so that it finds the same one; a pin as the point it is. */
export const forMaps = (p: MapPoint): string => (p.pin ? `${p.lat.toFixed(6)},${p.lng.toFixed(6)}` : [p.name, p.area].filter(Boolean).join(', '));

// ------------------------------------------------------------------ words

export function sayKm(km: number): string {
  if (km < 0.95) return `${Math.max(50, Math.round((km * 1000) / 50) * 50)} m`;
  if (km < 10) return `${String(Math.round(km * 10) / 10)} km`;
  return `${String(Math.round(km)).replace(/\B(?=(\d{3})+$)/g, ',')} km`;
}

export function sayTime(minutes: number): string {
  if (minutes < 57) {
    const m = Math.max(1, Math.round(minutes));
    return `${m} minute${m === 1 ? '' : 's'}`;
  }
  const step = minutes < 600 ? 5 : 30;
  const all = Math.max(60, Math.round(minutes / step) * step);
  const [h, m] = [Math.floor(all / 60), all % 60];
  return `${h} hour${h === 1 ? '' : 's'}${m ? ` ${m} minutes` : ''}`;
}

/** Opens Google Maps: the way from one to the other, the way from here (`from` null), or one place. */
export function mapsLink(to: string, from?: string | null, how: 'car' | 'foot' = 'car'): string {
  const e = encodeURIComponent;
  if (from === undefined) return `https://www.google.com/maps/search/?api=1&query=${e(to)}`;
  return `https://www.google.com/maps/dir/?api=1${from ? `&origin=${e(from)}` : ''}&destination=${e(to)}&travelmode=${how === 'foot' ? 'walking' : 'driving'}&dir_action=navigate`;
}
