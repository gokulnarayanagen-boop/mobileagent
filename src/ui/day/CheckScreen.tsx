/** Payments Dex is not sure about, one at a time: count it, or leave it out. */
import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, type ScrollView, StyleSheet, View } from 'react-native';
import { ExpenseExclusions } from '../../agent/ExpenseExclusions';
import { dateName } from '../../day/bills';
import { dayTime } from '../../day/dayPlan';
import { DayStore, type Day } from '../../day/DayStore';
import { PaymentChoices, type AskWhy, type ToCheck } from '../../day/payments';
import { shopKey, type ExpenseCategory } from '../../day/shops';
import { midnight, rupees, shopName } from '../../day/spending';
import { KindPicker } from './KindPicker';
import { day as look, face, ink } from './look';
import { Box, Page, Pill, styles as base, SwitchRow, Tap, Title, TopLine, Txt } from './parts';

const WHY: Record<AskWhy, string> = {
  unsure: 'Dex is not sure this is a payment.',
  foreign: 'It is not in rupees. Write what it came to.',
  several: 'The message has more than one amount. Check that Dex took the right one.',
  sender: 'Dex does not know this sender. Banks write from their own name.',
  purpose: 'Cash, a card bill or a transfer. Only you know what it was for.',
  account: 'The message does not say which account or card it was.',
  name: 'The message does not say who got the money.',
  new: 'Say what it is for once, and Dex counts the next one by itself.',
  all: 'You asked to check every payment.',
};

/** "₹450", "USD 15". */
export const sumOf = (t: Pick<ToCheck, 'amount' | 'currency'>): string => (t.currency === '₹' ? rupees(t.amount) : `${t.currency} ${t.amount}`.trim());

const whenOf = (at: number, now: number): string => {
  const day = at >= midnight(now) ? 'today' : at >= midnight(now, -1) ? 'yesterday' : dateName(midnight(at), false);
  return `${day} at ${dayTime(at).replace(' ', '\u00A0')}`;
};

interface CheckProps {
  data: Day;
  top: number;
  bottom: number;
  onClose: () => void;
}

export const CheckScreen: React.FC<CheckProps> = ({ data, top, bottom, onClose }) => {
  // Settled here: gone at once, before the phone has been read again.
  const [gone, setGone] = useState<string[]>([]);
  const [later, setLater] = useState<string[]>([]);
  const [last, setLast] = useState<{ text: string; ids: string[]; undo: () => Promise<void> } | null>(null);
  const list = data.check.filter(t => !gone.includes(t.id)).sort((a, b) => later.indexOf(a.id) - later.indexOf(b.id));
  const t = list[0];
  const page = useRef<ScrollView>(null);
  useEffect(() => {
    // The next one starts at its own top.
    page.current?.scrollTo({ y: 0, animated: false });
  }, [t?.id]);

  const settle = async (ids: string[], text: string, run: () => Promise<() => Promise<void>>) => {
    Keyboard.dismiss();
    setGone(g => [...g, ...ids]);
    const undo = await run();
    setLast({ text, ids, undo });
    DayStore.refresh();
  };
  const leaveOut = (which: ToCheck[], text: string) => settle(which.map(x => x.id), text, async () => {
    await ExpenseExclusions.excludeAll(which.map(x => x.id));
    return () => ExpenseExclusions.includeAll(which.map(x => x.id));
  });
  const undo = async () => {
    if (!last) return;
    setLast(null);
    await last.undo();
    await DayStore.refresh();
    setLater(l => l.filter(id => !last.ids.includes(id)));
    setGone(g => g.filter(id => !last.ids.includes(id)));
  };

  return (
    <Page
      top={top}
      scrollRef={page}
      bottom={bottom + 20}
      head={look.money}
      headStyle={styles.head}
      headContent={
        <View style={styles.headGap}>
          <TopLine onClose={onClose} right={list.length > 1 ? { text: `Later, ${list.length - 1} more`, onPress: () => setLater(l => [...l.filter(id => id !== t.id), t.id]) } : undefined} />
          <Title>{t ? `${sumOf(t)}${t.merchant ? ` to ${shopName(t.merchant)}` : ' went out'}?` : 'Nothing to check'}</Title>
          <Txt s={17} l={22} c={ink}>{t ? `${t.sms?.from ?? 'SMS'}, ${whenOf(t.timestamp, data.now)}` : 'When Dex is not sure about a payment, it waits here for you.'}</Txt>
        </View>
      }>
      <View style={styles.body}>
        {last ? (
          <View style={styles.last} accessibilityLiveRegion="polite">
            <Txt w="medium" l={21} style={base.flex}>{last.text}</Txt>
            <Tap label={`Undo: ${last.text}`} onPress={undo} style={styles.undo}><Txt w="bold" c={look.tealInk}>Undo</Txt></Tap>
          </View>
        ) : null}
        {t ? (
          <One
            key={t.id}
            t={t}
            onCount={(said, text) => settle([t.id], text, () => PaymentChoices.accept(t, said))}
            onLeave={() => leaveOut([t], `Left out: ${sumOf(t)}${t.merchant ? ` to ${shopName(t.merchant)}` : ''}`)}
          />
        ) : null}
        <View>
          {list.length > 3 ? (
            <Tap label={`Leave all ${list.length} out`} onPress={() => leaveOut(list, `Left out ${list.length} payments`)} style={styles.all}>
              <Txt w="bold" c={look.tomatoDeep}>Leave all {list.length} out</Txt>
            </Tap>
          ) : null}
          <SwitchRow
            last
            title="Ask me about every payment"
            sub={data.askAll ? 'Nothing new counts until you say so' : 'Now clear ones, like Swiggy or Airtel, count by themselves'}
            on={data.askAll}
            onFlip={async () => {
              await PaymentChoices.askAll(!data.askAll);
              DayStore.refresh();
            }}
          />
        </View>
      </View>
    </Page>
  );
};

