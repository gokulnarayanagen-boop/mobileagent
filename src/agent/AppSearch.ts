import { matchAppName, type NamedApp } from './AppNames';

/** "Open Brave and search for cricket scores", "search lofi on YouTube". */
export interface AppSearch {
  query: string;
  /** Empty for the phone's own browser. */
  app: string;
}

const LEAD = '^(?:(?:hey|ok)\\s+dex[,\\s]+)?(?:(?:can|could|will|would)\\s+you\\s+)?(?:please\\s+)?';
const OPEN_AND_SEARCH = new RegExp(
  `${LEAD}(?:open|launch|go\\s+to)(?:\\s+(?:the\\s+)?(.+?))?(?:\\s+app)?\\s+(?:and|then|and\\s+then|&)\\s+(?:search|look\\s+up|look\\s+for|find|google)(?:\\s+for)?\\s+(.+)$`,
  'i',
);
const SEARCH_IN = new RegExp(`${LEAD}(?:search|look\\s+up|look|find)(?:\\s+for)?\\s+(.+)\\s+(?:in|on)\\s+(?:the\\s+)?(.+?)(?:\\s+app)?$`, 'i');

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
};
const ANY_BROWSER = /^(?:(?:my\s+)?(?:web\s+)?browser|google|internet|web)$/i;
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

export function parseAppSearch(raw: string): AppSearch | null {
  const p = raw.trim().replace(/[.!?]+$/, '').replace(/\s+please$/i, '');
  const open = p.match(OPEN_AND_SEARCH);
  if (open) return { app: (open[1] ?? '').trim(), query: open[2].trim() };
  // "Restaurants in Chennai" is not an app: only names known to be one.
  const inApp = p.match(SEARCH_IN);
  const name = inApp?.[2].trim().toLowerCase() ?? '';
  if (inApp && (KNOWN[name] || ANY_BROWSER.test(name))) {
    return { app: name, query: inApp[1].trim() };
  }
  return null;
}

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
      return `https://www.youtube.com/results?search_query=${q}`;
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
