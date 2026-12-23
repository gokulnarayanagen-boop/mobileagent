import { editDistance, matchAppName, type NamedApp } from './AppNames';

/** "Open Brave and search for cricket scores", "search lofi on YouTube". */
export interface AppSearch {
  query: string;
  /** Empty for the phone's own browser. */
  app: string;
  /** "…and play it": start the first video too. */
  play?: boolean;
}

const LEAD = '^(?:(?:hey|ok)\\s+dex[,\\s]+)?(?:(?:can|could|will|would)\\s+you\\s+)?(?:please\\s+)?';
const OPEN_AND_SEARCH = new RegExp(
  `${LEAD}(?:open|launch|go\\s+to)(?:\\s+(?:the\\s+)?(.+?))?(?:\\s+app)?\\s+(?:and|then|and\\s+then|&)\\s+(?:search|look\\s+up|look\\s+for|find|google)(?:\\s+for)?\\s+(.+)$`,
  'i',
);
const SEARCH_IN = new RegExp(`${LEAD}(?:search|look\\s+up|look|find|show(?:\\s+me)?)(?:\\s+for)?\\s+(.+)\\s+(?:in|on)\\s+(?:the\\s+)?(.+?)(?:\\s+app)?$`, 'i');

const KNOWN: Record<string, string> = {
  youtube: 'com.google.android.youtube',
  'you tube': 'com.google.android.youtube',
  netflix: 'com.netflix.mediaclient',
  spotify: 'com.spotify.music',
  'play store': 'com.android.vending',
  'google play': 'com.android.vending',
  maps: 'com.google.android.apps.maps',
  'google maps': 'com.google.android.apps.maps',
  chrome: 'com.android.chrome',
  brave: 'com.brave.browser',
  firefox: 'org.mozilla.firefox',
  edge: 'com.microsoft.emmx',
  crunchyroll: 'com.crunchyroll.crunchyroid',
  'crunchy roll': 'com.crunchyroll.crunchyroid',
  hotstar: 'in.startv.hotstar',
  'jio hotstar': 'in.startv.hotstar',
  jiohotstar: 'in.startv.hotstar',
  'prime video': 'com.amazon.avod.thirdpartyclient',
};
const ANY_BROWSER = /^(?:(?:my\s+)?(?:web\s+)?browser|google|internet|web)$/i;
/** "Googl5", "gogle", "youtub": one slip away from a name that is searched in. */
const SLIPS = ['google', 'youtube', 'netflix', 'spotify', 'hotstar', 'firefox'];
const nameMeant = (name: string): string => {
  if (KNOWN[name] || ANY_BROWSER.test(name)) return name;
  if (/^g[o0]+g+(?:el|al|il)$/.test(name)) return 'google';
  return SLIPS.find(n => name[0] === n[0] && name.length > 4 && editDistance(name, n) === 1) ?? name;
};
const BROWSERS = new Set([
  'com.android.chrome',
  'com.brave.browser',
  'org.mozilla.firefox',
  'com.microsoft.emmx',
  'com.sec.android.app.sbrowser',
  'com.opera.browser',
  'com.duckduckgo.mobile.android',
  'com.vivo.browser',
]);

const AND_PLAY =
  /[,\s]+(?:and|then|and\s+then)\s+play(?:\s+(?:it|that|this|one|any|(?:the\s+)?first(?:\s+(?:one|video|song|result))?|(?:a|the)\s+(?:video|song)))?$/i;
const PLAY_IN = new RegExp(`${LEAD}play\\s+(.+)\\s+(?:in|on)\\s+(?:the\\s+)?(you\\s?tube)(?:\\s+app)?$`, 'i');

export function parseAppSearch(raw: string): AppSearch | null {
  const said = raw.trim().replace(/[.!?]+$/, '').replace(/\s+please$/i, '');
  const playIn = said.match(PLAY_IN);
  if (playIn) return { app: 'youtube', query: playIn[1].trim(), play: true };
  const p = said.replace(AND_PLAY, '');
  const found = parseSearch(p);
  if (!found || p === said) return found;
  // Something to play, with no app named: YouTube.
  return { ...found, app: found.app || 'youtube', play: true };
}

