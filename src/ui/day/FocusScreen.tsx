/** Scroll guard: which apps Dex asks about, after how many times, and how long they took. */
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, View } from 'react-native';
import type { Day } from '../../day/DayStore';
import { inWords } from '../../day/headline';
import { midnight } from '../../day/spending';
import { DayNative, type AppUse, type GuardState } from '../../native/DayNative';
import { DeviceAgent, type SystemSettingTarget } from '../../native/DeviceAgent';
import { day as look, ink, tintOf } from './look';
import { Page, SectionName, Segments, styles as base, Switch, Tap, Title, TopLine, Txt } from './parts';

const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "45 min", "1 h 12 min". */
export const spanText = (m: number): string => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);

export const FocusScreen: React.FC<{ data: Day; top: number; bottom: number; onClose: () => void }> = ({ data, top, bottom, onClose }) => {
  const [guard, setGuard] = useState<GuardState | null>(null);
  const [use, setUse] = useState<AppUse[] | null>(null);
  const load = useCallback(async () => {
    const [g, u] = await Promise.all([DayNative.guard(), DayNative.appUse()]);
    setGuard(g);
    // The rows keep their places while the page is open.
    setUse(old => (old ? [...old.map(o => u.find(x => x.pkg === o.pkg) ?? o), ...u.filter(x => !old.some(o => o.pkg === x.pkg))] : u));
  }, []);
  useEffect(() => {
    load();
    const sub = AppState.addEventListener('change', s => s === 'active' && load());
    return () => sub.remove();
  }, [load]);

  const save = (next: Partial<GuardState>) => {
    if (!guard) return;
    const g = { ...guard, ...next };
    setGuard(g);
    DayNative.saveGuard(g).catch(() => undefined);
  };
  const isOn = (pkg: string) => !!guard?.on && guard.apps.includes(pkg);
  const flip = (pkg: string) => save(isOn(pkg)
    ? { apps: guard!.apps.filter(p => p !== pkg) }
    // Turned off as a whole in You: starting again means this one.
    : { on: true, apps: [...(guard!.on ? guard!.apps : []), pkg] });

  const live = (use ?? []).filter(a => isOn(a.pkg));
  const sums = Array.from({ length: 7 }, (_, d) => live.reduce((t, a) => t + (a.minutes[d] ?? 0), 0));
  // Only full days since Dex came say what is usual.
  const full = Math.min(6, Math.max(0, Math.round((midnight(data.now) - midnight(data.since || data.now)) / 86400000) - 1));
  const usual = full ? Math.round(sums.slice(6 - full, 6).reduce((a, b) => a + b, 0) / full) : 0;
  const most = Math.max(...sums, 1);
  const names = Array.from({ length: 7 }, (_, i) => (i === 6 ? 'Today' : WEEK[new Date(midnight(data.now, i - 6)).getDay()]));
  const counted = !!guard?.canCount && live.length > 0;
  const n = live.length;
  return (
    <Page top={top} bottom={bottom + 16} head={look.today} headStyle={styles.head} headContent={
      <View style={styles.headGap}>
        <TopLine onClose={onClose} />
        <Title>{n ? `Dex guards ${inWords(n)} ${n === 1 ? 'app' : 'apps'}` : 'No app is guarded'}</Title>
        <Txt s={18} l={23} c={ink}>
          {!n ? 'Turn one on and Dex will ask before you scroll.'
            : counted ? `${spanText(sums[6])} in ${n > 1 ? 'them' : 'it'} today.${usual ? ` Usually ${spanText(usual)}.` : ''}`
            : `Dex asks once you have opened ${n > 1 ? 'one of them' : 'it'} ${guard?.after} times.`}
        </Txt>
        {counted ? (
          <View accessible accessibilityLabel={`Minutes a day: ${names.map((d, i) => `${d} ${sums[i]}`).join(', ')}`} style={styles.chart}>
            {names.map((name, i) => (
              <View key={name} style={styles.col}>
                <Txt w="bold" s={15} l={20} c={ink} numberOfLines={1} style={styles.colTop}>{i === 6 && sums[6] ? spanText(sums[6]) : ''}</Txt>
                <View style={[styles.bar, { height: Math.max(2, Math.round((sums[i] / most) * 78)), backgroundColor: i === 6 ? look.tomato : ink }]} />
                <View style={styles.colName}><Txt w={i === 6 ? 'extra' : 'medium'} s={15} l={19} c={ink} style={styles.mid}>{name}</Txt></View>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    }>
      <View style={styles.body}>
        {guard && n > 0 && !guard.watching ? (
          <Need target="accessibility" title="Dex cannot ask yet." text="Turn on Dex under Accessibility, so it knows which app is open." />
        ) : guard && !guard.canCount ? (
          <Need target="usage_access" title="See your minutes here." text="Android asks you to let Dex count them." />
        ) : null}
        <View>
          {use === null ? <ActivityIndicator color={look.tealDeep} style={styles.wait} /> : use.length === 0 ? (
            <Txt s={18} l={24} c={look.soft} style={styles.wait}>None of the usual scrolling apps are on this phone.</Txt>
          ) : use.map(a => (
            <View key={a.pkg} style={styles.app}>
              <View style={[base.center, styles.tile, { backgroundColor: tintOf(a.name) }]}><Txt w="bold" s={19}>{(a.name.match(/[\p{L}\p{N}]/u)?.[0] ?? '?').toUpperCase()}</Txt></View>
              <View style={base.flex}>
                <Txt w="bold" s={18} l={23} numberOfLines={1}>{a.name}</Txt>
                {a.opens || guard?.canCount ? <Txt s={15} l={19} c={look.quiet}>{a.opens ? `${a.opens} ${a.opens === 1 ? 'time' : 'times'}${guard?.canCount ? `, ${spanText(a.minutes[6] ?? 0)}` : ''} today` : 'Not opened today'}</Txt> : null}
              </View>
              <Switch on={isOn(a.pkg)} label={`Guard ${a.name}`} onFlip={() => flip(a.pkg)} />
            </View>
          ))}
        </View>
        <View style={styles.after}>
          <SectionName>Ask me after I open it</SectionName>
          <Segments label="How many times" value={guard?.after ?? 10} options={[5, 10, 20].map(value => ({ value, name: `${value} times` }))} onPick={after => save({ after })} />
          <Txt c={look.soft} style={styles.note}>For this, Dex only counts opens and minutes. It does not look at what is inside the app.</Txt>
        </View>
      </View>
    </Page>
  );
};

const Need: React.FC<{ target: SystemSettingTarget; title: string; text: string }> = ({ target, title, text }) => (
  <Tap label={`${title} ${text}`} onPress={() => DeviceAgent.openSystemSetting(target).catch(() => undefined)} style={styles.need}>
    <Txt style={base.flex}><Txt w="bold">{title}</Txt> {text}</Txt>
    <Txt w="bold" c={look.tomatoDeep}>Turn on</Txt>
  </Tap>
);

const styles = StyleSheet.create({
  head: { paddingBottom: 14 },
  headGap: { gap: 6 },
  chart: { marginTop: 6, height: 124, flexDirection: 'row', alignItems: 'flex-end' },
  col: { flex: 1, alignItems: 'center' },
  colTop: { width: 96, textAlign: 'center' },
  bar: { width: 24, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  colName: { alignSelf: 'stretch', borderTopWidth: 1, borderTopColor: ink, paddingTop: 4 },
  mid: { textAlign: 'center' },
  body: { flexGrow: 1, paddingTop: 6, gap: 14, justifyContent: 'space-between' },
  need: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, marginTop: 8, borderRadius: 18, backgroundColor: look.tomatoWash },
  wait: { paddingVertical: 24 },
  app: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 63, borderBottomWidth: 1, borderBottomColor: look.line },
  tile: { width: 42, height: 42, borderRadius: 14 },
  after: { gap: 8 },
  note: { marginTop: 4 },
});
