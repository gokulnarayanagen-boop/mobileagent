/** Money: what went out in the last seven days, by day or by type, and the bills still to come. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { Camera, ChevronDown, ChevronRight, ChevronUp, Images, Plus, X } from 'lucide-react-native';
import { ExpenseExclusions, ManualExpenses } from '../../agent/ExpenseExclusions';
import type { ParsedTransaction } from '../../agent/OtpAndExpenses';
import { billReminder, dateName, dayName, dueLabel, type Bill } from '../../day/bills';
import { dayTime } from '../../day/dayPlan';
import { DayStore, type Day } from '../../day/DayStore';
import { addBill, sayTwice, seenAlready } from '../../day/billChat';
import { itemKey } from '../../day/items';
import { answerTyped, loanRow, type LoanRow } from '../../day/loanChat';
import { LoanStore, owed, owedLine, parseLoan, useLoans } from '../../day/loans';
import { dayWords } from '../../day/onDay';
import { kindToSave } from '../../day/ownKinds';
import { PaymentChoices } from '../../day/payments';
import { readReceipt, type Receipt } from '../../day/receipt';
import { useSafeSpend } from '../../day/safeSpend';
import { shopKey, type ExpenseCategory } from '../../day/shops';
import { midnight, rupees, shopName, spendTypes, toCheck, totalOf } from '../../day/spending';
import { readTyped } from '../../day/typed';
import { PlansStore, useReminders } from '../../plans/PlansStore';
import { DeviceAgent } from '../../native/DeviceAgent';
import { KindPicker } from './KindPicker';
import { day as look, face, ink } from './look';
import type { DayPage } from './TodayScreen';
import { Box, Page, Pill, RoundButton, styles as base, Tap, Txt } from './parts';

const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Under the total: against the week before, or since when Dex has counted. */
export function versusLine(data: Pick<Day, 'week' | 'weekBefore' | 'since' | 'now' | 'access'>): string {
  if (!data.access.money && totalOf(data.week) === 0) return data.access.sms ? 'Bank messages are switched off' : 'Let Dex read new SMS to fill this in';
  if (data.weekBefore !== null) {
    const gap = Math.round(data.weekBefore - totalOf(data.week));
    return gap === 0 ? 'Same as the week before' : `${rupees(Math.abs(gap))} ${gap > 0 ? 'less' : 'more'} than the week before`;
  }
  if (!data.since) return 'From your bank messages';
  if (midnight(data.since) === midnight(data.now)) return 'Counted from today on';
  return `Counted since ${data.since > midnight(data.now, -6) ? dayName(data.since) : dateName(data.since, false)}`;
}

/** When to ring for a bill: 7 in the evening before it is due, or tonight. */
export function remindAt(b: Pick<Bill, 'dueDay'>, now = Date.now()): number {
  const evening = (day: number) => day + 19 * 3600000;
  const before = evening(midnight(b.dueDay, -1));
  if (before > now) return before;
  return evening(b.dueDay) > now ? evening(b.dueDay) : now + 30 * 60000;
}

interface MoneyProps {
  data: Day;
  top: number;
  /** From the widget: the box ready to type in, or the camera for a bill. */
  act?: { do: string };
  onPage: (p: DayPage) => void;
}

