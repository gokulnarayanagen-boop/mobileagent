/** What runs out and when: papers, insurance, warranties. Dex reminds before each one. */
import React, { useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { Camera, ChevronDown, ChevronUp } from 'lucide-react-native';
import type { Day } from '../../day/DayStore';
import { expiryLine, ExpiryStore, expiryTyped, readExpiryOn, useExpiries, type Expiry } from '../../day/expiries';
import { sayRings } from '../../day/expiryChat';
import { cap, inWords } from '../../day/headline';
import { dayWords, howFar } from '../../day/onDay';
import { midnight } from '../../day/spending';
import { DeviceAgent } from '../../native/DeviceAgent';
import { PlansStore, useReminders } from '../../plans/PlansStore';
import type { VoiceSettings } from '../../types/ui';
import { day as look, ink } from './look';
import { Page, Pill, styles as base, Tap, Title, TopLine, Txt } from './parts';
import { SayBox } from './SayBox';

export function expiriesHeadline(list: Expiry[], now: number): string {
  const today = midnight(now);
  const gone = list.filter(x => x.day < today).length;
  const next = list.find(x => x.day >= today);
  if (gone) return `${cap(inWords(gone))} ${gone === 1 ? 'has' : 'have'} run out`;
  if (!next) return 'When does it run out?';
  return next.day - today <= 31 * 86400000 ? `${next.name}: ${howFar(next.day, now)}` : 'Nothing runs out this month';
}

export const ExpiriesScreen: React.FC<{ data: Day; top: number; bottom: number; voice: VoiceSettings; onClose: () => void }> = ({ data, top, bottom, voice, onClose }) => {
  const list = useExpiries();
  const [text, setText] = useState('');
  const [say, setSay] = useState('');
  const [open, setOpen] = useState('');
  const [reading, setReading] = useState(false);

  const add = async (said: string) => {
    const x = expiryTyped(said);
    if (!x) {
      setSay('Write what it is and the date, like “licence 12 March 2027”.');
      return;
    }
    setText('');
    Keyboard.dismiss();
    const { item, rings } = await ExpiryStore.save(x.name, x.day);
    setSay(`${item.name}, ${dayWords(item.day)}. ${sayRings(rings)}`);
  };
  const scan = async () => {
    if (reading) return;
    setReading(true);
    setSay('');
    try {
      const rows = await DeviceAgent.scanPaper('camera');
      if (rows !== null) {
        const read = readExpiryOn(rows);
        setText(`${read.name} ${read.day === null ? '' : dayWords(read.day)}`.trim());
        setSay(read.day === null ? 'No expiry date could be read. Write it above.' : 'Read from the photo. Check it above, then add it.');
      }
    } catch {
      setSay('The camera couldn’t be opened.');
    }
    setReading(false);
  };

  return (
    <Page
      top={top} bottom={bottom + 24} head={look.plans} headStyle={styles.head}
      headContent={
        <View style={styles.headGap}>
          <TopLine onClose={onClose} right={{ text: reading ? 'Reading…' : 'Scan it', onPress: scan, icon: <Camera size={18} color="#FFFFFF" strokeWidth={2.2} /> }} />
          <Title>{expiriesHeadline(list, data.now)}</Title>
          <SayBox value={text} onChange={setText} onSubmit={add} placeholder="Licence 12 March 2027" label="Add an expiry date" micLabel="Say an expiry date" voice={voice} />
          {say ? <Txt s={16} l={22} c={ink} accessibilityLiveRegion="polite">{say}</Txt> : null}
        </View>
      }>
      <View style={styles.list}>
        {list.length ? list.map(x => <Line key={x.id} x={x} now={data.now} open={open === x.id} onOpen={() => setOpen(o => (o === x.id ? '' : x.id))} />) : (
          <Txt s={19} l={26} c={look.soft} style={styles.none}>Licence, passport, insurance, warranties: write the date once and Dex reminds you well before it. The photo you scan is read on this phone and not kept.</Txt>
        )}
      </View>
    </Page>
  );
};

const Line: React.FC<{ x: Expiry; now: number; open: boolean; onOpen: () => void }> = ({ x, now, open, onOpen }) => {
  useReminders();
  const rings = x.reminderIds.map(id => PlansStore.find(id)).filter(r => r && !r.done && r.dueAt > now).map(r => r!.dueAt);
  const near = x.day < midnight(now, 31);
  return (
    <View style={styles.line}>
      <Tap label={`${x.name}, ${expiryLine(x, now)}`} accessibilityState={{ expanded: open }} onPress={onOpen} style={styles.row}>
        <View style={base.flex}>
          <Txt w="semi" s={18} l={23}>{x.name}</Txt>
          <Txt s={15} l={19} c={near ? look.tomatoDeep : look.quiet}>{expiryLine(x, now)}</Txt>
        </View>
        {open ? <ChevronUp size={18} color={look.quiet} strokeWidth={2.2} /> : <ChevronDown size={18} color={look.quiet} strokeWidth={2.2} />}
      </Tap>
      {open ? (
        <View style={styles.more}>
          <Txt s={15} l={20} c={look.soft}>{rings.length ? sayRings(rings, now) : 'No reminders are left for it.'}{x.day < midnight(now, 60) ? ' Renewed it? Write the new date above.' : ''}</Txt>
          <Pill text="Remove" label={`Remove ${x.name}`} size={16} height={44} bg="#FFFFFF" color={look.text} edge={look.edge} style={styles.remove} onPress={() => ExpiryStore.remove(x.id)} />
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  head: { paddingBottom: 18 },
  headGap: { gap: 12 },
  list: { flexGrow: 1, paddingTop: 8 },
  none: { marginTop: 20 },
  line: { borderBottomWidth: 1, borderBottomColor: look.line },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 64, paddingVertical: 8 },
  more: { gap: 10, paddingBottom: 16 },
  remove: { alignSelf: 'flex-start', paddingHorizontal: 22 },
});
