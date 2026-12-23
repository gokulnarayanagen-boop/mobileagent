import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, type GestureResponderEvent, Modal, PanResponder, StatusBar, StyleSheet, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowUp, CircleDot, CornerUpLeft, CornerUpRight, type LucideIcon, MapPin, Maximize, Minus, MoveUpLeft, MoveUpRight, Navigation, Plus, RotateCw, Undo2, X } from 'lucide-react-native';
import { sayKm } from '../../web/distance';
import { type Look, lookAt, type MapView, moved, type TurnIcon, type Way } from '../../web/route';
import { card as colors, radii } from '../theme';
import { Text } from '../Text';
import { ActionButton } from './ActionButton';
import { linkFor, openMaps, pointsOf, WayPills } from './mapParts';
import { MapPicture } from './MapPicture';

let show: ((view: MapView, how: Way['how']) => void) | null = null;

/** Opens the big map. */
export const showMap = (view: MapView, how: Way['how'] = 'car'): void => show?.(view, how);

const ICONS: Record<TurnIcon, LucideIcon> = {
  start: CircleDot, straight: ArrowUp, left: CornerUpLeft, right: CornerUpRight, slight_left: MoveUpLeft, slight_right: MoveUpRight, uturn: Undo2, roundabout: RotateCw, end: MapPin,
};

const fingers = (e: GestureResponderEvent) => {
  const [a, b] = e.nativeEvent.touches;
  return a && b ? { x: (a.pageX + b.pageX) / 2, y: (a.pageY + b.pageY) / 2, wide: Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) } : null;
};

