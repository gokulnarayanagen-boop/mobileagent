/** The pieces the day screens are made of. */
import React, { useContext, useEffect, useRef } from 'react';
import {
  Keyboard, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View,
  type PressableProps, type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { ArrowLeft, Calendar, ChevronRight, IndianRupee, MessageCircle, Sun, User, X, type LucideIcon } from 'lucide-react-native';
import type { Piece } from '../../day/headline';
import { tallLine } from '../tall';
import { day, face, GUTTER, ink, PAGE, tintOf, type Face } from './look';

interface TxtProps extends TextProps {
  w?: Face;
  /** Size, line height, colour. */
  s?: number;
  l?: number;
  c?: string;
  style?: StyleProp<TextStyle>;
}

export const Txt: React.FC<TxtProps> = ({ w = 'regular', s = 16, l, c = day.text, style, ...rest }) => {
  const own: TextStyle = { fontFamily: face[w], fontSize: s, lineHeight: l ?? Math.round(s * 1.3), color: c, includeFontPadding: false };
  return <Text maxFontSizeMultiplier={1.25} {...rest} style={[own, style, tallLine(own, rest.children)]} />;
};

/** True for what lies under another page. */
export const Covered = React.createContext(false);

/**
 * A box to write in. When one goes away, Android gives the cursor to the next box
 * in the window, even one under this page: so covered boxes are off, and the
 * keyboard closes together with the box that had it.
 */
export const Box: React.FC<TextInputProps & { ref?: React.Ref<React.ComponentRef<typeof TextInput>> }> = ({ editable = true, onFocus, onBlur, ...rest }) => {
  const covered = useContext(Covered);
  const mine = useRef(false);
  useEffect(() => () => {
    if (mine.current) Keyboard.dismiss();
  }, []);
  return (
    <TextInput
      maxFontSizeMultiplier={1.25}
      selectionColor={day.tealDeep}
      placeholderTextColor={day.quiet}
      {...rest}
      editable={editable && !covered}
      onFocus={e => {
        mine.current = true;
        onFocus?.(e);
      }}
      onBlur={e => {
        mine.current = false;
        onBlur?.(e);
      }}
    />
  );
};

/** Anything that can be tapped: dims a little, and says it is a button. */
export const Tap: React.FC<PressableProps & { style?: StyleProp<ViewStyle>; label?: string }> = ({ style, label, disabled, ...rest }) => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel={label}
    disabled={disabled}
    android_ripple={null}
    {...rest}
    style={({ pressed }) => [style, pressed && styles.pressed, disabled && styles.disabled]}
  />
);

/** The big sentence, with its tappable words underlined. */
export const Sentence: React.FC<{ pieces: Piece[]; color?: string; onGo: (to: NonNullable<Piece['to']>) => void }> = ({ pieces, color = ink, onGo }) => (
  <Txt w="head" s={40} l={44} c={color} accessibilityRole="header" style={styles.tight}>
    {pieces.map((p, i) =>
      p.to ? (
        <Text key={i} accessibilityRole="link" suppressHighlighting onPress={() => onGo(p.to!)} style={styles.link}>
          {p.text}
        </Text>
      ) : (
        p.text
      ),
    )}
  </Txt>
);

export const Title: React.FC<{ children: React.ReactNode; color?: string; size?: number }> = ({ children, color = ink, size = 40 }) => (
  <Txt w="head" s={size} l={Math.round(size * 1.08)} c={color} accessibilityRole="header" style={styles.tight}>
    {children}
  </Txt>
);

export const Avatar: React.FC<{ name: string; size?: number }> = ({ name, size = 42 }) => (
  <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: tintOf(name) }]}>
    <Txt w="bold" s={Math.round(size * 0.42)} importantForAccessibility="no">
      {(name.match(/[\p{L}\p{N}]/u)?.[0] ?? '?').toUpperCase()}
    </Txt>
  </View>
);

export const Switch: React.FC<{ on: boolean; onFlip: () => void; label: string; offColor?: string }> = ({ on, onFlip, label, offColor = day.off }) => (
  <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: on }} onPress={onFlip} hitSlop={6} style={styles.switchHit}>
    <View style={[styles.switchTrack, { backgroundColor: on ? day.tealDeep : offColor, alignItems: on ? 'flex-end' : 'flex-start' }]}>
      <View style={styles.switchKnob} />
    </View>
  </Pressable>
);

