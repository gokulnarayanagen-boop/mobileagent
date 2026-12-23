import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  FlatList,
  type GestureResponderEvent,
  Linking,
  Modal,
  PanResponder,
  StyleSheet,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ExternalLink, type LucideIcon, MessageCircle, Share2, X } from 'lucide-react-native';
import { PhoneFiles } from '../../native/PhoneFiles';
import { webPicture } from '../../web/webPicture';
import { Text } from '../Text';
import { usePreview } from './Thumb';

/** One picture to look at: on this phone (`path`), or on the web (`web`). */
export interface ViewPhoto {
  title: string;
  note?: string;
  path?: string;
  web?: string;
  /** The web page it is from. */
  link?: string;
  /** Found on this phone: what is said about it stays here. */
  stays?: boolean;
}

let show: ((photos: ViewPhoto[], index: number) => void) | null = null;

/** Opens the full-screen view. False when no screen can show it now. */
export function showPhotos(photos: ViewPhoto[], index = 0): boolean {
  if (!show || !photos.length) return false;
  show(photos, index);
  return true;
}

const MOST = 4;
const spread = (e: GestureResponderEvent): number => {
  const [a, b] = e.nativeEvent.touches;
  return a && b ? Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) : 0;
};

/** Pinch or tap twice to zoom, drag to move around; one tap hides the buttons. */
const ZoomPhoto: React.FC<{ photo: ViewPhoto; width: number; height: number; onZoom: (on: boolean) => void; onTap: () => void }> = ({ photo, width, height, onZoom, onTap }) => {
  const small = usePreview(photo.path, 2048);
  const uri = photo.web ?? small;
  const [failed, setFailed] = useState(false);
  const scale = useRef(new Animated.Value(1)).current;
  const move = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const call = useRef({ onZoom, onTap });
  call.current = { onZoom, onTap };

  const pan = useMemo(() => {
    const at = { scale: 1, x: 0, y: 0 };
    let from = { ...at, spread: 0 };
    let last = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const put = (s: number, x: number, y: number) => {
      at.scale = Math.min(MOST, Math.max(1, s));
      const far = { x: ((at.scale - 1) * width) / 2, y: ((at.scale - 1) * height) / 2 };
      at.x = Math.min(far.x, Math.max(-far.x, x));
      at.y = Math.min(far.y, Math.max(-far.y, y));
      scale.setValue(at.scale);
      move.setValue({ x: at.x, y: at.y });
    };
    const pinch = (wide: number) => {
      from = { ...at, spread: wide };
      call.current.onZoom(true);
    };
    const settle = () => {
      if (at.scale < 1.05) put(1, 0, 0);
      call.current.onZoom(at.scale > 1);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => at.scale > 1,
      // Or a slow swipe never reaches the list. Zoomed in, the list is off anyway.
      onShouldBlockNativeResponder: () => false,
      // Swiping to the next picture wins, unless this one is zoomed in. The Modal around
      // this asks for the touch when a second finger lands: that one is a pinch, so no.
      onPanResponderTerminationRequest: e => at.scale === 1 && !from.spread && !(e.nativeEvent.touches?.length > 1),
      onPanResponderGrant: () => {
        from = { ...at, spread: 0 };
      },
      onPanResponderStart: e => {
        const wide = spread(e);
        if (wide) pinch(wide);
      },
      onPanResponderMove: (e, g) => {
        const wide = spread(e);
        if (wide && !from.spread) pinch(wide);
        if (wide) put((from.scale * wide) / from.spread, from.x, from.y);
        else if (at.scale > 1 && !from.spread) put(at.scale, from.x + g.dx, from.y + g.dy);
      },
      onPanResponderRelease: (_e, g) => {
        const pinched = from.spread > 0;
        from.spread = 0;
        if (pinched || Math.abs(g.dx) > 8 || Math.abs(g.dy) > 8) return settle();
        const now = Date.now();
        if (now - last < 280) {
          if (timer) clearTimeout(timer);
          last = 0;
          put(at.scale > 1 ? 1 : 2.5, 0, 0);
          call.current.onZoom(at.scale > 1);
          return;
        }
        last = now;
        timer = setTimeout(() => call.current.onTap(), 290);
      },
      onPanResponderTerminate: () => {
        from.spread = 0;
        settle();
      },
    });
  }, [width, height, scale, move]);

  return (
    <View style={[styles.page, { width, height }]} {...pan.panHandlers}>
      {uri && !failed ? (
        <Animated.Image
          accessible
          accessibilityLabel={`${photo.title}${photo.note ? `, ${photo.note}` : ''}`}
          source={photo.web ? webPicture(photo.web) : { uri }}
          resizeMode="contain"
          onError={() => setFailed(true)}
          style={{ width, height, transform: [{ translateX: move.x }, { translateY: move.y }, { scale }] }}
        />
      ) : uri === '' || failed ? (
        <Text style={styles.gone}>{photo.web ? 'This picture couldn’t be loaded. Check the internet.' : 'This picture couldn’t be opened. It may have been moved or deleted.'}</Text>
      ) : (
        <ActivityIndicator color="#FFFFFF" />
      )}
    </View>
  );
};

