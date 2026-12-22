/** What Dex remembers: a switch for each kind, for how long, and a way to delete it all. */
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { Search } from 'lucide-react-native';
import { dateName } from '../../day/bills';
import { DayStore, type Day } from '../../day/DayStore';
import { midnight } from '../../day/spending';
import { DayNative, type MemorySettings, type MemoryState } from '../../native/DayNative';
import { DeviceAgent } from '../../native/DeviceAgent';
import { day as look, ink } from './look';
import type { DayPage } from './TodayScreen';
import { Page, Pill, SectionName, Segments, styles as base, SwitchRow, Tap, Title, TopLine, Txt } from './parts';

const ALL_OFF = { chats: false, bank: false, shots: false, diary: false };
const ALL_ON = { chats: true, bank: true, shots: true, diary: true };

export const KeepScreen: React.FC<{ data: Day; top: number; bottom: number; onPage: (p: DayPage) => void; onClose: () => void }> = ({ data, top, bottom, onPage, onClose }) => {
  const [m, setM] = useState<MemoryState | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const [asking, setAsking] = useState(false);
  const load = useCallback(async () => {
    setM(await DayNative.memory());
    setHidden(await DayStore.hiddenNames());
  }, []);
  useEffect(() => {
    load();
    const sub = AppState.addEventListener('change', s => s === 'active' && load());
    return () => sub.remove();
  }, [load]);

  const change = async (next: Partial<MemorySettings>) => {
    setM(cur => (cur ? { ...cur, ...next } : cur));
    await DayNative.changeMemory(next);
    DayStore.refresh();
  };
  const flipShots = async () => {
    if (!m) return;
    if (!m.shots || m.photos) await change({ shots: !m.shots || !m.photos });
    // On, but Android has not allowed pictures yet.
    if (!m.photos) {
      const s = await DeviceAgent.requestRuntimePermissions(['photos']).catch(() => null);
      if (s?.photos) DayNative.readScreenshots(12).catch(() => undefined);
      load();
    }
  };
  const wipe = async () => {
    await DayNative.forgetMemory();
    await DayNative.changeMemory(ALL_OFF);
    setAsking(false);
    await load();
    DayStore.refresh();
  };
  const gone = !!m && !m.chats && !m.bank && !m.shots && !m.diary && m.chatCount + m.shotCount + m.diaryCount === 0;
  const since = data.since ? dateName(midnight(data.since), false) : '';
  const count = (n: number, one: string, many: string) => (n ? `${n.toLocaleString()} ${n === 1 ? one : many} so far` : '');
  return (
    <Page top={top} bottom={bottom + 24} head={look.you} headStyle={styles.head} headContent={
      <View style={styles.headGap}>
        <TopLine onClose={onClose} right={{ text: 'Search it', icon: <Search size={18} color="#FFFFFF" strokeWidth={2.2} />, onPress: () => onPage('memory') }} />
        <Title>{gone ? 'Dex has forgotten everything' : 'Kept on this phone, and locked'}</Title>
        <Txt s={17} l={22} c={ink}>
          {gone ? 'Nothing from your messages, screenshots or diary is saved in Dex now.' : `Only what came after you installed Dex${since ? ` on ${since}` : ''}. Nothing older, and never uploaded.`}
        </Txt>
      </View>
    }>
      <View style={styles.body}>
        <View>
          <SectionName>Dex remembers</SectionName>
          <SwitchRow title="Messages" sub={count(m?.chatCount ?? 0, 'message', 'messages') || 'WhatsApp and Telegram, from their alerts'} on={!!m?.chats} onFlip={() => change({ chats: !m?.chats })} />
          <SwitchRow title="Bank messages" sub="So Money can add them up" on={!!m?.bank} onFlip={() => change({ bank: !m?.bank })} />
          <SwitchRow title="Screenshots" sub={m && m.shots && !m.photos ? 'Needs your OK in Android' : count(m?.shotCount ?? 0, 'screenshot', 'screenshots') || 'Only the words in them'} on={!!m?.shots && !!m?.photos} onFlip={flipShots} />
          <SwitchRow last title="Night diary" sub={count(m?.diaryCount ?? 0, 'night', 'nights') || 'What you say before bed'} on={!!m?.diary} onFlip={() => change({ diary: !m?.diary })} />
        </View>
        <View style={styles.block}>
          <SectionName>For how long</SectionName>
          <Segments label="For how long" value={m?.months ?? 12} options={[{ value: 3, name: '3 months' }, { value: 12, name: '1 year' }, { value: 0, name: 'Always' }]} onPick={months => change({ months })} />
        </View>
        <View style={styles.gap}>
          <SectionName>Never kept</SectionName>
          <Txt s={18} l={24}>OTPs, and any chat you hide.</Txt>
          {hidden.map(h => (
            <View key={h} style={[base.row, styles.hidden]}>
              <Txt s={18} style={base.flex} numberOfLines={1}>{h}</Txt>
              <Tap label={`Show ${h} again`} onPress={async () => {
                await DayStore.unhide(h);
                load();
              }} style={styles.show}><Txt w="bold" c={look.tealInk}>Show again</Txt></Tap>
            </View>
          ))}
        </View>
        {gone ? (
          <Pill text="Start remembering again" size={17} height={50} onPress={() => change(ALL_ON)} />
        ) : asking ? (
          <View style={styles.two}>
            <Pill text="Delete for good" size={17} height={50} bg={look.tomato} style={base.flex} onPress={wipe} />
            <Pill text="Keep it" size={17} height={50} bg="#FFFFFF" color={look.text} edge={look.edge} style={base.flex} onPress={() => setAsking(false)} />
          </View>
        ) : (
          <Pill text="Delete everything" size={17} height={50} bg="#FFFFFF" color={look.tomatoDeep} edge={look.edge} onPress={() => setAsking(true)} />
        )}
        {asking ? <Txt c={look.soft}>Messages, screenshot words and diary pages kept in Dex go. Your chats in WhatsApp and SMS stay where they are.</Txt> : null}
      </View>
    </Page>
  );
};

const styles = StyleSheet.create({
  head: { paddingBottom: 18 },
  headGap: { gap: 8 },
  body: { paddingTop: 16, gap: 22 },
  block: { gap: 8 },
  gap: { gap: 4 },
  hidden: { minHeight: 48 },
  show: { minHeight: 44, justifyContent: 'center', paddingLeft: 12 },
  two: { flexDirection: 'row', gap: 8 },
});