export const MoneyScreen: React.FC<MoneyProps> = ({ data, top, act, onPage }) => {
  const last = data.week.length - 1;
  // Yesterday is the first full day; today when there is nothing before it.
  const [picked, setPicked] = useState<number | null>(null);
  const sel = picked ?? (data.firstDay || data.week[last - 1].total === 0 ? last : last - 1);
  const [byType, setByType] = useState(false);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [wrong, setWrong] = useState('');
  // Read from a photo of a bill; the box holds its words and amount to put right.
  const [bill, setBill] = useState<Receipt | null>(null);
  const [reading, setReading] = useState(false);
  const scan = async (from: 'camera' | 'gallery') => {
    if (reading) return;
    setWrong('');
    setReading(true);
    try {
      const rows = await DeviceAgent.scanPaper(from);
      if (rows !== null) {
        const read = readReceipt(rows);
        setBill(read);
        setDraft(`${read.shop || 'Bill'} ${read.amount ?? ''}`.trim());
        if (!read.amount) setWrong('No amount could be read. Write it after the name.');
      }
    } catch {
      setWrong(from === 'camera' ? 'The camera couldn’t be opened.' : 'That photo couldn’t be read.');
    }
    setReading(false);
  };
  const doAct = useRef(scan);
  doAct.current = scan;
  useEffect(() => {
    if (!act) return;
    setAdding(true);
    if (act.do === 'bill') doAct.current('camera');
  }, [act]);
  const billDay = bill?.day ?? midnight(Date.now());
  const twice = bill?.amount ? seenAlready(bill.amount, billDay, data) : null;
  const safe = useSafeSpend(data);
  // Paid just now: they stay while the page is open, for Undo.
  const [paid, setPaid] = useState<Bill[]>([]);
  const bills = [...data.bills, ...paid.filter((p, i) => paid.findIndex(x => x.id === p.id) === i && !data.bills.some(b => b.id === p.id))].sort((a, b) => a.dueDay - b.dueDay);
  const day = data.week[sel];
  const most = Math.max(...data.week.map(d => d.total), 1);
  const types = useMemo(() => spendTypes(data.week), [data.week]);
  const nameOf = (i: number) => (i === last ? 'Today' : i === last - 1 ? 'Yesterday' : dateName(data.week[i].day).split(' ').slice(0, 2).join(' '));
  const [open, setOpen] = useState('');
  const [showLeft, setShowLeft] = useState(false);

  const add = async () => {
    const text = draft.trim();
    if (!text) return;
    // "Ravi owes me 500", "Ravi returned 200": not spending.
    const loan = await answerTyped(parseLoan(text));
    if (loan) {
      setDraft('');
      setAdding(false);
      Keyboard.dismiss();
      return;
    }
    const { items, yesterday } = readTyped(text);
    if (!items.length) {
      setWrong('Write what for and how much, like “noodles 50”.');
      return;
    }
    if (bill && items.length === 1) {
      const { amount, note } = items[0];
      const same = note.toLowerCase() === (bill.shop || 'Bill').toLowerCase();
      await addBill({ amount, shop: note, kind: same ? bill.category : kindToSave(note), day: billDay });
      setBill(null);
      setDraft('');
      setAdding(false);
      const at = data.week.findIndex(d => d.day === billDay);
      if (at >= 0) setPicked(at);
      Keyboard.dismiss();
      return;
    }
    // One after the other: each is saved with the ones before it.
    for (const { amount, note, toSomeone } of items) {
      const name = note ? note[0].toUpperCase() + note.slice(1) : 'Cash';
      await ManualExpenses.add({ amount, note: name, category: kindToSave(note, toSomeone) }, Date.now() - (yesterday ? 86400000 : 0));
    }
    setDraft('');
    setAdding(false);
    setPicked(yesterday ? last - 1 : last);
    Keyboard.dismiss();
    DayStore.refresh();
  };

  return (
    <Page
      top={top}
      head={look.money}
      headStyle={styles.head}
      headContent={
        <View style={styles.headGap}>
          <View style={styles.topLine}>
            <Txt w="semi" s={18} l={24} c={ink} style={base.flex}>Last 7 days</Txt>
            <Tap label={safe.limit ? `${rupees(safe.today)} left today. Safe to spend` : 'Set a monthly limit'} onPress={() => onPage('spend')} style={styles.safe}>
              <Txt w="bold" c={ink}>{safe.limit ? `${rupees(safe.today)} left today` : 'Set a limit'}</Txt>
              <ChevronRight size={18} color={ink} strokeWidth={2.4} />
            </Tap>
            <RoundButton label={adding ? 'Close' : 'Add cash spending'} onPress={() => {
              setAdding(a => !a);
              setBill(null);
              setWrong('');
            }}>
              {adding ? <X size={22} color="#FFFFFF" /> : <Plus size={22} color="#FFFFFF" strokeWidth={2.4} />}
            </RoundButton>
          </View>
          <View>
            <Txt w="bold" s={62} l={64} c={ink} accessibilityRole="header" adjustsFontSizeToFit numberOfLines={1} style={styles.total}>{rupees(totalOf(data.week))}</Txt>
            <Txt s={18} l={23} c={ink}>{versusLine(data)}</Txt>
          </View>
          <View style={styles.pick} accessibilityRole="tablist">
            {(['By day', 'By type'] as const).map((name, i) => {
              const on = byType === (i === 1);
              return (
                <Pressable key={name} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setByType(i === 1)} style={[base.center, styles.pickItem, on && { backgroundColor: ink }]}>
                  <Txt w="semi" s={17} c={on ? '#FFFFFF' : ink}>{name}</Txt>
                </Pressable>
              );
            })}
          </View>
          {byType ? (
            <View style={styles.types}>
              {types.length ? types.map(t => (
                <View key={t.name} accessible accessibilityLabel={`${t.name}: ${rupees(t.total)}`} style={styles.type}>
                  <View style={styles.typeLine}>
                    <Txt w="semi" c={ink}>{t.name}</Txt>
                    <Txt w="semi" c={ink}>{rupees(t.total)}</Txt>
                  </View>
                  <View style={[styles.typeBar, { width: `${Math.max(2, Math.round((t.total / types[0].total) * 100))}%` }]} />
                </View>
              )) : <Txt s={18} l={24} c={ink}>Nothing to sort yet.</Txt>}
            </View>
          ) : (
            <View style={styles.days}>
              {data.week.map((d, i) => (
                <Pressable key={d.day} accessibilityRole="button" accessibilityState={{ selected: i === sel }} accessibilityLabel={`${nameOf(i)}, ${rupees(d.total)}`} onPress={() => setPicked(i)} style={styles.dayCol}>
                  <Txt w="bold" s={15} l={20} c={ink} numberOfLines={1} style={styles.dayTop}>{i === sel ? rupees(d.total) : ''}</Txt>
                  <View style={[styles.dayBar, { height: Math.max(2, Math.round((d.total / most) * 96)), backgroundColor: i === sel ? look.tomato : ink }]} />
                  <View style={styles.dayName}><Txt w={i === sel ? 'extra' : 'medium'} s={15} l={19} c={ink} style={styles.mid}>{i === last ? 'Today' : WEEK[new Date(d.day).getDay()]}</Txt></View>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      }>
      <View style={styles.body}>
        <View>
          {data.check.length ? (
            <Tap label={`${toCheck(data.check.length)}. They count once you say yes. Open`} onPress={() => onPage('check')} style={styles.check}>
              <View style={base.flex}>
                <Txt w="bold" s={18} l={23}>{toCheck(data.check.length)}</Txt>
                <Txt s={15} l={19} c={look.soft}>They count once you say yes</Txt>
              </View>
              <ChevronRight size={20} color={look.text} strokeWidth={2.2} />
            </Tap>
          ) : null}
          {adding ? (
            <View style={styles.adding}>
              <View style={styles.addRow}>
                <Box
                  autoFocus
                  accessibilityLabel="What did you spend?"
                  placeholder="Noodles 50"
                  value={draft}
                  onChangeText={t => {
                    setDraft(t);
                    setWrong('');
                  }}
                  onSubmitEditing={add}
                  returnKeyType="done"
                  style={styles.box}
                />
                <Pill text="Add" size={17} height={48} onPress={add} />
              </View>
              {wrong ? <Txt s={15} l={19} c={look.tomatoDeep}>{wrong}</Txt> : null}
              {bill ? (
                <Txt s={15} l={20} c={twice ? look.tomatoDeep : look.quiet}>
                  {twice ? sayTwice(twice, data.now) : `Read from the photo: ${bill.category}, ${bill.day === null ? 'no date on it, so today' : dayWords(bill.day, data.now)}. Check it, then tap Add.`}
                </Txt>
              ) : (
                <>
                  <View style={styles.addRow}>
                    <Tap label="Take a photo of a bill" disabled={reading} onPress={() => scan('camera')} style={styles.scan}>
                      <Camera size={18} color={ink} strokeWidth={2.2} />
                      <Txt w="semi" c={ink}>{reading ? 'Reading…' : 'Photo of a bill'}</Txt>
                    </Tap>
                    <Tap label="Choose a photo of a bill" disabled={reading} onPress={() => scan('gallery')} style={styles.scan}>
                      <Images size={18} color={ink} strokeWidth={2.2} />
                      <Txt w="semi" c={ink}>Gallery</Txt>
                    </Tap>
                  </View>
                  {wrong ? null : <Txt s={15} l={19} c={look.quiet}>Lent some money? Write “Ravi owes me 500”.</Txt>}
                </>
              )}
            </View>
          ) : null}
          <View style={styles.dayHead}>
            <Txt w="bold" s={20} l={26} accessibilityRole="header">{nameOf(sel)}</Txt>
            <Txt w="bold" s={20} l={26}>{rupees(day.total)}</Txt>
          </View>
          {day.items.map(t => <Payment key={t.id} t={t} finding={data.finding} open={open === t.id} onOpen={() => setOpen(o => (o === t.id ? '' : t.id))} />)}
          {day.left.length ? (
            <Tap label={`${day.left.length} left out. ${showLeft ? 'Hide' : 'Show'}`} onPress={() => setShowLeft(x => !x)} style={styles.leftHead}>
              <Txt w="semi" c={look.quiet} style={base.flex}>{day.left.length} left out</Txt>
              <Txt w="semi" s={15} c={look.quiet}>{showLeft ? 'Hide' : 'Show'}</Txt>
            </Tap>
          ) : null}
          {showLeft ? day.left.map(t => <LeftOut key={t.id} t={t} />) : null}
          {day.items.length + day.left.length === 0 ? (
            <Txt c={look.soft} l={22} style={styles.none}>
              {data.access.money ? (sel === last ? 'Nothing spent yet. Bank and UPI messages show up here by themselves.' : 'Nothing spent.')
                : data.access.sms ? 'You told Dex not to read bank messages, so only cash you add shows up here.'
                : 'Bank and UPI messages show up here by themselves, once Dex can read new SMS.'}
            </Txt>
          ) : null}
          {!data.access.money ? <Pill text={data.access.sms ? 'Read bank messages again' : 'Let Dex read bank SMS'} size={17} height={48} onPress={() => onPage(data.access.sms ? 'keep' : 'start')} style={styles.turnOn} /> : null}
        </View>
        <Owings now={data.now} />
        {bills.length ? (
          <View>
            <Txt w="bold" s={20} l={26} accessibilityRole="header">Coming up</Txt>
            {bills.slice(0, 5).map((b, i, all) => (
              <BillRow
                key={b.id} bill={b} now={data.now} last={i === all.length - 1} paid={!data.bills.some(x => x.id === b.id)}
                onPaid={on => {
                  if (on) setPaid(p => [...p, b]);
                  DayStore.tick(`bill_${b.id}`, on);
                }}
              />
            ))}
          </View>
        ) : null}
      </View>
    </Page>
  );
};

/** One payment: a tap opens what it was for, the bank's message, and the way to leave it out. */
const Payment: React.FC<{ t: ParsedTransaction; finding: string[]; open: boolean; onOpen: () => void }> = ({ t, finding, open, onOpen }) => {
  // Written in by hand: of course it was theirs.
  const own = t.id.startsWith('manual_');
  const name = shopName(t.merchant);
  const key = own ? itemKey(t.merchant) : shopKey(t.merchant);
  // The AI on the phone is working out what it is.
  const kind = own && finding.includes(key) ? 'Finding the kind…' : t.category;
  const pick = async (category: ExpenseCategory) => {
    if (own) {
      await ManualExpenses.setCategory(t.id, category);
      await PaymentChoices.pickItem(t.merchant, category);
    } else await PaymentChoices.accept(t, { category });
    DayStore.refresh();
  };
  return (
    <View style={styles.payment}>
      <Tap label={`${name}, ${kind}, ${rupees(t.amount)}`} accessibilityState={{ expanded: open }} onPress={onOpen} style={styles.payLine}>
        <View style={base.flex}>
          <Txt w="semi" s={17} l={22} numberOfLines={1}>{name}</Txt>
          <Txt s={15} l={19} c={look.quiet} numberOfLines={1}>{kind}</Txt>
        </View>
        <Txt w="bold" s={17} l={22} style={styles.sum}>{rupees(t.amount)}</Txt>
        {open ? <ChevronUp size={18} color={look.quiet} strokeWidth={2.2} /> : <ChevronDown size={18} color={look.quiet} strokeWidth={2.2} />}
      </Tap>
      {open ? (
        <View style={styles.more}>
          <KindPicker value={t.category} onPick={pick} />
          {key ? <Txt s={15} l={19} c={look.quiet}>Dex remembers what you pick for {name}.</Txt> : null}
          {t.sms ? <Txt s={15} l={21} c={look.soft} selectable>{t.sms.from}: {t.sms.text.trim().slice(0, 500)}</Txt> : null}
          <Pill
            text={own ? 'Remove' : 'Leave it out'}
            label={own ? `Remove ${name}` : `Leave ${name} out`}
            size={16}
            height={44}
            bg="#FFFFFF"
            color={look.text}
            edge={look.edge}
            style={styles.leave}
            onPress={async () => {
              await ExpenseExclusions.exclude(t.id);
              DayStore.refresh();
            }}
          />
        </View>
      ) : null}
    </View>
  );
};

const LeftOut: React.FC<{ t: ParsedTransaction }> = ({ t }) => (
  <View style={styles.leftRow}>
    <Txt s={17} l={22} style={[base.flex, styles.struck]} numberOfLines={1}>{shopName(t.merchant)}</Txt>
    <Tap
      label={`Count ${shopName(t.merchant)}, ${rupees(t.amount)}`}
      onPress={async () => {
        // Said yes to, or it would only go back to the ones to check.
        if (!t.id.startsWith('manual_')) await PaymentChoices.accept(t);
        await ExpenseExclusions.include(t.id);
        DayStore.refresh();
      }}
      style={styles.flip}>
      <Txt w="semi" s={15} c={look.tealInk}>Count it</Txt>
    </Tap>
    <Txt w="bold" s={17} l={22} style={[styles.sum, styles.struck]}>{rupees(t.amount)}</Txt>
  </View>
);

/** Who owes whom, one line for each person. Hidden while nobody does. */
const Owings: React.FC<{ now: number }> = ({ now }) => {
  const loans = useLoans();
  // Settled just now: they stay while the page is open, for Undo.
  const [settled, setSettled] = useState<LoanRow[]>([]);
  const [open, setOpen] = useState('');
  const rows = owed(loans).map(o => loanRow(o, now));
  const idOf = (r: LoanRow) => r.loans.map(l => l.id).join();
  const done = settled.filter(r => r.loans.every(l => !loans.some(x => x.id === l.id && !x.doneAt)) && r.loans.some(l => loans.some(x => x.id === l.id)));
  if (!rows.length && !done.length) return null;
  const all = [...rows, ...done.map(r => ({ ...r, done: true }))];
  return (
    <View>
      <Txt w="bold" s={20} l={26} accessibilityRole="header">Owed</Txt>
      {all.map((r, i) => {
        const id = idOf(r);
        const late = r.loans.some(l => l.backBy !== null && l.backBy < midnight(now));
        const say = r.dir === 'lent' ? 'Got it back' : 'Paid back';
        return (
          <View key={id} style={[styles.payment, i === all.length - 1 && base.rowLast]}>
            <View style={styles.owed}>
              <Tap label={`${owedLine(r)}, ${r.done ? say : r.when}`} accessibilityState={{ expanded: open === id }} disabled={r.done} onPress={() => setOpen(o => (o === id ? '' : id))} style={styles.owedWords}>
                <Txt w="semi" s={17} l={22} style={r.done && styles.struck}>{owedLine(r)}</Txt>
                <Txt s={15} l={19} c={late && !r.done ? look.tomatoDeep : look.quiet}>{r.done ? say : r.when[0].toUpperCase() + r.when.slice(1)}</Txt>
              </Tap>
              <Pill
                text={r.done ? 'Undo' : say}
                label={r.done ? `Undo: ${owedLine(r)}` : `${say}: ${owedLine(r)}`}
                size={16}
                height={44}
                bg={r.done ? look.chip : look.sunMid}
                color={ink}
                onPress={async () => {
                  setOpen('');
                  if (r.done) {
                    setSettled(s => s.filter(x => idOf(x) !== id));
                    for (const l of r.loans) await LoanStore.putBack(l);
                    return;
                  }
                  setSettled(s => [...s.filter(x => idOf(x) !== id), r]);
                  for (const l of r.loans) await LoanStore.setDone(l.id, true);
                }}
              />
            </View>
            {open === id && !r.done ? (
              <View style={styles.owedMore}>
                {r.loans.map(l => (
                  <Txt key={l.id} s={15} l={20} c={look.soft}>
                    {rupees(l.amount)}{l.left < l.amount ? `, ${rupees(l.left)} left,` : ''} on {dateName(l.at, false)}
                  </Txt>
                ))}
                <Tap label={`Remove: ${owedLine(r)}`} onPress={() => LoanStore.remove(r.loans.map(l => l.id))} style={styles.owedRemove}><Txt w="semi" s={15} c={look.tomatoDeep}>Remove</Txt></Tap>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
};

const BillRow: React.FC<{ bill: Bill; now: number; last: boolean; paid: boolean; onPaid: (on: boolean) => void }> = ({ bill, now, last, paid, onPaid }) => {
  const title = billReminder(bill);
  const set = useReminders().find(r => !r.done && r.title === title);
  const near = bill.dueDay <= midnight(now, 1);
  const at = set ? new Date(set.dueAt) : null;
  const when = at ? `Set for ${set!.dueAt < midnight(now, 1) ? '' : `${WEEK[at.getDay()]} `}${dayTime(set!.dueAt)}` : '';
  useEffect(() => {
    PlansStore.refresh();
  }, []);
  return (
    <View style={[styles.bill, last && base.rowLast]}>
      <View style={base.flex}>
        <Txt w="semi" s={17} l={22} style={paid && styles.struck}>{bill.name}{bill.amount ? `, ${rupees(bill.amount)}` : ''}</Txt>
        <Txt s={15} l={19} c={near && !paid ? look.tomatoDeep : look.quiet}>{paid ? 'Paid' : dueLabel(bill, now)}</Txt>
      </View>
      <Tap label={paid ? `Undo: ${bill.name} is not paid` : `${bill.name} is paid`} onPress={() => onPaid(!paid)} style={styles.paid}><Txt w="semi" s={15} c={look.quiet}>{paid ? 'Undo' : 'Paid'}</Txt></Tap>
      {paid ? null : <Pill
        text={set ? when : 'Remind me'}
        label={set ? `Reminder ${when.toLowerCase()}. Remove it` : `Remind me about the ${bill.name}`}
        size={16}
        height={44}
        bg={set ? '#B5F0E7' : look.sunMid}
        color={ink}
        onPress={() => {
          if (set) PlansStore.remove(set.id);
          else PlansStore.add({ title, dueAt: remindAt(bill, Date.now()) });
        }}
      />}
    </View>
  );
};

const styles = StyleSheet.create({
  head: { paddingBottom: 14 },
  headGap: { gap: 12 },
  topLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  safe: { height: 44, paddingLeft: 18, paddingRight: 12, borderRadius: 22, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', gap: 4 },
  total: { letterSpacing: -1 },
  pick: { flexDirection: 'row', padding: 3, borderRadius: 25, backgroundColor: '#FFFFFF' },
  pickItem: { flex: 1, height: 44, borderRadius: 22 },
  types: { height: 148, justifyContent: 'space-evenly' },
  type: { gap: 4 },
  typeLine: { flexDirection: 'row', justifyContent: 'space-between' },
  typeBar: { height: 9, borderTopRightRadius: 4, borderBottomRightRadius: 4, backgroundColor: ink },
  days: { height: 148, flexDirection: 'row' },
  dayCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  dayTop: { marginHorizontal: -16 },
  dayBar: { width: 24, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  dayName: { alignSelf: 'stretch', borderTopWidth: 1, borderTopColor: ink, paddingTop: 5 },
  mid: { textAlign: 'center' },
  body: { flexGrow: 1, justifyContent: 'space-between', gap: 24, paddingTop: 14 },
  adding: { gap: 6, paddingBottom: 12 },
  addRow: { flexDirection: 'row', gap: 8 },
  box: { flex: 1, height: 48, paddingHorizontal: 16, paddingVertical: 0, borderWidth: 2, borderColor: ink, borderRadius: 24, color: look.text, fontFamily: face.regular, fontSize: 17, includeFontPadding: false },
  scan: { height: 44, paddingHorizontal: 16, borderRadius: 22, backgroundColor: look.sunWash, flexDirection: 'row', alignItems: 'center', gap: 8 },
  dayHead: { flexDirection: 'row', justifyContent: 'space-between' },
  check: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 60, marginBottom: 14, paddingVertical: 8, paddingHorizontal: 16, borderRadius: 18, backgroundColor: look.sunWash },
  payment: { borderBottomWidth: 1, borderBottomColor: look.line },
  payLine: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 56, paddingVertical: 6 },
  more: { gap: 12, paddingBottom: 16 },
  leave: { alignSelf: 'flex-start', paddingHorizontal: 22 },
  leftHead: { flexDirection: 'row', alignItems: 'center', minHeight: 46 },
  leftRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 46, borderTopWidth: 1, borderTopColor: look.line },
  flip: { height: 44, paddingHorizontal: 10, justifyContent: 'center' },
  sum: { minWidth: 48, textAlign: 'right' },
  struck: { textDecorationLine: 'line-through', color: look.quiet },
  none: { marginTop: 8 },
  turnOn: { alignSelf: 'flex-start', marginTop: 14, paddingHorizontal: 24 },
  bill: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 58, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: look.line },
  owed: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 62, paddingVertical: 6 },
  owedWords: { flex: 1, minWidth: 0, minHeight: 48, justifyContent: 'center' },
  owedMore: { gap: 4, paddingBottom: 6 },
  owedRemove: { height: 44, alignSelf: 'flex-start', justifyContent: 'center' },
  paid: { height: 44, paddingHorizontal: 12, justifyContent: 'center' },
});
