import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, type GestureResponderEvent, Modal, PanResponder, ScrollView, StatusBar, StyleSheet, TouchableOpacity, useWindowDimensions, Vibration, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowUp, CircleDot, CornerUpLeft, CornerUpRight, type LucideIcon, MapPin, Maximize, Minus, MoveUpLeft, MoveUpRight, Navigation, Plus, RotateCw, Undo2, X } from 'lucide-react-native';
import { logOutgoing } from '../../activity/ActivityLog';
import { forMaps, mapsLink, placeAt, sayKm, straightKm, waysBetween } from '../../web/distance';
import { type Look, lookAt, type MapPoint, type MapView, moved, pointAt, spotOn, type TurnIcon, type Way } from '../../web/route';
import { card as colors, radii } from '../theme';
import { Text } from '../Text';
import { ActionButton } from './ActionButton';
import { linkFor, openMaps, pointsOf, WayPills } from './mapParts';
import { MapPicture } from './MapPicture';

type At = { lat: number; lng: number };
let show: ((view: MapView, how: Way['how'], pin?: At) => void) | null = null;

/** Opens the big map, with a pin when one was dropped on the small one. */
export const showMap = (view: MapView, how: Way['how'] = 'car', pin?: At): void => show?.(view, how, pin);

const HOLD_MS = 450;
/** What this pin is called until the map has told, or when it has no name for it. */
const NO_NAME = 'Your pin';

const ICONS: Record<TurnIcon, LucideIcon> = {
  start: CircleDot, straight: ArrowUp, left: CornerUpLeft, right: CornerUpRight, slight_left: MoveUpLeft, slight_right: MoveUpRight, uturn: Undo2, roundabout: RotateCw, end: MapPin,
};

const fingers = (e: GestureResponderEvent) => {
  const [a, b] = e.nativeEvent.touches;
  return a && b ? { x: (a.pageX + b.pageX) / 2, y: (a.pageY + b.pageY) / 2, wide: Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) } : null;
};

