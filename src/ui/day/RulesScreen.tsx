/** "When Amma messages and I do not look for 10 minutes, ring loudly." */
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AlarmClock, BatteryLow, Clock, Headphones, IndianRupee, MessageCircle, Plug, Plus, Trash2, type LucideIcon } from 'lucide-react-native';
import type { Day } from '../../day/DayStore';
import { inWords } from '../../day/headline';
import { parseRule, problemText, ruleIdeas, ruleLast, RuleStore, useRules } from '../../day/rules';
import type { Rule, RuleWhen } from '../../native/DayNative';
import { DeviceAgent, type NativePermissionStatus } from '../../native/DeviceAgent';
import type { VoiceSettings } from '../../types/ui';
import { day as look, ink } from './look';
import { SayBox } from './SayBox';
import type { DayPage } from './TodayScreen';
import { Page, SectionName, styles as base, Switch, Tap, Title, TopLine, Txt } from './parts';

const ICON: Record<RuleWhen['type'], LucideIcon> = { unseen: MessageCircle, message: MessageCircle, charging: Plug, battery: BatteryLow, payment: IndianRupee, alarm: AlarmClock, headphones: Headphones, time: Clock };

export const RulesScreen: React.FC<{ data: Day; top: number; bottom: number; voice: VoiceSettings; onPage: (p: DayPage) => void; onClose: () => void }> = ({ data, top, bottom, voice, onPage, onClose }) => {
  const { rules, history } = useRules();
  const [text, setText] = useState('');
  const [hint, setHint] = useState('');
  const [open, setOpen] = useState('');
  const [can, setCan] = useState<NativePermissionStatus | null>(null);
  useEffect(() => {
    RuleStore.load();
    DeviceAgent.getPermissionStatus().then(setCan, () => undefined);
  }, []);
  const live = rules.filter(r => r.on).length;
  const ideas = ruleIdeas(rules, data.waiting[0]?.name).slice(0, Math.max(2, 5 - rules.length));
  const opensApps = rules.some(r => r.on && (r.then.type === 'play' || r.then.type === 'open'));

  const add = (said: string) => {
    const r = parseRule(said);
    if (!r.rule) {
      setText(said);
      setHint(problemText(r.problem));
      return;
    }
    setText('');
    setHint('');
    RuleStore.add(r.rule);
  };

  return (
    <Page top={top} bottom={bottom + 20} head={look.plans} headStyle={styles.head} headContent={
      <View style={styles.headGap}>
        <TopLine onClose={onClose} />
        <Title>{live ? `Dex is watching for ${inWords(live)} ${live === 1 ? 'thing' : 'things'}` : 'Dex is not watching for anything'}</Title>
        <SayBox size={17} value={text} onChange={t => {
          setText(t);
          setHint('');
        }} onSubmit={add} voice={voice} label="Tell Dex when to do something" micLabel="Say it" placeholder="When it is 10 pm, turn on silent" />
        {hint ? <Txt w="semi" l={22} c={ink} accessibilityLiveRegion="polite">{hint}</Txt> : null}
      </View>
    }>
      <View style={styles.body}>
        {can && !can.notificationListener ? (
          <Tap label="Turn on notification access" onPress={() => onPage('start')} style={styles.need}>
            <Txt style={base.flex}><Txt w="bold">Rules need notification access.</Txt> Without it Dex sleeps when you close it.</Txt>
            <Txt w="bold" c={look.tomatoDeep}>Turn on</Txt>
          </Tap>
        ) : can && opensApps && !can.overlay ? (
          <Tap label="Let Dex open apps by itself" onPress={() => DeviceAgent.openSystemSetting('overlay').catch(() => undefined)} style={styles.need}>
            <Txt style={base.flex}><Txt w="bold">For now you get a note to tap.</Txt> Let Dex show over other apps, and it opens them by itself.</Txt>
            <Txt w="bold" c={look.tomatoDeep}>Allow</Txt>
          </Tap>
        ) : null}
        {rules.map(r => <OneRule key={r.id} rule={r} last={ruleLast(r, history[r.id], data.now)} open={open === r.id} onOpen={() => setOpen(o => (o === r.id ? '' : r.id))} />)}
        {ideas.length ? (
          <View style={[styles.ideas, !rules.length && styles.ideasOnly]}>
            <SectionName>{rules.length ? 'Good ones to add' : 'Good ones to start with'}</SectionName>
            {ideas.map(d => (
              <Tap key={`${d.whenSays}|${d.say}`} label={`Add: when ${d.whenSays}, ${d.say}`} onPress={() => RuleStore.add(d)} style={styles.idea}>
                <Txt s={17} l={21} c={ink} style={base.flex}>When {d.whenSays}, <Txt w="bold" s={17} l={21} c={ink}>{d.say}</Txt></Txt>
                <Plus size={22} color={ink} strokeWidth={2.4} />
              </Tap>
            ))}
          </View>
        ) : null}
        <Txt s={15} l={20} c={look.quiet}>Dex never sends a message or money by itself.</Txt>
      </View>
    </Page>
  );
};

