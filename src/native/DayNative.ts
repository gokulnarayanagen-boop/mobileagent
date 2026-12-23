/**
 * The phone's side of the day screens (DayModule.kt): who is waiting, the
 * memory, rules, scam warnings, the scroll guard, the morning note and the
 * widget. Without it (tests, another phone system) everything is just empty.
 */
import { NativeEventEmitter, NativeModules } from 'react-native';
import type { CapturedNotificationInfo } from './DeviceAgent';

export interface MemorySettings {
  chats: boolean;
  bank: boolean;
  shots: boolean;
  diary: boolean;
  /** 0 is always. */
  months: number;
}

export interface MemoryState extends MemorySettings {
  /** When Dex was installed: the first moment it may read. */
  since: number;
  photos: boolean;
  chatCount: number;
  shotCount: number;
  diaryCount: number;
}

export interface MemoryItem {
  id: string;
  kind: 'chat' | 'sms' | 'shot' | 'diary';
  app: string;
  who: string;
  body: string;
  at: number;
  /** Written by the user. */
  mine: boolean;
  /** The group's name, or the picture's address. */
  extra: string;
  score: number;
}

export type RuleWhen =
  | { type: 'unseen'; who: string; minutes: number }
  | { type: 'message'; who?: string; word?: string }
  | { type: 'charging'; after?: string }
  | { type: 'battery'; below: number }
  | { type: 'payment'; over: number }
  | { type: 'alarm' }
  | { type: 'headphones' }
  | { type: 'time'; at: string; days?: number[] };

export type RuleThen =
  | { type: 'ring' }
  | { type: 'dnd'; on: boolean }
  | { type: 'ringer'; mode: 'silent' | 'vibrate' | 'normal' }
  | { type: 'volume'; level: number }
  | { type: 'ask' }
  | { type: 'brief' }
  | { type: 'read' }
  | { type: 'say'; text: string }
  | { type: 'play'; query: string }
  | { type: 'open'; app: string }
  | { type: 'tell'; text: string };

export interface Rule {
  id: string;
  on: boolean;
  when: RuleWhen;
  then: RuleThen;
  /** The rule as the user reads it: "When …" and "…". */
  whenSays: string;
  say: string;
}

export interface Nudge {
  on: boolean;
  who: string[];
  minutes: number;
}

export interface RulesState {
  rules: Rule[];
  history: Record<string, { at: number; count: number }>;
  nudge: Partial<Nudge>;
}

export interface GuardState {
  on: boolean;
  apps: string[];
  after: number;
  /** Android's own count of opens may be read. */
  canCount: boolean;
  /** The accessibility service that sees which app is in front is on. */
  watching: boolean;
}

export interface AppUse {
  pkg: string;
  name: string;
  opens: number;
  /** Seven days, today last. */
  minutes: number[];
}

export interface WidgetDay {
  /** When it was written. */
  on: number;
  sms: Array<{ name: string; at: number }>;
  hidden: string[];
  /** Answered from Dex: not waiting unless they wrote after this. */
  gone: Array<{ name: string; at: number }>;
  plans: Array<{ id: string; kind: string; at: number; timed: boolean; time: string; what: string; passes?: boolean; reminderId?: string }>;
  /** left and share (0 to 100, gone today) only with a monthly limit. */
  money: { spent: string; any: boolean; left?: string; share?: number };
  owed: Array<{ who: string; dir: 'lent' | 'borrowed'; line: string; sum: string; due: number }>;
  show: { names: boolean; money: boolean };
  /** Taps the app has dealt with. */
  taken?: string[];
}

/** Tapped on the widget, and past its Undo. */
export interface WidgetTap {
  id: string;
  act: 'done' | 'later' | 'back';
  kind: 'todo' | 'reminder' | 'event' | 'bill' | 'owed';
  /** The plan line's id. */
  key: string;
  /** later: the new time. */
  to?: number;
  who?: string;
  dir?: 'lent' | 'borrowed';
}

const native = NativeModules.DayNative;

