/** The first minutes: what Dex may read, one permission at a time, and any of them can wait. */
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { DEFAULT_BRIEF_TIME } from '../../brief/MorningBrief';
import { dateName } from '../../day/bills';
import { DayStore, type Day } from '../../day/DayStore';
import { midnight } from '../../day/spending';
import { DayNative } from '../../native/DayNative';
import { DeviceAgent, type NativePermissionStatus } from '../../native/DeviceAgent';
import type { BriefSettings } from '../../types/ui';
import { day as look, ink } from './look';
import { Orb, Page, Pill, styles as base, Tap, Title, Txt } from './parts';
import { shownTime } from './YouScreen';

type Step = 'sms' | 'chats' | 'shots' | 'note';

const STEPS: Array<{ id: Step; name: string; what: string; button: string; help: string }> = [
  { id: 'sms', name: 'SMS', what: 'For bills, spending and OTPs', button: 'Allow SMS', help: 'Tap Allow on both: SMS and contacts.' },
  { id: 'chats', name: 'WhatsApp and Telegram', what: 'So nobody is left waiting', button: 'Allow WhatsApp and Telegram', help: 'Turn it on for Dex, then come back.' },
  { id: 'shots', name: 'Screenshots', what: 'So you can find things later', button: 'Allow screenshots', help: 'Tap Allow all. Only the words are kept.' },
  { id: 'note', name: 'A morning note', what: 'Your day in one sentence', button: 'Turn on the morning note', help: 'You can change the time later, in You.' },
];

/** Alerts may have been allowed long before: the note is on only when it was asked for too. */
export const has = (s: NativePermissionStatus | null, id: Step, morning: boolean): boolean =>
  !!s && (id === 'sms' ? s.smsRead : id === 'chats' ? s.notificationListener : id === 'shots' ? !!s.photos : s.postNotifications && morning);

interface StartProps {
  data: Day;
  top: number;
  bottom: number;
  brief?: BriefSettings;
  /** The morning note was allowed here. */
  onMorning: () => void;
  onDone: () => void;
}