function parseSearch(p: string): AppSearch | null {
  const open = p.match(OPEN_AND_SEARCH);
  if (open) {
    const named = (open[1] ?? '').trim();
    // "Open and search for X in YouTube"
    const inside = named ? null : parseSearch(`search for ${open[2]}`);
    return inside ?? { app: named, query: open[2].trim() };
  }
  // "Restaurants in Chennai" is not an app: only names known to be one.
  const inApp = p.match(SEARCH_IN);
  const name = nameMeant(inApp?.[2].trim().toLowerCase() ?? '');
  if (inApp && (KNOWN[name] || ANY_BROWSER.test(name))) {
    return { app: name, query: inApp[1].trim() };
  }
  return null;
}

/** The words of a search in Google or a browser, not in another app. */
export function webWords(raw: string): string | null {
  const s = parseAppSearch(raw);
  return s && !s.play && (!s.app || ANY_BROWSER.test(s.app)) ? s.query : null;
}

export interface FoundVideo {
  title: string;
  /** "49 min", or empty. */
  length: string;
}

const VIDEO_RE =
  /^(.+?)\s+[-–—]\s+((?:\d+\s+(?:hours?|minutes?|seconds?)(?:,\s*|\s+)?)+)/i;

/** A video's title and length from its screen label; null for ads and buttons. */
export function readVideo(label: string): FoundVideo | null {
  if (/(?:^|[-–—]\s*)(?:sponsored|ad|advertisement)\b/i.test(label)) return null;
  const m = label.match(VIDEO_RE);
  // "51 minutes ago" is when a Short was posted, not a length.
  if (!m || /^\s*ago\b/i.test(label.slice(m[0].length))) return null;
  const n = (unit: string) => Number(m[2].match(new RegExp(`(\\d+)\\s+${unit}`, 'i'))?.[1] ?? 0);
  const [h, min, sec] = [n('hour'), n('minute'), n('second')];
  const length = h ? `${h} h ${min} min` : min ? `${min} min` : `${sec} sec`;
  return { title: m[1].trim(), length };
}

/** The first real video in YouTube's results, read from its screen labels. */
export function firstVideo<T extends { label: string }>(items: T[]): T | null {
  return items.find(i => readVideo(i.label) !== null) ?? null;
}

const ORDER = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
const WORDS = ['one', 'two', 'three', 'four', 'five', 'six'];

/** "Play 2", "the second one", "play the lamborghini one": picks from a list just shown. */
export function parsePick(raw: string): { index: number } | { words: string } | null {
  const p = raw.trim().toLowerCase().replace(/[.!?]+$/, '').replace(/\s+please$/, '');
  const num = p.match(
    /^(?:(?:play|select|choose|pick|open)\s+)?(?:the\s+)?(?:(?:number|no\.?|option|video)\s+)?([1-9]\d?|one|two|three|four|five|six)$/,
  );
  if (num) {
    const at = WORDS.indexOf(num[1]);
    return { index: at >= 0 ? at : Number(num[1]) - 1 };
  }
  const nth = p.match(
    /^(?:(?:play|select|choose|pick|open)\s+)?(?:the\s+)?(first|second|third|fourth|fifth|sixth|[1-6](?:st|nd|rd|th))(?:\s+(?:one|video|option))?$/,
  );
  if (nth) {
    const at = ORDER.indexOf(nth[1]);
    return { index: at >= 0 ? at : Number(nth[1][0]) - 1 };
  }
  const words = p.match(/^(?:play|select|choose|pick)\s+(?:the\s+)?(.+?)\s+(?:one|video)$/);
  return words ? { words: words[1] } : null;
}

const squashWords = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const CHROME_RE =
  /^(?:home|search|browse|simulcasts?|news|account|my lists?|settings|clear.*|back|cancel|close|voice search|filters?|more.*|all|top results|series|movies?|episodes?|music|navigate up|menu|see all|view all|shows?|start free trial.*|go premium.*|try premium.*|no results.*)$/i;