async function ask<T>(none: T, call: ((n: any) => Promise<unknown>) | null): Promise<T> {
  if (!native || !call) return none;
  const r = await call(native);
  if (typeof r !== 'string') return (r ?? none) as T;
  try {
    return JSON.parse(r) as T;
  } catch {
    return none;
  }
}

const NO_MEMORY: MemoryState = { chats: true, bank: true, shots: true, diary: true, months: 12, since: 0, photos: false, chatCount: 0, shotCount: 0, diaryCount: 0 };

export const DayNative = {
  available: !!native,

  /** Told when someone writes or is answered, while the app is open. */
  onChange(fn: () => void): () => void {
    if (!native) return () => undefined;
    const sub = new NativeEventEmitter(native).addListener('DayChanged', fn);
    return () => sub.remove();
  },

  /** Chats nobody opened or answered yet, those swiped away too. */
  waiting: () => ask<CapturedNotificationInfo[]>([], n => n.waiting()),

  memory: async (): Promise<MemoryState> => ({ ...NO_MEMORY, ...(await ask({}, n => n.memory())) }),
  changeMemory: (next: Partial<MemorySettings> & { hidden?: string[] }) => ask(false, n => n.changeMemory(JSON.stringify(next))),
  forgetMemory: () => ask(false, n => n.forgetMemory()),
  search: (words: string[], limit = 20, from = 0, to = Date.now() + 60000) => ask<MemoryItem[]>([], words.length ? n => n.search(words, limit, from, to) : null),
  removeMemory: (id: string) => ask(false, n => n.removeMemory(id)),
  /** People who wrote to the user alone, the latest first. */
  people: () => ask<string[]>([], n => n.people()),
  readScreenshots: (most = 12) => ask(0, n => n.readScreenshots(most)),
  openPicture: (uri: string) => ask(false, n => n.openPicture(uri)),

  addDiary: (text: string, title: string, at = Date.now()) => ask(false, n => n.addDiary(text, title, at)),
  diary: (limit = 400) => ask<MemoryItem[]>([], n => n.diary(limit)),
  /** Without a title the old one stays. */
  rewriteDiary: (id: string, text: string, title = '') => ask(false, n => n.rewriteDiary(id, text, title)),

  rules: async (): Promise<RulesState> => ({ rules: [], history: {}, nudge: {}, ...(await ask({}, n => n.rules())) }),
  saveRules: (rules: Rule[]) => ask(false, n => n.saveRules(JSON.stringify(rules))),
  saveNudge: (nudge: Nudge) => ask(false, n => n.saveNudge(JSON.stringify(nudge))),

  scam: () => ask({ on: true, quiet: [] as string[], trusted: [] as string[] }, n => n.scam()),
  markScam: (sender: string, name: 'quiet' | 'trusted', on: boolean) => ask(false, n => n.markScam(sender, name, on)),
  setScam: (on: boolean) => ask(false, n => n.setScam(on)),

  guard: async (): Promise<GuardState> => ({ on: true, apps: [], after: 10, canCount: false, watching: false, ...(await ask({}, n => n.guard())) }),
  saveGuard: (g: Pick<GuardState, 'on' | 'apps' | 'after'>) => ask(false, n => n.saveGuard(JSON.stringify({ on: g.on, apps: g.apps, after: g.after }))),
  appUse: () => ask<AppUse[]>([], n => n.appUse()),

  postDayNote: (title: string, text: string, spoken: string) => ask(false, n => n.postDayNote(title, text, spoken)),
  speakDay: (text: string) => ask(false, n => n.speakDay(text)),
  setNoteVoice: (name: string | null, rate: number) => ask(false, n => n.setNoteVoice(name, rate)),
  saveWidget: (d: WidgetDay) => ask(false, n => n.saveWidget(JSON.stringify(d))),
  widgetTaps: () => ask<WidgetTap[]>([], n => n.widgetTaps()),
  hasWidget: () => ask(false, n => n.hasWidget()),
  addWidget: () => ask(false, n => n.addWidget()),
};
