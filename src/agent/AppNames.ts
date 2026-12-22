/** Finds the app someone meant when speech or typing got its name slightly wrong. */
export interface NamedApp {
  label: string;
  packageName: string;
}

const squash = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^\p{L}\p{N}]/gu, '');

/** Letters that sound alike, without vowels: "brief" and "brave" are both "brv". */
function soundKey(s: string): string {
  const k = s
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/[cq]/g, 'k')
    .replace(/[fw]/g, 'v')
    .replace(/z/g, 's');
  return (k[0] ?? '') + k.slice(1).replace(/[aeiouyh]/g, '').replace(/(.)\1+/g, '$1');
}

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      next[j] = Math.min(
        row[j] + 1,
        next[j - 1] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    row = next;
  }
  return row[b.length];
}

/** 0 is the same name; null is not close enough to act on. */
function nameScore(query: string, name: string): number | null {
  if (!query || !name) return null;
  if (query === name) return 0;
  if (query.length < 4 || name.length < 4) return null;
  const d = editDistance(query, name) / Math.max(query.length, name.length);
  if (d <= 0.25) return d;
  const key = soundKey(query);
  if (query[0] === name[0] && key.length >= 3 && key === soundKey(name)) return 0.26 + d / 100;
  return null;
}

/** The app meant, or the names to choose between when two fit equally well. */
export function matchAppName(
  query: string,
  apps: NamedApp[],
): { app: NamedApp } | { choices: string[] } | null {
  // "Brave app", but also "what's app".
  const asked = [...new Set([squash(query), squash(query.replace(/\s+app$/i, ''))])];
  for (const q of asked) {
    const found = matchOne(q, apps);
    if (found) return found;
  }
  return null;
}

function matchOne(q: string, apps: NamedApp[]): ReturnType<typeof matchAppName> {
  const scored = apps
    .map(app => {
      const words = app.label.split(/\s+/);
      const whole = nameScore(q, squash(app.label));
      const parts =
        words.length > 1 ? words.map(w => nameScore(q, squash(w))).filter(s => s !== null) : [];
      const part = parts.length > 0 ? Math.min(...parts) + 0.01 : null;
      const score = whole === null ? part : part === null ? whole : Math.min(whole, part);
      return { app, score };
    })
    .filter((s): s is { app: NamedApp; score: number } => s.score !== null)
    .sort((a, b) => a.score - b.score);
  if (scored.length === 0) return null;
  const tied = scored.filter(s => s.score - scored[0].score < 0.005);
  if (tied.length === 1) return { app: scored[0].app };
  return { choices: tied.slice(0, 3).map(t => t.app.label) };
}

/**
 * The recognizer's best reading of what was said. Its first guess, unless that
 * asks to open an app that isn't here and another guess names one that is.
 */
export function chooseHeard(guesses: string[], appLabels: string[]): string {
  const first = guesses[0] ?? '';
  const names = new Set(appLabels.map(squash));
  const target = (g: string) =>
    g
      .match(/\b(?:open|launch|start)\s+(?:the\s+)?(.+?)(?:\s+app)?(?:\s+(?:on|in)\s+(?:my\s+|the\s+)?\w+)?[.!?]*$/i)?.[1];
  const isApp = (g: string) => {
    const t = target(g);
    return t !== undefined && names.has(squash(t));
  };
  if (!target(first) || isApp(first)) return first;
  return guesses.find(isApp) ?? first;
}

