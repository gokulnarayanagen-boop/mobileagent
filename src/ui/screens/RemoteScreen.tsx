/**
 * The other device's screen, live, to touch from here: a tap, a long press or a
 * swipe on the picture happens there. The pictures are kept nowhere.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, type GestureResponderEvent, Image, Modal, StatusBar, StyleSheet, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, Circle, CornerDownLeft, Keyboard as KeyboardIcon, type LucideIcon, Square, Volume1, Volume2, X } from 'lucide-react-native';
import { DexMesh, type LinkedDevice, type MeshShot, type MeshTouch } from '../../mesh/DexMesh';
import { linkedTokenKey } from '../../mesh/LinkedDevices';
import { fitIn, isOffline, type Spot, touchOf, whyNot } from '../../mesh/remote';
import { NetSecrets } from '../../native/NetSecrets';
import { backInModal, KeyboardPad } from '../components/KeyboardPad';
import { Text, TextInput } from '../Text';

const wait = (ms: number) => new Promise<void>(done => setTimeout(() => done(), ms));
/** These don't get better by asking again: the user has to do something first. */
const ENDS = new Set(['not_allowed', 'no_access', 'too_old', 'stopped', 'asleep', 'removed']);

export const RemoteScreen: React.FC<{ device: LinkedDevice; onClose: () => void }> = ({ device, onClose }) => {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const wide = width > height;
  const { name, url, id } = device;

  const [pics, setPics] = useState<[string, string]>(['', '']);
  const [front, setFront] = useState<0 | 1>(0);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [space, setSpace] = useState({ w: 0, h: 0 });
  const [trouble, setTrouble] = useState<{ text: string; button?: string } | null>(null);
  const [hint, setHint] = useState('');
  const [live, setLive] = useState(false);
  const [run, setRun] = useState(0);
  const [typing, setTyping] = useState(false);
  const [words, setWords] = useState('');
  const [mark, setMark] = useState<{ x: number; y: number } | null>(null);

  const key = useRef('');
  const frontRef = useRef<0 | 1>(0);
  /** Goes on once the new picture is drawn, so the old one never blinks away. */
  const drawn = useRef<(() => void) | null>(null);
  const hurry = useRef<(() => void) | null>(null);

  useEffect(() => {
    let on = true;
    const show = async (shot: MeshShot) => {
      const back = frontRef.current === 0 ? 1 : 0;
      const ready = new Promise<void>(done => {
        drawn.current = done;
      });
      setSize(s => (s.w === shot.width && s.h === shot.height ? s : { w: shot.width, h: shot.height }));
      setPics(p => (back === 0 ? [shot.image!, p[1]] : [p[0], shot.image!]));
      await Promise.race([ready, wait(700)]);
      if (!on) return;
      frontRef.current = back;
      setFront(back);
    };
    const go = async () => {
      key.current = (await NetSecrets.getSecret(linkedTokenKey(id)).catch(() => null)) ?? '';
      let start = true;
      let last = '';
      let missed = 0;
      while (on) {
        if (AppState.currentState !== 'active') {
          await wait(400);
          continue;
        }
        const began = Date.now();
        let shot: MeshShot | null = null;
        let problem = '';
        try {
          if (!key.current || !url) throw new Error('unreachable');
          shot = await DexMesh.screenOf(url, key.current, { start, last, side: 1280 });
        } catch (e) {
          problem = (e as Error)?.message ?? '';
        }
        if (!on) return;
        if (shot && (shot.status === 200 || shot.status === 204)) {
          start = false;
          missed = 0;
          last = shot.id;
          setTrouble(null);
          setLive(true);
          setHint(shot.locked ? `${name} is locked. Swipe up to open it; a PIN has to be typed on it.` : shot.dark ? 'All black? Banks and films hide their screen. Touches still work.' : '');
          if (shot.image) await show(shot);
        } else if (shot && (ENDS.has(shot.error ?? '') || shot.status === 401 || shot.status === 404)) {
          setLive(false);
          setTrouble({
            text: whyNot(shot.status, shot.error, name),
            button: shot.error === 'asleep' ? 'Turn its screen on' : shot.error === 'stopped' ? 'Start again' : 'Try again',
          });
          return;
        } else {
          missed += 1;
          // One lost picture is nothing; a few in a row are worth a word.
          if (missed >= 3) {
            setLive(false);
            setTrouble({ text: !shot && isOffline(problem) ? whyNot(0, undefined, name) : whyNot(500, undefined, name) });
          }
          await wait(missed >= 3 ? 2500 : 400);
          if (missed >= 3) start = true;
          continue;
        }
        // The other device itself gives about three pictures a second.
        const rest = 120 - (Date.now() - began);
        if (rest > 0) await Promise.race([wait(rest), new Promise<void>(done => { hurry.current = done; })]);
      }
    };
    setTrouble(null);
    go();
    return () => {
      on = false;
    };
  }, [id, name, run, url]);

  const send = useCallback(
    async (touch: MeshTouch) => {
      try {
        const res = await DexMesh.touch(url, key.current, touch);
        if (res.error === 'no_box') setHint('Tap a box to type in on the picture first.');
        else if (res.error && res.error !== 'not_done') setHint(whyNot(res.status, res.error, name));
        return !res.error;
      } catch {
        setHint(whyNot(0, undefined, name));
        return false;
      } finally {
        hurry.current?.();
      }
    },
    [name, url],
  );

  const box = fitIn(space, size);
  const track = useRef<Spot[]>([]);
  const spot = (e: GestureResponderEvent): Spot => ({ x: e.nativeEvent.locationX, y: e.nativeEvent.locationY, t: Date.now() });
  const fade = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (fade.current) clearTimeout(fade.current);
  }, []);
  const lifted = (e: GestureResponderEvent) => {
    track.current.push(spot(e));
    const touch = touchOf(track.current, box);
    track.current = [];
    if (!touch || !live) return setMark(null);
    if (fade.current) clearTimeout(fade.current);
    fade.current = setTimeout(() => setMark(null), 260);
    send(touch);
  };

  const put = async () => {
    if (words && (await send({ text: words }))) setWords('');
  };
  const buttons: Array<{ label: string; icon: LucideIcon; press: () => void; on?: boolean }> = [
    { label: 'Back', icon: ChevronLeft, press: () => send({ key: 'back' }) },
    { label: 'Home', icon: Circle, press: () => send({ key: 'home' }) },
    { label: 'Apps', icon: Square, press: () => send({ key: 'recents' }) },
    { label: 'Quieter', icon: Volume1, press: () => send({ key: 'quieter' }) },
    { label: 'Louder', icon: Volume2, press: () => send({ key: 'louder' }) },
    { label: 'Type', icon: KeyboardIcon, press: () => setTyping(t => !t), on: typing },
  ];
  const sideways = !wide && size.w > size.h;

  return (
    <Modal visible transparent={false} animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={backInModal(onClose)}>
      <StatusBar barStyle="light-content" />
      <KeyboardPad style={[styles.screen, { paddingTop: wide ? 4 : insets.top, paddingBottom: wide ? 4 : insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}>
        <View style={[styles.fill, wide && styles.across]}>
          <View style={styles.fill}>
            {wide ? null : (
              <View style={styles.top}>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" style={styles.round} onPress={onClose}>
                  <X size={22} color="#FFFFFF" />
                </TouchableOpacity>
                <Text style={styles.title} numberOfLines={1}>{name}</Text>
                {live ? (
                  <View style={styles.live}>
                    <View style={styles.dot} />
                    <Text style={styles.liveText}>Live</Text>
                  </View>
                ) : null}
              </View>
            )}
            <View
              style={styles.stage}
              accessible
              accessibilityLabel={live ? `The screen of ${name}. Tap or swipe on it.` : `The screen of ${name} is not shown yet`}
              onLayout={e => setSpace({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
              onStartShouldSetResponder={() => live}
              onMoveShouldSetResponder={() => live}
              onResponderTerminationRequest={() => false}
              onResponderGrant={e => {
                const s = spot(e);
                track.current = [s];
                setMark({ x: s.x, y: s.y });
              }}
              onResponderMove={e => {
                const s = spot(e);
                track.current.push(s);
                setMark({ x: s.x, y: s.y });
              }}
              onResponderRelease={lifted}
              onResponderTerminate={() => {
                track.current = [];
                setMark(null);
              }}>
              {([0, 1] as const).map(i =>
                pics[i] && box.w ? (
                  <View key={i} style={[styles.picture, styles.pointless, { left: box.x, top: box.y, width: box.w, height: box.h, zIndex: front === i ? 2 : 1 }]}>
                    <Image source={{ uri: pics[i] }} fadeDuration={0} resizeMode="stretch" onLoad={() => drawn.current?.()} onError={() => drawn.current?.()} style={styles.whole} />
                  </View>
                ) : null,
              )}
              {trouble ? (
                <View style={styles.over}>
                  <Text style={styles.why}>{trouble.text}</Text>
                  {trouble.button ? (
                    <TouchableOpacity accessibilityRole="button" activeOpacity={0.8} style={styles.again} onPress={() => setRun(r => r + 1)}>
                      <Text style={styles.againText}>{trouble.button}</Text>
                    </TouchableOpacity>
                  ) : (
                    <ActivityIndicator color="#FFFFFF" />
                  )}
                </View>
              ) : !live ? (
                <View style={[styles.over, styles.pointless]}>
                  <ActivityIndicator color="#FFFFFF" />
                  <Text style={styles.why}>Opening the screen of {name}…</Text>
                </View>
              ) : null}
              {mark ? <View style={[styles.mark, styles.pointless, { left: mark.x - 22, top: mark.y - 22 }]} /> : null}
            </View>
            {typing ? (
              <View style={styles.typing}>
                <TextInput
                  style={styles.input}
                  value={words}
                  onChangeText={setWords}
                  autoFocus
                  placeholder="Words for the box you tapped there"
                  placeholderTextColor="#9AA7A3"
                  returnKeyType="send"
                  submitBehavior="submit"
                  onSubmitEditing={put}
                  accessibilityLabel={`Type on ${name}`}
                />
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Put the words on ${name}`} disabled={!words} style={[styles.put, !words && styles.off]} onPress={put}>
                  <Text style={styles.label}>Put</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Press Enter on ${name}`} style={styles.put} onPress={() => send({ key: 'enter' })}>
                  <CornerDownLeft size={20} color="#FFFFFF" />
                </TouchableOpacity>
              </View>
            ) : null}
            {hint || (live && sideways) ? <Text style={styles.hint} accessibilityLiveRegion="polite">{hint || 'Turn your phone sideways for a bigger picture.'}</Text> : null}
          </View>
          <View style={[styles.buttons, wide && styles.column, wide && { paddingTop: insets.top }]}>
            {wide ? (
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" style={styles.button} onPress={onClose}>
                <X size={20} color="#FFFFFF" />
              </TouchableOpacity>
            ) : null}
            {buttons.map(b => (
              <TouchableOpacity key={b.label} accessibilityRole="button" accessibilityLabel={`${b.label} on ${name}`} accessibilityState={{ disabled: !live, selected: b.on }} disabled={!live} activeOpacity={0.7} style={[styles.button, b.on && styles.buttonOn, !live && styles.off]} onPress={b.press}>
                <b.icon size={21} color="#FFFFFF" />
                <Text style={styles.label} numberOfLines={1}>{b.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </KeyboardPad>
    </Modal>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0B100F' },
  fill: { flex: 1 },
  across: { flexDirection: 'row' },
  top: { height: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, gap: 4 },
  round: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
  live: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 12 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#FF6B4E' },
  liveText: { color: '#E8EEEC', fontSize: 13.5 },
  stage: { flex: 1, overflow: 'hidden' },
  picture: { position: 'absolute' },
  whole: { width: '100%', height: '100%' },
  pointless: { pointerEvents: 'none' },
  over: { ...StyleSheet.absoluteFillObject, zIndex: 3, alignItems: 'center', justifyContent: 'center', gap: 18, paddingHorizontal: 34, backgroundColor: 'rgba(11,16,15,0.82)' },
  why: { color: '#FFFFFF', fontSize: 16.5, lineHeight: 24, textAlign: 'center' },
  again: { height: 50, paddingHorizontal: 26, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0B7D70' },
  againText: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
  mark: { position: 'absolute', zIndex: 4, width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.28)', borderWidth: 2, borderColor: 'rgba(255,255,255,0.8)' },
  hint: { color: '#C9D3D0', fontSize: 14, lineHeight: 19, textAlign: 'center', paddingHorizontal: 20, paddingVertical: 8 },
  buttons: { flexDirection: 'row', height: 74, justifyContent: 'space-between', paddingHorizontal: 8, paddingVertical: 8, gap: 4 },
  column: { flexDirection: 'column', width: 88, justifyContent: 'center', paddingVertical: 2, height: 'auto' },
  button: { flexGrow: 1, flexShrink: 1, flexBasis: 0, maxHeight: 62, minHeight: 44, alignItems: 'center', justifyContent: 'center', gap: 3, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.09)' },
  buttonOn: { backgroundColor: 'rgba(255,255,255,0.26)' },
  off: { opacity: 0.4 },
  label: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '500' },
  typing: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 8 },
  input: { flex: 1, height: 50, borderRadius: 14, paddingHorizontal: 14, color: '#FFFFFF', fontSize: 16, backgroundColor: 'rgba(255,255,255,0.12)' },
  put: { minWidth: 54, height: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, backgroundColor: 'rgba(255,255,255,0.18)' },
});
