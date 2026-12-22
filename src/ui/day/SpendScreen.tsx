/** Safe to spend today, and what buying something would do to the rest of the month. */
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ArrowLeft, Minus, Plus } from 'lucide-react-native';
import { dateName } from '../../day/bills';
import type { Day } from '../../day/DayStore';
import { afterBuying, firstLimit, LIMIT_STEP, limitStep, SafeSpend, useSafeSpend } from '../../day/safeSpend';
import { midnight, rupees } from '../../day/spending';
import { day as look, ink } from './look';
import { Page, Pill, RoundButton, styles as base, Tap, Title, Txt } from './parts';

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
const PRICES = [0, 200, 500, 1000];
const LIMITS = [10000, 20000, 30000, 50000];
const lower = (v: number) => Math.max(LIMIT_STEP, v - limitStep(v - 1));

export const SpendScreen: React.FC<{ data: Day; top: number; bottom: number; onClose: () => void }> = ({ data, top, bottom, onClose }) => {
  const safe = useSafeSpend(data);
  const [buy, setBuy] = useState(0);
  const start = firstLimit(data.month, data.bills, data.now, data.since);
  const last = new Date(midnight(data.now, safe.daysLeft - 1)).getDate();
  const then = afterBuying(safe, buy);
  const firstOfMonth = midnight(data.now, 1 - new Date(data.now).getDate());
  const from = data.since > firstOfMonth ? data.since : firstOfMonth;

  // At most 10 days as bars; the rest of the month is the same anyway.
  const shown = Math.min(safe.daysLeft, 10);
  const later = buy ? then.perDay : safe.after;
  const bars = Array.from({ length: shown }, (_, i) => (i === 0 ? (buy || safe.today) : later));
  const most = Math.max(...bars, 1);
  const label = (i: number) => (i === 0 && buy ? rupees(buy) : i === Math.min(5, shown - 1) && i > 0 ? `${rupees(later)} a day` : '');

  const back = (
    <View style={styles.back}>
      <Tap label="Back" onPress={onClose} style={[base.center, styles.backHit]}><ArrowLeft size={26} color={ink} strokeWidth={2.2} /></Tap>
      <Txt w="semi" s={18} l={24} c={ink}>Safe to spend today</Txt>
    </View>
  );

  if (!safe.limit) {
    return (
      <Page
        top={top} bottom={bottom + 20} head={look.money} headStyle={styles.head}
        headContent={
          <View style={styles.firstHead}>
            {back}
            <Title>How much may go out in a month?</Title>
            <Txt s={18} l={24} c={ink}>Dex takes away what you have spent and the bills to come, and tells you what is left for each day.</Txt>
          </View>
        }>
        <FirstLimit start={start} />
      </Page>
    );
  }

  const spentLine = safe.left < 0
    ? `You are ${rupees(-safe.left)} past your limit for ${safe.share === safe.limit ? 'this month' : 'these days'}.`
    : safe.spentToday > 0
      ? `You spent ${rupees(safe.spentToday)} today. From tomorrow it is ${rupees(safe.after)} a day.`
      : safe.daysLeft > 1 ? `And the same every day until the ${ordinal(last)}.` : 'Today is the last day of the month.';
  return (
    <Page
      top={top} bottom={bottom + 16} head={look.money} headStyle={styles.head}
      headContent={
        <View>
          {back}
          <Txt w="bold" s={92} l={92} c={ink} accessibilityRole="header" adjustsFontSizeToFit numberOfLines={1} style={styles.big}>{rupees(safe.today)}</Txt>
          <Txt s={18} l={24} c={ink}>{buy ? `With ${rupees(buy)} gone today, it looks like this:` : spentLine}</Txt>
          <View accessible accessibilityLabel={`${rupees(bars[0])} today, then ${rupees(later)} a day until the ${ordinal(last)}`} style={styles.chart}>
            {bars.map((v, i) => (
              <View key={i} style={styles.col}>
                <Txt w="bold" s={15} l={20} c={ink} numberOfLines={1} style={styles.colTop}>{label(i)}</Txt>
                <View style={[styles.bar, { height: Math.max(2, Math.round((v / most) * 88)), backgroundColor: i ? ink : look.tomato }]} />
                <View style={styles.colName}><Txt w={i ? 'medium' : 'extra'} s={15} l={19} c={ink} style={styles.mid}>{new Date(midnight(data.now, i)).getDate()}</Txt></View>
              </View>
            ))}
          </View>
        </View>
      }>
      <View style={styles.body}>
        <View style={styles.gap}>
          <Txt w="bold" s={20} l={26} accessibilityRole="header">Thinking of buying something?</Txt>
          <View style={styles.prices} accessibilityRole="radiogroup">
            {PRICES.map(p => (
              <Tap key={p} accessibilityRole="radio" accessibilityState={{ checked: p === buy }} label={p ? rupees(p) : 'No'} onPress={() => setBuy(p)} style={[base.center, styles.price, p === buy && { backgroundColor: ink }]}>
                <Txt w="bold" s={17} c={p === buy ? '#FFFFFF' : look.text}>{p ? rupees(p) : 'No'}</Txt>
              </Tap>
            ))}
          </View>
          <Txt s={18} l={24}>
            {!buy ? 'Pick a price to see what it does to the month.' : then.over ? `That takes you ${rupees(then.over)} past your limit.` : safe.daysLeft > 1 ? `Then you have ${rupees(then.perDay)} a day until the ${ordinal(last)}.` : `Then ${rupees(then.perDay)} is left this month.`}
          </Txt>
        </View>
        <View>
          <Txt w="bold" s={20} l={26} accessibilityRole="header">How Dex gets this</Txt>
          <View style={[styles.line, styles.tall]}>
            <Txt s={17} style={base.flex}>Your monthly limit</Txt>
            <RoundButton label="Lower the limit" bg={look.sunWash} onPress={() => SafeSpend.set(lower(safe.limit))}><Minus size={20} color={ink} strokeWidth={2.4} /></RoundButton>
            <Txt w="bold" s={18} style={styles.limit} accessibilityLiveRegion="polite">{rupees(safe.limit)}</Txt>
            <RoundButton label="Raise the limit" bg={look.sunWash} onPress={() => SafeSpend.set(safe.limit + limitStep(safe.limit))}><Plus size={20} color={ink} strokeWidth={2.4} /></RoundButton>
          </View>
          {safe.share !== safe.limit ? (
            <View style={styles.line}><Txt s={17} style={base.flex}>Its share for {safe.shareDays} of {safe.monthDays} days</Txt><Txt w="semi" s={17}>{rupees(safe.share)}</Txt></View>
          ) : null}
          <View style={styles.line}><Txt s={17} style={base.flex}>Spent since {dateName(from, false)}</Txt><Txt w="semi" s={17}>− {rupees(safe.spent)}</Txt></View>
          <View style={[styles.line, styles.sumLine]}><Txt s={17} style={base.flex}>Bills still to come</Txt><Txt w="semi" s={17}>− {rupees(safe.billsTotal)}</Txt></View>
          <View style={[styles.line, base.rowLast]}><Txt w="bold" s={18} style={base.flex}>{safe.daysLeft === 1 ? 'Left for today' : `Left for ${safe.daysLeft} days`}</Txt><Txt w="bold" s={18}>{safe.left < 0 ? '− ' : ''}{rupees(Math.abs(safe.left))}</Txt></View>
          <Tap label="Stop using a limit" onPress={() => SafeSpend.set(0)} style={styles.stop}><Txt w="bold" c={look.tealInk}>Stop using a limit</Txt></Tap>
        </View>
      </View>
    </Page>
  );
};

