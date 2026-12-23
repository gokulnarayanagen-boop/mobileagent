/**
 * Dex in another language. The message is turned into English, Dex answers as
 * always, and the answer is turned back, sentence by sentence as it comes.
 * All of it on the phone. English messages are not touched.
 */
import type { AgentCancelToken, AgentContext, AgentTurnCallbacks } from '../agent/AgentOrchestrator';
import type { ChatMessage } from '../types/ui';
import { splitThinking } from '../ui/markdown/parse';
import { answerIn, commandIn, typedIn, type Help } from './commands';
import { writtenIn } from './replies';
import { bones, inIndianScript, langIn, langOf, latin, latinName, sound, type LangId } from './script';
import { pieces } from './sentences';
import { LanguageNative, Languages, toEnglish } from './translate';

export type Turn = (prompt: string, history: ChatMessage[], ctx: AgentContext, token: AgentCancelToken, callbacks: AgentTurnCallbacks) => Promise<void>;

export interface PhoneNames {
  people: () => Promise<string[]>;
  apps: () => Promise<string[]>;
}

const FAMILY: Array<[RegExp, string]> = [[/^m[au]mi$/, 'Mummy'], [/^(?:dadi|dedi)$/, 'Daddy'], [/^papa$/, 'Papa']];

/** Contacts and apps by how they sound: "రవి" is the contact Ravi. */
export async function helpWith(lang: LangId, names: PhoneNames): Promise<Help> {
  const [people, apps, ready] = await Promise.all([names.people().catch(() => []), names.apps().catch(() => []), Languages.has(lang)]);
  return {
    en: async text => (ready && inIndianScript(text) ? await toEnglish(text, lang).catch(() => latin(text)) : latin(text)),
    person: text => {
      const s = sound(text.replace(/\s+/g, ''));
      const full = people.find(p => sound(p.replace(/\s+/g, '')) === s);
      const first = full ?? people.find(p => sound(p.split(/\s+/)[0]) === s);
      return first ?? FAMILY.find(([re]) => re.test(s))?.[1] ?? latinName(text);
    },
    app: text => {
      const b = bones(text).replace(/h/g, '');
      return apps.find(a => sound(a) === sound(text)) ?? (b.length > 1 ? apps.find(a => bones(a.replace(/\s+/g, '')).replace(/h/g, '') === b) : undefined) ?? null;
    },
  };
}

/** What a chip on the screen means in English, for when it is tapped. */
const chips = new Map<string, { english: string; lang: LangId }>();

const SLOWLY_MS = 150;

/** Asked for the user's own words: they stay as they are. */
const OWN_WORDS = /^(?:What should (?:the .+ say|I reply to .+|I remind you about)\?)/;

/** One English reply, in the language. Sentences already done are not done again; `onMissed` is told when one had to stay in English. */
export function replyIn(lang: LangId, ready: boolean, onMissed?: () => void): (text: string, done: boolean) => Promise<string> {
  const known = new Map<string, string>();
  const written = lang === 'te' || lang === 'hi' ? lang : null;
  const words = async (text: string): Promise<string> => {
    if (inIndianScript(text) || !/[a-z]{2}/i.test(text)) return text;
    const out = ready ? (await LanguageNative.translate([text], 'en', lang).catch(() => [text]))[0] ?? text : text;
    if (out === text) onMissed?.();
    return out;
  };
  const one = async (text: string): Promise<string> => {
    const hand = written ? await writtenIn(text, written, words) : null;
    if (hand) return hand;
    // Numbers of sources and links are not words.
    const keep: string[] = [];
    const plain = text.replace(/\*\*/g, '').replace(/(?:https?:\/\/\S+|\[\d+\])/g, k => {
      keep.push(k);
      return '';
    });
    const out = await words(plain.replace(/\s+/g, ' ').trim());
    return [out, ...keep].filter(Boolean).join(' ');
  };
  return async (text, done) => {
    const list = pieces(text, done).filter(p => p.whole || !p.text);
    // One sentence of Dex's can be two for the reader: the longest known one first.
    let out = '';
    for (let i = 0; i < list.length; i += 1) {
      const p = list[i];
      let used = 1;
      if (written && p.text) {
        for (let n = Math.min(4, list.length - i); n > 1; n -= 1) {
          const run = list.slice(i, i + n);
          if (run.slice(0, -1).some(x => /\n/.test(x.gap)) || run.slice(1).some(x => x.lead)) continue;
          const joined = run.map((x, k) => x.text + (k < n - 1 ? x.gap : '')).join('');
          const both = known.get(joined) ?? (await writtenIn(joined, written, words, true));
          if (!both) continue;
          known.set(joined, both);
          used = n;
          out += p.lead + both + run[n - 1].gap;
          break;
        }
      }
      if (used === 1) {
        if (p.text && !known.has(p.text)) known.set(p.text, await one(p.text));
        out += p.lead + (p.text ? known.get(p.text)! : '') + p.gap;
      }
      i += used - 1;
    }
    return done ? out.trimEnd() : out;
  };
}