export const StartScreen: React.FC<StartProps> = ({ data, top, bottom, brief, onMorning, onDone }) => {
  const [status, setStatus] = useState<NativePermissionStatus | null>(null);
  const [later, setLater] = useState<Step[]>([]);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const { width, height } = useWindowDimensions();
  // Everything, the way out included, has to be on the screen without scrolling.
  const room = height >= 900 ? 2 : height >= 780 ? 1 : 0;
  const round = Math.min(232, Math.round(width * 0.53));

  const check = useCallback(async () => {
    const s = await DeviceAgent.getPermissionStatus().catch(() => null);
    setStatus(s);
    return s;
  }, []);
  useEffect(() => {
    check();
    const sub = AppState.addEventListener('change', s => {
      if (s === 'active') check().then(() => DayStore.refresh());
    });
    return () => sub.remove();
  }, [check]);

  const morning = !!brief?.enabled;
  const next = STEPS.find(s => !has(status, s.id, morning) && !later.includes(s.id));
  const done = !!status && !next;
  const any = has(status, 'sms', morning) || has(status, 'chats', morning) || has(status, 'shots', morning);
  const today = !data.since || midnight(data.since) === midnight(data.now);

  const allow = async (id: Step) => {
    if (id === 'note' && status?.postNotifications) return onMorning();
    if (id === 'chats') {
      await DeviceAgent.openSystemSetting('notification_listener').catch(() => undefined);
      // The hint about "Restricted setting" is for those who come back without it.
      setTimeout(() => setTried(true), 1500);
      return;
    }
    setBusy(true);
    const began = Date.now();
    const s = await DeviceAgent.requestRuntimePermissions([id === 'sms' ? 'sms_contacts' : id === 'shots' ? 'photos' : 'notifications']).catch(() => null);
    setBusy(false);
    if (s) setStatus(s);
    if (has(s, id, true)) {
      if (id === 'shots') DayNative.readScreenshots(4).catch(() => undefined);
      if (id === 'note') onMorning();
      DayStore.refresh();
    } else if (Date.now() - began < 350) {
      // Refused too often before: Android shows nothing, only Settings can change it.
      DeviceAgent.openSystemSetting('app_details').catch(() => undefined);
    }
  };

  return (
    <Page
      top={top}
      bottom={bottom + [6, 8, 26][room]}
      head={look.today}
      headStyle={[styles.head, { paddingTop: top + [18, 26, 40][room] }]}
      behindHead={<View pointerEvents="none" style={[styles.circle, { width: round, height: round, borderRadius: round / 2, right: -round * 0.2, bottom: -round * 0.5 }]} />}
      headContent={
        <View style={{ gap: [10, 12, 14][room] }}>
          <Orb size={[54, 58, 62][room]} />
          <Title size={[39, 42, 44][room]}>
            {done
              ? any ? 'Done. Dex is reading from now on.' : 'Okay. Dex will not read anything.'
              : today ? 'Hi. Dex reads your messages from today on.' : `Hi. Dex reads messages from ${dateName(midnight(data.since), false)} on.`}
          </Title>
          <Txt s={room ? 19 : 18} l={room ? 25 : 23} c={ink} style={{ maxWidth: Math.max(190, width - round * 0.8 - 32) }}>
            {done ? (any ? 'It starts with the next message you get.' : 'You can turn it on in You, any time.') : `Nothing ${today ? 'older' : 'from before you installed it'}. It stays on this phone.`}
          </Txt>
        </View>
      }>
      <View style={styles.rows}>
        {STEPS.map(s => {
          const on = has(status, s.id, morning);
          const name = s.id === 'note' ? `A note at ${shownTime(brief?.time ?? DEFAULT_BRIEF_TIME)}` : s.name;
          return (
            <View key={s.id} accessible accessibilityLabel={`${name}: ${on ? 'on' : 'off'}`} style={[styles.row, { minHeight: [60, 66, 70][room] }]}>
              <View style={base.flex}>
                <Txt w="bold" s={20} l={25}>{name}</Txt>
                <Txt c={look.soft}>{on ? 'On' : later.includes(s.id) ? 'Not now' : s.what}</Txt>
              </View>
              <View style={[base.center, styles.ring, on && styles.ringOn]}>{on ? <Check size={18} color="#FFFFFF" strokeWidth={3.2} /> : null}</View>
            </View>
          );
        })}
      </View>
      {next?.id === 'chats' && tried ? (
        <Tap label="Open App info" onPress={() => DeviceAgent.openSystemSetting('app_details').catch(() => undefined)} style={styles.hint}>
          <Txt>
            <Txt w="bold">It says “Restricted setting”? </Txt>
            Open App info, tap the three dots on top, then Allow restricted settings. After that, try again.
          </Txt>
          <Txt w="bold" c={look.tealInk} style={styles.hintGo}>Open App info</Txt>
        </Tap>
      ) : null}
      <View style={styles.foot}>
        <Txt c={look.soft} style={styles.mid}>{done ? 'You can change all of it in You.' : next?.help ?? ''}</Txt>
        {next ? <Pill text={next.button} size={20} height={60} disabled={busy} onPress={() => allow(next.id)} /> : <Pill text="See my day" size={20} height={60} disabled={!status} onPress={onDone} />}
        {next ? (
          <Tap label={`Not now: ${next.name}`} onPress={() => setLater(l => [...l, next.id])} style={styles.not}><Txt w="bold" s={17} c={look.tealInk}>Not now</Txt></Tap>
        ) : null}
      </View>
    </Page>
  );
};

const styles = StyleSheet.create({
  head: { paddingBottom: 22 },
  circle: { position: 'absolute', backgroundColor: look.money },
  rows: { paddingTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: look.line },
  ring: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: look.ring },
  ringOn: { borderColor: look.tealDeep, backgroundColor: look.tealDeep },
  hint: { marginTop: 14, padding: 16, borderRadius: 18, backgroundColor: look.sunWash, gap: 6 },
  hintGo: { minHeight: 24 },
  foot: { marginTop: 'auto', paddingTop: 12, gap: 8 },
  mid: { textAlign: 'center' },
  not: { alignSelf: 'center', minHeight: 44, paddingHorizontal: 20, justifyContent: 'center' },
});
