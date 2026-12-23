/** Plans: a week of days, and one box to type or say what is coming up. */
import React, { useEffect, useMemo, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { Check, ChevronRight, Trash2 } from 'lucide-react-native';
import { dayName } from '../../day/bills';
import { DayStore, type Day } from '../../day/DayStore';
import { isOver, type PlanLine } from '../../day/dayPlan';
import { useExpiries } from '../../day/expiries';
import { inWords } from '../../day/headline';
import { usePlaces } from '../../day/places';
import { midnight } from '../../day/spending';
import { noteLlm } from '../../plans/noteLlm';
import { PlansStore, requestCalendarAccess } from '../../plans/PlansStore';
import { TodoStore } from '../../plans/TodoStore';
import { splitIntoTodos, todosFromNote } from '../../plans/voiceTodos';
import type { VoiceSettings } from '../../types/ui';
import { day as look, ink } from './look';
import { SayBox } from './SayBox';
import type { DayPage } from './TodayScreen';
import { Page, styles as base, Tap, Title, Txt } from './parts';

const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Six things today", "One thing on Friday", "Nothing left today". */
export function plansHeadline(lines: PlanLine[], day: number, now: number): string {
  const left = lines.filter(l => !l.job && !l.done && !isOver(l, now)).length;
  const today = day === midnight(now);
  const when = today ? 'today' : day === midnight(now, 1) ? 'tomorrow' : `on ${dayName(day)}`;
  if (!left) return today && lines.some(l => !l.job) ? 'Nothing left today' : `Nothing ${when}`;
  return `${cap(inWords(left))} ${left === 1 ? 'thing' : 'things'} ${when}`;
}

/** Adds what was typed or said, and tells which day it landed on. */
export async function addPlan(text: string, spoken: boolean, day: number): Promise<number | null> {
  const drafts = spoken ? await todosFromNote(text, noteLlm, { defaultDay: day }) : splitIntoTodos(text, new Date(), day);
  // Typed words are always a plan, even when the rules don't see one.
  const items = await TodoStore.addAll(drafts.length ? drafts : [{ text: cap(text), day }], spoken ? { fromVoice: true } : {});
  return items[0]?.day ?? null;
}

interface PlansProps {
  data: Day;
  top: number;
  voice: VoiceSettings;
  rules: number;
  /** From the widget: the box, ready to type in. */
  act?: { do: string };
  onPage: (p: DayPage) => void;
  /** Repeating reminders and the tasks Dex runs each day. */
  onMore: () => void;
}

export const PlansScreen: React.FC<PlansProps> = ({ data, top, voice, rules, act, onPage, onMore }) => {
  const today = midnight(data.now);
  const expiries = useExpiries();
  const byPlace = usePlaces().reminders.filter(r => !r.doneAt).length;
  const [day, setDay] = useState(today);
  const [text, setText] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [other, setOther] = useState<{ day: number; lines: PlanLine[] } | null>(null);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => midnight(today, i)), [today]);

  // Past midnight: the day that was today is gone from the row.
  useEffect(() => {
    if (day < today) setDay(today);
  }, [day, today]);
  useEffect(() => {
    if (day === today) return;
    let live = true;
    DayStore.linesFor(day).then(lines => live && setOther({ day, lines }));
    return () => {
      live = false;
    };
  }, [day, today, data]);
  const lines = day === today ? [...data.plans, ...data.jobs].sort((a, b) => a.at - b.at) : other?.day === day ? other.lines : null;

  const add = async (said: string, spoken: boolean) => {
    setText('');
    if (!spoken) Keyboard.dismiss();
    const on = await addPlan(said, spoken, day);
    await DayStore.refresh();
    if (on !== null && on !== day && on >= today && on < midnight(today, 7)) setDay(on);
    else if (day !== today) setOther({ day, lines: await DayStore.linesFor(day) });
  };

  return (
    <Page
      top={top}
      head={look.plans}
      headStyle={styles.head}
      headContent={
        <View style={styles.headGap}>
          <Title>{lines ? plansHeadline(lines, day, data.now) : dayName(day)}</Title>
          <View style={styles.days} accessibilityRole="tablist">
            {days.map(d => {
              const on = d === day;
              return (
                <Pressable key={d} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={`${dayName(d)} ${new Date(d).getDate()}`} onPress={() => setDay(d)} style={[base.center, styles.day, on && { backgroundColor: ink }]}>
                  <Txt w="semi" s={14} l={17} c={on ? '#FFFFFF' : ink}>{WEEK[new Date(d).getDay()]}</Txt>
                  <Txt w="bold" s={21} l={25} c={on ? '#FFFFFF' : ink}>{new Date(d).getDate()}</Txt>
                </Pressable>
              );
            })}
          </View>
          <SayBox focus={act} value={text} onChange={setText} onSubmit={add} placeholder="Buy milk, or gym at 6" label="Add a plan" micLabel="Say a plan" voice={voice} />
        </View>
      }>
      <View style={styles.list}>
        {lines?.map(l => <Line key={l.id} line={l} open={open === l.id} now={data.now} onOpen={() => setOpen(o => (o === l.id ? null : l.id))} />)}
        {lines && lines.length === 0 ? (
          <Txt s={19} l={26} c={look.soft} style={styles.none}>Nothing here yet. Type or say it above, and Dex works out the time.</Txt>
        ) : null}
        {data.ready && !data.access.calendar ? (
          <Tap label="Show your calendar here too" onPress={async () => (await requestCalendarAccess()) && DayStore.refresh()} style={styles.calendar}>
            <Txt w="bold" c={look.tealInk}>Show your calendar here too</Txt>
          </Tap>
        ) : null}
        <Tap label="Reminders by place" onPress={() => onPage('places')} style={styles.calendar}><Txt w="bold" c={look.tealInk}>Reminders by place{byPlace ? ` (${byPlace})` : ''}</Txt></Tap>
        <Tap label="Expiry dates" onPress={() => onPage('expiries')} style={styles.calendar}><Txt w="bold" c={look.tealInk}>Expiry dates{expiries.length ? ` (${expiries.length})` : ''}</Txt></Tap>
        <Tap label="Reminders and daily tasks" onPress={onMore} style={styles.calendar}><Txt w="bold" c={look.tealInk}>Reminders and daily tasks</Txt></Tap>
      </View>
      <Tap label={rules ? `Dex is watching for ${inWords(rules)} ${rules === 1 ? 'thing' : 'things'}` : 'Let Dex act by itself'} onPress={() => onPage('rules')} style={styles.rules}>
        <Txt w="bold" s={17} c={ink} style={base.flex}>{rules ? `Dex is watching for ${inWords(rules)} ${rules === 1 ? 'thing' : 'things'}` : 'Let Dex do things by itself'}</Txt>
        <ChevronRight size={20} color={ink} strokeWidth={2.4} />
      </Tap>
    </Page>
  );
};

