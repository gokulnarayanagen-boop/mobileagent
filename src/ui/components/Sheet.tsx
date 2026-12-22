/**
 * Midnight building blocks for every bottom sheet: the sheet itself,
 * section labels, grouped lists with inset dividers, list rows and a
 * segmented control.
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { ChevronRight, type LucideIcon, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radii, shadows, tints, type TintName } from '../theme';
import { Text } from '../Text';
import { backInModal } from './KeyboardPad';

interface BottomSheetProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  /** Take (almost) the full height instead of sizing to content. */
  tall?: boolean;
  /** Pinned under the scroll area, e.g. a composer. */
  footer?: React.ReactNode;
  headerRight?: React.ReactNode;
  scroll?: boolean;
  contentGap?: number;
  scrollRef?: React.RefObject<ScrollView | null>;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  visible,
  title,
  subtitle,
  onClose,
  children,
  tall = false,
  footer,
  headerRight,
  scroll = true,
  contentGap = 18,
  scrollRef,
}) => {
  const insets = useSafeAreaInsets();
  const [mounted, setMounted] = useState(visible);
  const fade = useRef(new Animated.Value(0)).current;
  const lift = useRef(new Animated.Value(60)).current;
  const screenH = Dimensions.get('window').height;

  useEffect(() => {
    if (visible) {
      setMounted(true);
      fade.setValue(0);
      lift.setValue(60);
      Animated.parallel([
        Animated.timing(fade, {
          toValue: 1,
          duration: 200,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.spring(lift, {
          toValue: 0,
          damping: 22,
          stiffness: 230,
          mass: 0.9,
          useNativeDriver: true,
        }),
      ]).start();
    } else if (mounted) {
      Animated.parallel([
        Animated.timing(fade, {
          toValue: 0,
          duration: 160,
          useNativeDriver: true,
        }),
        Animated.timing(lift, {
          toValue: 80,
          duration: 180,
          easing: Easing.in(Easing.quad),
          useNativeDriver: true,
        }),
      ]).start(() => setMounted(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  if (!mounted) return null;

  const body = scroll ? (
    <ScrollView
      ref={scrollRef}
      style={tall ? styles.flexOne : styles.scrollShrink}
      contentContainerStyle={[styles.content, { gap: contentGap }]}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}>
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.content, tall && styles.flexOne, { gap: contentGap }]}>
      {children}
    </View>
  );

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={backInModal(onClose)}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: fade }]}>
        <Pressable
          accessibilityLabel="Close"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
      </Animated.View>
      <KeyboardAvoidingView
        style={styles.kav}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        pointerEvents="box-none">
        <Animated.View
          style={[
            styles.sheet,
            {
              maxHeight: screenH - insets.top - 12,
              paddingBottom: Math.max(insets.bottom, 12) + 12,
              opacity: fade,
              transform: [{ translateY: lift }],
            },
            tall && { height: screenH - insets.top - 12 },
          ]}>
          <View style={styles.handleRow}>
            <View style={styles.handle} />
          </View>
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={styles.title} numberOfLines={1}>
                {title}
              </Text>
              {subtitle ? (
                <Text style={styles.subtitle} numberOfLines={2}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
            {headerRight}
            <TouchableOpacity
              accessibilityLabel="Close"
              style={styles.closeBtn}
              onPress={onClose}>
              <X size={18} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>
          {body}
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

export const SectionLabel: React.FC<{ children: React.ReactNode; right?: React.ReactNode }> = ({
  children,
  right,
}) => (
  <View style={styles.sectionRow}>
    <Text style={styles.sectionLabel}>{children}</Text>
    {right}
  </View>
);

export const Section: React.FC<{
  label?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}> = ({ label, right, children, style }) => (
  <View style={[styles.section, style]}>
    {label ? <SectionLabel right={right}>{label}</SectionLabel> : null}
    {children}
  </View>
);

/** A rounded group; dividers are inset to line up with the row text. */
export const ListGroup: React.FC<{
  children: React.ReactNode;
  inset?: number;
  style?: StyleProp<ViewStyle>;
}> = ({ children, inset = 66, style }) => {
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={[styles.group, style]}>
      {items.map((child, i) => (
        <React.Fragment key={i}>
          {i > 0 ? <View style={[styles.divider, { marginLeft: inset }]} /> : null}
          {child}
        </React.Fragment>
      ))}
    </View>
  );
};

interface ListRowProps {
  title: string;
  subtitle?: string;
  subtitleColor?: string;
  icon?: LucideIcon;
  tint?: TintName;
  right?: React.ReactNode;
  onPress?: () => void;
  chevron?: boolean;
  accessibilityLabel?: string;
  titleStyle?: StyleProp<any>;
  disabled?: boolean;
  alignTop?: boolean;
}

export const ListRow: React.FC<ListRowProps> = ({
  title,
  subtitle,
  subtitleColor,
  icon: Icon,
  tint = 'teal',
  right,
  onPress,
  chevron,
  accessibilityLabel,
  titleStyle,
  disabled,
  alignTop,
}) => {
  const inner = (
    <View style={[styles.row, alignTop && styles.rowTop, disabled && styles.rowDisabled]}>
      {Icon ? (
        <View style={[styles.rowIcon, { backgroundColor: tints[tint].bg }]}>
          <Icon size={19} color={tints[tint].fg} strokeWidth={2} />
        </View>
      ) : null}
      <View style={styles.rowText}>
        <Text style={[styles.rowTitle, titleStyle]} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text
            style={[styles.rowSub, subtitleColor ? { color: subtitleColor } : null]}
            numberOfLines={3}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
      {chevron ? <ChevronRight size={18} color={colors.textMuted} /> : null}
    </View>
  );
  if (!onPress) return inner;
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      activeOpacity={0.72}
      disabled={disabled}
      onPress={onPress}>
      {inner}
    </TouchableOpacity>
  );
};

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  height = 44,
}: {
  options: Array<{ id: T; label: string; icon?: LucideIcon }>;
  value: T;
  onChange: (id: T) => void;
  height?: number;
}) {
  return (
    <View style={[styles.segment, { height, borderRadius: height / 2 }]}>
      {options.map(opt => {
        const active = opt.id === value;
        const Icon = opt.icon;
        return (
          <TouchableOpacity
            key={opt.id}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            activeOpacity={0.8}
            style={[
              styles.segmentItem,
              { borderRadius: (height - 6) / 2 },
              active && styles.segmentItemActive,
            ]}
            onPress={() => onChange(opt.id)}>
            {Icon && active ? <Icon size={14} color={colors.accentBright} /> : null}
            <Text
              style={[styles.segmentText, active && styles.segmentTextActive]}
              numberOfLines={1}>
              {opt.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/** A draggable track with a thumb; also adjustable with accessibility actions. */
export const SliderBar: React.FC<{
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  accessibilityLabel: string;
  formatValue?: (value: number) => string;
}> = ({ value, min, max, step, onChange, accessibilityLabel, formatValue }) => {
  const [width, setWidth] = useState(0);
  const pct = max > min ? Math.max(0, Math.min(1, (value - min) / (max - min))) : 0;
  const clampRound = (v: number) =>
    Number(Math.max(min, Math.min(max, Math.round((v - min) / step) * step + min)).toFixed(4));
  const fromX = (x: number) => {
    if (width <= 0) return;
    const ratio = Math.max(0, Math.min(1, x / width));
    const next = clampRound(min + ratio * (max - min));
    if (next !== value) onChange(next);
  };
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ text: formatValue ? formatValue(value) : String(value) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={e =>
        onChange(clampRound(value + (e.nativeEvent.actionName === 'increment' ? step : -step)))
      }
      style={styles.sliderArea}
      onLayout={e => setWidth(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={e => fromX(e.nativeEvent.locationX)}
      onResponderMove={e => fromX(e.nativeEvent.locationX)}>
      <View pointerEvents="none" style={styles.sliderTrack}>
        <View style={[styles.sliderFill, { width: `${pct * 100}%` }]} />
      </View>
      <View
        pointerEvents="none"
        style={[styles.sliderThumb, { left: Math.max(0, Math.min(width - 24, pct * width - 12)) }]}
      />
    </View>
  );
};

/** Small pill used for statuses like "Ready" or "Not set up yet". */
export const StatusPill: React.FC<{
  label: string;
  tone: 'success' | 'warning' | 'danger' | 'accent' | 'muted';
  icon?: LucideIcon;
  dot?: boolean;
}> = ({ label, tone, icon: Icon, dot }) => {
  const look =
    tone === 'success'
      ? { bg: colors.statusLiveSoft, fg: tints.green.fg }
      : tone === 'warning'
      ? { bg: colors.statusWarnSoft, fg: colors.statusWarn }
      : tone === 'danger'
      ? { bg: colors.statusDangerSoft, fg: colors.statusDanger }
      : tone === 'accent'
      ? { bg: colors.accentSoft, fg: colors.accentBright }
      : { bg: 'rgba(166, 217, 209, 0.12)', fg: colors.textSecondary };
  return (
    <View style={[styles.pill, { backgroundColor: look.bg }]}>
      {Icon ? <Icon size={12} color={look.fg} strokeWidth={2.5} /> : null}
      {dot ? <View style={[styles.pillDot, { backgroundColor: look.fg }]} /> : null}
      <Text style={[styles.pillText, { color: look.fg }]}>{label}</Text>
    </View>
  );
};

export const SmallButton: React.FC<{
  label: string;
  onPress: () => void;
  tone?: 'accent' | 'warning' | 'danger' | 'neutral' | 'solid';
  icon?: LucideIcon;
  accessibilityLabel?: string;
  disabled?: boolean;
}> = ({ label, onPress, tone = 'neutral', icon: Icon, accessibilityLabel, disabled }) => {
  const look =
    tone === 'solid'
      ? { bg: colors.accent, border: colors.accent, fg: colors.onAccent }
      : tone === 'accent'
      ? { bg: 'transparent', border: colors.accentBorder, fg: colors.accentBright }
      : tone === 'warning'
      ? { bg: 'transparent', border: 'rgba(251, 191, 36, 0.40)', fg: colors.statusWarn }
      : tone === 'danger'
      ? { bg: 'transparent', border: 'rgba(251, 113, 133, 0.40)', fg: tints.rose.fg }
      : { bg: colors.surfaceRaised, border: colors.border, fg: colors.textPrimary };
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      disabled={disabled}
      activeOpacity={0.8}
      style={[
        styles.smallBtn,
        { backgroundColor: look.bg, borderColor: look.border },
        disabled && styles.rowDisabled,
      ]}
      onPress={onPress}>
      {Icon ? <Icon size={15} color={look.fg} strokeWidth={2.2} /> : null}
      <Text style={[styles.smallBtnText, { color: look.fg }]}>{label}</Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  flexOne: {
    flex: 1,
  },
  sliderArea: {
    height: 36,
    justifyContent: 'center',
  },
  sliderTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    backgroundColor: colors.track,
  },
  sliderFill: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.accent,
  },
  sliderThumb: {
    position: 'absolute',
    top: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    boxShadow: '0px 1px 4px rgba(0, 0, 0, 0.35)',
  },
  scrollShrink: {
    flexGrow: 0,
  },
  backdrop: {
    backgroundColor: colors.backdrop,
  },
  kav: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.bgElevated,
    borderTopLeftRadius: radii.sheet,
    borderTopRightRadius: radii.sheet,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.border,
    paddingTop: 8,
    ...shadows.sheet,
  },
  handleRow: {
    height: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.handle,
  },
  header: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 12,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '700',
    letterSpacing: -0.4,
    color: colors.textPrimary,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.textMuted,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  content: {
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  section: {
    gap: 8,
  },
  sectionRow: {
    minHeight: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    color: colors.textMuted,
  },
  group: {
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingVertical: 4,
  },
  divider: {
    height: 1,
    marginRight: 14,
    backgroundColor: colors.borderSubtle,
  },
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  rowTop: {
    alignItems: 'flex-start',
  },
  rowDisabled: {
    opacity: 0.5,
  },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rowTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  rowSub: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.textMuted,
  },
  segment: {
    flexDirection: 'row',
    padding: 3,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRecessed,
  },
  segmentItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  segmentItemActive: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.surfaceRaised,
  },
  segmentText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  segmentTextActive: {
    fontWeight: '700',
    color: colors.textPrimary,
  },
  pill: {
    height: 26,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    borderRadius: 13,
  },
  pillDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  pillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  smallBtn: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  smallBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