/** The big map: drag, pinch, or tap twice to come nearer; press and hold to drop a pin. The turns below it. One on the chat screen. */
export const MapScreen: React.FC<{ online?: boolean }> = ({ online = true }) => {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [open, setOpen] = useState<MapView | null>(null);
  const [how, setHow] = useState<Way['how']>('car');
  const [turn, setTurn] = useState<number | null>(null);
  const [look, setLook] = useState<Look | null>(null);
  const [pin, setPin] = useState<(MapPoint & { asking?: boolean }) | null>(null);
  const [finding, setFinding] = useState('');
  const [trouble, setTrouble] = useState('');
  /** Which pin the answers are for: a slow one for an older pin is dropped. */
  const asked = useRef(0);

  const way = open?.ways.find(w => w.how === how) ?? open?.ways[0];
  const short = Math.round(height * 0.54);
  const mapHeight = way || pin ? short : Math.round(height - 190 - insets.bottom);
  const size = useRef({ width, mapHeight, look, short });
  size.current = { width, mapHeight, look, short };
  const wholeWay = useCallback(
    (v: MapView, tall: number) => {
      const fit = lookAt(pointsOf(v), width, tall - insets.top - 40, 46, v.ways.length || v.from ? 17 : 15);
      // The buttons on top cover a part of it.
      return moved(fit, width, tall, 0, (insets.top + 40) / 2);
    },
    [width, insets.top],
  );

  const noPin = useCallback(() => {
    asked.current += 1;
    setPin(null);
    setFinding('');
    setTrouble('');
  }, []);

  /** A pin where the finger is: its name from the map, unless web search is off. */
  const dropPin = useCallback(
    async (at: At) => {
      asked.current += 1;
      const mine = asked.current;
      setTurn(null);
      setFinding('');
      setTrouble('');
      setPin({ ...at, name: NO_NAME, area: '', pin: true, asking: online });
      if (!online) return;
      const place = await placeAt(at.lat, at.lng).catch(() => null);
      logOutgoing('OpenStreetMap: the name of a point you picked', !!place, place ? undefined : 'no name found');
      if (mine === asked.current) setPin(p => p && { ...p, ...place, asking: false });
    },
    [online],
  );
  const dropRef = useRef(dropPin);
  dropRef.current = dropPin;

  useEffect(() => {
    const mine = (view: MapView, first: Way['how'], at?: At) => {
      noPin();
      setOpen(view);
      setHow(view.ways.some(w => w.how === first) ? first : (view.ways[0]?.how ?? 'car'));
      setTurn(null);
      setLook(null);
      if (at) dropRef.current(at);
    };
    show = mine;
    return () => {
      if (show === mine) show = null;
    };
  }, [noPin]);
  useEffect(() => {
    if (open) setLook(wholeWay(open, size.current.mapHeight));
  }, [open, wholeWay]);

  const hands = useMemo(() => {
    let from: { look: Look; x: number; y: number; wide: number } | null = null;
    let frame = 0;
    let last = 0;
    let holding: ReturnType<typeof setTimeout> | null = null;
    /** Two fingers were there: lifting them is no tap. */
    let noTap = false;
    /** The pin is there already, with the finger still down. */
    let dropped = false;
    const letGo = () => {
      if (holding) clearTimeout(holding);
      holding = null;
    };
    const hold = (left: number, top: number) => {
      letGo();
      holding = setTimeout(() => {
        const { width: w, mapHeight: h, look: now, short: low } = size.current;
        if (!now) return;
        dropped = true;
        from = null;
        Vibration.vibrate(20);
        const at = pointAt(now, w, h, left, top);
        // The map gets shorter for what is said about the pin: nothing on it moves, but the pin stays in sight.
        const still = moved(now, w, low, 0, (h - low) / 2);
        const spot = spotOn(still, w, low, at.lat, at.lng);
        setLook(moved(still, w, low, 0, Math.min(0, low - 40 - spot.top)));
        dropRef.current(at);
      }, HOLD_MS);
    };
    const start = (e: GestureResponderEvent) => {
      const two = fingers(e);
      if (two) {
        letGo();
        noTap = true;
      }
      const now = size.current.look;
      if (now) from = { look: now, x: two?.x ?? e.nativeEvent.pageX, y: two?.y ?? e.nativeEvent.pageY, wide: two?.wide ?? 0 };
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: e => {
        noTap = dropped = false;
        start(e);
        if (!fingers(e)) hold(e.nativeEvent.pageX, e.nativeEvent.pageY);
      },
      // A second finger, or one lifted: go on from what is seen now.
      onPanResponderStart: start,
      onPanResponderEnd: () => {
        from = null;
      },
      onPanResponderTerminate: letGo,
      onPanResponderMove: (e, g) => {
        if (dropped) return;
        if (Math.hypot(g.dx, g.dy) > 8) letGo();
        else if (holding) return;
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
        letGo();
        if (noTap || dropped || Math.hypot(g.dx, g.dy) > 8) return;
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
  const close = () => {
    noPin();
    setOpen(null);
  };
  /** The way to the pin or from it, drawn on this map. */
  const go = async (label: string, a: MapPoint, b: MapPoint) => {
    asked.current += 1;
    const mine = asked.current;
    setFinding(label);
    setTrouble('');
    const ways = await waysBetween(a, b);
    logOutgoing(`Road route (OSRM): ${a.name} to ${b.name}`, ways.length > 0, ways.length ? undefined : 'no way found');
    if (mine !== asked.current) return;
    setFinding('');
    if (!ways.length) return setTrouble('I couldn’t find the way. Check the internet, or use Google Maps.');
    setPin(null);
    setHow(ways[0].how);
    setOpen({ from: a, to: b, ways, link: mapsLink(forMaps(b), forMaps(a)) });
  };
  const zoom = (by: number) => setLook(at => at && moved(at, width, mapHeight, 0, 0, by));
  const turns = way?.turns ?? [];
  const goes = /\/dir\//.test(open.link);
  const buttons: Array<{ label: string; icon: LucideIcon; press: () => void }> = [
    { label: 'Come nearer', icon: Plus, press: () => zoom(2) },
    { label: 'Go farther', icon: Minus, press: () => zoom(0.5) },
    { label: 'Show the whole way', icon: Maximize, press: () => { setTurn(null); setLook(wholeWay(open, mapHeight)); } },
  ];

  /** What a pin is, how far, and the way to it or from it. */
  const pinSheet = (p: MapPoint & { asking?: boolean }) => {
    const mine: MapPoint = { name: p.name, area: p.area, lat: p.lat, lng: p.lng, pin: true };
    const first = open.from ?? open.to;
    const far = (open.from ? [open.from, open.to] : [open.to]).map(e => `${sayKm(straightKm(p, e))} from ${e.name}`);
    const rows: Array<{ label: string; icon: LucideIcon; press: () => void }> = [
      ...(online
        ? [
            { label: `From ${first.name} to this pin`, icon: MapPin, press: () => go('to', first, mine) },
            { label: `From this pin to ${open.to.name}`, icon: CircleDot, press: () => go('from', mine, open.to) },
          ]
        : []),
      { label: 'Take me to this pin in Google Maps', icon: Navigation, press: () => openMaps(mapsLink(forMaps(mine), null)) },
    ];
    return (
      <ScrollView style={styles.flex} contentContainerStyle={[styles.pinSheet, { paddingBottom: insets.bottom + 12 }]}>
        <View style={styles.pinHead}>
          <View style={styles.flex}>
            <Text style={styles.title} numberOfLines={2}>{p.asking ? 'Looking up this place' : p.name}</Text>
            {p.area ? <Text style={styles.area} numberOfLines={2}>{p.area}</Text> : null}
            <Text style={styles.area}>{`${far.join(', ')}, in a straight line`}</Text>
          </View>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Remove the pin" style={styles.small} onPress={noPin}>
            <X size={20} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
        {trouble ? <Text style={styles.trouble}>{trouble}</Text> : null}
        {rows.map((r, i) => (
          <TouchableOpacity key={r.label} accessibilityRole="button" accessibilityLabel={r.label} disabled={!!finding} activeOpacity={0.75} style={[styles.turn, styles.row]} onPress={r.press}>
            {finding && finding === ['to', 'from'][i] ? <ActivityIndicator size="small" color={colors.accentBright} /> : <r.icon size={21} color={colors.accentBright} />}
            <Text style={[styles.turnText, styles.flex]} numberOfLines={2}>{r.label}</Text>
          </TouchableOpacity>
        ))}
        {online ? null : <Text style={styles.area}>Web search is turned off, so Dex can’t look up its name or the way.</Text>}
      </ScrollView>
    );
  };

  return (
    <Modal visible animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={pin ? noPin : close}>
      {/* The map is light, also at night. */}
      <StatusBar barStyle="dark-content" />
      <View style={styles.screen}>
        <View style={{ height: mapHeight, width }}>
          <View style={StyleSheet.absoluteFill} {...hands.panHandlers} accessible accessibilityLabel={`Map of ${open.from ? `the way from ${open.from.name} to ` : ''}${open.to.name}`}>
            {look ? <MapPicture look={look} width={width} height={mapHeight} ways={open.ways} how={way?.how} from={open.from} to={open.to} at={turn === null ? null : turns[turn]} pin={pin} /> : null}
          </View>
          {pin ? null : (
            <View style={styles.hint} pointerEvents="none">
              <Text style={styles.hintText}>Press and hold to drop a pin</Text>
            </View>
          )}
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
        {pin ? pinSheet(pin) : (
        <View style={styles.sheet}>
          <Text style={styles.title} numberOfLines={2}>{open.from ? `${open.from.name} to ${open.to.name.replace(/^Near /, 'near ')}` : open.to.name}</Text>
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
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  round: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF', elevation: 4 },
  close: { position: 'absolute', left: 12 },
  side: { position: 'absolute', right: 12, gap: 10 },
  hint: { position: 'absolute', left: 12, bottom: 12, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.92)' },
  hintText: { color: colors.textSecondary, fontSize: 13 },
  pinSheet: { gap: 8, paddingHorizontal: 16, paddingTop: 14 },
  pinHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingBottom: 4 },
  small: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginTop: -8, marginRight: -10 },
  row: { borderWidth: 1, borderColor: colors.border },
  trouble: { color: colors.statusDanger, fontSize: 14 },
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
