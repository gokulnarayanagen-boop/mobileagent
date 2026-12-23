/** You: when Dex may speak first, what it runs on, and what it may see. */
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { DEFAULT_BRIEF_TIME } from '../../brief/MorningBrief';
import { dateName } from '../../day/bills';
import type { Day } from '../../day/DayStore';
import { useExpiries } from '../../day/expiries';
import { cap, inWords } from '../../day/headline';
import { RuleStore, useRules } from '../../day/rules';
import { midnight } from '../../day/spending';
import { langOf } from '../../language/script';
import { DayNative, type GuardState } from '../../native/DayNative';
import type { BriefSettings } from '../../types/ui';
import { day as look } from './look';
import type { DayPage } from './TodayScreen';
import { Page, PageTop, Row, SectionName, SwitchRow } from './parts';

export const DEFAULT_EVENING_TIME = '21:00';

/** "07:30" → "7:30". */
export const shownTime = (t: string): string => {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')}`;
};

export type YouSheet = 'models' | 'voice' | 'access' | 'devices' | 'activity' | 'about' | 'backup' | 'shortcuts';

export interface YouInfo {
  name: string;
  model: string;
  voice: string;
  access: string;
  devices: string;
  brief?: BriefSettings;
  /** "te"; none is English. */
  language?: string;
}

interface YouProps {
  data: Day;
  top: number;
  bottom: number;
  info: YouInfo;
  onBrief: (next: Partial<BriefSettings>) => void;
  onSheet: (s: YouSheet) => void;
  onPage: (p: DayPage) => void;
  onClose: () => void;
}

const names = (list: string[]) => (list.length > 2 ? `${list[0]}, ${list[1]} and ${list.length - 2} more` : list.join(' and '));

export const YouScreen: React.FC<YouProps> = ({ data, top, bottom, info, onBrief, onSheet, onPage, onClose }) => {
  const { rules, nudge } = useRules();
  const expiries = useExpiries();
  const [guard, setGuard] = useState<GuardState | null>(null);
  const [apps, setApps] = useState<string[]>([]);
  const [warn, setWarn] = useState(true);
  const [widget, setWidget] = useState(false);

  const load = useCallback(async () => {
    RuleStore.load();
    const [g, s, w] = await Promise.all([DayNative.guard().catch(() => null), DayNative.scam().catch(() => null), DayNative.hasWidget().catch(() => false)]);
    setGuard(g);
    setWarn(s?.on ?? true);
    setWidget(w);
    if (g?.apps.length) {
      const use = await DayNative.appUse().catch(() => []);
      setApps(g.apps.map(p => use.find(u => u.pkg === p)?.name).filter((n): n is string => !!n));
    } else setApps([]);
  }, []);
  useEffect(() => {
    load();
    const sub = AppState.addEventListener('change', s => s === 'active' && load());
    return () => sub.remove();
  }, [load]);

  const brief = info.brief ?? {};
  const guarding = !!guard?.on && guard.apps.length > 0;
  const who = nudge.who ?? [];
  const live = rules.filter(r => r.on).length;
  return (
    <Page top={top} bottom={bottom + 24} head={look.you} headStyle={styles.head} headContent={<PageTop title="You" onClose={onClose} />}>
      <View style={styles.body}>
        <View>
          <SectionName>When Dex speaks first</SectionName>
          <SwitchRow title="Morning note" sub={`${shownTime(brief.time ?? DEFAULT_BRIEF_TIME)}, change it here`} on={!!brief.enabled} onFlip={() => onBrief({ enabled: !brief.enabled })} onPress={() => onPage('brief')} />
          <SwitchRow title="Evening note" sub={`${shownTime(brief.eveningTime ?? DEFAULT_EVENING_TIME)}, how the day went`} on={!!brief.evening} onFlip={() => onBrief({ evening: !brief.evening })} onPress={() => onPage('brief')} />
          <SwitchRow
            title="Someone needs an answer"
            sub={who.length ? names(who) : 'Only people you choose'}
            on={!!nudge.on && who.length > 0}
            onFlip={() => (who.length ? RuleStore.saveNudge({ on: !nudge.on, who, minutes: nudge.minutes ?? 30 }) : onPage('nudge'))}
            onPress={() => onPage('nudge')}
          />
          <SwitchRow
            last
            title="Scroll guard"
            sub={guarding && !guard?.watching ? 'Needs one more permission' : apps.length ? names(apps) : 'Asks before you scroll'}
            on={guarding}
            onFlip={async () => {
              if (!guard?.apps.length) return onPage('focus');
              const next = { ...guard, on: !guard.on };
              setGuard(next);
              await DayNative.saveGuard(next);
            }}
            onPress={() => onPage('focus')}
          />
        </View>
        <View>
          <SectionName>Dex</SectionName>
          <Row title="AI model" value={info.model} onPress={() => onSheet('models')} />
          <Row title="Voice" value={info.voice} onPress={() => onSheet('voice')} />
          <Row title="Language" value={langOf(info.language)?.name ?? 'English'} onPress={() => onPage('language')} />
          <Row title="What Dex remembers" value={data.since ? `Since ${dateName(midnight(data.since), false)}` : ''} onPress={() => onPage('keep')} />
          <Row title="Expiry dates" value={expiries.length ? `${cap(inWords(expiries.length))} saved` : 'Licence, insurance'} onPress={() => onPage('expiries')} />
          <Row title="When something happens" value={live ? `${cap(inWords(live))} ${live === 1 ? 'thing' : 'things'}` : 'Nothing yet'} onPress={() => onPage('rules')} />
          <Row title="About you" value={info.name || 'Your name'} onPress={() => onSheet('about')} />
          <Row last title="Home screen widget" value={widget ? 'Added' : 'Add it'} onPress={async () => {
            if (!(await DayNative.addWidget().catch(() => false))) onSheet('shortcuts');
          }} />
        </View>
        <View>
          <SectionName>Your phone and privacy</SectionName>
          <SwitchRow title="Warn about fake messages" sub="Checked on this phone only" on={warn} onFlip={() => {
            setWarn(!warn);
            DayNative.setScam(!warn).catch(() => undefined);
          }} />
          <Row title="Phone access" value={info.access} onPress={() => onSheet('access')} />
          <Row title="Linked devices" value={info.devices} onPress={() => onSheet('devices')} />
          <Row title="Everything Dex did" value="Activity" onPress={() => onSheet('activity')} />
          <Row title="Shortcuts" value="Tile, assistant" onPress={() => onSheet('shortcuts')} />
          <Row last title="Backup" value="On this phone" onPress={() => onSheet('backup')} />
        </View>
      </View>
    </Page>
  );
};

const styles = StyleSheet.create({
  head: { paddingBottom: 14 },
  body: { paddingTop: 16, gap: 22 },
});
