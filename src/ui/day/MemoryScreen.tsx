/** Ask what the phone has seen: messages, screenshots and the diary, searched on the phone. */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, StyleSheet, View } from 'react-native';
import { Check, ChevronRight, ImageIcon, Lock } from 'lucide-react-native';
import { DayStore, type Day } from '../../day/DayStore';
import { answerPrompt, bestHits, checkedAnswer, copyable, hitFrom, marked, plainAnswer, questionsToTry, shortDay, understand } from '../../day/remember';
import { DayNative, type MemoryItem } from '../../native/DayNative';
import { DeviceAgent } from '../../native/DeviceAgent';
import { noteLlm } from '../../plans/noteLlm';
import { formatTime } from '../../plans/timeParser';
import { TodoStore } from '../../plans/TodoStore';
import { splitIntoTodos, type TodoDraft } from '../../plans/voiceTodos';
import type { VoiceSettings } from '../../types/ui';
import { day as look, ink } from './look';
import { SayBox } from './SayBox';
import type { DayPage } from './TodayScreen';
import { Page, Pill, SectionName, styles as base, Tap, TopLine, Txt } from './parts';

interface Found {
  question: string;
  answer: string;
  /** The model on the phone is still writing a better one. */
  thinking: boolean;
  words: string[];
  hits: MemoryItem[];
}