/** A full-width pill button. */
export const Pill: React.FC<{
  text: string; onPress: () => void; bg?: string; color?: string; height?: number; size?: number; icon?: React.ReactNode; edge?: string; disabled?: boolean; style?: StyleProp<ViewStyle>; label?: string;
}> = ({ text, onPress, bg = ink, color = '#FFFFFF', height = 52, size = 18, icon, edge, disabled, style, label }) => (
  <Tap
    label={label ?? text}
    disabled={disabled}
    onPress={onPress}
    style={[styles.pill, { minHeight: height, borderRadius: height / 2, backgroundColor: bg }, edge ? { borderWidth: 2, borderColor: edge } : null, style]}>
    {icon}
    <Txt w="bold" s={size} c={color} numberOfLines={1}>
      {text}
    </Txt>
  </Tap>
);

export const RoundButton: React.FC<{ label: string; onPress: () => void; bg?: string; children: React.ReactNode; size?: number; style?: StyleProp<ViewStyle> }> = ({ label, onPress, bg = ink, children, size = 44, style }) => (
  <Tap label={label} onPress={onPress} style={[styles.center, { width: size, height: size, borderRadius: size / 2, backgroundColor: bg }, style]}>
    {children}
  </Tap>
);

/** A row that opens something. */
export const Row: React.FC<{ title: string; sub?: string; value?: string; onPress?: () => void; last?: boolean; right?: React.ReactNode; icon?: React.ReactNode }> = ({ title, sub, value, onPress, last, right, icon }) => {
  const inside = (
    <>
      {icon}
      <View style={styles.flex}>
        <Txt w="semi" s={18} l={23}>{title}</Txt>
        {sub ? <Txt s={15} l={19} c={day.quiet}>{sub}</Txt> : null}
      </View>
      {value ? <Txt c={day.quiet} numberOfLines={1} style={styles.value}>{value}</Txt> : null}
      {right ?? (onPress ? <ChevronRight size={18} color={day.quiet} strokeWidth={2.2} /> : null)}
    </>
  );
  const box = [styles.row, last && styles.rowLast];
  return onPress ? <Tap label={[title, sub, value].filter(Boolean).join(', ')} onPress={onPress} style={box}>{inside}</Tap> : <View style={box}>{inside}</View>;
};

/** A row with its own switch; the words open something when there is more to see. */
export const SwitchRow: React.FC<{ title: string; sub?: string; on: boolean; onFlip: () => void; onPress?: () => void; last?: boolean }> = ({ title, sub, on, onFlip, onPress, last }) => {
  const words = (
    <>
      <Txt w="semi" s={18} l={23}>{title}</Txt>
      {sub ? <Txt s={15} l={19} c={day.quiet}>{sub}</Txt> : null}
    </>
  );
  return (
    <View style={[styles.row, last && styles.rowLast]}>
      {onPress ? <Tap label={[title, sub].filter(Boolean).join(', ')} onPress={onPress} style={[styles.flex, styles.words]}>{words}</Tap> : <View style={styles.flex}>{words}</View>}
      <Switch on={on} onFlip={onFlip} label={title} />
    </View>
  );
};

export const SectionName: React.FC<{ children: string }> = ({ children }) => (
  <Txt w="bold" l={21} c={day.tealInk} accessibilityRole="header">{children}</Txt>
);

/** Two or three choices side by side, one picked. */
export function Segments<T extends string | number>({ options, value, onPick, label }: { options: Array<{ value: T; name: string }>; value: T; onPick: (v: T) => void; label: string }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.segments}>
      {options.map(o => {
        const on = o.value === value;
        return (
          <Tap key={String(o.value)} accessibilityRole="radio" accessibilityState={{ checked: on }} label={o.name} onPress={() => onPick(o.value)} style={[styles.center, styles.segment, on && { backgroundColor: ink }]}>
            <Txt w="semi" s={17} c={on ? '#FFFFFF' : ink} numberOfLines={1}>{o.name}</Txt>
          </Tap>
        );
      })}
    </View>
  );
}

