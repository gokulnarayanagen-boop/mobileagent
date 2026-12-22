/** When the morning and evening notes come, the city for the weather, and one to see now. */
import React, { useEffect, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { DEFAULT_BRIEF_TIME } from '../../brief/MorningBrief';
import { DayStore, type Day } from '../../day/DayStore';
import { noteText, sendNote } from '../../day/note';
import { DeviceAgent } from '../../native/DeviceAgent';
import type { BriefSettings } from '../../types/ui';
import { day as look, face } from './look';
import { DEFAULT_EVENING_TIME, shownTime } from './YouScreen';
import { Page, Pill, SectionName, Segments, Switch, styles as base, Tap, Title, TopLine, Txt } from './parts';

const MORNING = ['06:00', '06:30', '07:00', '07:30', '08:00', '08:30', '09:00', '10:00'];
const EVENING = ['20:00', '21:00', '22:00'];

const Times: React.FC<{ value: string; onPick: (t: string) => void }> = ({ value, onPick }) => (
  <View style={styles.times} accessibilityRole="radiogroup">
    {MORNING.map(t => (
      <Tap key={t} accessibilityRole="radio" accessibilityState={{ checked: t === value }} label={shownTime(t)} onPress={() => onPick(t)} style={[base.center, styles.time, t === value && styles.timeOn]}>
        <Txt w="semi" s={17} c={t === value ? '#FFFFFF' : look.text}>{shownTime(t)}</Txt>
      </Tap>
    ))}
  </View>
);

export const BriefScreen: React.FC<{ data: Day; top: number; bottom: number; brief?: BriefSettings; onBrief: (next: Partial<BriefSettings>) => void; onClose: () => void }> = ({ data, top, bottom, brief = {}, onBrief, onClose }) => {
  const [city, setCity] = useState(brief.city ?? '');
  const [sent, setSent] = useState<'' | 'sent' | 'off'>('');
  useEffect(() => setCity(brief.city ?? ''), [brief.city]);
  const saveCity = () => city.trim() !== (brief.city ?? '') && onBrief({ city: city.trim() || undefined });
  const note = noteText({ ...DayStore.facts(), now: data.now }, new Date(data.now).getHours() >= 18 ? 'evening' : 'morning');
  const tryIt = async () => {
    const s = await DeviceAgent.requestRuntimePermissions(['notifications']).catch(() => null);
    if (s && !s.postNotifications) {
      setSent('off');
      return;
    }
    await sendNote(new Date().getHours() >= 18 ? 'evening' : 'morning').catch(() => undefined);
    setSent('sent');
  };
  return (
    <Page top={top} bottom={bottom + 24} head={look.today} headStyle={styles.head} headContent={
      <View style={styles.headGap}>
        <TopLine onClose={onClose} />
        <Title>Your day in one sentence</Title>
        <View style={styles.note} accessible accessibilityLabel={`The note says: ${note.text}`}>
          <Txt w="bold">{note.title}</Txt>
          <Txt s={18} l={24}>{note.text}</Txt>
        </View>
      </View>
    }>
      <View style={styles.body}>
        <View style={styles.block}>
          <View style={styles.line}><View style={base.flex}><SectionName>In the morning</SectionName></View><Switch on={!!brief.enabled} label="Morning note" onFlip={() => onBrief({ enabled: !brief.enabled })} /></View>
          <Times value={brief.time ?? DEFAULT_BRIEF_TIME} onPick={time => onBrief({ time, enabled: true })} />
        </View>
        <View style={styles.block}>
          <View style={styles.line}><View style={base.flex}><SectionName>In the evening</SectionName></View><Switch on={!!brief.evening} label="Evening note" onFlip={() => onBrief({ evening: !brief.evening })} /></View>
          <Segments label="Evening time" value={brief.eveningTime ?? DEFAULT_EVENING_TIME} options={EVENING.map(t => ({ value: t, name: shownTime(t) }))} onPick={eveningTime => onBrief({ eveningTime, evening: true })} />
        </View>
        <View style={styles.block}>
          <SectionName>Your city, for the weather</SectionName>
          <TextInput
            accessibilityLabel="Your city"
            value={city}
            onChangeText={setCity}
            onBlur={saveCity}
            onSubmitEditing={saveCity}
            placeholder="Nellore"
            placeholderTextColor={look.quiet}
            returnKeyType="done"
            autoCapitalize="words"
            selectionColor={look.tealDeep}
            style={styles.box}
          />
          <Txt s={15} l={20} c={look.quiet}>Only the city goes to the weather service, nothing else.</Txt>
        </View>
        <Pill text="Show me one now" onPress={tryIt} />
        {sent ? <Txt c={look.soft} style={styles.mid}>{sent === 'sent' ? 'It is in your notifications.' : 'Notifications are off for Dex. Turn them on in Phone access.'}</Txt> : null}
      </View>
    </Page>
  );
};

const styles = StyleSheet.create({
  head: { paddingBottom: 20 },
  headGap: { gap: 10 },
  note: { marginTop: 4, padding: 16, borderRadius: 22, backgroundColor: '#FFFFFF', gap: 4 },
  body: { paddingTop: 18, gap: 24 },
  block: { gap: 10 },
  line: { flexDirection: 'row', alignItems: 'center' },
  times: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  time: { height: 46, minWidth: 72, paddingHorizontal: 14, borderRadius: 23, backgroundColor: look.chip, flexGrow: 1 },
  timeOn: { backgroundColor: '#042F2B' },
  box: { height: 54, paddingHorizontal: 20, borderRadius: 27, borderWidth: 2, borderColor: look.edge, fontFamily: face.regular, fontSize: 18, color: look.text, paddingVertical: 0 },
  mid: { textAlign: 'center' },
});
