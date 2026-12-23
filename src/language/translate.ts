/** Translation on the phone (Google's ML Kit), one language downloaded at a time. */
import { useSyncExternalStore } from 'react';
import { NativeModules, Platform } from 'react-native';
import { inIndianScript, latin, type LangId } from './script';

const Native = Platform.OS === 'android' ? NativeModules.Language : undefined;

/** Large enough to say, small enough not to worry: as Google gives it. */
export const DOWNLOAD_MB = 30;

export const LanguageNative = {
  isAvailable: (): boolean => Boolean(Native),
  ready: (): Promise<LangId[]> => (Native ? Native.ready() : Promise.resolve([])),
  download: (lang: LangId): Promise<boolean> => (Native ? Native.download(lang) : Promise.reject(new Error('Languages need the Android app.'))),
  remove: (lang: LangId): Promise<boolean> => (Native ? Native.remove(lang) : Promise.resolve(false)),
  translate: (texts: string[], from: string, to: string): Promise<string[]> => (Native ? Native.translate(texts, from, to) : Promise.reject(new Error('NOT_DOWNLOADED'))),
};

export interface LanguageState {
  ready: LangId[];
  /** Being downloaded now. */
  busy: LangId | null;
  error: string | null;
}

let state: LanguageState = { ready: [], busy: null, error: null };
let loaded: Promise<LangId[]> | null = null;
const watchers = new Set<() => void>();
const set = (next: Partial<LanguageState>) => {
  state = { ...state, ...next };
  watchers.forEach(w => w());
};

/** Which languages are on the phone, and the one being fetched. */
export const Languages = {
  get: () => state,
  load(): Promise<LangId[]> {
    loaded ??= LanguageNative.ready()
      .then(ready => {
        set({ ready });
        return ready;
      })
      .catch(() => {
        loaded = null;
        return state.ready;
      });
    return loaded;
  },
  async has(lang: LangId): Promise<boolean> {
    return state.ready.includes(lang) || (await Languages.load()).includes(lang);
  },
  /** Asked for by the user, never by itself. */
  async download(lang: LangId): Promise<boolean> {
    if (state.busy) return false;
    set({ busy: lang, error: null });
    try {
      await LanguageNative.download(lang);
      set({ busy: null, ready: [...new Set([...state.ready, lang])] });
      loaded = Promise.resolve(state.ready);
      return true;
    } catch {
      set({ busy: null, error: 'The download stopped. Check the internet and try again.' });
      return false;
    }
  },
  async remove(lang: LangId): Promise<void> {
    await LanguageNative.remove(lang).catch(() => false);
    set({ ready: state.ready.filter(l => l !== lang) });
    loaded = Promise.resolve(state.ready);
  },
  reset(): void {
    state = { ready: [], busy: null, error: null };
    loaded = null;
  },
  subscribe(w: () => void): () => void {
    watchers.add(w);
    return () => watchers.delete(w);
  },
};

export function useLanguages(): LanguageState {
  const now = useSyncExternalStore(Languages.subscribe, Languages.get);
  Languages.load();
  return now;
}

/** English for something said in another language. Words it left as they were are read in Latin letters. */
export async function toEnglish(text: string, lang: LangId): Promise<string> {
  const [out] = await LanguageNative.translate([text], lang, 'en');
  const clean = (out ?? '').replace(/\s+/g, ' ').trim();
  return inIndianScript(clean) ? latin(clean) : clean;
}
