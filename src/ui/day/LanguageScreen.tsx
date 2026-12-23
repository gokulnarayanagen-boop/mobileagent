/** The language to talk to Dex in: chosen here, downloaded here, removed here. */
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { LANGS, langOf, type LangId } from '../../language/script';
import { DOWNLOAD_MB, Languages, useLanguages } from '../../language/translate';
import { VoiceIO } from '../../native/NativeBridges';
import { day as look, ink } from './look';
import { Page, Pill, Row, SectionName, Tap, Title, TopLine, Txt } from './parts';

/** Said as people say them, to show what works. */
const TRY: Partial<Record<LangId, string[]>> = {
  te: ['రవికి నేను లేట్ అవుతా అని మెసేజ్ పంపు', 'రేపు ఉదయం 7 గంటలకు అలారం పెట్టు', 'నూడుల్స్ కి 120 ఖర్చు చేశాను', 'నాకు ఎవరు డబ్బులు ఇవ్వాలి?'],
  hi: ['रवि को मैसेज भेजो कि मैं देर से आऊंगा', 'कल सुबह 7 बजे का अलार्म लगाओ', 'नूडल्स पर 120 खर्च किए', 'मुझे किससे पैसे लेने हैं?'],
};

type Listen = 'ready' | 'downloading' | 'missing' | 'unknown';

export const LanguageScreen: React.FC<{ top: number; bottom: number; language?: string; onLanguage: (id: LangId | undefined) => void; onClose: () => void }> = ({ top, bottom, language, onLanguage, onClose }) => {
  const { ready, busy, error } = useLanguages();
  const lang = langOf(language);
  const [listen, setListen] = useState<Listen | null>(null);
  const [voice, setVoice] = useState<boolean | null>(null);
  const has = !!lang && ready.includes(lang.id);

  const check = useCallback(async () => {
    if (!lang) return;
    const [l, voices] = await Promise.all([VoiceIO.speechLanguageState(lang.tag).catch(() => null), VoiceIO.listVoices().catch(() => [])]);
    setListen(l?.state ?? 'unknown');
    setVoice(voices.some(v => v.offline && v.locale.toLowerCase().startsWith(lang.id)));
  }, [lang]);
  useEffect(() => {
    setListen(null);
    setVoice(null);
    check();
    // Back from Android's page for voices.
    const sub = AppState.addEventListener('change', s => s === 'active' && check());
    return () => sub.remove();
  }, [check]);

  const pick = (id: LangId | undefined, i: number, name: string, own: string) => {
    const on = (lang?.id ?? undefined) === id;
    return (
      <Tap key={name} accessibilityRole="radio" accessibilityState={{ checked: on }} label={name} onPress={() => onLanguage(id)} style={[styles.pick, i === LANGS.length && styles.last]}>
        <Txt w="semi" s={19} l={27} style={styles.fill}>{own}</Txt>
        {own !== name ? <Txt s={15} c={look.quiet}>{name}</Txt> : null}
        <View style={styles.tick}>{on ? <Check size={20} color={ink} strokeWidth={2.6} /> : null}</View>
      </Tap>
    );
  };

  return (
    <Page
      top={top} bottom={bottom + 24} head={look.you} headStyle={styles.head}
      headContent={
        <View style={styles.headGap}>
          <TopLine onClose={onClose} />
          <Title>Talk in your language</Title>
          <Txt s={16} l={22} c={ink}>Write or speak, and Dex answers in the same language. The buttons and screens stay in English.</Txt>
        </View>
      }>
      <View style={styles.body}>
        {lang ? (
          <View>
            <SectionName>{`${lang.name} on this phone`}</SectionName>
            <Row
              title="Reading and answering"
              sub={has ? 'Ready, works without internet' : busy === lang.id ? 'Downloading. You can leave this page.' : `One download, about ${DOWNLOAD_MB} MB`}
              right={
                has
                  ? <Tap label={`Remove ${lang.name}`} onPress={() => Languages.remove(lang.id)} style={styles.tap}><Txt w="semi" s={15} c={look.quiet}>Remove</Txt></Tap>
                  : <Pill text={busy === lang.id ? 'Wait…' : 'Download'} disabled={!!busy} size={16} height={42} style={styles.pill} onPress={() => Languages.download(lang.id)} />
              }
            />
            <Row
              title="Listening"
              sub={listen === null ? 'Checking' : listen === 'ready' ? 'Ready, works without internet' : listen === 'downloading' ? 'Downloading' : listen === 'missing' ? 'The phone can download it' : `This phone has no ${lang.name} listening. Whisper is used, and makes more mistakes`}
              right={listen === 'missing' ? <Pill text="Download" size={16} height={42} style={styles.pill} onPress={async () => {
                setListen('downloading');
                await VoiceIO.downloadSpeechLanguage(lang.tag).catch(() => false);
              }} /> : <View />}
            />
            <Row
              last
              title="Speaking"
              sub={voice === null ? 'Checking' : voice ? 'Ready, works without internet' : `No ${lang.name} voice yet, so replies are shown but not read out`}
              right={voice === false ? <Pill text="Add a voice" size={16} height={42} style={styles.pill} onPress={() => VoiceIO.addVoices().catch(() => false)} /> : <View />}
            />
            {error ? <Txt s={15} l={20} c={look.tomatoDeep} accessibilityLiveRegion="polite">{error}</Txt> : null}
          </View>
        ) : null}
        {lang && TRY[lang.id] ? (
          <View style={styles.box}>
            <Txt w="semi" s={16}>You can say</Txt>
            {TRY[lang.id]!.map(t => <Txt key={t} s={17} l={26}>{t}</Txt>)}
          </View>
        ) : lang ? <Txt s={15} l={21} c={look.quiet}>{`Telugu and Hindi work best. In ${lang.name}, questions are fine, but short orders like “call Amma” can be misread.`}</Txt> : null}
        <View accessibilityRole="radiogroup">
          <SectionName>Language</SectionName>
          {pick(undefined, 0, 'English', 'English')}
          {LANGS.map((l, i) => pick(l.id, i + 1, l.name, l.own))}
        </View>
        <Txt s={15} l={21} c={look.quiet}>Translated on this phone, so what you write is not sent out for it. It can get words wrong: tap “See in English” under a reply to check. Your messages and reminders keep your own words.</Txt>
      </View>
    </Page>
  );
};

const styles = StyleSheet.create({
  head: { paddingBottom: 18 },
  headGap: { gap: 12 },
  body: { paddingTop: 16, gap: 22 },
  fill: { flex: 1 },
  pick: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderBottomColor: look.line },
  last: { borderBottomWidth: 0 },
  tick: { width: 24, alignItems: 'flex-end' },
  pill: { paddingHorizontal: 18 },
  tap: { height: 44, paddingHorizontal: 8, justifyContent: 'center' },
  box: { gap: 6, padding: 16, borderRadius: 18, backgroundColor: look.blueWash },
});
