/** The people Dex speaks up for when they have waited too long. */
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Day } from '../../day/DayStore';
import { RuleStore, useRules } from '../../day/rules';
import { nameKey } from '../../agent/MessageRequest';
import { DayNative } from '../../native/DayNative';
import type { VoiceSettings } from '../../types/ui';
import { day as look, ink } from './look';
import { SayBox } from './SayBox';
import type { DayPage } from './TodayScreen';
import { Avatar, Page, Pill, SectionName, Segments, styles as base, Switch, Title, TopLine, Txt } from './parts';

const cap = (s: string) => s.replace(/(^|\s)\p{L}/gu, c => c.toUpperCase());

export const NudgeScreen: React.FC<{ data: Day; top: number; bottom: number; voice: VoiceSettings; onPage: (p: DayPage) => void; onClose: () => void }> = ({ data, top, bottom, voice, onPage, onClose }) => {
  const { nudge } = useRules();
  const [seen, setSeen] = useState<string[]>([]);
  const [text, setText] = useState('');
  useEffect(() => {
    RuleStore.load();
    DayNative.people().then(setSeen, () => undefined);
  }, []);
  const who = useMemo(() => nudge.who ?? [], [nudge.who]);
  const minutes = nudge.minutes ?? 30;
  const people = useMemo(() => {
    const out = new Map<string, string>();
    for (const n of [...who, ...data.waiting.map(p => p.name), ...seen]) if (!out.has(nameKey(n))) out.set(nameKey(n), n);
    return [...out.values()].slice(0, 20);
  }, [data.waiting, seen, who]);
  const isOn = (n: string) => who.some(w => nameKey(w) === nameKey(n));
  const pick = (n: string) => {
    const next = isOn(n) ? who.filter(w => nameKey(w) !== nameKey(n)) : [...who, n];
    RuleStore.saveNudge({ on: next.length > 0, who: next, minutes });
  };
  return (
    <Page top={top} bottom={bottom + 24} head={look.people} headStyle={styles.head} headContent={
      <View style={styles.headGap}>
        <TopLine onClose={onClose} />
        <Title>{who.length ? 'Dex speaks up for them' : 'Who should not be left waiting?'}</Title>
        <Txt s={17} l={22} c={ink}>When they write and you have not answered, you get one note.</Txt>
        <SayBox value={text} onChange={setText} voice={voice} label="Add a name" micLabel="Say a name" placeholder="Add a name, like Amma" onSubmit={t => {
          setText('');
          const n = cap(t.replace(/[.!?]+$/, ''));
          if (!isOn(n)) pick(n);
        }} />
      </View>
    }>
      <View style={styles.body}>
        <View>
          {people.map((n, i) => (
            <View key={n} style={[base.row, i === people.length - 1 && base.rowLast]}>
              <Avatar name={n} size={40} />
              <Txt w="semi" s={18} style={base.flex} numberOfLines={1}>{n}</Txt>
              <Switch on={isOn(n)} label={`Speak up for ${n}`} onFlip={() => pick(n)} />
            </View>
          ))}
          {!people.length ? <Txt s={18} l={25} c={look.soft}>People show up here once they write to you. Or type a name above, just as it is in your contacts.</Txt> : null}
        </View>
        <View style={styles.block}>
          <SectionName>After how long</SectionName>
          <Segments label="After how long" value={minutes} options={[{ value: 15, name: '15 min' }, { value: 30, name: '30 min' }, { value: 60, name: '1 hour' }]} onPick={m => RuleStore.saveNudge({ on: who.length > 0, who, minutes: m })} />
        </View>
        {data.ready && !data.access.chats ? <Pill text="Let Dex see WhatsApp first" onPress={() => onPage('start')} /> : null}
      </View>
    </Page>
  );
};

const styles = StyleSheet.create({
  head: { paddingBottom: 18 },
  headGap: { gap: 10 },
  body: { paddingTop: 10, gap: 24 },
  block: { gap: 10 },
});
