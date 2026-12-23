/** The day places, and the pages that open over them. Ask is the chat screen, which lies under this layer. */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, Keyboard, StyleSheet, View } from 'react-native';
import { useDay } from '../../day/DayStore';
import { RuleStore, useRules } from '../../day/rules';
import type { WaitingPerson } from '../../day/waiting';
import type { BriefSettings, VoiceSettings } from '../../types/ui';
import { KeyboardPad, useKeyboardUp } from '../components/KeyboardPad';
import { BriefScreen } from './BriefScreen';
import { CheckScreen } from './CheckScreen';
import { DiaryPagesScreen, DiaryScreen } from './DiaryScreen';
import { ExpiriesScreen } from './ExpiriesScreen';
import { FocusScreen } from './FocusScreen';
import { KeepScreen } from './KeepScreen';
import { MemoryScreen } from './MemoryScreen';
import { MoneyScreen } from './MoneyScreen';
import { NudgeScreen } from './NudgeScreen';
import { PeopleScreen } from './PeopleScreen';
import { PlacesScreen } from './PlacesScreen';
import { PlansScreen } from './PlansScreen';
import { RulesScreen } from './RulesScreen';
import { NotMeScreen, ScamScreen } from './ScamScreen';
import { SpendScreen } from './SpendScreen';
import { StartScreen } from './StartScreen';
import { TodayScreen, type DayPage } from './TodayScreen';
import type { LangId } from '../../language/script';
import { LanguageScreen } from './LanguageScreen';
import { YouScreen, type YouInfo, type YouSheet } from './YouScreen';
import { WidgetScreen } from './WidgetScreen';
import { BottomBar, Covered, type Tab } from './parts';

/** add: the box, ready to type in. bill: the camera, for a photo of one. */
export interface PlaceAct {
  do: 'add' | 'bill';
}

export interface Place {
  tab: Tab;
  /** Open over the tab, the last one on top. */
  pages: DayPage[];
  /** People opens on this one: an id, or the name the widget showed. */
  person?: string;
  /** Money or Plans opens doing this; a new object each time it is asked. */
  act?: PlaceAct;
}

/** Where a page belongs: what is under it when a notification opens it. */
const HOME: Partial<Record<DayPage, Tab>> = { scam: 'people', nudge: 'people', notme: 'money', spend: 'money', check: 'money', rules: 'plans', expiries: 'plans', places: 'plans' };
const TABS: string[] = ['today', 'people', 'ask', 'money', 'plans'];
const PAGES: string[] = ['you', 'start', 'brief', 'nudge', 'spend', 'diary', 'pages', 'focus', 'memory', 'keep', 'rules', 'scam', 'notme', 'check', 'expiries', 'places', 'language', 'widget'];

/** A place named by a notification, the widget or the scroll guard; null when it is not one. */
export function placeFor(name: string | undefined): Place | null {
  if (!name) return null;
  // "people:Asha", "money:bill": from the widget's buttons.
  const cut = name.indexOf(':');
  if (cut > 0) {
    const [tab, rest] = [name.slice(0, cut), name.slice(cut + 1)];
    if (tab === 'people' && rest) return { tab, pages: [], person: rest };
    return (tab === 'money' || tab === 'plans') && (rest === 'add' || (rest === 'bill' && tab === 'money')) ? { tab, pages: [], act: { do: rest } } : null;
  }
  if (TABS.includes(name)) return { tab: name as Tab, pages: [] };
  return PAGES.includes(name) ? { tab: HOME[name as DayPage] ?? 'today', pages: [name as DayPage] } : null;
}

/** The widget knows people by name, the list by app and name. */
export const personOf = (waiting: WaitingPerson[], who: string | undefined): string | undefined =>
  waiting.some(p => p.id === who) ? who : waiting.find(p => p.name.toLowerCase() === who?.toLowerCase())?.id ?? who;

const AWAY_MS = 30 * 60000;

/** Back after a while the day comes first again, unless a notification or the widget has just said where to go. */
export const backToToday = (left: number, moved: number, now: number): boolean => left > 0 && now - left > AWAY_MS && moved < left;

/** Where the app is, and the ways to move. */
export function usePlace() {
  const [place, move] = useState<Place>({ tab: 'today', pages: [] });
  const moved = useRef(0);
  const setPlace = useCallback((next: React.SetStateAction<Place>) => {
    // The page left behind stays mounted, so its box would keep the keyboard up.
    Keyboard.dismiss();
    moved.current = Date.now();
    move(next);
  }, []);
  const goTab = useCallback((tab: Tab, person?: string) => setPlace({ tab, pages: [], person }), [setPlace]);
  // Opened again from a page over it: it comes to the front instead of stacking.
  const openPage = useCallback((p: DayPage) => setPlace(s => ({ ...s, pages: [...s.pages.filter(x => x !== p), p] })), [setPlace]);
  const closePage = useCallback(() => setPlace(s => ({ ...s, pages: s.pages.slice(0, -1) })), [setPlace]);

  useEffect(() => {
    let left = 0;
    const sub = AppState.addEventListener('change', s => {
      if (s === 'background') left = Date.now();
      else if (s === 'active') {
        if (backToToday(left, moved.current, Date.now())) setPlace({ tab: 'today', pages: [] });
        left = 0;
      }
    });
    return () => sub.remove();
  }, [setPlace]);
  // Back: the page, then the tab, then out of the app. Sheets take it before this.
  const canGoBack = place.pages.length > 0 || place.tab !== 'today';
  useEffect(() => {
    if (!canGoBack) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setPlace(s => (s.pages.length ? { ...s, pages: s.pages.slice(0, -1) } : { tab: 'today', pages: [] }));
      return true;
    });
    return () => sub.remove();
  }, [canGoBack, setPlace]);

  return useMemo(() => ({ place, setPlace, goTab, openPage, closePage }), [closePage, goTab, openPage, place, setPlace]);
}

