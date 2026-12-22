/**
 * The morning brief: weather, gold rate, top news, today's plans and who
 * messaged, put together without the AI model so it is quick and also runs
 * in the background at the time the user picked.
 */
import type { BriefSettings, SourceLink, UserPreferences } from '../types/ui';

export type { BriefSettings };

export const DEFAULT_BRIEF_TIME = '07:30';

interface WeatherLike {
  place: string;
  temp: number;
  desc: string;
  emoji: string;
  min?: number;
  max?: number;
  rainChance?: number;
}

interface Headline {
  title: string;
  url: string;
  site: string;
  age?: string;
}

interface Notice {
  appName: string;
  title: string;
}

export interface BriefDeps {
  weather: (city: string) => Promise<WeatherLike | null>;
  news: (query: string) => Promise<Headline[]>;
  topNews: () => Promise<Headline[]>;
  /** Events and reminders left today, already labelled ("Dentist at 4:30 PM"). */
  agenda: () => Promise<string[]>;
  /** Open to-dos without a time (timed ones are in the agenda). */
  todos?: () => Promise<Array<{ text: string; leftOver: boolean }>>;
  notifications: () => Promise<Notice[]>;
  /** Recent/previous SMS messages (fallback/addition alongside notifications). */
  sms?: () => Promise<Array<{ sender: string }>>;
  /** Who is waiting for an answer, the longest first; null when Dex can't tell. Said instead of the two above. */
  waiting?: () => Promise<string[] | null>;
}

export interface Brief {
  text: string;
  sources: SourceLink[];
}

/** The city for weather: the brief setting, else "I live in Nellore" in memories. */
export function briefCity(prefs: Pick<UserPreferences, 'memories'> & { brief?: BriefSettings }): string | null {
  const set = prefs.brief?.city?.trim();
  if (set) return set;
  for (const m of prefs.memories ?? []) {
    const hit = m.text.match(
      /\b(?:i live in|i'm from|i am from|my city is|i stay in|my hometown is|i'm in|i am in)\s+([A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+)?)/i,
    );
    if (hit) return hit[1];
  }
  return null;
}

function greeting(hour: number): string {
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
}

/** "WhatsApp: Amma, Ravi and 2 more · Gmail: 3" */
export function summarizeNotices(list: Notice[]): string {
  const byApp = new Map<string, string[]>();
  for (const n of list) {
    const who = n.title.replace(/\s*\(\d+ (?:new )?messages?\)$/i, '').trim();
    if (!who || who === n.appName) continue;
    const names = byApp.get(n.appName) ?? [];
    if (!names.includes(who)) names.push(who);
    byApp.set(n.appName, names);
  }
  return [...byApp.entries()]
    .map(([app, names]) => {
      const shown = names.slice(0, 3).join(', ');
      return `${app}: ${shown}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`;
    })
    .join(' · ');
}