const OneRule: React.FC<{ rule: Rule; last: string; open: boolean; onOpen: () => void }> = ({ rule, last, open, onOpen }) => {
  const Icon = ICON[rule.when.type] ?? Clock;
  const color = rule.on ? look.text : '#5B6E6B';
  return (
    <View style={styles.rule}>
      <View style={styles.ruleRow}>
        <View style={[base.center, styles.icon, { backgroundColor: rule.on ? '#DCE5FF' : '#E9EEED' }]}><Icon size={21} color={ink} strokeWidth={2} /></View>
        <Tap label={`When ${rule.whenSays}, ${rule.say}. ${last}`} accessibilityHint="Remove it" onPress={onOpen} style={[base.flex, styles.says]}>
          <Txt s={18} l={23} c={color}>When {rule.whenSays}, <Txt w="bold" s={18} l={23} c={color}>{rule.say}</Txt>.</Txt>
          <Txt s={15} l={19} c={look.quiet}>{last}</Txt>
        </Tap>
        <Switch on={rule.on} label={`When ${rule.whenSays}, ${rule.say}`} onFlip={() => RuleStore.turn(rule.id, !rule.on)} />
      </View>
      {open ? (
        <Tap label={`Remove: when ${rule.whenSays}, ${rule.say}`} onPress={() => RuleStore.remove(rule.id)} style={styles.remove}>
          <Trash2 size={17} color={look.tomatoDeep} strokeWidth={2.2} />
          <Txt w="bold" c={look.tomatoDeep}>Remove</Txt>
        </Tap>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  head: { paddingBottom: 18 },
  headGap: { gap: 12 },
  body: { flexGrow: 1, paddingTop: 6, gap: 14 },
  need: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, marginTop: 8, borderRadius: 18, backgroundColor: look.tomatoWash },
  rule: { paddingVertical: 11, marginBottom: -14, borderBottomWidth: 1, borderBottomColor: look.line },
  ruleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 44, height: 44, borderRadius: 22 },
  says: { gap: 3, minHeight: 44, justifyContent: 'center' },
  remove: { alignSelf: 'flex-start', marginLeft: 56, marginTop: 8, height: 44, paddingHorizontal: 16, borderRadius: 22, backgroundColor: look.tomatoWash, flexDirection: 'row', alignItems: 'center', gap: 8 },
  ideas: { marginTop: 'auto', paddingTop: 22, gap: 8 },
  ideasOnly: { marginTop: 0, paddingTop: 12 },
  idea: { minHeight: 54, paddingVertical: 8, paddingHorizontal: 16, borderRadius: 18, backgroundColor: look.blueWash, flexDirection: 'row', alignItems: 'center', gap: 12 },
});