/** Runs a turn in the language it was written in. */
export async function inLanguage(run: Turn, names: PhoneNames, asked: string, history: ChatMessage[], ctx: AgentContext, token: AgentCancelToken, callbacks: AgentTurnCallbacks): Promise<void> {
  const picked = langOf(ctx.preferences.language)?.id ?? null;
  const before = history.map(m => (m.english ? { ...m, text: m.english } : m));
  // Only straight after a reply in that language: elsewhere the same words are just English.
  const chip = [...history].reverse().find(m => m.role === 'assistant')?.english ? chips.get(asked.trim()) : undefined;
  const lang = langIn(asked, picked) ?? chip?.lang ?? null;
  const typed = lang ? null : typedIn(asked);
  // The cloud models read and write these languages themselves.
  if (ctx.smart || ctx.skipMeshForward || (!lang && !typed)) return run(asked, before, ctx, token, callbacks);

  const last = [...before].reverse().find(m => m.role === 'assistant')?.text ?? '';
  const question = last.trim().split('\n').pop() ?? '';
  const ready = lang ? await Languages.has(lang) : false;
  let english: string | null = chip?.english ?? null;
  let own = false;
  try {
    if (!english && OWN_WORDS.test(question)) {
      english = asked;
      own = true;
    }
    if (!english) {
      const help = await helpWith(lang ?? typed!, names);
      if (/\?["”]?$/.test(question)) english = answerIn(asked, lang ?? typed!, question, help);
      if (!english && (lang === 'te' || lang === 'hi' || typed)) english = await commandIn(asked, (lang ?? typed) as 'te' | 'hi', help);
      if (!english && lang && ready) english = await toEnglish(asked, lang);
    }
  } catch {
    english = null;
  }
  if (token.cancelled) return callbacks.onComplete();
  // Typed in English letters: only known requests are read. The reply stays in English.
  if (!lang) return run(english ?? asked, before, ctx, token, callbacks);
  if (!english) {
    callbacks.onNeedsLanguage?.(lang);
    callbacks.onComplete();
    return;
  }

  let missed = false;
  const into = replyIn(lang, ready, () => (missed = true));
  let latest = '';
  let shown = '';
  let working: Promise<void> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const answerOnly = (text: string) => splitThinking(text).answer;
  const show = async (done: boolean) => {
    const from = answerOnly(latest);
    const text = await into(from, done).catch(() => from);
    if (token.cancelled || !text || text === shown) return;
    shown = text;
    callbacks.onTextDelta(text);
  };
  // Dex's own replies come whole and at once: a moment's wait, and they are put
  // across in one go. Only what the AI writes slowly is shown bit by bit.
  const soon = () => {
    timer ??= setTimeout(() => {
      const before1 = latest;
      working = show(false).then(() => {
        working = null;
        timer = null;
        if (latest !== before1 && !token.cancelled) soon();
      });
    }, SLOWLY_MS);
  };
  const wrapped: AgentTurnCallbacks = {
    ...callbacks,
    onTextDelta: text => {
      latest = text;
      soon();
    },
    onFollowUps: async list => {
      // A chip is tapped to say it: it is shown in the language, and remembered in English.
      const turn = replyIn(lang, ready);
      const said = await Promise.all(list.map(c => turn(c, true).catch(() => c)));
      said.forEach((s, i) => chips.set(s.trim(), { english: list[i], lang }));
      if (!token.cancelled) callbacks.onFollowUps?.(said);
    },
    onComplete: () => undefined,
  };
  try {
    await run(english, before, ctx, token, wrapped);
    if (timer && !working) clearTimeout(timer);
    if (working) await working;
    if (timer) clearTimeout(timer);
    if (latest) await show(true);
    if (!token.cancelled) callbacks.onEnglish?.(own ? '' : english, answerOnly(latest));
    if (!token.cancelled && !ready && missed) callbacks.onNeedsLanguage?.(lang);
  } finally {
    callbacks.onComplete();
  }
}
