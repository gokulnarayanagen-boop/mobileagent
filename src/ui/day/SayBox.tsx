/** A white box to type in or talk to: the round button is a microphone while it is empty. */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, StyleSheet, type TextInput, View, type StyleProp, type ViewStyle } from 'react-native';
import { Check, Mic, Search, Square } from 'lucide-react-native';
import type { VoiceSettings } from '../../types/ui';
import { startListening, type ListenSession } from '../../voice/VoiceService';
import { day as look, face, ink } from './look';
import { Box, styles as base, Tap, Txt } from './parts';

export type SayPhase = 'idle' | 'starting' | 'listening' | 'writing';

export interface Say {
  phase: SayPhase;
  heard: string;
  level: number;
  error: string;
  start: () => void;
  /** Stop and use what was said. */
  finish: () => void;
  cancel: () => void;
}

/** One spoken request, or (long) a note that keeps going through pauses. */
export function useSay(voice: VoiceSettings, onText: (text: string) => void, long = false): Say {
  const [phase, setPhase] = useState<SayPhase>('idle');
  const [heard, setHeard] = useState('');
  const [level, setLevel] = useState(0);
  const [error, setError] = useState('');
  const session = useRef<ListenSession | null>(null);
  const turn = useRef(0);
  const done = useRef(onText);
  done.current = onText;

  const cancel = useCallback(() => {
    turn.current += 1;
    session.current?.cancel();
    session.current = null;
    setPhase('idle');
    setHeard('');
  }, []);

  const start = useCallback(async () => {
    const mine = ++turn.current;
    const live = () => mine === turn.current;
    session.current?.cancel();
    session.current = null;
    setError('');
    setHeard('');
    setPhase('starting');
    const s = await startListening(
      voice,
      {
        onState: st => {
          if (!live()) return;
          if (st === 'listening') setPhase('listening');
          else if (st === 'transcribing') setPhase('writing');
          else if (st === 'idle') setPhase('idle');
        },
        onLevel: l => live() && setLevel(l),
        onPartial: t => live() && setHeard(t),
        onFinal: text => {
          if (!live()) return;
          session.current = null;
          setPhase('idle');
          setHeard('');
          if (text.trim()) done.current(text.trim());
        },
        onError: message => {
          if (!live()) return;
          session.current = null;
          setPhase('idle');
          setError(message);
        },
      },
      long ? { longNote: true } : {},
    );
    if (live()) session.current = s;
    else s.cancel();
  }, [long, voice]);

  const finish = useCallback(() => session.current?.finish(), []);

  useEffect(() => () => {
    turn.current += 1;
    session.current?.cancel();
  }, []);

  return { phase, heard, level, error, start, finish, cancel };
}

interface SayBoxProps {
  value: string;
  onChange: (t: string) => void;
  /** Typed text, or what was said. */
  onSubmit: (text: string, spoken: boolean) => void;
  placeholder: string;
  /** Read out for the box. */
  label: string;
  micLabel: string;
  addLabel?: string;
  search?: boolean;
  voice: VoiceSettings;
  size?: number;
  style?: StyleProp<ViewStyle>;
  autoFocus?: boolean;
  /** A new object each time the keyboard should come up. */
  focus?: object;
}

export const SayBox: React.FC<SayBoxProps> = ({ value, onChange, onSubmit, placeholder, label, micLabel, addLabel = 'Add', search, voice, size = 18, style, autoFocus, focus }) => {
  const box = useRef<React.ComponentRef<typeof TextInput>>(null);
  useEffect(() => {
    if (!focus) return;
    // The page is still coming up; when Dex itself is only starting, the first try is too early.
    let up = false;
    const shown = Keyboard.addListener('keyboardDidShow', () => { up = true; });
    const tries = [350, 900, 1600, 2600].map((ms, i) =>
      setTimeout(() => {
        if (up || Keyboard.isVisible()) return;
        if (i) box.current?.blur();
        box.current?.focus();
      }, ms),
    );
    return () => {
      shown.remove();
      tries.forEach(clearTimeout);
    };
  }, [focus]);
  const say = useSay(voice, text => onSubmit(text, true));
  const typed = value.trim();
  const talking = say.phase !== 'idle';
  const submit = () => typed && onSubmit(typed, false);
  const button = search ? look.today : ink;
  const icon = search ? ink : '#FFFFFF';
  return (
    <View style={style}>
      <View style={styles.wrap}>
        {talking ? (
          <View style={[styles.box, styles.talk]} accessibilityLiveRegion="polite">
            <Txt s={size} c={say.heard ? look.text : look.quiet} numberOfLines={1} ellipsizeMode="head">
              {say.heard || (say.phase === 'writing' ? 'One moment' : 'Listening')}
            </Txt>
          </View>
        ) : (
          <Box
            ref={box}
            accessibilityLabel={label}
            autoFocus={autoFocus}
            value={value}
            onChangeText={onChange}
            onSubmitEditing={submit}
            returnKeyType={search ? 'search' : 'done'}
            blurOnSubmit={!!search}
            placeholder={placeholder}
            maxLength={400}
            style={[styles.box, { fontSize: size }]}
          />
        )}
        <Tap
          label={talking ? 'Done talking' : typed ? addLabel : micLabel}
          onPress={() => (say.phase === 'listening' ? say.finish() : talking ? say.cancel() : typed ? submit() : say.start())}
          style={[base.center, styles.button, { backgroundColor: say.phase === 'listening' ? look.tomato : button }]}>
          {say.phase === 'listening' ? (
            <Square size={16} color="#FFFFFF" fill="#FFFFFF" />
          ) : talking ? (
            <ActivityIndicator size="small" color={icon} />
          ) : typed ? (
            search ? <Search size={21} color={icon} strokeWidth={2.4} /> : <Check size={22} color={icon} strokeWidth={2.6} />
          ) : (
            <Mic size={21} color={icon} strokeWidth={2.2} />
          )}
        </Tap>
      </View>
      {say.error ? <Txt s={15} l={20} w="semi" c={search ? '#FFFFFF' : look.tomatoDeep} style={styles.error}>{say.error}</Txt> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { height: 54, justifyContent: 'center' },
  box: { height: 54, paddingLeft: 20, paddingRight: 62, paddingVertical: 0, borderRadius: 27, backgroundColor: '#FFFFFF', color: look.text, fontFamily: face.regular, includeFontPadding: false },
  talk: { justifyContent: 'center' },
  button: { position: 'absolute', right: 5, top: 5, width: 44, height: 44, borderRadius: 22 },
  error: { paddingTop: 8, paddingHorizontal: 4 },
});
