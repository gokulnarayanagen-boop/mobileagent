/** A message that looks fake: what gives it away, and what to do about it. */
import React, { useEffect, useState } from 'react';
import { Linking, Share, StyleSheet, View } from 'react-native';
import { Phone } from 'lucide-react-native';
import { dateName, dayName } from '../../day/bills';
import { DayStore, senderKey, type Day, type ScamFound } from '../../day/DayStore';
import { reasonText, scamHeadline, scamParts } from '../../day/scam';
import { midnight, rupees, shopName } from '../../day/spending';
import { DeviceAgent } from '../../native/DeviceAgent';
import { dayTime } from '../../day/dayPlan';
import { day as look, ink } from './look';
import { Page, Pill, styles as base, Tap, Title, TopLine, Txt } from './parts';

/** Opens the dialler with the number in it; the user makes the call. */
const dial = (number: string) => Linking.openURL(`tel:${number}`).catch(() => undefined);

const whenOf = (s: ScamFound, now: number): string => {
  const app = s.app === 'SMS' ? 'SMS' : `${s.app} message`;
  if (s.at >= midnight(now)) return `${app} at ${dayTime(s.at)}`;
  return s.at >= midnight(now, -1) ? `${app} from yesterday, ${dayTime(s.at)}` : `${app} from ${dayName(s.at)}, ${dayTime(s.at)}`;
};

/** What goes to the family: which message, that it is fake, and the one thing not to do. */
export function familyText(s: Pick<ScamFound, 'app' | 'hit'>): string {
  const kind = s.app === 'SMS' ? 'SMS' : `${s.app} message`;
  const from = s.hit.pretends ? ` that says it is from ${s.hit.pretends.replace(/^your /, 'our ')}` : '';
  const { reasons, link } = s.hit;
  const dont = reasons.includes('secret') ? 'Please do not share any OTP or PIN.'
    : reasons.includes('app') ? 'Please do not install anything it asks for.'
    : reasons.includes('arrest') ? 'Nobody is arrested over a message. Please do not answer or pay.'
    : reasons.includes('newnumber') ? 'If I ever ask for money from a new number, call me first.'
    : link ? 'Please do not tap the link.'
    : 'Please do not answer it or pay anything.';
  return `I got a fake ${kind}${from}. ${dont}`;
}

