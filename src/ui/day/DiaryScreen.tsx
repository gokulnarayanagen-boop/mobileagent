/** The night diary: a minute of talking, and a moon that fills while you do. */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Mic, Square } from 'lucide-react-native';
import Svg, { Path } from 'react-native-svg';
import { dateName } from '../../day/bills';
import { DayStore } from '../../day/DayStore';
import { dayTime } from '../../day/dayPlan';
import { cleanTitle, firstLine, heardPlans, lastNights, lookBack, moodLine, nightOf, nightsLine, titlePrompt } from '../../day/diary';
import { cap, inWords } from '../../day/headline';
import { shortDay } from '../../day/remember';
import { DayNative, type MemoryItem } from '../../native/DayNative';
import { noteLlm } from '../../plans/noteLlm';
import { dayLabel } from '../../plans/timeParser';
import { isTodoDone, TodoStore } from '../../plans/TodoStore';
import type { TodoDraft } from '../../plans/voiceTodos';
import type { VoiceSettings } from '../../types/ui';
import { face, ink, night } from './look';
import { useSay } from './SayBox';
import type { DayPage } from './TodayScreen';
import { Box, Page, Pill, styles as base, Tap, Title, TopLine, Txt } from './parts';

const MINUTE = 60;
/** A crescent at the start, full after a minute. `p` from 0 to 1. */
export function moonPath(p: number): string {
  const rx = Math.abs(132 * Math.cos(Math.PI * p)).toFixed(1);
  return `M132 0A132 132 0 0 1 132 264A${rx} 132 0 0 ${p < 0.5 ? 0 : 1} 132 0Z`;
}

interface DiaryProps {
  top: number;
  bottom: number;
  voice: VoiceSettings;
  onPage: (p: DayPage) => void;
  onClose: () => void;
}

/** Keeps it at once with a plain title; the model's better one follows when it is ready. */
async function keepNight(text: string): Promise<boolean> {
  const at = Date.now();
  if (!(await DayNative.addDiary(text, moodLine(text), at).catch(() => false))) return false;
  if (noteLlm.isLoaded()) {
    (async () => {
      const title = cleanTitle(await noteLlm.generate(titlePrompt(text), 40));
      const mine = title ? (await DayNative.diary(5)).find(e => e.at === at) : undefined;
      if (title && mine) await DayNative.rewriteDiary(mine.id, mine.body, title);
    })().catch(() => undefined);
  }
  return true;
}