/** The big map: drag, pinch, or tap twice to come nearer; the turns below it. One on the chat screen. */
export const MapScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [open, setOpen] = useState<MapView | null>(null);
  const [how, setHow] = useState<Way['how']>('car');
  const [turn, setTurn] = useState<number | null>(null);
  const [look, setLook] = useState<Look | null>(null);

  const way = open?.ways.find(w => w.how === how) ?? open?.ways[0];
  const mapHeight = Math.round(way ? height * 0.54 : height - 190 - insets.bottom);
  const size = useRef({ width, mapHeight, look });
  size.current = { width, mapHeight, look };
  const wholeWay = useCallback(
    (v: MapView, tall: number) => {
      const fit = lookAt(pointsOf(v), width, tall - insets.top - 40, 46, v.ways.length || v.from ? 17 : 15);
      // The buttons on top cover a part of it.
      return moved(fit, width, tall, 0, (insets.top + 40) / 2);
    },
    [width, insets.top],
  );

  useEffect(() => {
    const mine = (view: MapView, first: Way['how']) => {
      setOpen(view);
      setHow(view.ways.some(w => w.how === first) ? first : (view.ways[0]?.how ?? 'car'));
      setTurn(null);
      setLook(null);
    };
    show = mine;
    return () => {
      if (show === mine) show = null;
    };
  }, []);
  useEffect(() => {
    if (open) setLook(wholeWay(open, mapHeight));
  }, [open, wholeWay, mapHeight]);

  const hands = useMemo(() => {
    let from: { look: Look; x: number; y: number; wide: number } | null = null;
    let frame = 0;
    let last = 0;
    const start = (e: GestureResponderEvent) => {
      const two = fingers(e);
      const now = size.current.look;
      if (now) from = { look: now, x: two?.x ?? e.nativeEvent.pageX, y: two?.y ?? e.nativeEvent.pageY, wide: two?.wide ?? 0 };
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: start,
      // A second finger, or one lifted: go on from what is seen now.
      onPanResponderStart: start,
      onPanResponderEnd: () => {
        from = null;
      },
      onPanResponderMove: e => {
        const two = fingers(e);
        if (!from || !!two !== from.wide > 0) return start(e);
        const [x, y] = [two?.x ?? e.nativeEvent.pageX, two?.y ?? e.nativeEvent.pageY];
        const { width: w, mapHeight: h } = size.current;
        const next = moved(from.look, w, h, x - from.x, y - from.y, two ? two.wide / from.wide : 1, from.x, from.y);
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => setLook(next));
      },
      onPanResponderRelease: (e, g) => {
        from = null;
        if (Math.hypot(g.dx, g.dy) > 8) return;
        const now = Date.now();
        if (now - last < 300) {
          const { width: w, mapHeight: h, look: at } = size.current;
          if (at) setLook(moved(at, w, h, 0, 0, 2, e.nativeEvent.pageX, e.nativeEvent.pageY));
          last = 0;
        } else last = now;
      },
    });
  }, []);

  if (!open) return null;
  const close = () => setOpen(null);
  const zoom = (by: number) => setLook(at => at && moved(at, width, mapHeight, 0, 0, by));
  const turns = way?.turns ?? [];
  const goes = /\/dir\//.test(open.link);
  const buttons: Array<{ label: string; icon: LucideIcon; press: () => void }> = [
    { label: 'Come nearer', icon: Plus, press: () => zoom(2) },
    { label: 'Go farther', icon: Minus, press: () => zoom(0.5) },
    { label: 'Show the whole way', icon: Maximize, press: () => { setTurn(null); setLook(wholeWay(open, mapHeight)); } },
  ];

  return (
    <Modal visible animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      {/* The map is light, also at night. */}
      <StatusBar barStyle="dark-content" />
      <View style={styles.screen}>
        <View style={{ height: mapHeight, width }}>
          <View style={StyleSheet.absoluteFill} {...hands.panHandlers} accessible accessibilityLabel={`Map of ${open.from ? `the way from ${open.from.name} to ` : ''}${open.to.name}`}>
            {look ? <MapPicture look={look} width={width} height={mapHeight} ways={open.ways} how={way?.how} from={open.from} to={open.to} at={turn === null ? null : turns[turn]} /> : null}
          </View>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" style={[styles.round, styles.close, { top: insets.top + 10 }]} onPress={close}>
            <X size={22} color={colors.textPrimary} />
          </TouchableOpacity>
          <View style={[styles.side, { top: insets.top + 10 }]}>
            {buttons.map(b => (
              <TouchableOpacity key={b.label} accessibilityRole="button" accessibilityLabel={b.label} style={styles.round} onPress={b.press}>
                <b.icon size={21} color={colors.textPrimary} />
              </TouchableOpacity>
            ))}
          </View>
        </View>
        <View style={styles.sheet}>
          <Text style={styles.title} numberOfLines={2}>{open.from ? `${open.from.name} to ${open.to.name}` : open.to.name}</Text>
          {open.ways.length ? (
            <WayPills ways={open.ways} how={way!.how} onPick={h => { setHow(h); setTurn(null); }} />
          ) : (
            <Text style={styles.area} numberOfLines={2}>{open.to.area}</Text>
          )}
          {turns.length ? (
            <FlatList
              style={styles.flex}
              data={turns}
              keyExtractor={(_t, i) => `${way!.how}${i}`}
              contentContainerStyle={styles.list}
              renderItem={({ item, index }) => {
                const Icon = ICONS[item.icon] ?? ArrowUp;
                const on = index === turn;
                return (
                  <TouchableOpacity
                    key={`${on}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.text}${item.km > 0.02 ? `, then ${sayKm(item.km)}` : ''}. Show it on the map`}
                    activeOpacity={0.75}
                    style={[styles.turn, on && styles.turnOn]}
                    onPress={() => {
                      setTurn(index);
                      setLook(lookAt([item], width, mapHeight, 0, 16.5));
                    }}>
                    <Icon size={21} color={item.icon === 'end' ? '#D9381E' : colors.accentBright} />
                    <View style={styles.flex}>
                      <Text style={styles.turnText}>{item.text}</Text>
                      {item.km > 0.02 ? <Text style={styles.turnKm}>{`Go ${sayKm(item.km)}`}</Text> : null}
                    </View>
                  </TouchableOpacity>
                );
              }}
            />
          ) : null}
          <View style={{ paddingBottom: insets.bottom + 12 }}>
            <ActionButton onCard label={goes ? 'Start in Google Maps' : 'Open in Google Maps'} icon={<Navigation size={18} color="#FFFFFF" />} onPress={() => openMaps(linkFor(open, way?.how ?? how))} />
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  round: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', elevation: 4 },
  close: { position: 'absolute', left: 12 },
  side: { position: 'absolute', right: 12, gap: 10 },
  sheet: { flex: 1, gap: 12, paddingHorizontal: 16, paddingTop: 14, backgroundColor: colors.surface },
  title: { color: colors.textPrimary, fontSize: 18, fontWeight: '700' },
  area: { color: colors.textMuted, fontSize: 14 },
  flex: { flex: 1 },
  list: { paddingBottom: 6 },
  turn: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 10, paddingVertical: 8, borderRadius: radii.md, backgroundColor: colors.surface },
  turnOn: { backgroundColor: colors.accentSofter },
  turnText: { color: colors.textPrimary, fontSize: 15.5 },
  turnKm: { color: colors.textMuted, fontSize: 13 },
});