async function warnFamily(text: string): Promise<void> {
  const url = `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
  for (const app of ['com.whatsapp', 'com.whatsapp.w4b']) {
    if (await DeviceAgent.openUrlInApp(url, app).catch(() => false)) return;
  }
  await Share.share({ message: text }).catch(() => undefined);
}

const Badge: React.FC<{ n: number; size?: number }> = ({ n, size = 24 }) => (
  <View style={[base.center, { width: size, height: size, borderRadius: size / 2, backgroundColor: look.tomatoDeep }]}>
    <Txt w="bold" s={size > 20 ? 15 : 14} l={size} c="#FFFFFF">{n}</Txt>
  </View>
);

export const Helpline: React.FC = () => (
  <View style={styles.help}>
    <Txt w="semi" l={20} style={base.flex}>Already paid, or shared an OTP?</Txt>
    <Pill text="Call 1930" size={17} height={46} bg={look.tomatoDeep} icon={<Phone size={18} color="#FFFFFF" strokeWidth={2.2} />} onPress={() => dial('1930')} />
  </View>
);

export const ScamScreen: React.FC<{ data: Day; top: number; bottom: number; onClose: () => void }> = ({ data, top, bottom, onClose }) => {
  const [shown, setShown] = useState<ScamFound | null>(data.scams[0] ?? null);
  const [is, setIs] = useState<'' | 'quiet' | 'trusted'>('');
  const [warning, setWarning] = useState(false);
  useEffect(() => {
    if (!shown && data.scams[0]) setShown(data.scams[0]);
  }, [data.scams, shown]);

  if (!shown) {
    return (
      <Page top={top} bottom={bottom + 20} head={look.today} headStyle={styles.head} headContent={
        <View style={styles.headGap}>
          <TopLine close onClose={onClose} />
          <Title>Nothing looks fake</Title>
          <Txt s={17} l={22} c={ink}>Dex checks each new message on this phone, and tells you when one looks wrong.</Txt>
        </View>
      }>
        <View style={styles.body}><Helpline /></View>
      </Page>
    );
  }

  const settle = (as: 'quiet' | 'trusted', on: boolean) => {
    setIs(on ? as : '');
    DayStore.settleScam(shown, as, on);
  };
  const [bg, color, headline, sub] = is === 'quiet'
    ? [look.today, ink, 'Hidden. Dex will\nkeep them quiet.', data.access.chats ? 'You will not see alerts from this sender.' : 'Dex will not show them. To hide their alerts too, let Dex see notifications.']
    : is === 'trusted'
      ? [look.you, ink, 'Okay. Dex will\ntrust this sender.', 'It will not warn you about them again.']
      : [look.tomato, '#FFFFFF', scamHeadline(shown.hit), `${whenOf(shown, data.now)}. Checked on this phone only.`];
  const others = data.scams.filter(s => senderKey(s.from) !== senderKey(shown.from));
  const badge = (i: number) => shown.hit.reasons.indexOf(shown.hit.reasons[i]) + 1;
  const sender = shown.hit.reasons.indexOf('sender');
  return (
    <Page top={top} bottom={bottom + 20} head={bg} light={!is} headStyle={styles.head} headContent={
      <View style={styles.headGap}>
        <TopLine close onClose={onClose} color={color} right={others.length ? { text: `Next, ${others.length} more`, bg: is ? ink : look.tomatoDeep, onPress: () => {
          setShown(others[0]);
          setIs('');
          setWarning(false);
        } } : undefined} />
        <Title color={color}>{headline}</Title>
        <Txt s={17} l={22} c={color}>{sub}</Txt>
      </View>
    }>
      <View style={styles.body}>
        <View style={styles.quote}>
          <View style={styles.from}>
            <Txt l={24}>From </Txt>
            <Txt w={sender >= 0 ? 'bold' : 'semi'} l={24} c={sender >= 0 ? MARK : look.text} style={sender >= 0 && styles.mark} numberOfLines={1}>{shown.from}</Txt>
            {sender >= 0 ? <Badge n={badge(sender)} size={20} /> : null}
          </View>
          <Txt s={18} l={28} selectable>
            {scamParts(shown.text.slice(0, 700), shown.hit).map((p, i) => (p.reason === undefined ? p.text : (
              <Txt key={i} w="bold" s={18} l={28} c={MARK} style={styles.mark}>{p.text}<Txt w="bold" s={14} l={28} c={look.tomatoDeep}>{`\u00A0(${badge(p.reason)})`}</Txt></Txt>
            )))}
          </Txt>
        </View>
        {warning ? (
          <View style={styles.draft}>
            <Txt s={15} l={19} c={look.soft}>Pick your family’s chat in WhatsApp, then send</Txt>
            <Txt w="medium" s={21} l={27}>{familyText(shown)}</Txt>
            <Pill text="Open WhatsApp" height={50} bg={look.tomato} onPress={() => warnFamily(familyText(shown))} />
          </View>
        ) : (
          <View>
            <Txt w="bold" s={20} l={26} accessibilityRole="header">Why Dex thinks so</Txt>
            {shown.hit.reasons.map((r, i) => {
              const t = reasonText(r, shown.hit, shown.before);
              return (
                <View key={r} style={styles.reason}>
                  <Badge n={i + 1} />
                  <View style={base.flex}>
                    <Txt w="bold" s={18} l={23}>{t.title}</Txt>
                    <Txt c={look.soft}>{t.why}</Txt>
                  </View>
                </View>
              );
            })}
          </View>
        )}
        <View style={styles.foot}>
          <View style={styles.two}>
            <Pill text={is ? 'Undo' : 'Hide sender'} size={17} style={base.flex} onPress={() => (is ? settle(is, false) : settle('quiet', true))} />
            <Pill text={warning ? 'See why' : 'Warn family'} size={17} bg="#FFFFFF" color={look.text} edge={look.edge} style={base.flex} onPress={() => setWarning(w => !w)} />
          </View>
          {!is ? <Tap label="It is real, I know them" onPress={() => settle('trusted', true)} style={styles.real}><Txt w="bold" c={look.tealInk}>It is real, I know them</Txt></Tap> : null}
        </View>
        <Helpline />
      </View>
    </Page>
  );
};

/** A payment the user did not make: the first hour counts. */
export const NotMeScreen: React.FC<{ data: Day; top: number; bottom: number; onClose: () => void }> = ({ data, top, bottom, onClose }) => {
  const last = [...data.week.flatMap(d => [...d.items, ...d.left]), ...data.check.filter(t => t.currency === '₹')].sort((a, b) => b.timestamp - a.timestamp)[0];
  const steps: Array<{ title: string; why: string; act?: { text: string; go: () => void } }> = [
    { title: 'Call 1930 now', why: 'The government’s line for online fraud. The sooner you call, the better the chance to stop the money.', act: { text: 'Call 1930', go: () => dial('1930') } },
    { title: 'Tell your bank to block it', why: 'Block the card or UPI in your bank’s own app, or call the number on the back of your card.' },
    { title: 'Report it in writing', why: 'On cybercrime.gov.in. Keep the bank’s SMS, it has the reference number.', act: { text: 'Open the site', go: () => Linking.openURL('https://cybercrime.gov.in').catch(() => undefined) } },
  ];
  return (
    <Page top={top} bottom={bottom + 20} head={look.tomato} light headStyle={styles.head} headContent={
      <View style={styles.headGap}>
        <TopLine close onClose={onClose} color="#FFFFFF" />
        <Title color="#FFFFFF">Not you? Act now, it can still be stopped.</Title>
        {last ? <Txt s={17} l={22} c="#FFFFFF">Last one: {rupees(last.amount)}{last.merchant ? ` to ${shopName(last.merchant)}` : ''}, {last.timestamp >= midnight(data.now) ? 'today' : dateName(midnight(last.timestamp), false)} at {dayTime(last.timestamp).replace(' ', '\u00A0')}</Txt> : null}
      </View>
    }>
      <View style={styles.steps}>
        {steps.map((s, i) => (
          <View key={s.title} style={styles.step}>
            <Badge n={i + 1} />
            <View style={[base.flex, styles.stepText]}>
              <Txt w="bold" s={20} l={25}>{s.title}</Txt>
              <Txt s={17} l={23} c={look.soft}>{s.why}</Txt>
              {s.act ? <Pill text={s.act.text} size={17} height={48} bg={i ? '#FFFFFF' : look.tomatoDeep} color={i ? look.text : '#FFFFFF'} edge={i ? look.edge : undefined} style={styles.act} icon={i ? undefined : <Phone size={18} color="#FFFFFF" strokeWidth={2.2} />} onPress={s.act.go} /> : null}
            </View>
          </View>
        ))}
        <Txt c={look.soft}>Nobody from the bank or 1930 asks for an OTP or PIN.</Txt>
      </View>
    </Page>
  );
};

const MARK = '#8E2409';
const styles = StyleSheet.create({
  head: { paddingBottom: 24 },
  headGap: { gap: 8 },
  body: { flexGrow: 1, paddingTop: 18, gap: 18, justifyContent: 'space-between' },
  quote: { paddingTop: 14, paddingBottom: 16, paddingHorizontal: 18, borderRadius: 24, borderTopLeftRadius: 6, backgroundColor: '#F1F5F4', gap: 2 },
  from: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  mark: { backgroundColor: '#FFD9CF', flexShrink: 1 },
  reason: { flexDirection: 'row', gap: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: look.line },
  draft: { padding: 16, borderRadius: 22, backgroundColor: '#E8F7F4', gap: 12 },
  foot: { gap: 4 },
  two: { flexDirection: 'row', gap: 8 },
  real: { alignSelf: 'center', height: 44, justifyContent: 'center', paddingHorizontal: 16 },
  help: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingLeft: 18, paddingRight: 10, borderRadius: 22, backgroundColor: look.tomatoWash },
  steps: { paddingTop: 22, gap: 24 },
  step: { flexDirection: 'row', gap: 14 },
  stepText: { gap: 5 },
  act: { alignSelf: 'flex-start', marginTop: 8 },
});
