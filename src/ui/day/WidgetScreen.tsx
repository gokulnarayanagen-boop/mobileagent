/** The home-screen widget: put it there, and choose what anyone who sees the phone may read on it. */
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { DayStore } from '../../day/DayStore';
import { WidgetLook, type WidgetShow } from '../../day/widget';
import { DayNative } from '../../native/DayNative';
import { day as look, ink } from './look';
import { Page, Pill, SectionName, SwitchRow, Title, TopLine, Txt } from './parts';

export const WidgetScreen: React.FC<{ top: number; bottom: number; onClose: () => void; onShortcuts: () => void }> = ({ top, bottom, onClose, onShortcuts }) => {
  const [there, setThere] = useState(false);
  const [show, setShow] = useState<WidgetShow>({ names: true, money: true });
  const check = useCallback(async () => {
    setThere(await DayNative.hasWidget().catch(() => false));
    setShow(await WidgetLook.load());
  }, []);
  useEffect(() => {
    check();
    // Back from Android's question where to put it.
    const sub = AppState.addEventListener('change', s => s === 'active' && check());
    return () => sub.remove();
  }, [check]);
  const flip = async (what: keyof WidgetShow) => {
    setShow(await WidgetLook.save({ [what]: !show[what] }));
    await DayStore.refresh();
  };

  return (
    <Page
      top={top} bottom={bottom + 24} head={look.you} headStyle={styles.head}
      headContent={
        <View style={styles.gap}>
          <TopLine onClose={onClose} />
          <Title>Home screen widget</Title>
          <Txt s={16} l={22} c={ink}>The one thing that matters now, with its buttons. Hold it on the home screen to make it bigger or smaller.</Txt>
        </View>
      }>
      <View style={styles.body}>
        {there ? null : <Pill text="Add it" size={17} height={50} style={styles.add} onPress={async () => {
          if (!(await DayNative.addWidget().catch(() => false))) onShortcuts();
          check();
        }} />}
        <View>
          <SectionName>What it shows</SectionName>
          <SwitchRow title="Names" sub={show.names ? 'Who needs an answer, never the message' : 'Only how many people wait'} on={show.names} onFlip={() => flip('names')} />
          <SwitchRow last title="Money" sub={show.money ? 'What is left for today, and what is owed' : 'No amounts on the home screen'} on={show.money} onFlip={() => flip('money')} />
        </View>
        <Txt s={15} l={20} c={look.quiet}>Anyone who sees your home screen can read it.</Txt>
      </View>
    </Page>
  );
};

const styles = StyleSheet.create({
  head: { paddingBottom: 20 },
  gap: { gap: 12 },
  body: { gap: 22, paddingTop: 20 },
  add: { alignSelf: 'flex-start' },
});