const FirstLimit: React.FC<{ start: number }> = ({ start }) => {
  const [value, setValue] = useState(start);
  return (
    <View style={styles.firstBody}>
      <View style={styles.firstRow}>
        <RoundButton label="Lower" size={56} bg={look.sunWash} onPress={() => setValue(lower)}><Minus size={24} color={ink} strokeWidth={2.4} /></RoundButton>
        <Txt w="bold" s={52} l={58} style={[base.flex, styles.mid]} numberOfLines={1} adjustsFontSizeToFit accessibilityLiveRegion="polite">{rupees(value)}</Txt>
        <RoundButton label="Raise" size={56} bg={look.sunWash} onPress={() => setValue(v => v + limitStep(v))}><Plus size={24} color={ink} strokeWidth={2.4} /></RoundButton>
      </View>
      <View style={styles.prices} accessibilityRole="radiogroup" accessibilityLabel="Often used limits">
        {LIMITS.map(l => (
          <Tap key={l} accessibilityRole="radio" accessibilityState={{ checked: l === value }} label={rupees(l)} onPress={() => setValue(l)} style={[base.center, styles.price, l === value && { backgroundColor: ink }]}>
            <Txt w="bold" c={l === value ? '#FFFFFF' : look.text} numberOfLines={1}>{rupees(l)}</Txt>
          </Tap>
        ))}
      </View>
      <Txt c={look.soft} style={styles.mid}>You can change it any time.</Txt>
      <Pill text="Use this limit" height={60} size={20} onPress={() => SafeSpend.set(value)} />
    </View>
  );
};

const styles = StyleSheet.create({
  head: { paddingBottom: 16 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: -4 },
  backHit: { width: 44, height: 44, marginLeft: -10 },
  big: { letterSpacing: -2, marginTop: 4 },
  chart: { marginTop: 10, height: 132, flexDirection: 'row', alignItems: 'flex-end' },
  col: { flex: 1, alignItems: 'center' },
  colTop: { width: 90, textAlign: 'center' },
  bar: { width: 22, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  colName: { alignSelf: 'stretch', borderTopWidth: 1, borderTopColor: ink, paddingTop: 4 },
  mid: { textAlign: 'center' },
  body: { flexGrow: 1, justifyContent: 'space-between', gap: 24, paddingTop: 16 },
  gap: { gap: 10 },
  prices: { flexDirection: 'row', gap: 8 },
  price: { flex: 1, height: 48, borderRadius: 24, backgroundColor: look.chip },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 42, borderBottomWidth: 1, borderBottomColor: look.line },
  tall: { minHeight: 56 },
  sumLine: { borderBottomWidth: 2, borderBottomColor: look.text },
  limit: { minWidth: 72, textAlign: 'center' },
  stop: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  firstHead: { gap: 10 },
  firstBody: { flexGrow: 1, justifyContent: 'center', gap: 26, paddingVertical: 30 },
  firstRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