/** The top line of a page opened over the tabs: back or close, and one more place to go. */
export const TopLine: React.FC<{ onClose: () => void; color?: string; close?: boolean; right?: { text: string; onPress: () => void; icon?: React.ReactNode; bg?: string; color?: string } }> = ({ onClose, color = ink, close, right }) => (
  <View style={styles.topLine}>
    <Tap label={close ? 'Close' : 'Back'} onPress={onClose} style={[styles.center, styles.back]}>
      {close ? <X size={26} color={color} strokeWidth={2.2} /> : <ArrowLeft size={26} color={color} strokeWidth={2.2} />}
    </Tap>
    {right ? (
      <Tap label={right.text} onPress={right.onPress} style={[styles.topPill, { backgroundColor: right.bg ?? ink }]}>
        {right.icon}
        <Txt w="semi" c={right.color ?? '#FFFFFF'}>{right.text}</Txt>
      </Tap>
    ) : null}
  </View>
);

/** A page: a coloured head that fills the top, and the rest below it. */
export const Page: React.FC<{
  head: string; headContent: React.ReactNode; children: React.ReactNode; top: number; bottom?: number; bg?: string; light?: boolean; scroll?: boolean; headStyle?: StyleProp<ViewStyle>; behindHead?: React.ReactNode; refreshControl?: React.ComponentProps<typeof ScrollView>['refreshControl']; scrollRef?: React.RefObject<ScrollView | null>;
}> = ({ head, headContent, children, top, bottom = 16, bg = day.bg, light, scroll = true, headStyle, behindHead, refreshControl, scrollRef }) => {
  const header = (
    <View style={[styles.head, { backgroundColor: head, paddingTop: top + 16 }, headStyle]}>
      {behindHead}
      <View style={styles.column}>{headContent}</View>
    </View>
  );
  return (
    <View style={[styles.flex, { backgroundColor: bg }]}>
      <StatusBar barStyle={light ? 'light-content' : 'dark-content'} translucent backgroundColor="transparent" />
      {scroll ? (
        <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={[styles.grow, { paddingBottom: bottom }]} refreshControl={refreshControl}>
          {header}
          <View style={[styles.column, styles.body, styles.grow]}>{children}</View>
        </ScrollView>
      ) : (
        <>
          {header}
          <View style={[styles.column, styles.body, styles.flex, { paddingBottom: bottom }]}>{children}</View>
        </>
      )}
      {/* The clock and battery stay readable when the page scrolls under them. */}
      <View pointerEvents="none" style={[styles.statusBar, { height: top, backgroundColor: head }]} />
    </View>
  );
};

/** The top of a page opened over the tabs: its name, and a way out. */
export const PageTop: React.FC<{ title: string; onClose: () => void; color?: string }> = ({ title, onClose, color = ink }) => (
  <View style={styles.pageTop}>
    <View style={styles.flex}><Title color={color}>{title}</Title></View>
    <Tap label="Close" onPress={onClose} style={[styles.center, styles.close]}>
      <X size={26} color={color} strokeWidth={2.2} />
    </Tap>
  </View>
);

export const YouButton: React.FC<{ onPress: () => void; bg?: string; color?: string }> = ({ onPress, bg = ink, color = '#FFFFFF' }) => (
  <RoundButton label="You and settings" onPress={onPress} bg={bg}>
    <User size={22} color={color} strokeWidth={2} />
  </RoundButton>
);

export type Tab = 'today' | 'people' | 'ask' | 'money' | 'plans';

const TABS: Array<{ id: Exclude<Tab, 'ask'>; name: string; Icon: LucideIcon; fill: string }> = [
  { id: 'today', name: 'Today', Icon: Sun, fill: day.money },
  { id: 'people', name: 'People', Icon: MessageCircle, fill: day.people },
  { id: 'money', name: 'Money', Icon: IndianRupee, fill: 'none' },
  { id: 'plans', name: 'Plans', Icon: Calendar, fill: day.plans },
];