export const DiaryScreen: React.FC<DiaryProps> = ({ top, bottom, voice, onPage, onClose }) => {
  const [entries, setEntries] = useState<MemoryItem[]>([]);
  const [on, setOn] = useState(true);
  const [sec, setSec] = useState(0);
  const [kept, setKept] = useState('');
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState('');
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const [m, list] = await Promise.all([DayNative.memory(), DayNative.diary()]);
    setOn(m.diary);
    setEntries(list);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const save = useCallback(async (text: string) => {
    const ok = await keepNight(text);
    setFailed(!ok);
    if (ok) setKept(text);
    else {
      // Nothing said is lost: it can be kept again from the box.
      setDraft(text);
      setTyping(true);
    }
    load();
  }, [load]);
  const say = useSay(voice, save, true);
  const { finish } = say;
  const talking = say.phase === 'listening';
  useEffect(() => {
    if (!talking) return;
    const began = Date.now();
    setSec(0);
    const t = setInterval(() => {
      const s = Math.min(MINUTE, Math.floor((Date.now() - began) / 1000));
      setSec(s);
      if (s === MINUTE) finish();
    }, 500);
    return () => clearInterval(t);
  }, [talking, finish]);

  const hour = new Date().getHours();
  const bed = hour >= 19 || hour < 4;
  const busy = say.phase === 'starting' || say.phase === 'writing';
  const headline = kept ? (bed ? 'Got it. Sleep well.' : 'Got it.') : talking ? 'Dex is listening' : say.phase === 'writing' ? 'One moment' : 'How was today?';
  const words = kept || say.heard || (say.error && !busy && !talking ? say.error : '') || (failed ? 'That could not be kept. Try once more.' : `${typing ? '' : 'Tap the moon and talk for a minute. '}What went well, what was hard, what matters tomorrow.`);
  const live = !!kept || !!say.heard;
  const p = kept ? 1 : 0.12 + 0.88 * ((talking || say.phase === 'writing' ? sec : 0) / MINUTE);

  if (!on) {
    return (
      <Page top={top} bottom={bottom + 28} bg={night.bg} head={night.bg} light headContent={<TopLine close onClose={onClose} color="#FFFFFF" />}>
        <View style={styles.off}>
          <Title color={night.text}>The night diary is off</Title>
          <Txt s={19} l={27} c={night.soft}>Turn it on to keep a page for each night. It stays on this phone, locked.</Txt>
          <Pill text="Turn it on" bg={TEAL} color={ink} style={styles.left} onPress={() => DayNative.changeMemory({ diary: true }).then(load)} />
        </View>
      </Page>
    );
  }
  return (
    <Page top={top} bottom={bottom + 28} bg={night.bg} head={night.bg} light headStyle={styles.bar} headContent={
      <TopLine close onClose={onClose} color="#FFFFFF" right={{ text: 'Past nights', bg: night.button, color: night.text, onPress: () => onPage('pages') }} />
    }>
      <View style={styles.body}>
        <View style={styles.say}>
          <Title color={night.text}>{headline}</Title>
          <Txt s={live ? 20 : 19} l={27} c={live ? night.text : night.soft} numberOfLines={4} ellipsizeMode={kept ? 'tail' : 'head'}>{words}</Txt>
        </View>
        {typing && !kept ? (
          <View style={styles.type}>
            <Box accessibilityLabel="Write about today" autoFocus multiline value={draft} onChangeText={setDraft} placeholder="Write about today" placeholderTextColor={night.soft} selectionColor={TEAL} style={styles.box} />
            <Pill text="Keep it" bg={TEAL} color={ink} disabled={!draft.trim()} onPress={() => save(draft.trim())} />
          </View>
        ) : (
          <View style={styles.middle}>
            <Tap label={talking ? 'Stop' : kept ? 'Talk again' : 'Start talking'} disabled={busy} onPress={() => {
              if (talking) return finish();
              setKept('');
              setFailed(false);
              setSec(0);
              say.start();
            }} style={styles.moon}>
              <Svg width={264} height={264} viewBox="0 0 264 264"><Path d={moonPath(p)} fill={night.moon} /></Svg>
              {!kept ? (
                <View style={[StyleSheet.absoluteFill, base.center]}>
                  <View style={[base.center, styles.mic]}>
                    {busy ? <ActivityIndicator color={ink} /> : talking ? <Square size={30} color={ink} fill={ink} /> : <Mic size={38} color={ink} strokeWidth={2} />}
                  </View>
                </View>
              ) : null}
            </Tap>
            {kept ? (
              <Pill text="See what Dex wrote" bg={TEAL} color={ink} onPress={() => onPage('pages')} />
            ) : talking ? (
              <Txt w="semi" s={18} c={night.text} style={styles.clock}>{sec < MINUTE ? `0:${String(sec).padStart(2, '0')}` : '1:00'} of one minute</Txt>
            ) : (
              <Tap label="Write it instead" onPress={() => setTyping(true)} style={styles.write}><Txt w="bold" s={17} c={night.teal}>Write it instead</Txt></Tap>
            )}
          </View>
        )}
        <View style={styles.week}>
          <Txt w="semi" c={night.text} style={styles.mid}>{nightsLine(entries)}</Txt>
          <View importantForAccessibility="no-hide-descendants" style={styles.nights}>
            {lastNights(entries).map(n => (
              <View key={n.day} style={styles.night}>
                <View style={[styles.dot, { borderColor: n.done ? night.moon : n.today ? TEAL : night.off, backgroundColor: n.done ? night.moon : 'transparent' }]} />
                <Txt w={n.today ? 'extra' : 'medium'} s={14} l={17} c={n.today ? night.teal : night.soft}>{n.name}</Txt>
              </View>
            ))}
          </View>
        </View>
      </View>
    </Page>
  );
};

const whenOf = (d: TodoDraft): string => `${dayLabel(d.day)}${d.dueAt ? ` at ${dayTime(d.dueAt)}` : ''}`;

