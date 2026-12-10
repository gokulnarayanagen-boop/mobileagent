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

export interface WebSearchOutcome {
  /** The words actually sent. */
  query: string;
  /** Personal details taken out before sending. */
  removed: string[];
  provider: WebSearchProvider;
  /** A direct answer (DuckDuckGo instant answer), when there is one. */
  answer?: string;
  results: WebResult[];
}

// ---------------------------------------------------------------------------
// 5. Only when needed

const ASKS_WEB =
  /\b(search (?:the )?(?:web|internet|online|google)|google (?:it|this|for)|look (?:it |this )?up online|on the (?:web|internet)|online)\b/i;
const CURRENT =
  /\b(news|headlines?|latest|breaking|today'?s|tonight'?s|this week'?s|currently|current|right now|live|score|scores|match|who won|winners?|results?|standings|price|prices|cost of|how much (?:is|does|are|do)|exchange rate|rates?|stock|share price|weather|forecast|temperature in|release date|launch(?:ed|ing)?|trending|elections?|box office|traffic|petrol|diesel|gold rate|silver rate)\b/i;
const PHONE =
  /\b(my (?:messages|texts|notifications|calendar|plans|schedule|reminders|battery|phone|screen|contacts|chats?|day|alarms?)|unread|notifications?|sms|remind me|reminders?|alarm|timer|volume|brightness|flashlight|torch|wi-?fi|bluetooth|battery)\b/i;

/** "my latest messages", "new texts", "unread chats" — about the phone, not the news. */
const PHONE_INBOX =
  /\b(?:my|unread|new)\b(?:\s+\w+){0,2}\s+(?:messages|texts|emails|mails|chats|notifications|calls)\b/i;

export function needsWebSearch(prompt: string): boolean {
  if (ASKS_WEB.test(prompt)) return true;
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
      /\b(?:search (?:the )?(?:web|internet|online|google) (?:for|about)?|google (?:it|this|for)|look (?:it |this )?up(?: online)?(?: for)?|find out|tell me|let me know|i want to know|do you know)\b/gi,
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
  return CURRENT.test(query) || freshnessFor(query) !== null;
}

/** "weather in Chennai today", "Chennai weather" → "Chennai". */
export function weatherPlace(query: string): string | null {
  if (!/\b(weather|forecast|temperature|rain(?:ing)?|humidity)\b/i.test(query)) return null;
  const tidy = (s: string) =>
    s
      .replace(/\b(today|tomorrow|tonight|now|right now|this week|currently|like|going to be|will it)\b/gi, ' ')
      .replace(/[?.!,]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const after = query.match(/\b(?:in|at|for|of)\s+([A-Za-z][A-Za-z .'-]{1,40})/i);
  if (after) {
    const place = tidy(after[1]);
    if (place && !/^(the|my|this|today)$/i.test(place)) return place;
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
  'the a an of in on at for to is are was were what whats who how much price prices rate rates today latest news current now about tell me and or with from by'.split(' '),
);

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

async function searchNews(query: string): Promise<WebResult[]> {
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

async function searchWeather(place: string): Promise<{ answer?: string; results: WebResult[] } | null> {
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
  if (!answer) return null;
  return {
    answer,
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

async function getJson(url: string, headers: Record<string, string> = {}): Promise<unknown> {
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

async function searchProvider(
  query: string,
  settings: WebSearchSettings,
  freshness: 'day' | 'week' | null,
): Promise<{ answer?: string; results: WebResult[] }> {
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
  // Basic: free services, no key and no account.
  // Weather: Open-Meteo.
  const place = weatherPlace(query);
  if (place) {
    const w = await searchWeather(place).catch(() => null);
    if (w) return w;
  }
  // News, prices, scores, anything "today": Google News headlines.
  if (wantsCurrent(query)) {
    const news = await searchNews(query).catch(() => [] as WebResult[]);
    if (news.length > 0) return { results: news };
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
  for (const w of relevantTo(query, wiki)) if (!results.some(r => r.url === w.url)) results.push(w);
  if (results.length === 0 && !instant.answer) {
    // Nothing in the encyclopedia: headlines may still answer it.
    const news = await searchNews(query).catch(() => [] as WebResult[]);
    return { results: news };
  }
  return { answer: instant.answer, results: results.slice(0, 6) };
}

/** Runs one search with an already-cleaned query. */
export async function runWebSearch(
  query: string,
  removed: string[],
  settings: WebSearchSettings,
  freshness: 'day' | 'week' | null,
): Promise<WebSearchOutcome> {
  const { answer, results } = await searchProvider(query, settings, freshness);
  return { query, removed, provider: settings.provider, answer, results };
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