/** Dex itself: the dark button in the middle. */
export const Orb: React.FC<{ size?: number; bg?: string }> = ({ size = 62, bg = ink }) => (
  <View style={[styles.center, { width: size, height: size, borderRadius: size / 2, backgroundColor: bg }]}>
    <View style={{ width: size * 0.48, height: size * 0.48, borderRadius: size * 0.24, backgroundColor: day.today }}>
      <View style={{ position: 'absolute', left: size * 0.1, top: size * 0.08, width: size * 0.16, height: size * 0.16, borderRadius: size * 0.08, backgroundColor: '#E6FFFA' }} />
    </View>
  </View>
);

export const BottomBar: React.FC<{ tab: Tab; bottom: number; dark?: boolean; waiting?: number; check?: number; onTab: (t: Tab) => void; onHoldAsk?: () => void }> = ({ tab, bottom, dark, waiting = 0, check = 0, onTab, onHoldAsk }) => {
  const item = ({ id, name, Icon, fill }: (typeof TABS)[number]) => {
    const on = tab === id;
    const dot = id === 'people' ? waiting : id === 'money' ? check : 0;
    const color = dark ? (on ? '#FFFFFF' : '#A9B6C0') : on ? ink : day.quiet;
    return (
      <Pressable
        key={id}
        accessibilityRole="tab"
        accessibilityState={{ selected: on }}
        accessibilityLabel={dot ? `${name}, ${dot} ${id === 'money' ? 'to check' : 'waiting'}` : name}
        onPress={() => onTab(id)}
        style={styles.tab}>
        <View>
          <Icon size={25} color={color} strokeWidth={on ? 2.4 : 2} fill={on && !dark ? fill : 'none'} />
          {dot > 0 && !on ? <View style={[styles.dot, dark && { borderColor: '#0B1015' }]} /> : null}
        </View>
        <Txt w={on ? 'extra' : 'semi'} s={14} l={17} c={color}>{name}</Txt>
      </Pressable>
    );
  };
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(bottom, 8), backgroundColor: dark ? '#0B1015' : day.bg, borderTopColor: dark ? '#26313D' : day.navLine }]}>
      <View style={styles.barRow}>
        {TABS.slice(0, 2).map(item)}
        <Tap label="Ask Dex" onPress={() => onTab('ask')} onLongPress={onHoldAsk} style={styles.tab}>
          <Orb size={60} bg={dark ? '#0F3F3A' : ink} />
        </Tap>
        {TABS.slice(2).map(item)}
      </View>
    </View>
  );
};

export const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  grow: { flexGrow: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.62 },
  disabled: { opacity: 0.4 },
  tight: { letterSpacing: -0.4 },
  link: { textDecorationLine: 'underline' },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  switchHit: { width: 60, height: 44, justifyContent: 'center' },
  switchTrack: { width: 60, height: 34, padding: 4, borderRadius: 17 },
  switchKnob: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#FFFFFF' },
  pill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: day.line },
  rowLast: { borderBottomWidth: 0 },
  words: { minHeight: 44, justifyContent: 'center' },
  segments: { flexDirection: 'row', padding: 3, borderRadius: 25, backgroundColor: day.you },
  segment: { flex: 1, height: 44, borderRadius: 22, paddingHorizontal: 4 },
  topLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  back: { width: 44, height: 44, marginLeft: -10 },
  topPill: { height: 44, paddingHorizontal: 18, borderRadius: 22, flexDirection: 'row', alignItems: 'center', gap: 8 },
  value: { flexShrink: 1, maxWidth: '46%', textAlign: 'right' },
  statusBar: { position: 'absolute', left: 0, right: 0, top: 0 },
  head: { overflow: 'hidden', paddingHorizontal: GUTTER, paddingBottom: 20 },
  column: { width: '100%', maxWidth: PAGE, alignSelf: 'center' },
  body: { paddingHorizontal: GUTTER },
  pageTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  close: { width: 44, height: 44, marginRight: -10 },
  bar: { borderTopWidth: 1, paddingTop: 6, paddingHorizontal: 8 },
  barRow: { flexDirection: 'row', alignItems: 'center', width: '100%', maxWidth: PAGE, alignSelf: 'center' },
  tab: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 3 },
  dot: { position: 'absolute', right: -3, top: -2, width: 11, height: 11, borderRadius: 6, borderWidth: 2, borderColor: '#FFFFFF', backgroundColor: day.tomato },
});