/** What people call apps, and the packages that could be (first one installed wins). */
const NICKNAMES: Array<[RegExp, string[]]> = [
  [/^(?:g\s?pay|google\s?pay|gpay|tez)$/, ['com.google.android.apps.nbu.paisa.user']],
  [/^(?:phone\s?pe|phonepe)$/, ['com.phonepe.app']],
  [/^paytm$/, ['net.one97.paytm']],
  [/^(?:insta|instagram|ig)$/, ['com.instagram.android', 'com.instagram.lite']],
  [/^(?:fb|facebook)$/, ['com.facebook.katana', 'com.facebook.lite']],
  [/^(?:messenger|fb\s+messenger)$/, ['com.facebook.orca']],
  [/^(?:yt|you\s?tube)$/, ['com.google.android.youtube']],
  [/^(?:yt|you\s?tube)\s+music$/, ['com.google.android.apps.youtube.music']],
  [/^(?:whats\s?app|wa|watsapp)$/, ['com.whatsapp', 'com.whatsapp.w4b']],
  [/^whats\s?app\s+business$/, ['com.whatsapp.w4b']],
  [/^(?:tg|telegram)$/, ['org.telegram.messenger', 'org.telegram.messenger.web']],
  [/^(?:x|twitter)$/, ['com.twitter.android']],
  [/^(?:play\s?store|google\s+play(?:\s+store)?|app\s?store)$/, ['com.android.vending']],
  [/^(?:google\s+)?maps?$/, ['com.google.android.apps.maps']],
  [/^(?:gmail|e-?mails?|mails?)$/, ['com.google.android.gm']],
  [/^(?:google\s+)?photos$/, ['com.google.android.apps.photos', 'com.vivo.gallery']],
  [/^(?:gallery|albums?|pictures|photos)$/, ['com.vivo.gallery', 'com.sec.android.gallery3d', 'com.miui.gallery', 'com.coloros.gallery3d', 'com.oneplus.gallery', 'com.google.android.apps.photos']],
  [/^(?:camera|cam)$/, ['com.android.camera', 'com.vivo.camera', 'com.sec.android.app.camera', 'com.oneplus.camera', 'com.google.android.GoogleCamera', 'com.oppo.camera']],
  [/^(?:browser|internet|web\s+browser)$/, ['com.android.chrome', 'com.vivo.browser', 'com.sec.android.app.sbrowser', 'com.brave.browser', 'org.mozilla.firefox']],
  [/^(?:google\s+)?chrome$/, ['com.android.chrome']],
  [/^(?:messages?|sms|messaging|text\s+messages?)$/, ['com.google.android.apps.messaging', 'com.android.mms', 'com.samsung.android.messaging', 'com.vivo.mms']],
  [/^(?:phone|dialer|dial\s?pad|call\s+log|calls)$/, ['com.google.android.dialer', 'com.android.dialer', 'com.samsung.android.dialer', 'com.vivo.dialer', 'com.android.contacts']],
  [/^contacts?$/, ['com.google.android.contacts', 'com.android.contacts', 'com.samsung.android.app.contacts']],
  [/^(?:clock|alarms?|stop\s?watch)$/, ['com.google.android.deskclock', 'com.android.BBKClock', 'com.android.deskclock', 'com.sec.android.app.clockpackage', 'com.coloros.alarmclock']],
  [/^(?:calculator|calc)$/, ['com.google.android.calculator', 'com.android.calculator2', 'com.android.bbkcalculator', 'com.sec.android.app.popupcalculator', 'com.miui.calculator', 'com.coloros.calculator']],
  [/^(?:google\s+)?calendar$/, ['com.google.android.calendar', 'com.bbk.calendar', 'com.samsung.android.calendar', 'com.android.calendar']],
  [/^(?:files?|file\s+manager|my\s+files|downloads?)$/, ['com.google.android.apps.nbu.files', 'com.android.filemanager', 'com.sec.android.app.myfiles', 'com.mi.android.globalFileexplorer', 'com.coloros.filemanager']],
  [/^(?:recorder|voice\s+recorder|sound\s+recorder)$/, ['com.android.bbksoundrecorder', 'com.google.android.apps.recorder', 'com.sec.android.app.voicenote', 'com.android.soundrecorder']],
  [/^(?:notes?|note\s?pad)$/, ['com.google.android.keep', 'com.android.notes', 'com.samsung.android.app.notes', 'com.miui.notes', 'com.coloros.note']],
  [/^(?:hot\s?star|jio\s?hot\s?star|disney(?:\s+plus)?(?:\s+hotstar)?|jio\s?cinema)$/, ['in.startv.hotstar', 'com.jio.media.ondemand']],
  [/^(?:prime(?:\s+video)?|amazon\s+prime(?:\s+video)?)$/, ['com.amazon.avod.thirdpartyclient']],
  [/^amazon(?:\s+shopping)?$/, ['in.amazon.mShop.android.shopping', 'com.amazon.mShop.android.shopping']],
  [/^netflix$/, ['com.netflix.mediaclient']],
  [/^(?:zerodha(?:\s+kite)?|kite)$/, ['com.zerodha.kite3']],
  [/^(?:chat\s?gpt|gpt|open\s?ai)$/, ['com.openai.chatgpt']],
  [/^(?:google\s+)?meet$/, ['com.google.android.apps.tachyon', 'com.google.android.apps.meetings']],
  [/^(?:ms\s+|microsoft\s+)?teams$/, ['com.microsoft.teams']],
  [/^(?:google\s+)?drive$/, ['com.google.android.apps.docs']],
  [/^(?:irctc|rail\s+connect)$/, ['cris.org.in.prs.ima']],
  [/^(?:phone\s+)?settings$/, ['com.android.settings']],
];

