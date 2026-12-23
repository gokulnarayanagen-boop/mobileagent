/** Places Dex knows, and the reminders that ring on leaving or reaching them. */
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Keyboard, StyleSheet, View } from 'react-native';
import { MapPin } from 'lucide-react-native';
import type { Day } from '../../day/DayStore';
import { cap, inWords } from '../../day/headline';
import { answerPlace } from '../../day/placeChat';
import { parsePlace, placeWhen, PlacesStore, thePlace, usePlaces } from '../../day/places';
import { PlacesNative, type LocationStatus } from '../../native/Places';
import type { VoiceSettings } from '../../types/ui';
import { markdownToPlain } from '../markdown/parse';
import { day as look, ink } from './look';
import { Page, Pill, SectionName, styles as base, Tap, Title, TopLine, Txt } from './parts';
import { SayBox } from './SayBox';

const FIRST = ['home', 'office'];

export const PlacesScreen: React.FC<{ data: Day; top: number; bottom: number; voice: VoiceSettings; onClose: () => void }> = ({ top, bottom, voice, onClose }) => {
  const { places, reminders } = usePlaces();
  const open = reminders.filter(r => !r.doneAt);
  const [text, setText] = useState('');
  const [say, setSay] = useState('');
  const [busy, setBusy] = useState(false);
  const [may, setMay] = useState<LocationStatus | null>(null);

  const look2 = useCallback(async () => {
    setMay(await PlacesNative.status().catch(() => null));
    PlacesStore.load();
  }, []);
  useEffect(() => {
    look2();
    // Back from Android's settings, or one has rung.
    const sub = AppState.addEventListener('change', s => s === 'active' && look2());
    return () => sub.remove();
  }, [look2]);

  const run = async (said: string) => {
    const ask = parsePlace(said);
    if (!ask) {
      setSay('Write it like “buy milk when I leave office”, or “this is my home”.');
      return;
    }
    setBusy(true);
    setSay(ask.kind === 'here' ? 'Looking where you are…' : '');
    await answerPlace(ask, { say: t => setSay(markdownToPlain(t)), chips: () => {}, card: () => {}, ask: () => {}, cancelled: () => false }).catch(() => setSay('That didn’t work. Try again.'));
    setBusy(false);
    look2();
  };
  const submit = async (said: string) => {
    if (busy) return;
    setText('');
    Keyboard.dismiss();
    // "Buy milk when I leave office" needs no "remind me" here.
    await run(parsePlace(said) ? said : `remind me to ${said}`);
  };
  const missing = FIRST.filter(n => !places.some(p => p.name === n));

  return (
    <Page
      top={top} bottom={bottom + 24} head={look.plans} headStyle={styles.head}
      headContent={
        <View style={styles.headGap}>
          <TopLine onClose={onClose} />
          <Title>{open.length ? `${cap(inWords(open.length))} ${open.length === 1 ? 'reminder' : 'reminders'} by place` : 'Remind me when I get there'}</Title>
          <SayBox value={text} onChange={setText} onSubmit={submit} placeholder="Buy milk when I leave office" label="Add a reminder by place" micLabel="Say a reminder by place" voice={voice} />
          {say ? <Txt s={16} l={22} c={ink} accessibilityLiveRegion="polite">{say}</Txt> : null}
        </View>
      }>
      <View style={styles.body}>
        {may && !may.always ? (
          <View style={styles.box}>
            <Txt w="semi" s={17} l={22}>Location is {may.here ? 'only on while Dex is open' : 'off for Dex'}</Txt>
            <Txt s={15} l={20} c={look.soft}>To notice that you leave or reach a place, choose “Allow all the time”. Dex uses it on this phone only and sends it nowhere.</Txt>
            <Pill text="Allow location" size={16} height={46} style={styles.pill} onPress={async () => {
              setMay(await PlacesNative.allow(true).catch(() => null));
              PlacesNative.watch().catch(() => null);
            }} />
          </View>
        ) : null}
        {may?.always && !may.on ? (
          <View style={styles.box}>
            <Txt w="semi" s={17} l={22}>Location is not fully on</Txt>
            <Txt s={15} l={20} c={look.soft}>Until it is, the phone can’t notice that you leave or reach a place.</Txt>
            <Pill text="Turn on location" size={16} height={46} style={styles.pill} onPress={async () => {
              await PlacesNative.turnOn().catch(() => false);
              await PlacesNative.watch().catch(() => null);
              look2();
            }} />
          </View>
        ) : null}
        {open.length ? (
          <View>
            <SectionName>Waiting</SectionName>
            {open.map((r, i) => (
              <View key={r.id} style={[base.row, i === open.length - 1 && base.rowLast]}>
                <View style={base.flex}>
                  <Txt w="semi" s={18} l={23}>{r.title}</Txt>
                  <Txt s={15} l={19} c={r.lat === undefined ? look.tomatoDeep : look.quiet}>{cap(placeWhen(r))}{r.lat === undefined ? `. Tap “I’m at ${thePlace(r.place)} now” there` : ''}</Txt>
                </View>
                <Tap label={`Remove ${r.title}`} onPress={() => PlacesStore.remove(r.id)} style={styles.tap}><Txt w="semi" s={15} c={look.tomatoDeep}>Remove</Txt></Tap>
              </View>
            ))}
          </View>
        ) : null}
        <View>
          <SectionName>Places Dex knows</SectionName>
          {places.map(p => (
            <View key={p.name} style={base.row}>
              <MapPin size={20} color={look.blueDeep} strokeWidth={2.2} />
              <Txt w="semi" s={18} l={23} style={base.flex}>{cap(p.name)}</Txt>
              <Tap label={`Forget ${p.name}`} onPress={() => PlacesStore.forgetPlace(p.name)} style={styles.tap}><Txt w="semi" s={15} c={look.quiet}>Forget</Txt></Tap>
            </View>
          ))}
          {[...new Set([...missing, ...open.filter(r => r.lat === undefined && r.place).map(r => r.place)])].map(n => (
            <Pill key={n} text={busy ? 'Looking where you are…' : `I’m at ${thePlace(n)} now`} label={`Save this place as ${n}`} disabled={busy} size={17} height={48} bg={look.blueWash} color={ink} style={styles.here} onPress={() => run(`save this place as ${n}`)} />
          ))}
          <Txt s={15} l={20} c={look.quiet} style={styles.hint}>For another place, write “this is my gym” above when you are there.</Txt>
        </View>
      </View>
    </Page>
  );
};

const styles = StyleSheet.create({
  head: { paddingBottom: 18 },
  headGap: { gap: 12 },
  body: { paddingTop: 16, gap: 22 },
  box: { gap: 8, padding: 16, borderRadius: 18, backgroundColor: look.blueWash },
  pill: { alignSelf: 'flex-start', paddingHorizontal: 22, marginTop: 4 },
  tap: { height: 44, paddingHorizontal: 8, justifyContent: 'center' },
  here: { marginTop: 10 },
  hint: { marginTop: 10 },
});
