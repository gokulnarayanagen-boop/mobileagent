/**
 * People: whoever is waiting for an answer, one at a time, with three replies
 * ready. A message can't be taken back once it is sent, so Send waits five
 * seconds with Undo before it really goes.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Keyboard, StyleSheet, View, type ScrollView } from 'react-native';
import { Check, ChevronRight, Clock, EyeOff, Sparkles } from 'lucide-react-native';
import { DayStore, type Day } from '../../day/DayStore';
import { cleanDraft, draftPrompt, draftReplies, noteFor } from '../../day/drafts';
import { inWords } from '../../day/headline';
import { howLong, type WaitingPerson } from '../../day/waiting';
import { noteLlm } from '../../plans/noteLlm';
import { DeviceAgent } from '../../native/DeviceAgent';
import { day as look, face, ink } from './look';
import type { DayPage } from './TodayScreen';
import { Box, Avatar, Page, Pill, styles as base, Tap, Title, Txt, type Tab } from './parts';

/** Long enough to notice a wrong tap. */
export const UNDO_MS = 5000;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function peopleHeadline(n: number, someoneAnswered: boolean): string {
  if (n === 0) return someoneAnswered ? 'Everyone has an answer' : 'Nobody is waiting';
  return n === 1 ? 'One person is waiting' : `${cap(inWords(n))} people are waiting`;
}

interface Outgoing {
  person: WaitingPerson;
  text: string;
  state: 'waiting' | 'sent' | 'failed';
  why?: string;
}

/** Sends it for real: straight from the notification, or by SMS. */
async function sendReply(p: WaitingPerson, text: string): Promise<void> {
  if (p.key) {
    await DeviceAgent.replyToNotification(p.key, text);
    return;
  }
  if (p.number) {
    const status = await DeviceAgent.getPermissionStatus();
    if (!status.smsSend) {
      const now = await DeviceAgent.requestRuntimePermissions(['sms_contacts']);
      if (!now.smsSend) throw new Error('Dex is not allowed to send SMS');
    }
    await DeviceAgent.sendSms(p.number, text);
    return;
  }
  throw new Error(`${p.app} did not leave a way to answer`);
}

interface PeopleProps {
  data: Day;
  top: number;
  /** Open on this person. */
  first?: string | null;
  scams: number;
  onTab: (t: Tab) => void;
  onPage: (p: DayPage) => void;
}