/** Words said around a name that aren't in it: "the Chrome browser app". */
const AROUND = /^(?:the|my|our)\s+|\s+(?:app|application|browser|mobile|on\s+(?:my\s+)?phone|please|now)$/gi;

/**
 * The installed app a name means: nicknames first ("insta", "GPay"), then the
 * exact name, then a close spelling, then a name it is part of.
 */
export function findInstalledApp(
  query: string,
  apps: NamedApp[],
): { app: NamedApp } | { choices: string[] } | null {
  const plain = query.toLowerCase().replace(/[^\p{L}\p{N}\s.&+-]/gu, '').replace(/\s+/g, ' ').trim();
  const bare = plain.replace(AROUND, '').replace(AROUND, '').trim() || plain;
  const byPackage = apps.find(a => a.packageName.toLowerCase() === plain);
  if (byPackage) return { app: byPackage };
  const exact = apps.filter(a => squash(a.label) === squash(bare) || squash(a.label) === squash(plain));
  if (exact.length >= 1) return { app: exact[0] };
  for (const [re, packages] of NICKNAMES) {
    if (!re.test(bare) && !re.test(plain)) continue;
    for (const p of packages) {
      const hit = apps.find(a => a.packageName === p);
      if (hit) return { app: hit };
    }
  }
  // "Zerodha Kite" is saved as "Kite", from com.zerodha.kite3.
  const said = bare.split(' ').filter(w => w.length > 1);
  if (said.length > 1) {
    const branded = apps.filter(a => {
      const label = squash(a.label);
      return said.some(w => squash(w) === label) && said.every(w => squash(w) === label || a.packageName.toLowerCase().includes(squash(w)));
    });
    if (branded.length === 1) return { app: branded[0] };
  }
  // A whole word or the start of the name: "swiggy" for "Swiggy: Food Delivery".
  const q = squash(bare);
  if (q.length >= 3) {
    const starts = apps.filter(a => squash(a.label).startsWith(q));
    if (starts.length === 1) return { app: starts[0] };
    const inside = apps.filter(a => a.label.toLowerCase().split(/[^\p{L}\p{N}]+/u).some(w => w === bare));
    const pool = starts.length ? starts : inside;
    if (pool.length === 1) return { app: pool[0] };
    if (pool.length > 1) {
      const shortest = [...pool].sort((a, b) => a.label.length - b.label.length);
      return { choices: shortest.slice(0, 3).map(a => a.label) };
    }
  }
  return matchAppName(bare, apps);
}