/** The full-screen view itself: one on the chat screen, opened from any picture with showPhotos(). */
export const PhotoViewer: React.FC<{ onAsk: (path: string, name: string, stays: boolean) => void }> = ({ onAsk }) => {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [open, setOpen] = useState<{ photos: ViewPhoto[]; index: number } | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const [bars, setBars] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const mine = (photos: ViewPhoto[], index: number) => {
      setZoomed(false);
      setBars(true);
      setBusy(null);
      setOpen({ photos, index: Math.min(Math.max(index, 0), photos.length - 1) });
    };
    show = mine;
    return () => {
      if (show === mine) show = null;
    };
  }, []);

  const close = () => setOpen(null);
  if (!open) return null;
  const photo = open.photos[open.index];

  /** The file to hand over: the one on the phone, or a web picture fetched for this. */
  const withFile = async (what: string, go: (path: string) => unknown) => {
    if (busy) return;
    setBusy(what);
    try {
      await go(photo.path ?? (await PhoneFiles.fetchPicture(photo.web!)));
    } catch (e) {
      Alert.alert('That didn’t work', (e as Error)?.message ?? 'Try again.');
    } finally {
      setBusy(null);
    }
  };

  const buttons: Array<{ label: string; icon: LucideIcon; press: () => void }> = [
    { label: 'Share', icon: Share2, press: () => withFile('Share', path => PhoneFiles.share(path)) },
    {
      label: 'Ask Dex',
      icon: MessageCircle,
      press: () =>
        withFile('Ask Dex', path => {
          close();
          onAsk(path, photo.title, !!photo.stays);
        }),
    },
  ];
  if (photo.link) buttons.push({ label: 'Open page', icon: ExternalLink, press: () => Linking.openURL(photo.link!).catch(() => {}) });
  else if (photo.stays) buttons.push({ label: 'Gallery', icon: ExternalLink, press: () => withFile('Gallery', path => PhoneFiles.open(path)) });

  return (
    <Modal visible transparent={false} animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      <View style={styles.screen}>
        <FlatList
          horizontal
          pagingEnabled
          data={open.photos}
          initialScrollIndex={open.index}
          keyExtractor={(p, i) => `${p.path ?? p.web}_${i}`}
          getItemLayout={(_d, i) => ({ length: width, offset: width * i, index: i })}
          scrollEnabled={!zoomed && open.photos.length > 1}
          showsHorizontalScrollIndicator={false}
          initialNumToRender={1}
          maxToRenderPerBatch={2}
          windowSize={3}
          onMomentumScrollEnd={e => {
            const index = Math.round(e.nativeEvent.contentOffset.x / width);
            setOpen(o => (o && index !== o.index && o.photos[index] ? { ...o, index } : o));
          }}
          renderItem={({ item }) => <ZoomPhoto photo={item} width={width} height={height} onZoom={setZoomed} onTap={() => setBars(b => !b)} />}
        />
        {bars ? (
          <>
            <View style={[styles.top, { paddingTop: insets.top + 6 }]}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" style={styles.round} onPress={close}>
                <X size={22} color="#FFFFFF" />
              </TouchableOpacity>
              <View style={styles.titles}>
                <Text style={styles.title} numberOfLines={1}>
                  {photo.title}
                </Text>
                {photo.note || open.photos.length > 1 ? (
                  <Text style={styles.note} numberOfLines={1}>
                    {[photo.note, open.photos.length > 1 ? `${open.index + 1} of ${open.photos.length}` : ''].filter(Boolean).join(' · ')}
                  </Text>
                ) : null}
              </View>
            </View>
            <View style={[styles.bottom, { paddingBottom: insets.bottom + 12 }]}>
              {buttons.map(b => (
                <TouchableOpacity key={b.label} accessibilityRole="button" accessibilityLabel={b.label} disabled={!!busy} activeOpacity={0.75} style={styles.button} onPress={b.press}>
                  {busy === b.label ? <ActivityIndicator size="small" color="#FFFFFF" /> : <b.icon size={18} color="#FFFFFF" />}
                  <Text style={styles.label}>{b.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </>
        ) : null}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000000' },
  page: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  gone: { color: '#D7DEDC', fontSize: 15, lineHeight: 22, textAlign: 'center', paddingHorizontal: 40 },
  top: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingBottom: 8, backgroundColor: 'rgba(0,0,0,0.55)' },
  round: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  titles: { flex: 1, paddingRight: 14 },
  title: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  note: { color: '#C4CDCA', fontSize: 12.5, marginTop: 1 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', justifyContent: 'center', gap: 10, paddingTop: 12, paddingHorizontal: 12, backgroundColor: 'rgba(0,0,0,0.55)' },
  button: { height: 48, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 17, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.16)' },
  label: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
});