const One: React.FC<{ t: ToCheck; onCount: (said: { category?: ExpenseCategory; amount?: number; shop?: string }, text: string) => void; onLeave: () => void }> = ({ t, onCount, onLeave }) => {
  const foreign = t.currency !== '₹';
  const [kind, setKind] = useState<ExpenseCategory | null>(t.guess);
  const [editing, setEditing] = useState(foreign);
  const [name, setName] = useState(t.merchant ? shopName(t.merchant) : '');
  const [sum, setSum] = useState(foreign ? '' : String(t.amount));
  const amount = Number(sum.replace(/[,\s₹]/g, ''));
  const good = amount > 0 && Number.isFinite(amount);
  const named = name.trim();
  const renamed = named && named !== (t.merchant ? shopName(t.merchant) : '');
  return (
    <>
      <View style={styles.quote}>
        <Txt s={17} l={25} selectable>{(t.sms?.text ?? '').trim().slice(0, 700)}</Txt>
      </View>
      <Txt c={look.soft}>{WHY[t.why]}</Txt>
      <View style={styles.kinds}>
        <Txt w="bold" s={20} l={26} accessibilityRole="header">What was it for?</Txt>
        <KindPicker value={kind} onPick={setKind} />
      </View>
      {editing ? (
        <View style={styles.edit}>
          <View style={base.flex}>
            <Txt w="semi" s={15}>Paid to</Txt>
            <Box accessibilityLabel="Paid to" placeholder="Shop or person" value={name} onChangeText={setName} returnKeyType="done" style={styles.box} />
          </View>
          <View style={styles.sum}>
            <Txt w="semi" s={15}>Rupees</Txt>
            <Box accessibilityLabel="Amount in rupees" placeholder="0" value={sum} onChangeText={setSum} keyboardType="decimal-pad" style={styles.box} />
          </View>
        </View>
      ) : (
        <Tap label="Change the name or amount" onPress={() => setEditing(true)} style={styles.change}><Txt w="bold" c={look.tealInk}>Change the name or amount</Txt></Tap>
      )}
      <View style={styles.two}>
        <Pill
          text="Count it"
          disabled={!good}
          style={base.flex}
          onPress={() => onCount(
            { ...(kind ? { category: kind } : null), ...(foreign || amount !== t.amount ? { amount } : null), ...(renamed ? { shop: named } : null) },
            `Counted: ${rupees(amount)}${named ? ` to ${named}` : ''}${kind ? `, ${kind}` : ''}${kind && shopKey(renamed ? named : t.merchant) ? '. Dex will remember.' : ''}`,
          )}
        />
        <Pill text="Leave it out" bg="#FFFFFF" color={look.text} edge={look.edge} style={base.flex} onPress={onLeave} />
      </View>
    </>
  );
};

const styles = StyleSheet.create({
  head: { paddingBottom: 22 },
  headGap: { gap: 8 },
  body: { flexGrow: 1, paddingTop: 18, gap: 16 },
  last: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 16, paddingRight: 4, paddingVertical: 3, borderRadius: 18, backgroundColor: look.tealWash },
  undo: { height: 44, paddingHorizontal: 12, justifyContent: 'center' },
  quote: { paddingVertical: 14, paddingHorizontal: 18, borderRadius: 24, borderTopLeftRadius: 6, backgroundColor: '#F1F5F4' },
  kinds: { gap: 10 },
  edit: { flexDirection: 'row', gap: 8 },
  sum: { width: 124 },
  box: { height: 48, marginTop: 4, paddingHorizontal: 16, paddingVertical: 0, borderWidth: 2, borderColor: ink, borderRadius: 24, color: look.text, fontFamily: face.regular, fontSize: 17, includeFontPadding: false },
  change: { alignSelf: 'flex-start', height: 44, justifyContent: 'center' },
  two: { flexDirection: 'row', gap: 8 },
  all: { alignSelf: 'center', height: 44, justifyContent: 'center', paddingHorizontal: 16 },
});