/** A message with a day or a time in it can go into Plans. */
export function planIn(hits: MemoryItem[], now = Date.now()): TodoDraft | null {
  for (const h of hits) {
    if (h.kind === 'shot' || h.kind === 'diary' || !/\b(?:\d{1,2}(?::\d{2})?\s*[ap]\.?m|at \d{1,2}|tomorrow|tonight|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i.test(h.body)) continue;
    // Its "Thursday" means the one after it was written.
    const [d] = splitIntoTodos(h.body.replace(/^(?:hi|hey|hello)\b[\s,!.]*/i, '').replace(/[?]/g, '').replace(/\bcan we (?:do |have )?/i, ''), new Date(h.at));
    if (d?.dueAt && d.dueAt > now) return { ...d, text: `${d.text}, with ${h.who}`.slice(0, 80) };
  }
  return null;
}

export async function findIn(question: string, since: number, now = Date.now()): Promise<Found> {
  const asked = understand(question, now);
  const items = await DayNative.search(asked.words, 60, asked.from, asked.to).catch(() => [] as MemoryItem[]);
  const hits = bestHits(items, asked, 6);
  return { question, answer: plainAnswer(question, hits, since, asked.from), thinking: false, words: asked.words, hits };
}

export const MemoryScreen: React.FC<{ data: Day; top: number; bottom: number; voice: VoiceSettings; first?: string; onPage: (p: DayPage) => void; onClose: () => void }> = ({ data, top, bottom, voice, first, onPage, onClose }) => {
  const [text, setText] = useState(first ?? '');
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState(false);
  const [did, setDid] = useState('');
  const [people, setPeople] = useState<string[]>([]);
  const turn = useRef(0);

  useEffect(() => {
    DayNative.readScreenshots(12).catch(() => undefined);
    DayNative.people().then(setPeople, () => undefined);
    return () => {
      turn.current = -1;
    };
  }, []);

  const go = useCallback(async (q: string) => {
    const mine = ++turn.current;
    Keyboard.dismiss();
    setText(q);
    setDid('');
    setBusy(true);
    const f = await findIn(q, data.since);
    if (mine !== turn.current) return;
    setBusy(false);
    // A password or a number is the answer itself: nothing to write about it.
    const write = f.hits.length > 0 && noteLlm.isLoaded() && !copyable(q, f.hits);
    setFound({ ...f, thinking: write });
    if (!write) return;
    const raw = await noteLlm.generate(answerPrompt(q, f.hits), 90).catch(() => '');
    if (mine !== turn.current) return;
    setFound({ ...f, answer: checkedAnswer(raw, q, f.hits) ?? f.answer, thinking: false });
  }, [data.since]);
  useEffect(() => {
    if (first) go(first);
  }, [first, go]);

  const copy = found ? copyable(found.question, found.hits) : null;
  const plan = found && !copy ? planIn(found.hits) : null;
  const names = people.length ? people : data.waiting.map(p => p.name);
  const tries = questionsToTry(names).filter(q => q !== found?.question);
  const n = found?.hits.length ?? 0;
  const shots = found?.hits.every(h => h.kind === 'shot');
  return (
    <Page top={top} bottom={bottom + 22} head={ink} light headStyle={styles.head} headContent={
      <View style={styles.headGap}>
        <TopLine close onClose={onClose} color="#FFFFFF" right={{ text: 'What Dex keeps', bg: '#0D4A44', icon: <Lock size={18} color="#FFFFFF" strokeWidth={2} />, onPress: () => onPage('keep') }} />
        <SayBox search size={17} value={text} onChange={setText} onSubmit={go} voice={voice} label="Search everything your phone has seen" micLabel="Ask out loud" addLabel="Search" placeholder="Who said it, or what was it?" autoFocus={!first} />
        {busy ? (
          <ActivityIndicator color={look.today} style={styles.wait} />
        ) : (
          <Txt w="head" s={(found?.answer.length ?? 0) > 110 ? 24 : 32} l={(found?.answer.length ?? 0) > 110 ? 29 : 36} c="#FFFFFF" accessibilityRole="header" accessibilityLiveRegion="polite">
            {found ? found.answer : 'Ask about anything your phone has seen.'}
          </Txt>
        )}
        {found?.thinking ? <Txt s={15} c="#A6D9D1">Dex is reading them</Txt> : null}
      </View>
    }>
      <View style={styles.body}>
        {found && n > 0 ? (
          <View>
            <Txt w="bold" s={20} l={26} accessibilityRole="header">{shots ? (n === 1 ? 'Found in a screenshot' : `Found in ${n} screenshots`) : `Found in ${n} ${n === 1 ? 'message' : 'messages'}`}</Txt>
            {found.hits.map(h => <Hit key={h.id} item={h} words={found.words} now={data.now} />)}
            {copy ? (
              <Pill text={did || `Copy ${copy.what}`} size={17} height={48} bg={did ? '#B5F0E7' : ink} color={did ? ink : '#FFFFFF'} style={styles.act} onPress={() => {
                DeviceAgent.setClipboard(copy.value).then(() => setDid('Copied'), () => setDid('Could not copy'));
              }} />
            ) : plan ? (
              <Pill text={did || 'Add to Plans'} size={17} height={48} disabled={!!did} bg={did ? '#B5F0E7' : ink} color={did ? ink : '#FFFFFF'} style={styles.act} onPress={async () => {
                await TodoStore.addAll([plan]);
                setDid(`Added, ${shortDay(plan.day)} at ${formatTime(plan.dueAt!)}`);
                DayStore.refresh();
              }} />
            ) : null}
          </View>
        ) : null}
        <View style={styles.tries}>
          <SectionName>Try asking</SectionName>
          {tries.map((q, i) => (
            <Tap key={q} label={q} onPress={() => go(q)} style={[styles.try, i > 0 && styles.tryLine]}>
              <Txt w="semi" s={18} style={base.flex}>{q}</Txt>
              <ChevronRight size={20} color={look.quiet} strokeWidth={2.2} />
            </Tap>
          ))}
        </View>
      </View>
    </Page>
  );
};

const Hit: React.FC<{ item: MemoryItem; words: string[]; now: number }> = ({ item, words, now }) => {
  const [open, setOpen] = useState(false);
  const parts = marked(item.body, words, open ? 4000 : 220);
  return (
    <View style={styles.hit}>
      <Txt w="bold" s={17} l={22} style={styles.day}>{shortDay(item.at, now)}</Txt>
      <View style={[base.flex, styles.hitText]}>
        <Txt s={15} l={22} c={look.quiet}>{hitFrom(item)}</Txt>
        <Tap label={parts.map(p => p.text).join('')} onPress={() => setOpen(o => !o)}>
          <Txt s={19} l={27}>
            {parts.map((p, i) => (p.on ? <Txt key={i} s={19} l={27} style={styles.mark}>{p.text}</Txt> : p.text))}
          </Txt>
        </Tap>
        {item.kind === 'shot' && item.extra ? (
          <Tap label="Open the screenshot" onPress={() => DayNative.openPicture(item.extra)} style={styles.shot}>
            <ImageIcon size={18} color={look.tealInk} strokeWidth={2.2} />
            <Txt w="bold" c={look.tealInk}>Open the screenshot</Txt>
          </Tap>
        ) : null}
      </View>
    </View>
  );
};

/** Shown after something was done, with a tick. */
export const Did: React.FC<{ text: string }> = ({ text }) => (
  <View style={styles.did}><Check size={18} color={look.tealInk} strokeWidth={2.6} /><Txt w="semi">{text}</Txt></View>
);

const styles = StyleSheet.create({
  head: { paddingBottom: 24 },
  headGap: { gap: 14 },
  wait: { alignSelf: 'flex-start', height: 36 },
  body: { flexGrow: 1, paddingTop: 18 },
  hit: { flexDirection: 'row', paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: look.line },
  day: { width: 70 },
  hitText: { gap: 4 },
  mark: { backgroundColor: look.sunMid },
  shot: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
  act: { alignSelf: 'flex-start', marginTop: 16, paddingHorizontal: 22 },
  tries: { marginTop: 'auto', paddingTop: 24 },
  try: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12 },
  tryLine: { borderTopWidth: 1, borderTopColor: look.line },
  did: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
});