/** One night's page, what Dex heard in it, and the nights before. */
export const DiaryPagesScreen: React.FC<Omit<DiaryProps, 'voice'>> = ({ top, bottom, onPage, onClose }) => {
  const [entries, setEntries] = useState<MemoryItem[] | null>(null);
  const [id, setId] = useState('');
  const [draft, setDraft] = useState<string | null>(null);
  const [back, setBack] = useState(0);
  const [added, setAdded] = useState<string[]>([]);
  const [sure, setSure] = useState(false);
  const load = useCallback(() => DayNative.diary().then(setEntries, () => setEntries([])), []);
  const loads = useRef(0);
  useEffect(() => {
    load();
    TodoStore.load().then(() => setAdded(TodoStore.all().filter(t => !isTodoDone(t)).map(t => t.text.toLowerCase())), () => undefined);
    // The model may still be writing tonight's title.
    const t = setInterval(() => (++loads.current > 6 ? clearInterval(t) : load()), 5000);
    return () => clearInterval(t);
  }, [load]);

  if (!entries?.length) {
    return (
      <Page top={top} bottom={bottom + 28} bg={night.bg} head={night.head} light headStyle={styles.pageHead} headContent={
        <View style={styles.headGap}>
          <TopLine onClose={onClose} color="#FFFFFF" />
          <Title color={night.text}>{entries ? 'No nights yet' : 'Your nights'}</Title>
        </View>
      }>
        {entries ? (
          <View style={styles.off}>
            <Txt s={19} l={27} c={night.soft}>Talk for a minute before bed. Each night gets a page here, and only here.</Txt>
            <Pill text="Talk about today" bg={TEAL} color={ink} style={styles.left} onPress={() => onPage('diary')} />
          </View>
        ) : null}
      </Page>
    );
  }
  const now = Date.now();
  const e = entries.find(x => x.id === id) ?? entries[0];
  const fresh = nightOf(now) - nightOf(e.at) < 2 * 86400000;
  const heard = fresh ? heardPlans(e.body, e.at) : [];
  const backs = lookBack(entries, e.at);
  const past = backs[Math.min(back, backs.length - 1)];
  const others = entries.filter(x => x !== e);
  const open = (x: MemoryItem) => {
    setId(x.id);
    setDraft(null);
    setSure(false);
  };
  return (
    <Page top={top} bottom={bottom + 24} bg={night.bg} head={night.head} light headStyle={styles.pageHead} behindHead={<View pointerEvents="none" style={styles.pageMoon} />} headContent={
      <View style={styles.headGap}>
        <TopLine onClose={onClose} color="#FFFFFF" />
        <Txt w="semi" s={17} l={22} c={night.text}>{dateName(nightOf(e.at))}</Txt>
        <View style={styles.besideMoon}><Title color={night.text}>{e.extra || moodLine(e.body)}</Title></View>
      </View>
    }>
      <View style={styles.page}>
        <View>
          {draft === null ? (
            <Txt s={19} l={28} c={night.text} selectable>{e.body}</Txt>
          ) : (
            <Box accessibilityLabel="Edit what Dex wrote" autoFocus multiline value={draft} onChangeText={setDraft} selectionColor={TEAL} style={styles.box} />
          )}
          <View style={styles.acts}>
            <Tap label={draft === null ? 'Edit' : 'Done'} style={styles.small} onPress={async () => {
              if (draft === null) return setDraft(e.body);
              const text = draft.trim();
              setDraft(null);
              if (text && text !== e.body) {
                setEntries(list => list!.map(x => (x.id === e.id ? { ...x, body: text } : x)));
                await DayNative.rewriteDiary(e.id, text);
              }
            }}><Txt w="bold" c={night.teal}>{draft === null ? 'Edit' : 'Done'}</Txt></Tap>
            <Tap label={sure ? 'Yes, delete this page' : 'Delete this page'} style={styles.small} onPress={async () => {
              if (!sure) return setSure(true);
              await DayNative.removeMemory(e.id);
              setSure(false);
              setId('');
              load();
            }}><Txt w="bold" c={sure ? '#FF9E86' : night.soft}>{sure ? 'Yes, delete it' : 'Delete'}</Txt></Tap>
          </View>
        </View>
        {heard.length ? (
          <View>
            <Txt w="bold" s={21} l={27} c={night.text} accessibilityRole="header">{cap(inWords(heard.length))} {heard.length === 1 ? 'thing' : 'things'} Dex heard</Txt>
            {heard.map(t => {
              const has = added.includes(t.text.toLowerCase());
              return (
                <View key={t.text} style={styles.heard}>
                  <View style={base.flex}>
                    <Txt w="semi" s={18} l={23} c={night.text}>{t.text}</Txt>
                    <Txt s={15} l={19} c={night.soft}>{whenOf(t)}</Txt>
                  </View>
                  <Pill text={has ? 'Added' : 'Add'} label={has ? `${t.text}, added` : `Add ${t.text} to Plans`} size={16} height={44} disabled={has} bg={has ? night.button : TEAL} color={has ? night.teal : ink} onPress={async () => {
                    setAdded(a => [...a, t.text.toLowerCase()]);
                    await TodoStore.addAll([t], { fromVoice: true });
                    DayStore.refresh();
                  }} />
                </View>
              );
            })}
          </View>
        ) : null}
        {past ? (
          <View style={styles.card}>
            <View style={styles.backs}>
              {backs.map((b, i) => (
                <Tap key={b.name} label={b.name} accessibilityState={{ selected: b === past }} onPress={() => setBack(i)} style={[styles.backHit, b === past && styles.backOn]}><Txt w="bold" s={17} c={b === past ? night.text : night.soft}>{b.name}</Txt></Tap>
              ))}
            </View>
            {past.entries.map(x => (
              <Tap key={x.id} label={`${shortDay(x.at, now)}: ${firstLine(x.body)}`} onPress={() => open(x)} style={styles.pastRow}>
                <Txt w="bold" s={17} l={23} c={night.soft} style={styles.pastDay}>{shortDay(x.at, now)}</Txt>
                <Txt s={17} l={23} c={night.text} style={base.flex}>{firstLine(x.body)}</Txt>
              </Tap>
            ))}
          </View>
        ) : null}
        {others.length ? (
          <View>
            <Txt w="bold" s={21} l={27} c={night.text} accessibilityRole="header">Other nights</Txt>
            {others.slice(0, 60).map(x => (
              <Tap key={x.id} label={`${shortDay(x.at, now)}: ${x.extra || firstLine(x.body)}`} onPress={() => open(x)} style={styles.other}>
                <Txt w="bold" s={17} l={23} c={night.soft} style={styles.pastDay}>{shortDay(x.at, now)}</Txt>
                <Txt s={17} l={23} c={night.text} style={base.flex} numberOfLines={2}>{x.extra || firstLine(x.body)}</Txt>
              </Tap>
            ))}
          </View>
        ) : null}
      </View>
    </Page>
  );
};