export async function buildMorningBrief(
  opts: { city: string | null; name?: string; now?: Date },
  deps: BriefDeps,
): Promise<Brief> {
  const now = opts.now ?? new Date();
  const sources: SourceLink[] = [];
  const cite = (h: Headline): string => {
    sources.push({ title: h.title, url: h.url, site: h.site });
    return `[${sources.length}]`;
  };
  const safe = <T,>(p: Promise<T>, fallback: T) => p.catch(() => fallback);

  const waiting = deps.waiting ? await safe(deps.waiting(), null) : null;
  const [weather, gold, top, plans, notices, smsSenders, todos] = await Promise.all([
    opts.city ? safe(deps.weather(opts.city), null) : Promise.resolve(null),
    safe(deps.news(`gold rate today${opts.city ? ` ${opts.city}` : ''}`), [] as Headline[]),
    safe(deps.topNews(), [] as Headline[]),
    safe(deps.agenda(), [] as string[]),
    waiting ? [] : safe(deps.notifications(), [] as Notice[]),
    deps.sms && !waiting ? safe(deps.sms(), [] as Array<{ sender: string }>) : Promise.resolve([] as Array<{ sender: string }>),
    deps.todos ? safe(deps.todos(), []) : Promise.resolve([] as Array<{ text: string; leftOver: boolean }>),
  ]);

  const first = opts.name?.split(/\s+/)[0];
  const lines: string[] = [`**${greeting(now.getHours())}${first ? `, ${first}` : ''}!**`];

  if (weather) {
    const range = weather.min != null && weather.max != null ? `, today ${weather.min}–${weather.max}°C` : '';
    const rain = weather.rainChance != null ? `, ${weather.rainChance}% chance of rain` : '';
    lines.push(`${weather.emoji} **Weather:** ${weather.temp}°C and ${weather.desc} in ${weather.place}${range}${rain}.`);
  } else if (!opts.city) {
    lines.push('🌤️ **Weather:** set your city in You › Morning note to see it here.');
  }

  if (gold[0]) {
    lines.push(`🪙 **Gold:** ${gold[0].title} (${gold[0].site}) ${cite(gold[0])}`);
  }

  lines.push(
    plans.length
      ? `📅 **Today:** ${plans.slice(0, 4).join(', ')}${plans.length > 4 ? ` and ${plans.length - 4} more` : ''}.`
      : '📅 **Today:** nothing planned.',
  );

  if (todos.length) {
    const left = todos.filter(t => t.leftOver).length;
    const note = left ? ` (${left} left from before)` : '';
    lines.push(
      `✅ **To-do${note}:** ${todos.slice(0, 4).map(t => t.text).join(', ')}${todos.length > 4 ? ` and ${todos.length - 4} more` : ''}.`,
    );
  }

  const combinedNotices: Notice[] = [
    ...notices,
    ...smsSenders
      .map(s => s.sender?.trim())
      .filter((s): s is string => Boolean(s))
      .map(sender => ({ appName: 'SMS', title: sender })),
  ];
  const msgs = summarizeNotices(combinedNotices);
  if (waiting) {
    lines.push(
      waiting.length
        ? `💬 **Waiting for an answer:** ${waiting.slice(0, 4).join(', ')}${waiting.length > 4 ? ` and ${waiting.length - 4} more` : ''}.`
        : '💬 **Messages:** nobody is waiting for an answer.',
    );
  } else if (msgs) lines.push(`💬 **Messages:** ${msgs}.`);

  if (top.length) {
    lines.push('📰 **Top news:**');
    for (const h of top.slice(0, 3)) lines.push(`- ${h.title} (${h.site}) ${cite(h)}`);
  }

  return { text: lines.join('\n'), sources };
}

/** Next "HH:MM" from now (today if still ahead, else tomorrow). */
export function nextBriefTime(time: string, now = new Date()): number {
  const m = time.match(/^(\d{1,2}):(\d{2})$/);
  const h = m ? Math.min(23, Number(m[1])) : 7;
  const min = m ? Math.min(59, Number(m[2])) : 30;
  const at = new Date(now);
  at.setHours(h, min, 0, 0);
  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);
  return at.getTime();
}

/** "morning brief", "brief me", "my day", "daily brief". */
export function isBriefRequest(prompt: string): boolean {
  const p = prompt.trim().replace(/[?.!]+$/, '');
  if (/^(?:write|draft|create|make|explain|what\s+is\s+an?)\b/i.test(p)) return false;
  return (
    /\b(?:(?:morning|daily|evening|today'?s)\s+brief(?:ing)?|brief\s+me|briefing)\b/i.test(p) ||
    /^(?:(?:what|how)(?:['’]?s|\s+is)?\s+)?(?:about\s+)?my\s+day(?:\s+(?:today|look(?:ing)?(?:\s+like)?|like))*$/i.test(p) ||
    /^(?:start|plan|tell\s+me\s+about|give\s+me|show(?:\s+me)?)\s+my\s+day$/i.test(p)
  );
}
