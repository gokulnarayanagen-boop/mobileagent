/** The day places, and the pages that open over them. Ask is the chat screen, which lies under this layer. */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, BackHandler, Keyboard, KeyboardAvoidingView, StyleSheet, View } from 'react-native';
import { useDay } from '../../day/DayStore';
import { RuleStore, useRules } from '../../day/rules';
import type { BriefSettings, VoiceSettings } from '../../types/ui';
import { BriefScreen } from './BriefScreen';
import { DiaryPagesScreen, DiaryScreen } from './DiaryScreen';
import { FocusScreen } from './FocusScreen';
import { KeepScreen } from './KeepScreen';
import { MemoryScreen } from './MemoryScreen';
import { MoneyScreen } from './MoneyScreen';
import { NudgeScreen } from './NudgeScreen';
import { PeopleScreen } from './PeopleScreen';
import { PlansScreen } from './PlansScreen';
import { RulesScreen } from './RulesScreen';
import { NotMeScreen, ScamScreen } from './ScamScreen';
import { SpendScreen } from './SpendScreen';
import { StartScreen } from './StartScreen';
import { TodayScreen, type DayPage } from './TodayScreen';
import { YouScreen, type YouInfo, type YouSheet } from './YouScreen';
import { BottomBar, type Tab } from './parts';

export interface Place {
  tab: Tab;
  /** Open over the tab, the last one on top. */
  pages: DayPage[];
  /** People opens on this one. */
  person?: string;
}

/** Where a page belongs: what is under it when a notification opens it. */
const HOME: Partial<Record<DayPage, Tab>> = { scam: 'people', nudge: 'people', notme: 'money', spend: 'money', rules: 'plans' };
const TABS: string[] = ['today', 'people', 'ask', 'money', 'plans'];
const PAGES: string[] = ['you', 'start', 'brief', 'nudge', 'spend', 'diary', 'pages', 'focus', 'memory', 'keep', 'rules', 'scam', 'notme'];

/** A place named by a notification, the widget or the scroll guard; null when it is not one. */
export function placeFor(name: string | undefined): Place | null {
  if (!name) return null;
  if (TABS.includes(name)) return { tab: name as Tab, pages: [] };
  return PAGES.includes(name) ? { tab: HOME[name as DayPage] ?? 'today', pages: [name as DayPage] } : null;
}

const AWAY_MS = 30 * 60000;

/** Where the app is, and the ways to move. */
export function usePlace() {
  const [place, setPlace] = useState<Place>({ tab: 'today', pages: [] });
  const goTab = useCallback((tab: Tab, person?: string) => setPlace({ tab, pages: [], person }), []);
  // Opened again from a page over it: it comes to the front instead of stacking.
  const openPage = useCallback((p: DayPage) => setPlace(s => ({ ...s, pages: [...s.pages.filter(x => x !== p), p] })), []);
  const closePage = useCallback(() => setPlace(s => ({ ...s, pages: s.pages.slice(0, -1) })), []);

  // Back after a while: the day comes first again.
  useEffect(() => {
    let left = 0;
    const sub = AppState.addEventListener('change', s => {
      if (s === 'background') left = Date.now();
      else if (s === 'active' && left) {
        if (Date.now() - left > AWAY_MS) setPlace({ tab: 'today', pages: [] });
        left = 0;
      }
    });
    return () => sub.remove();
  }, []);
  // Back: the page, then the tab, then out of the app. Sheets take it before this.
  const canGoBack = place.pages.length > 0 || place.tab !== 'today';
  useEffect(() => {
    if (!canGoBack) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setPlace(s => (s.pages.length ? { ...s, pages: s.pages.slice(0, -1) } : { tab: 'today', pages: [] }));
      return true;
    });
    return () => sub.remove();
  }, [canGoBack]);

  return useMemo(() => ({ place, setPlace, goTab, openPage, closePage }), [closePage, goTab, openPage, place]);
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
  onSheet: (s: YouSheet | 'plans') => void;
  /** Holding the button in the middle: talk at once. */
  onTalk: () => void;
}

export const DayShell: React.FC<ShellProps> = ({ at, top, bottom, voice, info, first, onStarted, onBrief, onSheet, onTalk }) => {
  const { place, goTab, openPage, closePage } = at;
  const data = useDay();
  const { rules } = useRules();
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    RuleStore.load();
    const subs = [Keyboard.addListener('keyboardDidShow', () => setTyping(true)), Keyboard.addListener('keyboardDidHide', () => setTyping(false))];
    return () => subs.forEach(s => s.remove());
  }, []);

  const evening = place.tab === 'today' && isEvening(data.now);
  const pages = first ? (['start'] as DayPage[]) : place.pages;
  if (place.tab === 'ask' && !pages.length) return null;

  const common = { data, top, bottom, voice, onPage: openPage, onClose: closePage };
  const page = (p: DayPage) => {
    switch (p) {
      case 'you': return <YouScreen {...common} info={info} onBrief={onBrief} onSheet={onSheet} />;
      case 'start': return <StartScreen data={data} top={top} bottom={bottom} onMorning={() => onBrief({ enabled: true })} onDone={() => {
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
    }
  };
  const tab = () => {
    switch (place.tab) {
      case 'people': return <PeopleScreen key={place.person ?? ''} data={data} top={top} first={place.person} scams={data.scams.length} onTab={goTab} onPage={openPage} />;
      case 'money': return <MoneyScreen data={data} top={top} onPage={openPage} />;
      case 'plans': return <PlansScreen data={data} top={top} voice={voice} rules={rules.filter(r => r.on).length} onPage={openPage} onMore={() => onSheet('plans')} />;
      default: return <TodayScreen data={data} top={top} voice={voice} evening={evening} onTab={goTab} onPage={openPage} onPerson={id => goTab('people', id)} />;
    }
  };
  const covered = pages.length > 0;
  return (
    <KeyboardAvoidingView behavior="padding" style={StyleSheet.absoluteFill}>
      <View style={styles.fill}>
        {place.tab !== 'ask' && !first ? (
          <View style={StyleSheet.absoluteFill} importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}>
            <View style={styles.fill}>{tab()}</View>
            {typing ? null : <BottomBar tab={place.tab} bottom={bottom} dark={evening} waiting={data.waiting.length} onTab={goTab} onHoldAsk={onTalk} />}
          </View>
        ) : null}
        {pages.map((p, i) => (
          <View key={p} style={StyleSheet.absoluteFill} importantForAccessibility={i < pages.length - 1 ? 'no-hide-descendants' : 'auto'}>{page(p)}</View>
        ))}
      </View>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  fill: { flex: 1 },
});