export const PeopleScreen: React.FC<PeopleProps> = ({ data, top, first, scams, onTab, onPage }) => {
  const [order, setOrder] = useState<string[]>(first ? [first] : []);
  const [out, setOut] = useState<Outgoing | null>(null);
  const [answered, setAnswered] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<Outgoing | null>(null);
  const page = useRef<ScrollView>(null);
  // Writing: only this person, and Send right above the keyboard.
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) return;
    const sub = Keyboard.addListener('keyboardDidShow', () => setTimeout(() => page.current?.scrollToEnd({ animated: true }), 120));
    return () => sub.remove();
  }, [editing]);

  useEffect(() => {
    if (first) setOrder(o => [first, ...o.filter(id => id !== first)]);
  }, [first]);

  /** The five seconds are over: send, and say if it did not go. */
  const goOut = useRef(async (o: Outgoing) => {
    pending.current = null;
    try {
      await sendReply(o.person, o.text);
      setOut(cur => (cur?.person.id === o.person.id ? { ...o, state: 'sent' } : cur));
    } catch (e: unknown) {
      await DayStore.notAnswered(o.person);
      setAnswered(n => Math.max(0, n - 1));
      setOut({ ...o, state: 'failed', why: e instanceof Error ? e.message : undefined });
    }
  }).current;

  const flush = useRef(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (pending.current) goOut(pending.current);
  }).current;

  // Leaving the page or the app: what was sent still goes.
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => s !== 'active' && flush());
    return () => {
      sub.remove();
      flush();
    };
  }, [flush]);

  const people = useMemo(() => {
    const rank = (p: WaitingPerson) => {
      const i = order.indexOf(p.id);
      return i < 0 ? 1000 : i;
    };
    return [...data.waiting].filter(p => p.id !== (out?.state === 'waiting' ? out.person.id : '')).sort((a, b) => rank(a) - rank(b) || a.at - b.at);
  }, [data.waiting, order, out]);
  const cur = people[0];

  const send = (person: WaitingPerson, text: string) => {
    flush();
    Keyboard.dismiss();
    const o: Outgoing = { person, text, state: 'waiting' };
    pending.current = o;
    setOut(o);
    setAnswered(n => n + 1);
    DayStore.answered(person);
    timer.current = setTimeout(flush, UNDO_MS);
  };
  const undo = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    pending.current = null;
    if (out) {
      setOrder(o => [out.person.id, ...o.filter(id => id !== out.person.id)]);
      setAnswered(n => Math.max(0, n - 1));
      DayStore.notAnswered(out.person);
    }
    setOut(null);
  };
  const later = () => cur && setOrder([...people.slice(1).map(p => p.id), cur.id]);

  const off = data.ready && !data.access.sms && !data.access.chats;
  return (
    <Page
      top={top}
      scrollRef={page}
      head={look.people}
      headStyle={styles.head}
      headContent={
        <View style={styles.headGap}>
          <Title>{peopleHeadline(data.waiting.length, answered > 0)}</Title>
          <Txt s={17} l={22} c={ink}>
            {data.waiting.length
              ? 'Dex has drafted your replies. Nothing goes out until you tap Send.'
              : answered > 0
                ? answered === 1 ? 'Your reply is sent.' : `All ${inWords(answered)} replies are sent.`
                : off ? 'Dex can not see your messages yet.' : 'New messages show up here as they come in.'}
          </Txt>
        </View>
      }>
      <View style={styles.body}>
        {out && !(editing && out.state === 'sent') ? (
          <View style={[styles.sent, out.state === 'failed' && styles.failed]} accessibilityLiveRegion="polite">
            <Txt style={base.flex} numberOfLines={2}>
              {out.state === 'waiting' ? `Sending to ${out.person.name}` : out.state === 'sent' ? `Sent to ${out.person.name}` : `Not sent to ${out.person.name}. ${out.why ?? ''}`}
            </Txt>
            {out.state === 'waiting' ? (
              <Tap label={`Undo the reply to ${out.person.name}`} onPress={undo} style={styles.sentAct}><Txt w="bold" c={look.tealInk}>Undo</Txt></Tap>
            ) : out.state === 'failed' ? (
              <Tap label={`Open ${out.person.app}`} onPress={() => DeviceAgent.openApp(out.person.app === 'SMS' ? 'Messages' : out.person.app).catch(() => undefined)} style={styles.sentAct}><Txt w="bold" c={look.tomatoDeep}>Open {out.person.app}</Txt></Tap>
            ) : (
              <Tap label="Close" onPress={() => setOut(null)} style={styles.sentAct}><Check size={18} color={look.tealInk} strokeWidth={2.6} /></Tap>
            )}
          </View>
        ) : null}

        {cur ? <Reply key={cur.id} person={cur} data={data} more={people.length > 1} onSend={text => send(cur, text)} onLater={later} onEditing={setEditing} /> : null}

        {!cur ? (
          off ? (
            <View style={styles.done}>
              <Txt s={20} l={26} style={styles.doneText}>Let Dex see new messages, and it will tell you who needs an answer.</Txt>
              <Pill text="Turn it on" onPress={() => onPage('start')} />
            </View>
          ) : (
            <View style={styles.done}>
              <View style={[base.center, styles.sun]}><Check size={58} color={ink} strokeWidth={2.6} /></View>
              <Txt s={20} l={26} style={styles.doneText}>Dex will tell you when someone needs an answer. Until then, you can put the phone down.</Txt>
              <Pill text="Back to Today" onPress={() => onTab('today')} style={styles.back} />
            </View>
          )
        ) : null}

        {editing ? null : (
          <View style={styles.next}>
            {people.slice(1).map(p => (
              <Tap key={p.id} label={`${p.name}: ${p.says}`} onPress={() => setOrder(o => [p.id, ...o.filter(id => id !== p.id)])} style={styles.nextRow}>
                <Avatar name={p.name} size={40} />
                <View style={base.flex}>
                  <Txt w="bold" numberOfLines={1}>{p.name}</Txt>
                  <Txt c={look.soft} numberOfLines={1}>{p.says}</Txt>
                </View>
                <ChevronRight size={18} color={look.quiet} strokeWidth={2.2} />
              </Tap>
            ))}
            {scams > 0 ? (
              <Tap label="See the message that looks fake" onPress={() => onPage('scam')} style={styles.scam}>
                <Txt w="bold" c={look.tomatoDeep} style={base.flex}>{scams === 1 ? 'One message looks fake' : `${cap(inWords(scams))} messages look fake`}</Txt>
                <ChevronRight size={18} color={look.tomatoDeep} strokeWidth={2.2} />
              </Tap>
            ) : null}
          </View>
        )}
      </View>
    </Page>
  );
};

