/**
 * Today: one sentence about the day, then the three things behind it: who is
 * waiting, what is planned, what was spent. After eight it turns to night.
 */
import React, { useEffect, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { AlarmClock, ChevronRight, IndianRupee, Mic, Moon, Play, Square } from 'lucide-react-native';
import { dateName } from '../../day/bills';
import { DayStore, type Day } from '../../day/DayStore';
import { dayTime, leftOver, wakeFor, type PlanLine } from '../../day/dayPlan';
import { cap, dayHeadline, eveningHeadline, inSentence, inWords, speakingSeconds, spokenDay } from '../../day/headline';
import { midnight, rupees, shopName, toCheck, totalOf } from '../../day/spending';
import { howLong } from '../../day/waiting';
import { DeviceAgent } from '../../native/DeviceAgent';
import { PlansStore } from '../../plans/PlansStore';
import { TodoStore } from '../../plans/TodoStore';
import type { VoiceSettings } from '../../types/ui';
import { speak } from '../../voice/VoiceService';
import { day as look, ink, night } from './look';
import { Avatar, Page, Pill, Sentence, styles as base, Tap, Txt, YouButton, type Tab } from './parts';

export type DayPage = 'you' | 'start' | 'brief' | 'nudge' | 'spend' | 'diary' | 'pages' | 'focus' | 'memory' | 'keep' | 'rules' | 'scam' | 'notme' | 'check' | 'expiries' | 'places' | 'language' | 'widget';

interface TodayProps {
  data: Day;
  top: number;
  voice: VoiceSettings;
  /** The night look. */
  evening: boolean;
  onTab: (t: Tab) => void;
  onPage: (p: DayPage) => void;
  onPerson: (id: string) => void;
}

/** "Listen, 45 sec", then "Stop". Stops by itself when the screen goes away. */
function useListen(text: () => string, voice: VoiceSettings) {
  const [on, setOn] = useState(false);
  const job = useRef<{ stop: () => void } | null>(null);
  useEffect(() => () => job.current?.stop(), []);
  const flip = () => {
    if (on) {
      job.current?.stop();
      job.current = null;
      setOn(false);
      return;
    }
    setOn(true);
    job.current = speak(text(), voice, { onDone: () => setOn(false) });
  };
  return { on, flip };
}

const Circle: React.FC<{ color: string }> = ({ color }) => <View pointerEvents="none" style={[styles.circle, { backgroundColor: color }]} />;

/** The next four things: time above, what below. */
const DayStrip: React.FC<{ lines: PlanLine[]; onPress: () => void }> = ({ lines, onPress }) => (
  <Tap label={`Your plans: ${lines.map(l => `${l.time}, ${l.what}`).join('; ')}`} onPress={onPress} style={styles.strip}>
    {lines.map((l, i) => (
      <View key={l.id} style={[styles.stripItem, { borderTopColor: i === 0 ? look.blueDeep : look.plans }]}>
        <Txt w="bold" s={18} l={21} numberOfLines={1}>{l.time}</Txt>
        <Txt s={14} l={17} c={look.soft} numberOfLines={2}>{l.what}</Txt>
      </View>
    ))}
  </Tap>
);

const MoneyStrip: React.FC<{ data: Day; onPress: () => void }> = ({ data, onPress }) => {
  const most = Math.max(...data.week.map(d => d.total), 1);
  const yesterday = data.week[data.week.length - 2];
  const today = data.week[data.week.length - 1];
  // On the first day yesterday was never read: say today instead.
  const show = data.firstDay || today.total > 0 ? { name: 'Today', at: data.week.length - 1, total: today.total } : { name: 'Yesterday', at: data.week.length - 2, total: yesterday.total };
  const days = data.firstDay ? 'Since today' : data.since > midnight(data.now, -6) ? 'Since you started' : '7 days';
  return (
    <Tap label={`Money: ${rupees(show.total)} ${show.name.toLowerCase()}, ${rupees(totalOf(data.week))} in all, ${days.toLowerCase()}`} onPress={onPress} style={styles.money}>
      <View>
        <Txt s={14} l={17}>{show.name}</Txt>
        <Txt w="bold" s={27} l={30}>{rupees(show.total)}</Txt>
      </View>
      <View style={styles.bars}>
        {data.week.map((d, i) => (
          <View key={d.day} style={{ width: 13, height: Math.max(2, Math.round((d.total / most) * 44)), borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: i === show.at ? look.tomato : ink }} />
        ))}
      </View>
      <View style={styles.right}>
        <Txt s={14} l={17}>{days}</Txt>
        <Txt w="bold" s={20} l={30}>{rupees(totalOf(data.week))}</Txt>
      </View>
    </Tap>
  );
};

const FirstThing: React.FC<{ tint: string; icon: React.ReactNode; title: string; sub: string; onPress: () => void }> = ({ tint, icon, title, sub, onPress }) => (
  <Tap label={`${title}. ${sub}`} onPress={onPress} style={styles.first}>
    <View style={[base.center, styles.firstIcon, { backgroundColor: tint }]}>{icon}</View>
    <View style={base.flex}>
      <Txt w="bold" s={19} l={24}>{title}</Txt>
      <Txt c={look.soft}>{sub}</Txt>
    </View>
    <ChevronRight size={20} color={look.text} strokeWidth={2.2} />
  </Tap>
);

export const TodayScreen: React.FC<TodayProps> = props => (props.evening ? <Evening {...props} /> : <Daytime {...props} />);

const Daytime: React.FC<TodayProps> = ({ data, top, voice, onTab, onPage, onPerson }) => {
  const [pulling, setPulling] = useState(false);
  const facts = { ...DayStore.facts(), now: Date.now() };
  const listen = useListen(() => spokenDay({ ...DayStore.facts(), now: Date.now() }), voice);
  const sky = data.weather ? `, ${data.weather.temp}° and ${data.weather.desc}` : '';
  const next = data.plans.filter(p => !p.done && (!p.timed || p.at > data.now - 15 * 60000)).slice(0, 4);
  const start = data.firstDay && data.waiting.length === 0;
  return (
    <Page
      top={top}
      head={look.today}
      behindHead={<Circle color={look.money} />}
      refreshControl={
        <RefreshControl
          refreshing={pulling}
          colors={[ink]}
          progressViewOffset={top}
          onRefresh={() => {
            setPulling(true);
            DayStore.refresh().finally(() => setPulling(false));
          }}
        />
      }
      headContent={
        <View style={styles.headGap}>
          <View style={styles.topLine}>
            <Txt w="semi" s={17} l={22} c={ink} style={base.flex}>{data.firstDay ? `Your first day${sky}` : `${dateName(midnight(data.now))}${sky}`}</Txt>
            <YouButton onPress={() => onPage('you')} />
          </View>
          {data.ready ? <Sentence pieces={dayHeadline(facts)} onGo={onTab} /> : <View style={styles.wait} />}
          {start ? (
            <Txt s={18} l={24} c={ink} style={styles.narrow}>New messages show up here as they come in.</Txt>
          ) : (
            <Tap label={listen.on ? 'Stop' : 'Listen to your day'} onPress={listen.flip} style={styles.listen}>
              {listen.on ? <Square size={16} color="#FFFFFF" fill="#FFFFFF" /> : <Play size={18} color="#FFFFFF" fill="#FFFFFF" />}
              <Txt w="semi" s={17} c="#FFFFFF">{listen.on ? 'Stop' : `Listen, ${speakingSeconds(spokenDay(facts))} sec`}</Txt>
            </Tap>
          )}
        </View>
      }>
      {data.waiting.slice(0, 3).map(p => (
        <Tap key={p.id} label={`${p.name}, ${p.app}, ${howLong(p.at, data.now, true)}. ${p.says}. Reply`} onPress={() => onPerson(p.id)} style={styles.person}>
          <Avatar name={p.name} />
          <View style={base.flex}>
            <View style={styles.nameLine}>
              <Txt w="bold" s={17} l={21} numberOfLines={1} style={styles.shrink}>{p.name}</Txt>
              <Txt s={14} l={21} c={look.quiet} numberOfLines={1}>{p.app}, {howLong(p.at, data.now)}</Txt>
            </View>
            <Txt c="#2C403D" numberOfLines={1}>{p.says}</Txt>
          </View>
          <View style={styles.reply}><Txt w="bold" s={15} c={look.tomatoDeep}>Reply</Txt></View>
        </Tap>
      ))}
      {data.ready && (!data.access.sms || !data.access.chats) ? (
        <Tap label="Finish setting up" onPress={() => onPage('start')} style={styles.person}>
          <View style={base.flex}>
            <Txt w="bold" s={17}>{data.access.sms ? 'WhatsApp is not on yet' : 'Dex can not see your messages yet'}</Txt>
            <Txt c={look.soft}>{data.access.sms ? 'So Dex can not tell who is waiting there' : 'Turn them on to see who is waiting'}</Txt>
          </View>
          <View style={styles.reply}><Txt w="bold" s={15} c={look.tomatoDeep}>Turn on</Txt></View>
        </Tap>
      ) : null}

      {start ? (
        <View style={styles.firstBlock}>
          <Txt w="bold" s={23} l={29} accessibilityRole="header">Three quick things to start</Txt>
          <FirstThing tint="#D3DFFF" icon={<Mic size={22} color={ink} strokeWidth={2.2} />} title="Say your plans for today" sub="Dex puts them in order" onPress={() => onTab('plans')} />
          <FirstThing tint="#FFE79A" icon={<IndianRupee size={22} color={ink} strokeWidth={2.2} />} title="Set your monthly limit" sub="See what is safe to spend" onPress={() => onPage('spend')} />
          <FirstThing tint="#B5F0E7" icon={<AlarmClock size={22} color={ink} strokeWidth={2.2} />} title="Pick apps to guard" sub="Dex asks before you scroll" onPress={() => onPage('focus')} />
          <Tap label="Tonight, talk for a minute. Your first page in the night diary" onPress={() => onPage('diary')} style={styles.tonight}>
            <View style={base.flex}>
              <Txt w="bold" s={19} l={24} c="#FFFFFF">Tonight, talk for a minute</Txt>
              <Txt c="#C5E6E0">Your first page in the night diary</Txt>
            </View>
            <View style={styles.smallMoon} />
          </Tap>
        </View>
      ) : (
        <View style={styles.blocks}>
          {next.length ? (
            <DayStrip lines={next} onPress={() => onTab('plans')} />
          ) : (
            <Tap label="Nothing planned. Say or type a plan" onPress={() => onTab('plans')} style={styles.noPlans}>
              <View style={base.flex}>
                <Txt w="bold" s={18}>Nothing planned</Txt>
                <Txt c={look.soft}>Say it once, and Dex works out the time</Txt>
              </View>
              <View style={[base.center, styles.mic]}><Mic size={20} color="#FFFFFF" /></View>
            </Tap>
          )}
          {data.access.money || totalOf(data.week) > 0 ? <MoneyStrip data={data} onPress={() => onTab('money')} /> : null}
          {data.check.length ? (
            <Tap label={`${toCheck(data.check.length)}. Open`} onPress={() => onPage('check')} style={styles.check}>
              <Txt w="bold" s={17} style={base.flex}>{toCheck(data.check.length)}</Txt>
              <ChevronRight size={20} color={look.text} strokeWidth={2.2} />
            </Tap>
          ) : null}
        </View>
      )}
    </Page>
  );
};

/** A to-do or a reminder that was not done, and what can be done with it. */
interface Left {
  id: string;
  text: string;
  tomorrow: () => Promise<unknown>;
  drop: () => Promise<unknown>;
  back: () => Promise<unknown>;
}

function asLeft(p: PlanLine, now: number): Left | null {
  const next = midnight(now, 1);
  if (p.kind === 'todo') {
    const t = TodoStore.all().find(x => x.id === p.todoId);
    return t ? { id: p.id, text: t.text, tomorrow: () => TodoStore.move(t.id, next), drop: () => TodoStore.remove([t.id]), back: () => TodoStore.putBack(t) } : null;
  }
  const r = PlansStore.find(p.id);
  // A reminder rings again at the same time of day.
  return r ? { id: p.id, text: r.title, tomorrow: () => PlansStore.update(r.id, { dueAt: next + r.dueAt - midnight(r.dueAt) }), drop: () => PlansStore.remove(r.id), back: () => PlansStore.putBack(r) } : null;
}

/** One left-over thing: tomorrow, or gone. */
const LeftOver: React.FC<{ item: Left }> = ({ item }) => {
  const [state, setState] = useState<'' | 'Tomorrow' | 'Dropped'>('');
  return (
    <View style={styles.leftRow}>
      <Txt s={18} l={23} c={night.text} style={[base.flex, state === 'Dropped' && styles.struck]}>{item.text}</Txt>
      {state ? (
        <>
          <Txt c={night.soft}>{state}</Txt>
          <Tap
            label={`Undo: ${item.text}`}
            onPress={() => {
              setState('');
              item.back().catch(() => undefined);
            }}
            style={styles.nightText}>
            <Txt w="bold" c={night.teal}>Undo</Txt>
          </Tap>
        </>
      ) : (
        <>
          <Pill
            text="Tomorrow" label={`${item.text}: tomorrow`} size={16} height={44} bg={look.today} color={ink}
            onPress={() => {
              setState('Tomorrow');
              item.tomorrow().catch(() => undefined);
            }}
          />
          <Pill
            text="Drop" label={`${item.text}: drop it`} size={16} height={44} bg={night.button} color={night.text}
            onPress={() => {
              setState('Dropped');
              item.drop().catch(() => undefined);
            }}
          />
        </>
      )}
    </View>
  );
};

const Evening: React.FC<TodayProps> = ({ data, top, voice, onTab, onPage }) => {
  const facts = { ...DayStore.facts(), now: Date.now() };
  const listen = useListen(() => spokenDay({ ...DayStore.facts(), now: Date.now() }, true), voice);
  // Kept while the screen is open, so a moved one can still be undone.
  const [left, setLeft] = useState<Left[]>([]);
  useEffect(() => {
    const open = leftOver(data.plans, data.now).map(p => asLeft(p, data.now)).filter((t): t is Left => !!t);
    setLeft(prev => [...prev, ...open.filter(t => !prev.some(x => x.id === t.id))]);
  }, [data.plans, data.now]);
  const count = leftOver(data.plans, data.now).length;
  const tonight = data.plans.filter(p => p.timed && p.kind !== 'bill' && !p.done && p.at > data.now);
  const today = data.week[data.week.length - 1];
  const biggest = [...today.items].sort((a, b) => b.amount - a.amount)[0];
  const first = data.tomorrow.find(p => p.timed && p.kind !== 'bill');
  const wake = first ? wakeFor(first.at) : null;
  const wakeAt = wake === null ? null : new Date(wake);
  const [alarm, setAlarm] = useState(false);
  return (
    <Page
      top={top}
      bg={night.bg}
      head={night.head}
      light
      headStyle={styles.nightHead}
      headContent={
        <View style={styles.headGap}>
          <View style={styles.topLine}>
            <Txt w="semi" s={17} l={22} c={night.text} style={base.flex}>{dateName(midnight(data.now))}</Txt>
            <YouButton onPress={() => onPage('you')} bg={look.today} color={ink} />
          </View>
          {data.ready ? <Sentence pieces={eveningHeadline(facts)} color="#FFFFFF" onGo={onTab} /> : <View style={styles.wait} />}
          <View style={styles.nightActions}>
            <Tap label={listen.on ? 'Stop' : 'Listen to your evening'} onPress={listen.flip} style={[styles.listen, { backgroundColor: look.today }]}>
              {listen.on ? <Square size={16} color={ink} fill={ink} /> : <Play size={18} color={ink} fill={ink} />}
              <Txt w="bold" s={17} c={ink}>{listen.on ? 'Stop' : `Listen, ${speakingSeconds(spokenDay(facts, true))} sec`}</Txt>
            </Tap>
            <Tap label="Night diary: talk for a minute" onPress={() => onPage('diary')} style={styles.moon}>
              <Moon size={22} color={ink} strokeWidth={2.2} />
              <Txt w="bold" s={16} l={19} c={ink} style={styles.moonText}>{'Talk for\na minute'}</Txt>
            </Tap>
          </View>
        </View>
      }>
      <View style={styles.nightBody}>
        <View>
          <Txt w="bold" s={23} l={29} c={night.text} accessibilityRole="header">
            {count ? `${cap(inWords(count))} left over` : 'Nothing left over'}
          </Txt>
          {left.map(t => <LeftOver key={t.id} item={t} />)}
        </View>
        {data.access.money || today.total > 0 ? (
          <Tap label={`Spent today: ${rupees(today.total)}`} onPress={() => onTab('money')} style={styles.nightMoney}>
            <View>
              <Txt s={15} l={19} c={night.soft}>Spent today</Txt>
              <Txt w="bold" s={36} l={40} c={night.text}>{rupees(today.total)}</Txt>
            </View>
            {biggest ? (
              <Txt l={22} c={night.text} numberOfLines={2} style={styles.nightDetail}>
                {`${rupees(biggest.amount)} ${shopName(biggest.merchant)}`}
                {today.items.length > 1 ? `\n${rupees(today.total - biggest.amount)} everything else` : ''}
              </Txt>
            ) : null}
          </Tap>
        ) : null}
        {tonight.length ? (
          <Tap label="Plans for tonight" onPress={() => onTab('plans')}>
            <Txt w="bold" s={18} l={23} c={night.text}>
              {`Tonight, ${inSentence(tonight[0].what)} at ${dayTime(tonight[0].at)}${tonight.length > 1 ? ` and ${inWords(tonight.length - 1)} more` : ''}`}
            </Txt>
          </Tap>
        ) : null}
        <View style={styles.tomorrow}>
          <Tap label="Your plans" onPress={() => onTab('plans')} style={base.flex}>
            <Txt w="bold" s={18} l={23} c={night.text}>
              {first
                ? `Tomorrow, ${inSentence(first.what)} at ${dayTime(first.at)}`
                : data.tomorrow.length ? `${cap(inWords(data.tomorrow.length))} ${data.tomorrow.length === 1 ? 'thing' : 'things'} tomorrow` : 'Nothing planned for tomorrow'}
            </Txt>
            {wakeAt ? <Txt c={night.soft}>{alarm ? 'The alarm is in your Clock app' : `Wake you at ${dayTime(wakeAt.getTime())}?`}</Txt> : null}
          </Tap>
          {wakeAt ? (
            alarm ? (
              <Txt w="bold" c={night.teal}>{dayTime(wakeAt.getTime())}</Txt>
            ) : (
              <Pill
                text="Set alarm" size={16} height={44} bg={night.button} color={night.text}
                onPress={() => {
                  DeviceAgent.setAlarm(wakeAt.getHours(), wakeAt.getMinutes(), first!.what).then(ok => setAlarm(ok), () => undefined);
                }}
              />
            )
          ) : null}
        </View>
      </View>
    </Page>
  );
};

const styles = StyleSheet.create({
  circle: { position: 'absolute', right: -44, bottom: -112, width: 232, height: 232, borderRadius: 116 },
  headGap: { gap: 12 },
  topLine: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  wait: { height: 132 },
  narrow: { maxWidth: 210 },
  listen: { alignSelf: 'flex-start', height: 48, paddingLeft: 16, paddingRight: 20, borderRadius: 24, backgroundColor: ink, flexDirection: 'row', alignItems: 'center', gap: 10 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, minHeight: 68, borderBottomWidth: 1, borderBottomColor: look.line },
  nameLine: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  shrink: { flexShrink: 1 },
  reply: { height: 36, paddingHorizontal: 14, borderRadius: 18, backgroundColor: look.tomatoWash, justifyContent: 'center' },
  blocks: { gap: 20, paddingTop: 20 },
  check: { flexDirection: 'row', alignItems: 'center', minHeight: 48, marginTop: -8 },
  strip: { flexDirection: 'row', gap: 6, minHeight: 48 },
  stripItem: { flex: 1, borderTopWidth: 5, paddingTop: 7, minWidth: 0 },
  noPlans: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingLeft: 18, paddingRight: 12, borderRadius: 18, backgroundColor: look.blueWash },
  mic: { width: 44, height: 44, borderRadius: 22, backgroundColor: ink },
  money: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, paddingVertical: 10, paddingHorizontal: 16, borderRadius: 18, backgroundColor: look.sunWash },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 44 },
  right: { alignItems: 'flex-end' },
  firstBlock: { paddingTop: 18 },
  first: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 76, borderBottomWidth: 1, borderBottomColor: look.line },
  firstIcon: { width: 46, height: 46, borderRadius: 23 },
  tonight: { marginTop: 22, minHeight: 72, paddingVertical: 12, paddingLeft: 20, paddingRight: 16, borderRadius: 22, backgroundColor: night.head, flexDirection: 'row', alignItems: 'center', gap: 12 },
  smallMoon: { width: 44, height: 44, borderRadius: 22, backgroundColor: night.moon },
  nightHead: { paddingBottom: 22 },
  nightActions: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, minHeight: 88 },
  moon: { width: 156, height: 156, borderRadius: 78, marginBottom: -92, marginRight: -4, paddingTop: 17, backgroundColor: night.moon, alignItems: 'center', gap: 4 },
  moonText: { textAlign: 'center' },
  nightBody: { paddingTop: 16, gap: 18 },
  leftRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 68, borderBottomWidth: 1, borderBottomColor: night.line },
  nightText: { height: 44, paddingLeft: 10, paddingRight: 6, justifyContent: 'center' },
  struck: { textDecorationLine: 'line-through' },
  nightMoney: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, padding: 18, borderRadius: 20, backgroundColor: night.card },
  nightDetail: { flexShrink: 1, textAlign: 'right' },
  tomorrow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
});