export const isEvening = (now = Date.now()): boolean => {
  const h = new Date(now).getHours();
  return h >= 20 || h < 4;
};

interface ShellProps {
  at: ReturnType<typeof usePlace>;
  top: number;
  bottom: number;
  voice: VoiceSettings;
  info: YouInfo;
  /** The first minutes: only Start shows. */
  first: boolean;
  onStarted: () => void;
  onBrief: (next: Partial<BriefSettings>) => void;
  onLanguage: (id: LangId | undefined) => void;
  onSheet: (s: YouSheet | 'plans') => void;
  /** Holding the button in the middle: talk at once. */
  onTalk: () => void;
}

export const DayShell: React.FC<ShellProps> = ({ at, top, bottom, voice, info, first, onStarted, onBrief, onLanguage, onSheet, onTalk }) => {
  const { place, goTab, openPage, closePage } = at;
  const data = useDay();
  const { rules } = useRules();
  const typing = useKeyboardUp();
  useEffect(() => {
    RuleStore.load();
  }, []);

  const evening = place.tab === 'today' && isEvening(data.now);
  const pages = first ? (['start'] as DayPage[]) : place.pages;
  if (place.tab === 'ask' && !pages.length) return null;

  const common = { data, top, bottom, voice, onPage: openPage, onClose: closePage };
  const page = (p: DayPage) => {
    switch (p) {
      case 'you': return <YouScreen {...common} info={info} onBrief={onBrief} onSheet={onSheet} />;
      case 'start': return <StartScreen data={data} top={top} bottom={bottom} brief={info.brief} onMorning={() => onBrief({ enabled: true })} onDone={() => {
        onStarted();
        goTab('today');
      }} />;
      case 'brief': return <BriefScreen {...common} brief={info.brief} onBrief={onBrief} />;
      case 'nudge': return <NudgeScreen {...common} />;
      case 'spend': return <SpendScreen {...common} />;
      case 'diary': return <DiaryScreen {...common} />;
      case 'pages': return <DiaryPagesScreen {...common} />;
      case 'focus': return <FocusScreen {...common} />;
      case 'memory': return <MemoryScreen {...common} />;
      case 'keep': return <KeepScreen {...common} />;
      case 'rules': return <RulesScreen {...common} />;
      case 'scam': return <ScamScreen {...common} />;
      case 'notme': return <NotMeScreen {...common} />;
      case 'check': return <CheckScreen {...common} />;
      case 'expiries': return <ExpiriesScreen {...common} />;
      case 'places': return <PlacesScreen {...common} />;
      case 'widget': return <WidgetScreen top={top} bottom={bottom} onClose={closePage} onShortcuts={() => onSheet('shortcuts')} />;
      case 'language': return <LanguageScreen top={top} bottom={bottom} language={info.language} onLanguage={onLanguage} onClose={closePage} />;
    }
  };
  const tab = () => {
    switch (place.tab) {
      case 'people': return <PeopleScreen key={place.person ?? ''} data={data} top={top} first={personOf(data.waiting, place.person)} scams={data.scams.length} onTab={goTab} onPage={openPage} />;
      case 'money': return <MoneyScreen data={data} top={top} act={place.act} onPage={openPage} />;
      case 'plans': return <PlansScreen data={data} top={top} voice={voice} act={place.act} rules={rules.filter(r => r.on).length} onPage={openPage} onMore={() => onSheet('plans')} />;
      default: return <TodayScreen data={data} top={top} voice={voice} evening={evening} onTab={goTab} onPage={openPage} onPerson={id => goTab('people', id)} />;
    }
  };
  const covered = pages.length > 0;
  return (
    <KeyboardPad style={StyleSheet.absoluteFill}>
      <View style={styles.fill}>
        {place.tab !== 'ask' && !first ? (
          <View style={StyleSheet.absoluteFill} importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}>
            <View style={styles.fill}><Covered.Provider value={covered}>{tab()}</Covered.Provider></View>
            {typing ? null : <BottomBar tab={place.tab} bottom={bottom} dark={evening} waiting={data.waiting.length} check={data.check.length} onTab={goTab} onHoldAsk={onTalk} />}
          </View>
        ) : null}
        {pages.map((p, i) => (
          <View key={p} style={StyleSheet.absoluteFill} importantForAccessibility={i < pages.length - 1 ? 'no-hide-descendants' : 'auto'}><Covered.Provider value={i < pages.length - 1}>{page(p)}</Covered.Provider></View>
        ))}
      </View>
    </KeyboardPad>
  );
};

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