/** One person: what they wrote, three replies, and Send. */
const Reply: React.FC<{ person: WaitingPerson; data: Day; more: boolean; onSend: (text: string) => void; onLater: () => void; onEditing: (on: boolean) => void }> = ({ person, data, more, onSend, onLater, onEditing }) => {
  const quick = useMemo(() => draftReplies(person.says, data.plans), [person.says, data.plans]);
  const [extra, setExtra] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const [pick, setPick] = useState(0);
  const [text, setText] = useState<string | null>(null);
  const [hiding, setHiding] = useState(false);
  const live = useRef(true);
  useEffect(() => () => {
    live.current = false;
  }, []);
  const editing = text !== null;
  useEffect(() => {
    onEditing(editing);
    return () => onEditing(false);
  }, [editing, onEditing]);
  const drafts = extra ? [...quick, extra] : quick;
  const note = noteFor(person.says, data.plans, data.now);
  const canSend = !!(person.key || person.number);
  const chosen = (text ?? drafts[pick] ?? '').trim();

  const writeOne = async () => {
    setWriting(true);
    const made = cleanDraft((await noteLlm.generate(draftPrompt(person.name, person.says), 80).catch(() => '')) ?? '');
    if (!live.current) return;
    setWriting(false);
    if (made) {
      setExtra(made);
      setPick(quick.length);
    }
  };

  return (
    <View style={styles.reply}>
      <View style={styles.who}>
        <Avatar name={person.name} size={48} />
        <View style={base.flex}>
          <Txt w="bold" s={20} l={24} numberOfLines={1}>{person.name}</Txt>
          <Txt s={15} l={19} c={look.quiet}>{person.app}, {howLong(person.at, data.now, true)}{person.count > 1 ? `, ${person.count} messages` : ''}</Txt>
        </View>
        <Tap label={`Never list ${person.name} as waiting`} onPress={() => setHiding(h => !h)} style={[base.center, styles.more]}>
          <EyeOff size={20} color={look.quiet} strokeWidth={2} />
        </Tap>
      </View>
      {hiding ? (
        <View style={styles.hide}>
          <Txt style={base.flex}>Never list {person.name} here?</Txt>
          <Tap label="Yes, never list them" onPress={() => DayStore.hide(person.name)} style={styles.sentAct}><Txt w="bold" c={look.tomatoDeep}>Never</Txt></Tap>
          <Tap label="No" onPress={() => setHiding(false)} style={styles.sentAct}><Txt w="bold" c={look.tealInk}>No</Txt></Tap>
        </View>
      ) : null}
      <Txt w="medium" s={25} l={30} selectable numberOfLines={text === null ? 6 : 3}>{person.says}</Txt>
      {note ? (
        <View style={styles.note}>
          <Clock size={18} color={look.soft} strokeWidth={2} />
          <Txt c={look.soft} style={base.flex}>{note}</Txt>
        </View>
      ) : null}

      {!canSend ? (
        <Pill text={`Answer in ${person.app}`} onPress={() => DeviceAgent.openApp(person.app).catch(() => undefined)} bg={look.tomato} />
      ) : text === null ? (
        <View style={styles.drafts} accessibilityRole="radiogroup">
          {drafts.map((d, i) => (
            <Tap key={d} accessibilityRole="radio" accessibilityState={{ checked: i === pick }} label={d} onPress={() => setPick(i)} style={[styles.draft, i === pick && styles.draftOn]}>
              <Txt w="medium" s={17} l={22} c={i === pick ? '#FFFFFF' : look.text}>{d}</Txt>
            </Tap>
          ))}
          {!extra && noteLlm.isLoaded() ? (
            <Tap label="Write one more reply" disabled={writing} onPress={writeOne} style={styles.write}>
              {writing ? <ActivityIndicator size="small" color={look.tealInk} /> : <Sparkles size={18} color={look.tealInk} strokeWidth={2} />}
              <Txt w="bold" c={look.tealInk}>{writing ? 'Writing' : 'Write one more'}</Txt>
            </Tap>
          ) : null}
        </View>
      ) : (
        <Box
          accessibilityLabel={`Your reply to ${person.name}`}
          autoFocus
          multiline
          maxLength={1000}
          value={text}
          onChangeText={setText}
          style={styles.box}
        />
      )}

      <View style={styles.buttons}>
        {canSend ? (
          <>
            <Pill text="Send" label={`Send to ${person.name}: ${chosen}`} disabled={!chosen} onPress={() => onSend(chosen)} bg={look.tomato} style={styles.two} />
            <Pill text={text === null ? 'Edit' : 'Drafts'} size={17} onPress={() => setText(text === null ? drafts[pick] : null)} bg="#FFFFFF" color={look.text} edge={look.edge} style={styles.one} />
          </>
        ) : (
          <Pill text="Answered" size={17} onPress={() => DayStore.answered(person)} bg="#FFFFFF" color={look.text} edge={look.edge} style={styles.one} />
        )}
        {more ? (
          <Pill text="Later" size={17} onPress={onLater} bg="#FFFFFF" color={look.text} edge={look.edge} style={styles.one} />
        ) : canSend ? (
          <Pill text="Done" label="Already answered" size={17} onPress={() => DayStore.answered(person)} bg="#FFFFFF" color={look.text} edge={look.edge} style={styles.one} />
        ) : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  head: { paddingBottom: 16 },
  headGap: { gap: 8 },
  body: { flexGrow: 1, paddingTop: 16, gap: 14 },
  sent: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, minHeight: 44, borderRadius: 22, backgroundColor: look.tealWash },
  failed: { backgroundColor: look.tomatoWash },
  sentAct: { minHeight: 44, paddingHorizontal: 14, justifyContent: 'center' },
  reply: { gap: 14 },
  who: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  more: { width: 44, height: 44, marginRight: -10 },
  hide: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, borderRadius: 16, backgroundColor: look.chip },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  drafts: { gap: 8 },
  draft: { minHeight: 44, paddingVertical: 10, paddingHorizontal: 16, borderRadius: 16, backgroundColor: look.chip, justifyContent: 'center' },
  draftOn: { backgroundColor: ink },
  write: { alignSelf: 'flex-start', minHeight: 44, paddingHorizontal: 6, flexDirection: 'row', alignItems: 'center', gap: 8 },
  box: {
    minHeight: 120, maxHeight: 220, paddingVertical: 14, paddingHorizontal: 16, borderWidth: 2, borderColor: ink, borderRadius: 16, textAlignVertical: 'top',
    fontFamily: face.regular, fontSize: 18, lineHeight: 24, color: look.text, backgroundColor: '#FFFFFF',
  },
  buttons: { flexDirection: 'row', gap: 8 },
  two: { flex: 2 },
  one: { flex: 1, paddingHorizontal: 6 },
  done: { flexGrow: 1, minHeight: 330, alignItems: 'center', justifyContent: 'center', gap: 18 },
  doneText: { maxWidth: 280, textAlign: 'center' },
  sun: { width: 128, height: 128, borderRadius: 64, backgroundColor: look.money },
  back: { paddingHorizontal: 28 },
  next: { marginTop: 'auto', paddingTop: 6 },
  nextRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9, borderTopWidth: 1, borderTopColor: look.line },
  scam: { flexDirection: 'row', alignItems: 'center', minHeight: 48, borderTopWidth: 1, borderTopColor: look.line },
});
