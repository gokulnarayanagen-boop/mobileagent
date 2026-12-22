import { NetSecrets, SECRET_BRAVE_KEY } from '../native/NetSecrets';
import type {
  SourceLink,
  UserPreferences,
  WebSearchProvider,
  WebSearchSettings,
} from '../types/ui';

/**
 * Web search with five safeguards:
 *  1. the exact words sent are shown in the step chip (and the Activity log)
 *  2. an optional "Ask before searching" card (tool policy `web_search`)
 *  3. phone numbers, emails, long numbers and personal names are removed
 *  4. requests go through a private client: no cookies, no cache, no login
 *  5. it only runs for current-events questions or when 🌐 is switched on
 *
 * Only the search words leave the phone; results are read by the on-phone AI.
 */

export const DEFAULT_WEB_SEARCH: WebSearchSettings = {
  enabled: true,
  provider: 'basic',
};

export interface WebResult {
  title: string;
  url: string;
  snippet: string;
  site: string;
  age?: string;
  /** A news headline (title only, with source and time). */
  news?: boolean;
}

export interface WeatherInfo {
  place: string;
  temp: number;
  desc: string;
  emoji: string;
  min?: number;
  max?: number;
  rainChance?: number;
  humidity?: number;
  tomorrow?: { min: number; max: number; desc: string; emoji: string; rainChance?: number };
}

/** A Wikipedia summary with its photo, for "who is / what is" questions. */
export interface FactCard {
  title: string;
  extract: string;
  image?: string;
  url: string;
}

export interface PictureResult {
  thumb: string;
  title: string;
  page: string;
}

export type ResultKind = 'weather' | 'news' | 'facts' | 'pictures';

interface ProviderResult {
  answer?: string;
  results: WebResult[];
  kind?: ResultKind;
  weather?: WeatherInfo;
  fact?: FactCard;
  pictures?: PictureResult[];
}

export interface WebSearchOutcome extends ProviderResult {
  /** The words actually sent. */
  query: string;
  /** Personal details taken out before sending. */
  removed: string[];
  provider: WebSearchProvider;
}

// ---------------------------------------------------------------------------
// 5. Only when needed

const ASKS_WEB =
  /\b(search (?:the )?(?:web|internet|online|google|wikipedia)|google (?:it|this|for)|look (?:it |this )?up online|on the (?:web|internet)|online|(?:pictures?|photos?|images?|pics) of|wikipedia)\b/i;
// Things that change and that a model can't know. Plain words like "current",
// "today" or "now" alone are not enough ("what time is it currently").
const CURRENT =
  /\b(news|headlines?|latest news|breaking|score|scores|who won|winners? of|standings|price|prices|cost of|exchange rate|stock price|share price|weather|forecast|temperature in|release date|trending|elections?|election results?|box office|petrol|diesel|gold rate|silver rate|(?:gold|silver|petrol|diesel|onion|tomato) price|current (?:ceo|president|prime minister|pm|chief minister|cm|captain|champion|governor|chairman))\b/i;
const PHONE =
  /\b(my (?:messages|texts|notifications|calendar|plans|schedule|reminders|battery|phone|screen|contacts|chats?|day|alarms?|otp|expenses?|spending|tv|ac)|unread|notifications?|sms|remind me|reminders?|alarm|alarms|timer|timers|volume|brightness|flashlight|torch|hotspot|tethering|silent|vibrate|ringer|do not disturb|dnd|auto[-\s]?rotate|airplane|battery saver|mobile data|wi-?fi|bluetooth|battery|otp|upi|ir blaster|ring (?:my )?phone|air conditioner)\b/i;

/** "my latest messages", "new texts", "unread chats" — about the phone, not the news. */
const PHONE_INBOX =
  /\b(?:my|unread|new)\b(?:\s+\w+){0,2}\s+(?:messages|texts|emails|mails|chats|notifications|calls)\b/i;