const TEAL = '#2DD4BF';
const styles = StyleSheet.create({
  bar: { paddingBottom: 0 },
  body: { flexGrow: 1, paddingTop: 18, justifyContent: 'space-between', gap: 18 },
  say: { minHeight: 160, gap: 10 },
  middle: { alignItems: 'center', gap: 16 },
  moon: { width: 264, height: 264, borderRadius: 132, backgroundColor: '#1C2731', overflow: 'hidden' },
  mic: { width: 96, height: 96, borderRadius: 48, backgroundColor: TEAL },
  clock: { height: 52, paddingTop: 12 },
  write: { height: 52, justifyContent: 'center', paddingHorizontal: 16 },
  type: { gap: 14 },
  box: { minHeight: 150, maxHeight: 320, paddingVertical: 12, paddingHorizontal: 16, borderWidth: 2, borderColor: TEAL, borderRadius: 16, backgroundColor: '#131B22', color: night.text, fontFamily: face.regular, fontSize: 18, lineHeight: 25, textAlignVertical: 'top' },
  week: { gap: 12 },
  mid: { textAlign: 'center' },
  nights: { flexDirection: 'row' },
  night: { flex: 1, alignItems: 'center', gap: 6 },
  dot: { width: 30, height: 30, borderRadius: 15, borderWidth: 2 },
  off: { paddingTop: 24, gap: 18 },
  left: { alignSelf: 'flex-start', paddingHorizontal: 28 },
  pageHead: { paddingBottom: 26 },
  headGap: { gap: 6 },
  besideMoon: { paddingRight: 72 },
  pageMoon: { position: 'absolute', right: -34, bottom: -42, width: 112, height: 112, borderRadius: 56, backgroundColor: night.moon },
  page: { paddingTop: 18, gap: 22 },
  acts: { flexDirection: 'row', gap: 12, marginLeft: -10 },
  small: { height: 44, paddingHorizontal: 10, justifyContent: 'center' },
  heard: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 66, borderBottomWidth: 1, borderBottomColor: night.line },
  card: { paddingHorizontal: 18, paddingTop: 6, paddingBottom: 14, borderRadius: 22, backgroundColor: night.card },
  backs: { flexDirection: 'row', gap: 20, marginBottom: 6 },
  backHit: { height: 46, justifyContent: 'center', borderBottomWidth: 3, borderBottomColor: 'transparent' },
  backOn: { borderBottomColor: TEAL },
  pastRow: { flexDirection: 'row', paddingVertical: 8 },
  pastDay: { width: 68 },
  other: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: night.line },
});