/** What a search turned up: new things on screen, the ones naming the query first. */
export function searchResults(before: string[], after: string[], query: string): string[] {
  const old = new Set(before);
  const q = squashWords(query);
  const fresh = [...new Set(after.map(l => l.trim()))].filter(
    l => l.length > 1 && !old.has(l) && !CHROME_RE.test(l) && squashWords(l) !== '',
  );
  const words = q.split(' ').filter(w => w.length > 2);
  const named = fresh.filter(l => {
    const t = squashWords(l);
    return words.length > 0 && words.some(w => t.includes(w));
  });
  // The words typed, offered back as a suggestion, are not a result by themselves.
  const real = (named.length > 0 ? named : fresh).filter(l => squashWords(l) !== q || named.length === 1 || l !== l.toLowerCase());
  return real.slice(0, 5);
}

/** The button that starts an episode or film on its own page. */
export const START_RE = /^(?:(?:start|continue|resume)\s+watching|play\b|watch\s+(?:now|first|episode|latest)|resume\b)/i;

/** The numbered list a paired device sent back, to offer as buttons. */
export const listedVideos = (reply: string): number[] =>
  /^(?:More )?(?:videos|results) for /i.test(reply)
    ? [...reply.matchAll(/^(\d{1,2})\. /gm)].map(m => Number(m[1]))
    : [];

/** "Show more", "scroll some more", "more videos": the next ones after a list. */
export const asksMore = (raw: string): boolean =>
  /^(?:(?:can|could)\s+you\s+)?(?:please\s+)?(?:(?:scroll|show|see|load|list|get|give|find)\s+(?:me\s+)?(?:(?:some|a\s+few|a\s+bit|a\s+little|the)\s+)?(?:more|other|next)(?:\s+(?:videos?|results?|ones|movies?|shows?|songs?|options?))?|(?:(?:some|the)\s+)?(?:more|other|next)\s+(?:videos|results|ones|movies|shows|songs|options))(?:\s+please)?[.!?]*$/i.test(
    raw.trim(),
  );

/** Which installed app was meant; null for any browser, undefined if not here. */
export function findSearchApp(name: string, apps: NamedApp[]): NamedApp | null | undefined {
  if (!name || ANY_BROWSER.test(name)) return null;
  const known = apps.find(a => a.packageName === KNOWN[name.toLowerCase()]);
  if (known) return known;
  const match = matchAppName(name, apps);
  return match && 'app' in match ? match.app : undefined;
}

/** The address that opens results in that app; null if it has none. */
export function searchUrl(query: string, packageName: string | null): string | null {
  const q = encodeURIComponent(query);
  if (packageName === null || BROWSERS.has(packageName)) {
    return packageName === 'com.brave.browser'
      ? `https://search.brave.com/search?q=${q}`
      : `https://www.google.com/search?q=${q}`;
  }
  switch (packageName) {
    case 'com.google.android.youtube':
      // YouTube ignores a search identical to the one it was first opened with,
      // so each address ends in a number that changes.
      return `https://www.youtube.com/results?search_query=${q}&n=${Date.now() % 1000000}`;
    case 'com.netflix.mediaclient':
      return `https://www.netflix.com/search?q=${q}`;
    case 'com.spotify.music':
      return `spotify:search:${q}`;
    case 'com.android.vending':
      return `market://search?q=${q}`;
    case 'com.google.android.apps.maps':
      return `geo:0,0?q=${q}`;
    default:
      return null;
  }
}

/** A button or box that starts a search, not one that is about searching. */
export function isSearchLabel(label: string): boolean {
  return (
    /\bsearch\b/i.test(label) &&
    label.length < 60 &&
    !/\b(?:feedback|help|support|clear|delete|remove|close|cancel|voice|history|recent|image|lens|camera)\b/i.test(label)
  );
}

/** The box to type a search in. Never a message or comment box. */
export function findSearchBox<T extends { label: string; editable: boolean; centerY: number }>(
  elements: T[],
): T | null {
  const boxes = elements
    .filter(e => e.editable && !/\b(?:message|comment|reply|chat|caption|password|email|e-mail|phone|pin|otp)\b/i.test(e.label))
    .sort((a, b) => a.centerY - b.centerY);
  return boxes.find(e => isSearchLabel(e.label)) ?? boxes[0] ?? null;
}