/** "Who is…", "what is…", "tell me about…": a fact Wikipedia can answer. */
export function isFactQuestion(prompt: string): boolean {
  return /^\s*(?:(?:who|what)(?:'s|\s+is|\s+was|\s+are|\s+were)\s+\S|tell me about\s+\S|(?:explain|define)\s+\S)/i.test(prompt) &&
    !PHONE.test(prompt) && !PHONE_INBOX.test(prompt);
}

/** The weather, mostly asked without the word: "will it rain today", "do I need an umbrella", "how hot is it outside". */
const WEATHER = [
  /\bweather\b(?!\s+(?:app|sensor|station|balloon))/i,
  /\btemperature\s+(?:in|outside|today|tomorrow|now|right\s+now)\b|\bwhat(?:['’]?s|\s+is)\s+the\s+temperature[?.!]*$/i,
  /^(?:will|is|does|when\s+(?:will|is))\s+it\b.*\b(?:rain\w*|snow\w*|sunny|cloudy|humid|storm\w*|windy|drizzl\w*)\b/i,
  /^(?:will|is)\s+it\b.*\b(?:hot|cold|warm|chilly)\b(?:[?.!\s]*$|.*\b(?:outside|today|tomorrow|tonight|now|in)\b)/i,
  /^how\s+(?:hot|cold|warm|humid|windy)\s+(?:is|will)\s+(?:it|today|tomorrow)\b/i,
  /^(?:do|should|will)\s+i\b.*\b(?:umbrella|raincoat)\b/i,
  /\b(?:chances?\s+of\s+rain|any\s+rain|rain\s+(?:today|tomorrow|tonight|forecast))\b/i,
];
const NOT_WEATHER = /\b(?:climate|difference|define|definition|meaning|explain|poem|story|song|lyrics|movie|essay|phone|battery|oven|fridge|room|water)\b/i;
export const asksWeather = (prompt: string): boolean => !NOT_WEATHER.test(prompt) && WEATHER.some(re => re.test(prompt.trim()));

export function needsWebSearch(prompt: string): boolean {
  if (ASKS_WEB.test(prompt) || asksWeather(prompt)) return true;
  return CURRENT.test(prompt) && !PHONE.test(prompt) && !PHONE_INBOX.test(prompt);
}

/** Turns a chat question into search words. */
export function buildSearchQuery(prompt: string): string {
  let q = prompt
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(
      /^\s*(?:hey|hi|ok|okay)?[,\s]*(?:please\s+)?(?:can you|could you|would you)?\s*(?:please\s+)?/i,
      '',
    )
    .replace(
      /\b(?:search (?:the )?(?:web|internet|online|google|wikipedia) (?:for|about)?|(?:on|from|in) wikipedia|google (?:it|this|for)|look (?:it |this )?up(?: online)?(?: for)?|find out|tell me|let me know|i want to know|do you know)\b/gi,
      ' ',
    )
    .replace(/\b(?:on the (?:web|internet)|online|for me|please)\b/gi, ' ')
    .replace(/^\s*(?:what(?:'s| is| are| was| were)|who(?:'s| is| are| was| won)?|how much is|how much are|when is|where is)\s+/i, m =>
      /who won/i.test(m) ? 'who won ' : '',
    )
    .replace(/[?!]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  q = q.replace(/^(?:the|a|an)\s+/i, '');
  return q.length > 160 ? q.slice(0, 160) : q;
}

export function freshnessFor(prompt: string): 'day' | 'week' | null {
  if (/\b(today|tonight|now|live|breaking|this morning|latest score)\b/i.test(prompt)) return 'day';
  if (/\b(this week|news|headlines?|latest|recent|trending)\b/i.test(prompt)) return 'week';
  return null;
}

// ---------------------------------------------------------------------------
// 3. Personal details stay on the phone

const NOT_NAMES = new Set(
  (
    'I Im My Me We Our You The A An And Or But If It Its This That These Those Do Dont Not ' +
    'WhatsApp SMS Telegram Gmail Google YouTube Instagram Android iPhone Apple Samsung ' +
    'Mode Quiet Disturb On Off Monday Tuesday Wednesday Thursday Friday Saturday Sunday ' +
    'January February March April May June July August September October November December ' +
    'India Indian English Hindi Tamil Telugu Kannada Malayalam'
  )
    .toLowerCase()
    .split(' '),
);

/** Names worth keeping private: the user's own and those in saved memories. */
export function personalNames(prefs: Pick<UserPreferences, 'displayName' | 'memories'>): string[] {
  const names = new Set<string>();
  const add = (w: string) => {
    const clean = w.replace(/[’']s$/i, '').replace(/[^A-Za-zÀ-ɏ-]/g, '');
    if (clean.length >= 3 && !NOT_NAMES.has(clean.toLowerCase())) names.add(clean);
  };
  (prefs.displayName || '').split(/\s+/).forEach(add);
  for (const m of prefs.memories) {
    const words = m.text.split(/\s+/);
    // Capitalised words after the first are likely names ("My sister is Priya").
    words.slice(1).forEach(w => {
      if (/^[A-Z][a-zÀ-ɏ]+/.test(w)) add(w);
    });
  }
  return Array.from(names);
}

/** Capitalised words of a query that might be names (checked against contacts). */
export function nameCandidates(query: string): string[] {
  return Array.from(
    new Set(
      query
        .split(/\s+/)
        .map(w => w.replace(/[^A-Za-zÀ-ɏ]/g, ''))
        .filter(w => /^[A-Z][a-z]{2,}$/.test(w) && !NOT_NAMES.has(w.toLowerCase())),
    ),
  ).slice(0, 4);
}

const BUSINESS =
  /\b(care|store|shop|mart|bank|office|support|service|services|customer|helpline|official|ltd|pvt|enterprises?|hospital|clinic|pharmacy|medicals?|restaurant|hotel|cabs?|taxi|delivery|courier|agency|electricals?|motors?)\b/i;

/** A contact that is a person called `word` (not "Jio Care" or "City Bank"). */
export function looksLikePerson(contactName: string, word: string): boolean {
  if (BUSINESS.test(contactName)) return false;
  return contactName
    .split(/\s+/)
    .some(part => part.replace(/[^A-Za-z]/g, '').toLowerCase() === word.toLowerCase());
}

export function sanitizeQuery(
  query: string,
  names: string[],
): { query: string; removed: string[] } {
  const removed: string[] = [];
  let q = query;
  const take = (re: RegExp, keep?: (m: string) => boolean) => {
    q = q.replace(re, m => {
      if (keep?.(m)) return m;
      removed.push(m.trim());
      return ' ';
    });
  };
  take(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi); // emails
  // Phone, card and account numbers: 8+ digits. Scores, years and prices stay.
  take(/\+?\d[\d\s().-]{6,}\d/g, m => (m.match(/\d/g) ?? []).length < 8);
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    take(new RegExp(`\\b${escaped}(?:[’']s)?\\b`, 'gi'));
  }
  q = q
    .replace(/\(\s*\)/g, ' ')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,.;:-]+|[\s,;:-]+$/g, '')
    .trim();
  return { query: q, removed: Array.from(new Set(removed)) };
}

// ---------------------------------------------------------------------------
// Providers (4. private requests, no account)

export function siteOf(url: string): string {
  const m = url.match(/^https?:\/\/(?:www\.|m\.)?([^/?#:]+)/i);
  return m ? m[1].toLowerCase() : url;
}

function stripTags(s: string): string {
  return s
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function result(title: string, url: string, snippet: string, age?: string): WebResult {
  return { title: stripTags(title) || siteOf(url), url, snippet: stripTags(snippet), site: siteOf(url), age };
}

export function parseBrave(json: unknown): WebResult[] {
  const j = json as {
    web?: { results?: Array<{ title?: string; url?: string; description?: string; age?: string; extra_snippets?: string[] }> };
    news?: { results?: Array<{ title?: string; url?: string; description?: string; age?: string }> };
  };
  const out: WebResult[] = [];
  for (const n of j.news?.results ?? []) {
    if (n.url) out.push(result(n.title ?? '', n.url, n.description ?? '', n.age));
    if (out.length >= 2) break;
  }
  for (const w of j.web?.results ?? []) {
    if (!w.url || out.some(o => o.url === w.url)) continue;
    const extra = w.extra_snippets?.[0] ? ` ${w.extra_snippets[0]}` : '';
    out.push(result(w.title ?? '', w.url, `${w.description ?? ''}${extra}`, w.age));
  }
  return out.slice(0, 6);
}

export function parseSearxng(json: unknown): WebResult[] {
  const j = json as {
    results?: Array<{ title?: string; url?: string; content?: string; publishedDate?: string }>;
    answers?: unknown[];
  };
  return (j.results ?? [])
    .filter(r => r.url)
    .slice(0, 6)
    .map(r => result(r.title ?? '', r.url!, r.content ?? '', r.publishedDate?.slice(0, 10)));
}

export function parseDuckInstant(json: unknown): { answer?: string; results: WebResult[] } {
  const j = json as {
    Heading?: string;
    Answer?: string;
    AbstractText?: string;
    AbstractURL?: string;
    AbstractSource?: string;
    Definition?: string;
    DefinitionURL?: string;
    RelatedTopics?: Array<{ Text?: string; FirstURL?: string; Topics?: unknown[] }>;
  };
  const results: WebResult[] = [];
  if (j.AbstractText && j.AbstractURL) {
    results.push(result(j.Heading || j.AbstractSource || '', j.AbstractURL, j.AbstractText));
  } else if (j.Definition && j.DefinitionURL) {
    results.push(result(j.Heading || 'Definition', j.DefinitionURL, j.Definition));
  }
  for (const t of j.RelatedTopics ?? []) {
    // Category pages (duckduckgo.com/c/…) are lists, not answers.
    if (t.FirstURL && /duckduckgo\.com\//i.test(t.FirstURL)) continue;
    if (t.Text && t.FirstURL && results.length < 4) {
      results.push(result(t.Text.split(' - ')[0], t.FirstURL, t.Text));
    }
  }
  const answer = typeof j.Answer === 'string' && j.Answer.trim() ? stripTags(j.Answer) : undefined;
  return { answer, results };
}

export function parseWikipedia(json: unknown, lang = 'en'): WebResult[] {
  const j = json as { query?: { search?: Array<{ title: string; snippet?: string }> } };
  return (j.query?.search ?? []).slice(0, 4).map(s =>
    result(
      s.title,
      `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(s.title.replace(/ /g, '_'))}`,
      s.snippet ?? '',
    ),
  );
}

// ---------------------------------------------------------------------------
// Keyless sources for things that change: news (Google News RSS) and weather
// (Open-Meteo). No account, no key; only the search words are sent.

/** "today gold rate", "latest news", "IPL score": wants something current. */
export function wantsCurrent(query: string): boolean {
  return CURRENT.test(query);
}

/** "weather in Chennai today", "Chennai weather" → "Chennai". */
export function weatherPlace(query: string): string | null {
  if (!/\b(weather|forecast|temperature|rain(?:ing)?|humidity)\b/i.test(query) && !asksWeather(query)) return null;
  const tidy = (s: string) =>
    s
      .replace(/\b(today|tomorrow|tonight|now|right now|this (?:week|weekend|morning|afternoon|evening)|currently|like|going to be|will it)\b/gi, ' ')
      .replace(/[?.!,]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const after = query.match(/\b(?:in|at|for|of)\s+([A-Za-z][A-Za-z .'-]{1,40})/i);
  if (after) {
    const place = tidy(after[1]);
    if (place && !/^(?:the|my|this|today|here|my (?:city|town|area|place)|the (?:morning|afternoon|evening|night|city|weekend|office)|office|school|work)$/i.test(place)) return place;
  }
  const before = query.match(/^([A-Za-z][A-Za-z .'-]{1,30}?)\s+(?:weather|forecast|temperature)\b/i);
  if (before) {
    const place = tidy(before[1]).replace(/^(what'?s|whats|what is|how is|how's|the)\s+/i, '');
    if (place && !/^(the|today|current|todays|today's)$/i.test(place)) return place;
  }
  return null;
}

let simCountry: Promise<string> | null = null;

/** Local news and places: the SIM's country beats the language setting (often en-US). */
async function phoneRegion(): Promise<{ hl: string; gl: string; ceid: string }> {
  simCountry = simCountry ?? NetSecrets.getCountry();
  const country = await simCountry;
  return newsRegion(undefined, country);
}

/** Country and language for local news ("en-IN" → India in English). */
export function newsRegion(locale?: string, countryOverride?: string): { hl: string; gl: string; ceid: string } {
  let loc = locale;
  if (!loc) {
    try {
      loc = Intl.DateTimeFormat().resolvedOptions().locale;
    } catch {
      loc = 'en-US';
    }
  }
  const m = (loc || 'en-US').match(/^([a-z]{2,3})(?:[-_][A-Za-z]{4})?(?:[-_]([A-Z]{2}))?/i);
  const lang = (m?.[1] ?? 'en').toLowerCase();
  const country = (countryOverride || m?.[2] || 'US').toUpperCase();
  // Headlines read best in English unless the phone is set to another language.
  const hl = `${lang}-${country}`;
  return { hl, gl: country, ceid: `${country}:${lang}` };
}

function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCharCode(Number(n)))
    .replace(/&apos;/g, "'");
}

function ageFrom(pubDate: string, now = Date.now()): string | undefined {
  const t = Date.parse(pubDate);
  if (Number.isNaN(t)) return undefined;
  const mins = Math.max(0, Math.round((now - t) / 60000));
  if (mins < 60) return `${mins || 1} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

/** Google News RSS → results. Titles end with " - Source", which becomes the site. */
export function parseNewsRss(xml: string, now = Date.now()): WebResult[] {
  const out: WebResult[] = [];
  const items = xml.match(/<item>[\s\S]*?<\/item>/g) ?? [];
  for (const item of items) {
    const pick = (tag: string) => {
      const m = item.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`));
      return m ? decodeXml(m[1]).trim() : '';
    };
    const rawTitle = stripTags(pick('title'));
    const link = pick('link');
    const source = stripTags(pick('source'));
    if (!rawTitle || !/^https?:\/\//.test(link)) continue;
    const title = source && rawTitle.endsWith(` - ${source}`)
      ? rawTitle.slice(0, -(source.length + 3))
      : rawTitle;
    out.push({
      title,
      url: link,
      snippet: title,
      site: source || siteOf(link),
      age: ageFrom(pick('pubDate'), now),
      news: true,
    });
    if (out.length >= 6) break;
  }
  return out;
}

const WMO: Record<number, string> = {
  0: 'clear sky', 1: 'mainly clear', 2: 'partly cloudy', 3: 'cloudy',
  45: 'fog', 48: 'fog', 51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle',
  61: 'light rain', 63: 'rain', 65: 'heavy rain', 66: 'freezing rain', 67: 'freezing rain',
  71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains',
  80: 'light showers', 81: 'showers', 82: 'heavy showers', 85: 'snow showers', 86: 'snow showers',
  95: 'thunderstorm', 96: 'thunderstorm with hail', 99: 'thunderstorm with hail',
};

const WEATHER_EMOJI = (code: number): string =>
  code === 0 || code === 1
    ? '☀️'
    : code === 2
      ? '⛅'
      : code === 3
        ? '☁️'
        : code === 45 || code === 48
          ? '🌫️'
          : code >= 95
            ? '⛈️'
            : (code >= 71 && code <= 77) || code === 85 || code === 86
              ? '❄️'
              : code >= 51
                ? '🌧️'
                : '🌤️';

export function parseWeather(place: string, json: unknown): WeatherInfo | null {
  const j = json as {
    current?: { temperature_2m?: number; weather_code?: number; relative_humidity_2m?: number };
    daily?: {
      temperature_2m_max?: number[];
      temperature_2m_min?: number[];
      precipitation_probability_max?: number[];
      weather_code?: number[];
    };
  };
  const c = j.current;
  if (!c || typeof c.temperature_2m !== 'number') return null;
  const code = c.weather_code ?? -1;
  const d = j.daily;
  const info: WeatherInfo = {
    place,
    temp: Math.round(c.temperature_2m),
    desc: WMO[code] ?? 'mixed',
    emoji: WEATHER_EMOJI(code),
    humidity: typeof c.relative_humidity_2m === 'number' ? c.relative_humidity_2m : undefined,
  };
  if (d?.temperature_2m_max?.length && d.temperature_2m_min?.length) {
    info.min = Math.round(d.temperature_2m_min[0]);
    info.max = Math.round(d.temperature_2m_max[0]);
    const rain = d.precipitation_probability_max?.[0];
    if (typeof rain === 'number') info.rainChance = rain;
  }
  if (d?.temperature_2m_max && d.temperature_2m_max.length > 1 && d.temperature_2m_min?.[1] != null) {
    const tc = d.weather_code?.[1] ?? -1;
    info.tomorrow = {
      min: Math.round(d.temperature_2m_min[1]),
      max: Math.round(d.temperature_2m_max[1]),
      desc: WMO[tc] ?? 'mixed',
      emoji: WEATHER_EMOJI(tc),
      ...(typeof d.precipitation_probability_max?.[1] === 'number' ? { rainChance: d.precipitation_probability_max[1] } : null),
    };
  }
  return info;
}

const WET = /rain|drizzle|shower|storm|thunder/i;
/** "and cloudy", "with light rain", "with a clear sky". */
const skyIs = (desc: string): string => (/(?:cloudy|clear|mixed)$/.test(desc) ? `and ${desc}` : `with ${/^(?:clear sky|thunder)/.test(desc) ? 'a ' : ''}${desc}`);

/**
 * The weather in a sentence that answers what was asked. Worked out here and
 * not by the model: a small one says "yes, take an umbrella, 0% chance of rain".
 */
export function weatherAnswer(prompt: string, w: WeatherInfo): string {
  const place = w.place.split(',')[0];
  const next = /\btomorrow\b/i.test(prompt) ? w.tomorrow : undefined;
  const day = next ? 'tomorrow' : 'today';
  const chance = next ? next.rainChance : w.rainChance;
  const sky = next ? next.desc : w.desc;
  const odds = chance != null ? `${chance}% chance of rain` : '';
  const range = next ? `${next.min}–${next.max}°C` : w.min != null && w.max != null ? `${w.min}–${w.max}°C` : '';
  // Only today and tomorrow are looked up.
  if (/\b(?:week|weekend|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i.test(prompt)) {
    const then = w.tomorrow ? ` Tomorrow ${w.tomorrow.min}–${w.tomorrow.max}°C ${skyIs(w.tomorrow.desc)}.` : '';
    return `I can only see today and tomorrow. In ${place} it’s ${w.temp}°C ${skyIs(w.desc)} now${range ? `, ${range} today` : ''}${odds ? ` with a ${odds}` : ''}.${then}`;
  }
  const umbrella = /\b(?:umbrella|raincoat)\b/i.test(prompt);
  if (umbrella || /\brain/i.test(prompt)) {
    if (!next && WET.test(w.desc)) return `Yes, ${umbrella ? 'take one. There is' : 'there is'} ${w.desc} in ${place} right now.`;
    const sure = chance ?? (WET.test(sky) ? 70 : 10);
    const why = `${odds || sky} ${day} in ${place}`;
    if (sure >= 60) return `Yes, ${umbrella ? 'take one' : 'probably'}: ${why}.`;
    if (sure >= 25) return `${umbrella ? 'Take one to be safe' : 'It might'}: ${why}.`;
    return `No, ${umbrella ? 'you don’t need one' : 'it should stay dry'}: ${why}.`;
  }
  if (next) return `Tomorrow in ${place}: ${range} ${skyIs(sky)}${odds ? `, ${odds}` : ''}.`;
  return `It’s ${w.temp}°C ${skyIs(w.desc)} in ${place} now.${range ? ` Today ${range}${odds ? `, ${odds}` : ''}.` : ''}`;
}

export function describeWeather(place: string, json: unknown): string | null {
  const j = json as {
    current?: { temperature_2m?: number; weather_code?: number; relative_humidity_2m?: number; wind_speed_10m?: number };
    daily?: {
      temperature_2m_max?: number[];
      temperature_2m_min?: number[];
      precipitation_probability_max?: number[];
      weather_code?: number[];
    };
  };
  const c = j.current;
  if (!c || typeof c.temperature_2m !== 'number') return null;
  const now = `${Math.round(c.temperature_2m)}°C, ${WMO[c.weather_code ?? -1] ?? 'mixed'}`;
  const parts = [`${place} now: ${now}`];
  const d = j.daily;
  if (d?.temperature_2m_max?.length && d.temperature_2m_min?.length) {
    const rain = d.precipitation_probability_max?.[0];
    parts.push(
      `today ${Math.round(d.temperature_2m_min[0])}–${Math.round(d.temperature_2m_max[0])}°C` +
        (typeof rain === 'number' ? `, ${rain}% chance of rain` : ''),
    );
  }
  if (d?.temperature_2m_max && d.temperature_2m_max.length > 1 && d.temperature_2m_min?.[1] != null) {
    parts.push(
      `tomorrow ${Math.round(d.temperature_2m_min[1])}–${Math.round(d.temperature_2m_max[1])}°C, ${WMO[d.weather_code?.[1] ?? -1] ?? 'mixed'}`,
    );
  }
  if (typeof c.relative_humidity_2m === 'number') parts.push(`humidity ${c.relative_humidity_2m}%`);
  return parts.join(' · ');
}

const STOP_WORDS = new Set(
  ('the a an of in on at for to is are was were what whats who how much price prices rate rates today latest news ' +
    'current currently now right about tell me and or with from by it its please can you give show find search ' +
    'internet web online any some this that there here do does did will would')
    .split(' '),
);

/**
 * Headlines that are really about the question: at least half of its
 * meaningful words in the title ("gold rate today" → "gold").
 */
export function relevantNews(query: string, results: WebResult[]): WebResult[] {
  const words = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(w => w.length > 2 && !STOP_WORDS.has(w));
  if (words.length === 0) return [];
  const need = Math.ceil(words.length / 2);
  return results.filter(r => {
    const title = r.title.toLowerCase();
    return words.filter(w => title.includes(w)).length >= need;
  });
}

/** Drops encyclopedia hits that share no real word with the question. */
export function relevantTo(query: string, results: WebResult[]): WebResult[] {
  const words = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(w => w.length > 2 && !STOP_WORDS.has(w));
  if (words.length === 0) return results;
  return results.filter(r => {
    const title = r.title.toLowerCase();
    return words.some(w => title.includes(w));
  });
}

async function getText(url: string): Promise<string> {
  const reply = await NetSecrets.httpGet(url, { Accept: 'application/rss+xml, application/xml, text/xml' });
  if (reply.status >= 400) throw new Error(`The news service answered ${reply.status}`);
  return reply.body;
}

/** Today's top stories for the phone's country. */
export async function topHeadlines(): Promise<WebResult[]> {
  const r = await phoneRegion();
  const xml = await getText(`https://news.google.com/rss?hl=${r.hl}&gl=${r.gl}&ceid=${encodeURIComponent(r.ceid)}`);
  return parseNewsRss(xml);
}

export async function searchNews(query: string): Promise<WebResult[]> {
  const r = await phoneRegion();
  const xml = await getText(
    `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=${r.hl}&gl=${r.gl}&ceid=${encodeURIComponent(r.ceid)}`,
  );
  return parseNewsRss(xml);
}

export interface GeoPlace {
  name: string;
  latitude: number;
  longitude: number;
  admin1?: string;
  country?: string;
  country_code?: string;
  population?: number;
}

/** The phone's own country first, then the biggest place of that name. */
export function pickPlace(places: GeoPlace[], country: string): GeoPlace | undefined {
  const home = places.filter(p => (p.country_code ?? '').toUpperCase() === country.toUpperCase());
  const pool = home.length ? home : places;
  return [...pool].sort((a, b) => (b.population ?? 0) - (a.population ?? 0))[0];
}

/** Older or everyday names the weather service doesn't know. */
const PLACE_NAMES: Record<string, string> = {
  bangalore: 'Bengaluru', bombay: 'Mumbai', madras: 'Chennai', calcutta: 'Kolkata',
  gurgaon: 'Gurugram', poona: 'Pune', mysore: 'Mysuru', trivandrum: 'Thiruvananthapuram',
  cochin: 'Kochi', baroda: 'Vadodara', benares: 'Varanasi', banaras: 'Varanasi',
  pondicherry: 'Puducherry', pondy: 'Puducherry', mangalore: 'Mangaluru', calicut: 'Kozhikode',
  vizag: 'Visakhapatnam', bhubaneshwar: 'Bhubaneswar', ooty: 'Udhagamandalam', trichy: 'Tiruchirappalli',
};

export function officialPlaceName(place: string): string {
  return PLACE_NAMES[place.trim().toLowerCase()] ?? place;
}

async function geocode(name: string, country?: string): Promise<GeoPlace[]> {
  const only = country ? `&countryCode=${encodeURIComponent(country)}` : '';
  const geo = (await getJson(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=8&language=en&format=json${only}`,
  )) as { results?: GeoPlace[] };
  return geo.results ?? [];
}

/** A city's name and UTC offset (seconds), for "what time is it in London". */
export async function cityOffset(place: string): Promise<{ name: string; offsetSeconds: number } | null> {
  // The best-known city of that name anywhere (Dubai is the one in the UAE,
  // not a village of the same name at home).
  const places = await geocode(officialPlaceName(place));
  const spot = pickPlace(places, '');
  if (!spot) return null;
  const json = (await getJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${spot.latitude}&longitude=${spot.longitude}&current=temperature_2m&timezone=auto&forecast_days=1`,
  )) as { utc_offset_seconds?: number };
  if (typeof json.utc_offset_seconds !== 'number') return null;
  return { name: [spot.name, spot.country].filter(Boolean).join(', '), offsetSeconds: json.utc_offset_seconds };
}

export async function searchWeather(place: string): Promise<ProviderResult | null> {
  const home = (await phoneRegion()).gl;
  const official = officialPlaceName(place);
  // In the phone's own country first; then anywhere.
  let places = await geocode(official, home);
  if (places.length === 0) places = await geocode(official);
  const spot = pickPlace(places, home);
  if (!spot) return null;
  const json = await getJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${spot.latitude}&longitude=${spot.longitude}` +
      '&current=temperature_2m,weather_code,relative_humidity_2m,wind_speed_10m' +
      '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code' +
      '&timezone=auto&forecast_days=2',
  );
  const name = [spot.name, spot.admin1].filter(Boolean).join(', ');
  const answer = describeWeather(name, json);
  const weather = parseWeather(name, json);
  if (!answer || !weather) return null;
  return {
    answer,
    kind: 'weather',
    weather,
    results: [
      {
        title: `Weather in ${name}`,
        url: `https://open-meteo.com/en/docs#latitude=${spot.latitude}&longitude=${spot.longitude}`,
        snippet: answer,
        site: 'open-meteo.com',
      },
    ],
  };
}

export async function getJson(url: string, headers: Record<string, string> = {}): Promise<unknown> {
  const reply = await NetSecrets.httpGet(url, { Accept: 'application/json', ...headers });
  if (reply.status === 401 || reply.status === 403) throw new Error('The search key was refused');
  if (reply.status === 429) throw new Error('Too many searches right now; try again in a minute');
  if (reply.status >= 400) throw new Error(`The search service answered ${reply.status}`);
  try {
    return JSON.parse(reply.body);
  } catch {
    throw new Error('The search service sent something unreadable');
  }
}

/** "pictures of the Taj Mahal", "show me photos of tigers" → what to show. */
export function picturesSubject(query: string): string | null {
  const m =
    query.match(/\b(?:pictures?|photos?|images?|pics)\s+of\s+(?:a\s+|an\s+|the\s+)?(.+)$/i) ??
    query.match(/^(?:show me\s+|find\s+)?(.+?)\s+(?:pictures|photos|images|pics)$/i);
  const subject = m?.[1]?.replace(/[?.!]+$/, '').trim();
  return subject && subject.length > 1 ? subject : null;
}

export function parseCommons(json: unknown): PictureResult[] {
  const j = json as {
    query?: {
      pages?: Record<
        string,
        { title?: string; index?: number; imageinfo?: Array<{ thumburl?: string; descriptionurl?: string; mime?: string }> }
      >;
    };
  };
  return Object.values(j.query?.pages ?? {})
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map(p => {
      const info = p.imageinfo?.[0];
      if (!info?.thumburl || !/^image\/(jpeg|png|webp)$/.test(info.mime ?? '')) return null;
      return {
        thumb: info.thumburl,
        title: (p.title ?? '').replace(/^File:/, '').replace(/\.[a-z]+$/i, '').replace(/[_-]+/g, ' '),
        page: info.descriptionurl ?? info.thumburl,
      };
    })
    .filter((x): x is PictureResult => !!x)
    .slice(0, 10);
}

async function searchPictures(subject: string): Promise<PictureResult[]> {
  const json = await getJson(
    'https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=14' +
      `&gsrsearch=${encodeURIComponent(subject)}&prop=imageinfo&iiprop=url|mime&iiurlwidth=480&format=json`,
  );
  return parseCommons(json);
}

export function parseWikiSummary(json: unknown): FactCard | null {
  const j = json as {
    type?: string;
    title?: string;
    extract?: string;
    thumbnail?: { source?: string };
    content_urls?: { mobile?: { page?: string }; desktop?: { page?: string } };
  };
  if (!j.extract || j.type === 'disambiguation') return null;
  return {
    title: j.title ?? '',
    extract: j.extract,
    image: j.thumbnail?.source,
    url: j.content_urls?.mobile?.page ?? j.content_urls?.desktop?.page ?? '',
  };
}

async function wikiSummary(title: string): Promise<FactCard | null> {
  const json = await getJson(
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`,
  );
  return parseWikiSummary(json);
}

async function searchProvider(
  query: string,
  settings: WebSearchSettings,
  freshness: 'day' | 'week' | null,
): Promise<ProviderResult> {
  const q = encodeURIComponent(query);
  if (settings.provider === 'brave') {
    const key = await NetSecrets.getSecret(SECRET_BRAVE_KEY);
    if (!key) throw new Error('Add your Brave Search key in Phone access & safety › Web search');
    const fresh = freshness === 'day' ? '&freshness=pd' : freshness === 'week' ? '&freshness=pw' : '';
    const json = await getJson(
      `https://api.search.brave.com/res/v1/web/search?q=${q}&count=8&safesearch=moderate${fresh}`,
      { 'X-Subscription-Token': key },
    );
    return { results: parseBrave(json) };
  }
  if (settings.provider === 'searxng') {
    const base = (settings.searxngUrl ?? '').trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(base)) {
      throw new Error('Add your SearXNG address in Phone access & safety › Web search');
    }
    const range = freshness ? `&time_range=${freshness}` : '';
    const json = await getJson(`${base}/search?q=${q}&format=json&safesearch=1${range}`);
    return { results: parseSearxng(json) };
  }
  // Pictures, whichever search is set: Wikimedia Commons (free to show).
  const subject = picturesSubject(query);
  if (subject) {
    const pictures = await searchPictures(subject).catch(() => [] as PictureResult[]);
    if (pictures.length > 0) {
      return {
        kind: 'pictures',
        pictures,
        results: [{ title: `Pictures of ${subject}`, url: `https://commons.wikimedia.org/w/index.php?search=${encodeURIComponent(subject)}`, snippet: '', site: 'commons.wikimedia.org' }],
      };
    }
  }
  // Basic: free services, no key and no account.
  // Weather: Open-Meteo.
  const place = weatherPlace(query);
  if (place) {
    const w = await searchWeather(place).catch(() => null);
    if (w) return w;
  }
  // News, prices, scores, anything "today": Google News headlines.
  if (wantsCurrent(query)) {
    const news = relevantNews(query, await searchNews(query).catch(() => [] as WebResult[]));
    if (news.length > 0) return { kind: 'news', results: news };
  }
  // Facts: DuckDuckGo instant answers and Wikipedia, only hits that match.
  const [instant, wiki] = await Promise.all([
    getJson(`https://api.duckduckgo.com/?q=${q}&format=json&no_html=1&skip_disambig=1&no_redirect=1`)
      .then(parseDuckInstant)
      .catch(() => ({ answer: undefined, results: [] as WebResult[] })),
    getJson(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${q}&format=json&srlimit=4&utf8=1`,
    )
      .then(j => parseWikipedia(j))
      .catch(() => [] as WebResult[]),
  ]);
  const results = [...instant.results];
  const goodWiki = relevantTo(query, wiki);
  for (const w of goodWiki) if (!results.some(r => r.url === w.url)) results.push(w);
  if (results.length === 0 && !instant.answer) {
    // Nothing in the encyclopedia: headlines may still answer it.
    const news = relevantNews(query, await searchNews(query).catch(() => [] as WebResult[]));
    return { kind: 'news', results: news };
  }
  // The best Wikipedia article as a card with its photo.
  const fact = goodWiki[0] ? await wikiSummary(goodWiki[0].title).catch(() => null) : null;
  if (fact) {
    // The article the answer comes from is source [1].
    const first = result(fact.title, fact.url || goodWiki[0].url, fact.extract);
    const rest = results.filter(r => r.title.toLowerCase() !== fact.title.toLowerCase());
    return { kind: 'facts', answer: instant.answer, results: [first, ...rest].slice(0, 6), fact };
  }
  return { kind: 'facts', answer: instant.answer, results: results.slice(0, 6) };
}

/** Runs one search with an already-cleaned query. */
export async function runWebSearch(
  query: string,
  removed: string[],
  settings: WebSearchSettings,
  freshness: 'day' | 'week' | null,
): Promise<WebSearchOutcome> {
  const found = await searchProvider(query, settings, freshness);
  return { ...found, query, removed, provider: settings.provider };
}

// ---------------------------------------------------------------------------
// Using the results

export function toSources(outcome: WebSearchOutcome): SourceLink[] {
  return outcome.results.map(r => ({ title: r.title, url: r.url, site: r.site }));
}

/** Results as numbered notes for the model to answer from and cite. */
export function resultsForModel(outcome: WebSearchOutcome, pageText?: string): string {
  const lines = outcome.results.map(
    (r, i) => `[${i + 1}] ${r.title} (${r.site}${r.age ? `, ${r.age}` : ''})\n${r.snippet.slice(0, 420)}`,
  );
  return [
    `Web results for “${outcome.query}”${outcome.answer ? `\nDirect answer: ${outcome.answer}` : ''}:`,
    ...lines,
    pageText ? `\nMore from [1]:\n${pageText.slice(0, 1800)}` : '',
    '\nAnswer from these results only and cite them like [1]. If they do not answer the question, say so.',
  ]
    .filter(Boolean)
    .join('\n');
}

/** A readable reply without a model. */
export function describeResults(outcome: WebSearchOutcome): string {
  if (outcome.results.length === 0 && !outcome.answer) {
    return outcome.provider === 'basic'
      ? `I didn’t find anything for “${outcome.query}”. Try different words, or add a Brave Search key in Phone access & safety › Web search for full web results.`
      : `I didn’t find anything for “${outcome.query}”.`;
  }
  if (outcome.answer && outcome.results.length <= 1) {
    return `**${outcome.answer}** [1]`;
  }
  const head = outcome.answer ? `**${outcome.answer}**\n\n` : '';
  const items = outcome.results
    .slice(0, 5)
    .map((r, i) =>
      r.news
        ? // A headline: who said it and when.
          `${i + 1}. **${r.title}** — ${r.site}${r.age ? `, ${r.age}` : ''} [${i + 1}]`
        : `${i + 1}. **${r.title}** — ${r.snippet.slice(0, 220)}${r.snippet.length > 220 ? '…' : ''} [${i + 1}]`,
    )
    .join('\n');
  const news = outcome.results.some(r => r.news);
  return `${head}${news ? `Latest on “${outcome.query}”` : `Here’s what the web says about “${outcome.query}”`}:\n\n${items}`;
}
