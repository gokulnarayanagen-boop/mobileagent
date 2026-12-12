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