const flip = (l: PlanLine) => {
  if (l.kind === 'todo') return TodoStore.setDone(l.id, !l.done);
  if (l.kind === 'reminder') return PlansStore.setDone(l.id, !l.done);
  return DayStore.tick(l.id, !l.done);
};

const Line: React.FC<{ line: PlanLine; open: boolean; now: number; onOpen: () => void }> = ({ line, open, now, onOpen }) => {
  const mine = line.kind === 'todo' || line.kind === 'reminder';
  const color = line.done ? '#5B6E6B' : look.text;
  const to = (days: number) => {
    if (line.kind === 'todo') return TodoStore.move(line.id, midnight(now, days));
    // A reminder keeps its time of day.
    return PlansStore.update(line.id, { dueAt: line.at - midnight(line.at) + midnight(now, days), done: false });
  };
  return (
    <View style={styles.line}>
      <View style={styles.lineRow}>
        <Tap label={`${line.time}, ${line.what}, ${line.from}`} accessibilityHint={mine ? 'Move or remove it' : undefined} disabled={!mine} onPress={onOpen} style={styles.lineText}>
          <Txt w="bold" s={17} l={22} c={color} style={styles.time}>{line.time}</Txt>
          <View style={base.flex}>
            <Txt w="semi" s={18} l={23} c={color} style={line.done && styles.struck}>{line.what}</Txt>
            <Txt s={15} l={19} c={look.quiet}>{line.from}</Txt>
          </View>
        </Tap>
        <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: line.done }} accessibilityLabel={line.what} onPress={() => flip(line)} style={[base.center, styles.tick]}>
          <View style={[base.center, styles.ring, line.done && styles.ringOn]}>{line.done ? <Check size={16} color="#FFFFFF" strokeWidth={3.4} /> : null}</View>
        </Pressable>
      </View>
      {open && mine ? (
        <View style={styles.acts}>
          {line.at < midnight(now, 1) || (!line.timed && line.at <= midnight(now, 1)) ? (
            <Tap label={`Move ${line.what} to tomorrow`} onPress={() => to(1)} style={styles.act}><Txt w="bold" c={ink}>Tomorrow</Txt></Tap>
          ) : (
            <Tap label={`Move ${line.what} to today`} onPress={() => to(0)} style={styles.act}><Txt w="bold" c={ink}>Today</Txt></Tap>
          )}
          <Tap label={`Remove ${line.what}`} onPress={() => (line.kind === 'todo' ? TodoStore.remove([line.id]) : PlansStore.remove(line.id))} style={styles.act}>
            <Trash2 size={17} color={look.tomatoDeep} strokeWidth={2.2} />
            <Txt w="bold" c={look.tomatoDeep}>Remove</Txt>
          </Tap>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  head: { paddingBottom: 18 },
  headGap: { gap: 14 },
  days: { flexDirection: 'row', gap: 4 },
  day: { flex: 1, height: 60, borderRadius: 16 },
  list: { flexGrow: 1, paddingTop: 10, paddingBottom: 12 },
  none: { marginTop: 22 },
  line: { borderBottomWidth: 1, borderBottomColor: look.line },
  lineRow: { flexDirection: 'row', alignItems: 'center', minHeight: 68 },
  lineText: { flex: 1, minWidth: 0, minHeight: 60, flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  time: { width: 86 },
  struck: { textDecorationLine: 'line-through' },
  tick: { width: 48, height: 48, marginRight: -8 },
  ring: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: look.ring, backgroundColor: '#FFFFFF' },
  ringOn: { borderColor: look.blueDeep, backgroundColor: look.blueDeep },
  acts: { flexDirection: 'row', gap: 8, paddingLeft: 86, paddingBottom: 12 },
  act: { height: 44, paddingHorizontal: 16, borderRadius: 22, backgroundColor: look.blueWash, flexDirection: 'row', alignItems: 'center', gap: 8 },
  calendar: { minHeight: 48, marginTop: 8, justifyContent: 'center' },
  rules: { minHeight: 52, paddingLeft: 18, paddingRight: 12, borderRadius: 18, backgroundColor: look.blueWash, flexDirection: 'row', alignItems: 'center' },
});
