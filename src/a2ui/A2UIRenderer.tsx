import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  Linking,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Bell,
  CalendarClock,
  CalendarDays,
  Check,
  ChevronRight,
  Clock,
  Code2,
  FileText,
  Film,
  Image as ImageIcon,
  IndianRupee,
  Link2,
  ListChecks,
  type LucideIcon,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquare,
  Minus,
  Music,
  Phone,
  Plus,
  Smartphone,
  Sparkles,
} from 'lucide-react-native';
import { ActionButton } from '../ui/components/ActionButton';
import { IconChip } from '../ui/components/IconChip';
import { PhotoRow, type RowPhoto, viewOf } from '../ui/components/PhotoRow';
import { showPhotos } from '../ui/components/PhotoViewer';
import { RouteMap } from '../ui/components/RouteMap';
import { Thumb } from '../ui/components/Thumb';
import { ToggleSwitch } from '../ui/components/ToggleSwitch';
import {
  card as colors,
  cardTints as tints,
  radii,
  spacing,
  type TintName,
  typography,
} from '../ui/theme';
import type { MapView } from '../web/route';
import { webPicture } from '../web/webPicture';
import { getByPointer, resolveValue } from './engine';
import type {
  A2UIActionBinding,
  A2UIComponentNode,
  A2UISurface,
  A2UIUserAction,
} from './types';
import { Text, TextInput } from '../ui/Text';

interface A2UISurfaceViewProps {
  surface: A2UISurface;
  onAction: (action: A2UIUserAction) => void;
  onDataChange: (surfaceId: string, path: string, value: unknown) => void;
  showInspectorToggle?: boolean;
}

interface A2UISliderRowProps {
  label: string;
  current: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (nextVal: number) => void;
}

const A2UISliderRow: React.FC<A2UISliderRowProps> = ({
  label,
  current,
  min,
  max,
  step,
  unit,
  onChange,
}) => {
  const [trackWidth, setTrackWidth] = useState(0);
  const pct = max > min ? ((current - min) / (max - min)) * 100 : 0;

  const updateFromLocationX = (locationX: number) => {
    if (trackWidth <= 0 || max <= min) return;
    const ratio = Math.max(0, Math.min(1, locationX / trackWidth));
    const raw = min + ratio * (max - min);
    const snapped = Math.round((raw - min) / step) * step + min;
    const clamped = Math.max(min, Math.min(max, snapped));
    onChange(clamped);
  };

  return (
    <View style={styles.sliderBox}>
      <View style={styles.sliderHeader}>
        <Text style={styles.fieldLabel}>{label}</Text>
        <Text style={styles.sliderValue}>
          {current}
          {unit}
        </Text>
      </View>
      <View style={styles.sliderControls}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${label}`}
          style={styles.stepBtn}
          onPress={() => onChange(Math.max(min, current - step))}>
          <Minus size={14} color={colors.textPrimary} />
        </TouchableOpacity>

        <View
          style={styles.sliderTouchArea}
          onLayout={e => setTrackWidth(e.nativeEvent.layout.width)}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderGrant={e => updateFromLocationX(e.nativeEvent.locationX)}
          onResponderMove={e => updateFromLocationX(e.nativeEvent.locationX)}>
          <View style={styles.sliderTrack}>
            <View style={[styles.sliderFill, { width: `${pct}%` }]} />
          </View>
          <View
            pointerEvents="none"
            style={[styles.sliderThumb, { left: `${pct}%` }]}
          />
        </View>

        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`Increase ${label}`}
          style={styles.stepBtn}
          onPress={() => onChange(Math.min(max, current + step))}>
          <Plus size={14} color={colors.textPrimary} />
        </TouchableOpacity>
      </View>
    </View>
  );
};

function toneTextColor(tone?: string): string {
  switch (tone) {
    case 'accent':
      return colors.accentBright;
    case 'success':
      return colors.statusLive;
    case 'warning':
      return colors.statusWarn;
    case 'danger':
      return colors.statusDanger;
    case 'secondary':
      return colors.textSecondary;
    case 'muted':
      return colors.textMuted;
    default:
      return colors.textPrimary;
  }
}

function listIconLook(iconToken: string): {
  icon?: LucideIcon;
  tint: TintName;
  initial?: string;
} {
  const upper = iconToken.toUpperCase();
  if (upper === 'WA') {
    return { icon: MessageCircle, tint: 'green' };
  }
  if (upper === 'SM' || upper === 'SMS') {
    return { icon: MessageSquare, tint: 'blue' };
  }
  if (upper === 'GM' || upper === 'MAIL') {
    return { icon: Mail, tint: 'rose' };
  }
  if (upper === 'REMINDER') {
    return { icon: Bell, tint: 'amber' };
  }
  if (upper === 'CALENDAR') {
    return { icon: CalendarDays, tint: 'blue' };
  }
  if (upper === 'TODO') {
    return { icon: ListChecks, tint: 'teal' };
  }
  if (upper === 'MONEY') {
    return { icon: IndianRupee, tint: 'amber' };
  }
  if (upper === 'EXPIRY') {
    return { icon: CalendarClock, tint: 'rose' };
  }
  if (upper === 'PLACE') {
    return { icon: MapPin, tint: 'blue' };
  }
  if (upper === 'TIMER') {
    return { icon: Clock, tint: 'pink' };
  }
  if (upper === 'CALL') {
    return { icon: Phone, tint: 'blue' };
  }
  if (upper === 'LINK') {
    return { icon: Link2, tint: 'teal' };
  }
  if (upper === 'DOC') {
    return { icon: FileText, tint: 'teal' };
  }
  if (upper === 'PICTURE') {
    return { icon: ImageIcon, tint: 'blue' };
  }
  if (upper === 'AUDIO') {
    return { icon: Music, tint: 'pink' };
  }
  if (upper === 'VIDEO') {
    return { icon: Film, tint: 'amber' };
  }
  if (upper.startsWith('#')) {
    return { icon: Smartphone, tint: 'amber' };
  }
  // "@Mom" → a round avatar with the initial, colour picked from the name.
  if (iconToken.startsWith('@') && iconToken.length > 1) {
    const name = iconToken.slice(1);
    const palette: TintName[] = ['pink', 'blue', 'green', 'amber', 'violet', 'teal'];
    let h = 0;
    for (let i = 0; i < name.length; i += 1) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    return { tint: palette[h % palette.length], initial: name[0].toUpperCase() };
  }
  return { icon: Sparkles, tint: 'teal' };
}

function toneBadgeLook(tone?: string): { bg: string; fg: string } {
  switch (tone) {
    case 'success':
      return { bg: colors.statusLiveSoft, fg: tints.green.fg };
    case 'warning':
      return { bg: colors.statusWarnSoft, fg: colors.statusWarn };
    case 'danger':
      return { bg: colors.statusDangerSoft, fg: colors.statusDanger };
    case 'accent':
      return { bg: colors.accentSoft, fg: colors.accentBright };
    case 'muted':
      return { bg: 'transparent', fg: colors.textMuted };
    default:
      return { bg: '#EDF3F1', fg: colors.textSecondary };
  }
}

export const A2UISurfaceView: React.FC<A2UISurfaceViewProps> = ({
  surface,
  onAction,
  onDataChange,
  showInspectorToggle = false,
}) => {
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const fade = useRef(new Animated.Value(0)).current;
  const slide = useRef(new Animated.Value(8)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fade, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
      Animated.timing(slide, {
        toValue: 0,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
    ]).start();
  }, [fade, slide]);

  const componentCount = useMemo(
    () => Object.keys(surface.components).length,
    [surface.components],
  );

  const rootId = surface.rootId ?? Object.keys(surface.components)[0];
  const rootNode = rootId ? surface.components[rootId] : undefined;
  const rootTone =
    rootNode?.component === 'Card'
      ? (rootNode.tone as string | undefined)
      : undefined;

  const dispatchAction = (binding?: A2UIActionBinding) => {
    if (!binding?.name) {
      return;
    }
    const resolvedPayload = binding.payload
      ? (resolveValue(binding.payload, surface.dataModel) as Record<
          string,
          unknown
        >)
      : {};
    onAction({
      action: {
        surfaceId: surface.surfaceId,
        name: binding.name,
        context: resolvedPayload ?? {},
        timestamp: Date.now(),
      },
    });
  };

  const renderNode = (
    nodeId: string,
    visited: Set<string>,
    isRootNode = false,
  ): React.ReactNode => {
    if (visited.has(nodeId)) {
      return null;
    }
    const node: A2UIComponentNode | undefined = surface.components[nodeId];
    if (!node) {
      return null;
    }

    const nextVisited = new Set(visited);
    nextVisited.add(nodeId);

    const resolve = (val: unknown) => resolveValue(val, surface.dataModel);
    const childrenIds = Array.isArray(node.children)
      ? (node.children as string[])
      : [];
    const renderChildren = () =>
      childrenIds.map(cid => (
        <React.Fragment key={cid}>
          {renderNode(cid, nextVisited, false)}
        </React.Fragment>
      ));

    switch (node.component) {
      case 'Column': {
        const gap = typeof node.gap === 'number' ? node.gap : spacing.md;
        return <View style={[styles.column, { gap }]}>{renderChildren()}</View>;
      }

      case 'Row': {
        const gap = typeof node.gap === 'number' ? node.gap : spacing.sm;
        const wrap = Boolean(node.wrap);
        const justify =
          node.justify === 'between'
            ? 'space-between'
            : node.justify === 'end'
              ? 'flex-end'
              : node.justify === 'center'
                ? 'center'
                : 'flex-start';
        const align =
          node.align === 'start'
            ? 'flex-start'
            : node.align === 'end'
              ? 'flex-end'
              : 'center';
        return (
          <View
            style={[
              styles.row,
              {
                gap,
                justifyContent: justify,
                alignItems: align,
                flexWrap: wrap ? 'wrap' : 'nowrap',
              },
            ]}>
            {renderChildren()}
          </View>
        );
      }

      case 'Card': {
        if (isRootNode) {
          return (
            <View style={[styles.column, { gap: spacing.sm + 2 }]}>
              {renderChildren()}
            </View>
          );
        }
        return <View style={styles.innerCard}>{renderChildren()}</View>;
      }

      case 'Divider':
        return <View style={styles.divider} />;

      // A picture from the web (https only); tap opens where it came from.
      case 'Image': {
        const url = String(resolve(node.url) ?? '');
        if (!/^https:\/\//i.test(url)) return null;
        const link = node.link ? String(resolve(node.link) ?? '') : '';
        const height = typeof node.height === 'number' ? node.height : 180;
        const caption = node.caption ? String(resolve(node.caption) ?? '') : '';
        const img = (
          <View style={styles.imageWrap}>
            <Image
              source={webPicture(url)}
              style={[styles.image, { height }]}
              resizeMode="cover"
              accessibilityIgnoresInvertColors
            />
            {caption ? <Text style={styles.imageCaption}>{caption}</Text> : null}
          </View>
        );
        const page = /^https:\/\//i.test(link) ? link : undefined;
        const label = caption || String(resolve(node.label) ?? 'Picture');
        return (
          <TouchableOpacity
            accessibilityRole="imagebutton"
            accessibilityLabel={`${label}. Show it big`}
            activeOpacity={0.85}
            onPress={() => {
              if (!showPhotos([{ web: url, title: label, link: page }]) && page) Linking.openURL(page).catch(() => {});
            }}>
            {img}
          </TouchableOpacity>
        );
      }

      // A row of pictures to swipe through.
      case 'ImageStrip': {
        const items = Array.isArray(node.images)
          ? (node.images as Array<{ url?: string; caption?: string; link?: string }>).filter(
              i => typeof i.url === 'string' && /^https:\/\//i.test(i.url),
            )
          : [];
        if (items.length === 0) return null;
        const height = typeof node.height === 'number' ? node.height : 150;
        return (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.stripRow}>
            {items.map((it, i) => (
              <TouchableOpacity
                key={`${it.url}_${i}`}
                accessibilityRole="imagebutton"
                accessibilityLabel={`${it.caption || 'Picture'}. Show it big`}
                activeOpacity={0.85}
                onPress={() => showPhotos(items.map(x => ({ web: x.url!, title: x.caption || 'Picture', link: /^https:\/\//i.test(x.link ?? '') ? x.link : undefined })), i)}>
                <Image
                  source={webPicture(it.url!)}
                  style={[styles.stripImage, { height, width: Math.round(height * 1.25) }]}
                  resizeMode="cover"
                  accessibilityIgnoresInvertColors
                />
              </TouchableOpacity>
            ))}
          </ScrollView>
        );
      }

      // Photos on this phone.
      case 'PhotoRow':
        return <PhotoRow photos={((node.photos ?? []) as RowPhoto[]).filter(p => typeof p?.path === 'string')} />;

      // A place, or the way to it, on a map.
      case 'RouteMap': {
        const view = node.view as MapView | undefined;
        return view?.to && Array.isArray(view.ways) ? <RouteMap view={view} /> : null;
      }

      case 'Spacer': {
        const size = typeof node.size === 'number' ? node.size : spacing.sm;
        return <View style={{ height: size, width: size }} />;
      }

      case 'Text': {
        const rawText = resolve(node.text);
        const textValue =
          rawText === undefined || rawText === null ? '' : String(rawText);
        const variant = (node.variant as string) ?? 'body';
        const tone = node.tone as string | undefined;
        const variantStyle =
          variant === 'h1'
            ? typography.h1
            : variant === 'h2'
              ? typography.h2
              : variant === 'title'
                ? styles.titleText
                : variant === 'caption'
                  ? typography.caption
                  : variant === 'mono'
                    ? typography.mono
                    : variant === 'eyebrow' || variant === 'micro'
                      ? styles.eyebrowText
                      : variant === 'quote'
                        ? styles.quoteText
                        : typography.body;

        return (
          <Text
            style={[
              variantStyle,
              // Wraps instead of pushing a button off the card in a Row.
              styles.textShrink,
              { color: toneTextColor(tone) },
              node.align === 'right' ? styles.textRight : undefined,
            ]}>
            {textValue}
          </Text>
        );
      }

      case 'Badge': {
        const label = String(resolve(node.label) ?? '');
        const tone = (node.tone as string) ?? 'default';
        const look = toneBadgeLook(tone);
        return (
          <View style={[styles.badge, { backgroundColor: look.bg }]}>
            {tone === 'success' ? (
              <Check size={12} color={look.fg} strokeWidth={2.6} />
            ) : (
              <View style={[styles.badgeDot, { backgroundColor: look.fg }]} />
            )}
            <Text style={[styles.badgeText, { color: look.fg }]}>{label}</Text>
          </View>
        );
      }

      case 'Stat': {
        const label = String(resolve(node.label) ?? '');
        const value = String(resolve(node.value) ?? '');
        const sublabel = node.sublabel
          ? String(resolve(node.sublabel) ?? '')
          : undefined;
        return (
          <View style={styles.statBox}>
            <Text style={styles.statLabel}>{label}</Text>
            <Text style={styles.statValue}>{value}</Text>
            {sublabel ? (
              <Text style={styles.statSublabel}>{sublabel}</Text>
            ) : null}
          </View>
        );
      }

      case 'ProgressBar': {
        const label = node.label ? String(resolve(node.label) ?? '') : undefined;
        const rawVal = Number(resolve(node.value) ?? 0);
        const pct = Math.max(
          0,
          Math.min(100, Number.isFinite(rawVal) ? rawVal : 0),
        );
        const valueLabel = node.valueLabel
          ? String(resolve(node.valueLabel) ?? '')
          : `${Math.round(pct)}%`;
        const tone = (node.tone as string) ?? 'default';
        const fillColor =
          tone === 'success'
            ? colors.statusLive
            : tone === 'warning'
              ? colors.statusWarn
              : colors.accent;

        return (
          <View style={styles.progressContainer}>
            {label ? (
              <View style={styles.progressHeader}>
                <Text style={styles.progressLabel}>{label}</Text>
                <Text style={styles.progressPct}>{valueLabel}</Text>
              </View>
            ) : null}
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${pct}%`, backgroundColor: fillColor },
                  tone !== 'success' &&
                    tone !== 'warning' &&
                    styles.progressFillAccent,
                ]}
              />
            </View>
          </View>
        );
      }

      case 'TextField': {
        const bindPath = typeof node.bindPath === 'string' ? node.bindPath : '';
        const boundVal = bindPath
          ? getByPointer(surface.dataModel, bindPath)
          : resolve(node.value);
        const value =
          boundVal === undefined || boundVal === null ? '' : String(boundVal);
        const label = node.label ? String(resolve(node.label) ?? '') : undefined;
        const placeholder = node.placeholder
          ? String(resolve(node.placeholder) ?? '')
          : '';
        const multiline = Boolean(node.multiline);
        const editable = node.editable !== false;

        return (
          <View style={styles.fieldGroup}>
            {label ? <Text style={styles.fieldLabel}>{label}</Text> : null}
            <TextInput
              style={[
                styles.textInput,
                multiline && styles.textInputMultiline,
                !editable && styles.textInputDisabled,
              ]}
              value={value}
              keyboardType={node.keyboardType === 'phone-pad' ? 'phone-pad' : node.keyboardType === 'number' ? 'decimal-pad' : 'default'}
              placeholder={placeholder}
              placeholderTextColor={colors.textMuted}
              multiline={multiline}
              editable={editable}
              onChangeText={nextText => {
                if (bindPath) {
                  onDataChange(surface.surfaceId, bindPath, nextText);
                }
              }}
            />
          </View>
        );
      }

      case 'Toggle': {
        const bindPath = typeof node.bindPath === 'string' ? node.bindPath : '';
        const val = bindPath
          ? Boolean(getByPointer(surface.dataModel, bindPath))
          : Boolean(resolve(node.value));
        const label = String(resolve(node.label) ?? '');
        const subtitle = node.subtitle
          ? String(resolve(node.subtitle) ?? '')
          : undefined;

        return (
          <View style={styles.toggleRow}>
            <View style={styles.toggleTextWrap}>
              <Text style={styles.toggleLabel}>{label}</Text>
              {subtitle ? (
                <Text style={styles.toggleSubtitle}>{subtitle}</Text>
              ) : null}
            </View>
            <ToggleSwitch
              onCard
              value={val}
              accessibilityLabel={label}
              onValueChange={nextVal => {
                if (bindPath) {
                  onDataChange(surface.surfaceId, bindPath, nextVal);
                }
              }}
            />
          </View>
        );
      }

      case 'Slider': {
        const bindPath = typeof node.bindPath === 'string' ? node.bindPath : '';
        const min = typeof node.min === 'number' ? node.min : 0;
        const max = typeof node.max === 'number' ? node.max : 100;
        const step =
          typeof node.step === 'number' && node.step > 0 ? node.step : 5;
        const unit = typeof node.unit === 'string' ? node.unit : '';
        const raw = bindPath
          ? Number(getByPointer(surface.dataModel, bindPath) ?? min)
          : Number(resolve(node.value) ?? min);
        const current = Math.max(
          min,
          Math.min(max, Number.isFinite(raw) ? raw : min),
        );
        const label = String(resolve(node.label) ?? '');

        return (
          <A2UISliderRow
            label={label}
            current={current}
            min={min}
            max={max}
            step={step}
            unit={unit}
            onChange={nextVal => {
              if (bindPath) {
                onDataChange(surface.surfaceId, bindPath, nextVal);
              }
            }}
          />
        );
      }

      case 'ChipGroup': {
        const bindPath = typeof node.bindPath === 'string' ? node.bindPath : '';
        const selected = bindPath
          ? String(getByPointer(surface.dataModel, bindPath) ?? '')
          : String(resolve(node.value) ?? '');
        const options = Array.isArray(node.options)
          ? (node.options as string[])
          : [];
        const label = node.label ? String(resolve(node.label) ?? '') : undefined;

        return (
          <View style={styles.fieldGroup}>
            {label ? <Text style={styles.fieldLabel}>{label}</Text> : null}
            <View style={styles.chipRow}>
              {options.map(opt => {
                const active = opt === selected;
                return (
                  <TouchableOpacity
                    key={opt}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => {
                      if (bindPath) {
                        onDataChange(surface.surfaceId, bindPath, opt);
                      }
                      const chipAction = node.action as
                        | A2UIActionBinding
                        | undefined;
                      if (chipAction?.name) {
                        dispatchAction({
                          name: chipAction.name,
                          payload: { ...(chipAction.payload ?? {}), value: opt },
                        });
                      }
                    }}>
                    <Text
                      style={[
                        styles.chipText,
                        active && styles.chipTextActive,
                      ]}>
                      {opt}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        );
      }

      case 'Button': {
        const label = String(resolve(node.label) ?? 'Action');
        const variant = ((node.variant as string) ?? 'primary') as
          | 'primary'
          | 'secondary'
          | 'danger'
          | 'ghost';
        const disabled = Boolean(resolve(node.disabled));
        const actionBinding = node.action as A2UIActionBinding | undefined;
        const flex = Boolean(node.flex);

        return (
          <ActionButton
            onCard
            label={label}
            variant={variant}
            disabled={disabled}
            compact
            onPress={() => dispatchAction(actionBinding)}
            style={flex ? styles.flexOne : undefined}
          />
        );
      }

      case 'ListItem': {
        const icon = node.icon ? String(resolve(node.icon) ?? '') : undefined;
        const title = String(resolve(node.title) ?? '');
        const subtitle = node.subtitle
          ? String(resolve(node.subtitle) ?? '')
          : undefined;
        const subtitleTone = node.subtitleTone as string | undefined;
        const badge = node.badge ? String(resolve(node.badge) ?? '') : undefined;
        const badgeTone = (node.badgeTone as string | undefined) ?? 'default';
        const time = node.time ? String(resolve(node.time) ?? '') : undefined;
        const timeSub = node.timeSub
          ? String(resolve(node.timeSub) ?? '')
          : undefined;
        const done = Boolean(resolve(node.done));
        const actionBinding = node.action as A2UIActionBinding | undefined;
        const actionLabel = node.actionLabel
          ? String(resolve(node.actionLabel) ?? '')
          : undefined;
        const look = icon ? listIconLook(icon) : undefined;
        const badgeLook = toneBadgeLook(badgeTone);
        const compactIcon = Boolean(time);

        const content = (
          <View style={[styles.listItem, compactIcon && styles.listItemTimed]}>
            {time ? (
              <View style={styles.timeCol}>
                <Text style={styles.timeText}>{time}</Text>
                {timeSub ? <Text style={styles.timeSub}>{timeSub}</Text> : null}
              </View>
            ) : null}
            {look ? (
              look.initial ? (
                <View
                  style={[
                    styles.avatar,
                    { backgroundColor: tints[look.tint].bg },
                  ]}>
                  <Text style={[styles.avatarText, { color: tints[look.tint].fg }]}>
                    {look.initial}
                  </Text>
                </View>
              ) : look.icon ? (
                <IconChip
                  onCard
                  icon={look.icon}
                  tint={look.tint}
                  size={compactIcon ? 30 : 36}
                  iconSize={compactIcon ? 15 : 17}
                />
              ) : null
            ) : null}
            <View style={styles.listBody}>
              <View style={styles.listTitleRow}>
                <Text
                  style={[styles.listTitle, done && styles.listTitleDone]}
                  numberOfLines={1}>
                  {title}
                </Text>
              </View>
              {subtitle ? (
                <Text
                  style={[
                    styles.listSubtitle,
                    subtitleTone ? { color: toneTextColor(subtitleTone) } : null,
                  ]}
                  numberOfLines={2}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
            {badge ? (
              <View style={[styles.miniBadge, { backgroundColor: badgeLook.bg }]}>
                <Text style={[styles.miniBadgeText, { color: badgeLook.fg }]}>
                  {badge}
                </Text>
              </View>
            ) : null}
            {actionBinding ? (
              <View style={styles.listActionPill}>
                <Text style={styles.listActionText}>
                  {actionLabel ?? 'Open'}
                </Text>
                <ChevronRight size={12} color={colors.accentBright} />
              </View>
            ) : null}
          </View>
        );

        if (actionBinding) {
          return (
            <TouchableOpacity
              activeOpacity={0.78}
              onPress={() => dispatchAction(actionBinding)}>
              {content}
            </TouchableOpacity>
          );
        }
        return content;
      }

      // A file: a tap opens it; Share and Ask Dex sit under its name.
      case 'FileItem': {
        const look = listIconLook(String(resolve(node.icon) ?? 'DOC'));
        const title = String(resolve(node.title) ?? '');
        const photo = node.photo as RowPhoto | undefined;
        const small = [
          { label: 'Share', say: `Share ${title}`, binding: node.share as A2UIActionBinding | undefined },
          { label: 'Ask Dex', say: `Ask Dex about ${title}`, binding: node.ask as A2UIActionBinding | undefined },
        ].filter(b => b.binding);
        return (
          <View style={styles.fileItem}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={String(resolve(node.openLabel) ?? `Open ${title}`)}
              activeOpacity={0.78}
              style={styles.fileOpen}
              onPress={() => {
                if (!photo || !showPhotos([viewOf(photo)])) dispatchAction(node.open as A2UIActionBinding | undefined);
              }}>
              {photo ? <Thumb path={photo.path} side={160} style={styles.fileThumb} /> : look.icon ? <IconChip onCard icon={look.icon} tint={look.tint} size={36} iconSize={17} /> : null}
              <View style={styles.listBody}>
                <Text style={styles.listTitle} numberOfLines={2}>
                  {title}
                </Text>
                <Text style={styles.listSubtitle} numberOfLines={2}>
                  {String(resolve(node.subtitle) ?? '')}
                </Text>
              </View>
              <ChevronRight size={16} color={colors.textMuted} />
            </TouchableOpacity>
            <View style={[styles.fileActions, photo && styles.besideThumb]}>
              {small.map(b => (
                <TouchableOpacity
                  key={b.label}
                  accessibilityRole="button"
                  accessibilityLabel={b.say}
                  hitSlop={{ top: 7, bottom: 7, left: 4, right: 4 }}
                  style={styles.chip}
                  onPress={() => dispatchAction(b.binding)}>
                  <Text style={styles.chipText}>{b.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        );
      }

      default:
        return (
          <View style={styles.unknownBox}>
            <Text style={styles.unknownText}>
              Unsupported widget: {String(node.component)}
            </Text>
          </View>
        );
    }
  };

  return (
    <Animated.View
      style={[
        styles.surfaceWrapper,
        rootTone === 'warning' && styles.surfaceWarning,
        { opacity: fade, transform: [{ translateY: slide }] },
      ]}>
      {showInspectorToggle ? (
        <View style={styles.surfaceHeader}>
          <Text style={styles.surfaceIdText} numberOfLines={1}>
            {surface.surfaceId}
          </Text>
          <TouchableOpacity
            style={[
              styles.inspectorPill,
              inspectorOpen && styles.inspectorPillActive,
            ]}
            onPress={() => setInspectorOpen(prev => !prev)}>
            <Code2
              size={12}
              color={inspectorOpen ? colors.onAccent : colors.textMuted}
            />
            <Text
              style={[
                styles.inspectorPillText,
                inspectorOpen && styles.inspectorPillTextActive,
              ]}>
              {inspectorOpen ? 'Hide JSON' : 'JSON'}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {rootId ? (
        renderNode(rootId, new Set<string>(), true)
      ) : (
        <Text style={styles.unknownText}>Loading card…</Text>
      )}

      {inspectorOpen ? (
        <View style={styles.inspectorDrawer}>
          <Text style={styles.inspectorHeading}>
            Surface: {surface.surfaceId} ({componentCount} nodes)
          </Text>
          <Text style={styles.inspectorCode}>
            {JSON.stringify(
              {
                catalogId: surface.catalogId,
                dataModel: surface.dataModel,
                componentIds: Object.keys(surface.components),
              },
              null,
              2,
            )}
          </Text>
        </View>
      ) : null}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  surfaceWrapper: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 10,
  },
  surfaceWarning: {
    borderColor: colors.statusWarnBorder,
  },
  surfaceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  surfaceIdText: {
    ...typography.micro,
    color: colors.textMuted,
    flex: 1,
    marginRight: spacing.sm,
  },
  inspectorPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    height: 28,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  inspectorPillActive: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  inspectorPillText: {
    ...typography.micro,
    color: colors.textMuted,
  },
  inspectorPillTextActive: {
    color: colors.onAccent,
  },
  inspectorDrawer: {
    marginTop: spacing.xs,
    padding: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceRecessed,
    gap: spacing.xs,
  },
  inspectorHeading: {
    ...typography.micro,
    color: colors.textSecondary,
  },
  inspectorCode: {
    ...typography.mono,
    color: colors.textSecondary,
  },
  column: {
    flexDirection: 'column',
  },
  row: {
    flexDirection: 'row',
  },
  flexOne: {
    flex: 1,
  },
  innerCard: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: 14,
    backgroundColor: colors.surfaceRecessed,
  },
  divider: {
    height: 1,
    backgroundColor: colors.borderSubtle,
  },
  titleText: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '600',
  },
  eyebrowText: {
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '600',
    letterSpacing: 0.8,
  },
  quoteText: {
    fontSize: 14,
    lineHeight: 20,
  },
  textRight: {
    textAlign: 'right',
  },
  badge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 24,
    paddingHorizontal: 9,
    borderRadius: 12,
  },
  badgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  statBox: {
    flex: 1,
    minWidth: 92,
    gap: 2,
    padding: spacing.md,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRecessed,
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.6,
    color: colors.textMuted,
  },
  statValue: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  statSublabel: {
    fontSize: 12,
    color: colors.textMuted,
  },
  progressContainer: {
    gap: 6,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  progressLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  progressPct: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.accentBright,
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    backgroundColor: colors.track,
  },
  progressFill: {
    height: 6,
    borderRadius: 3,
  },
  progressFillAccent: {
    backgroundColor: colors.accent,
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    color: colors.textMuted,
  },
  textInput: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRecessed,
    fontSize: 14.5,
    lineHeight: 20,
    color: colors.textPrimary,
  },
  textInputMultiline: {
    minHeight: 84,
    textAlignVertical: 'top',
  },
  textInputDisabled: {
    opacity: 0.6,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 52,
  },
  toggleTextWrap: {
    flex: 1,
    gap: 2,
  },
  toggleLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  toggleSubtitle: {
    fontSize: 13,
    color: colors.textMuted,
  },
  sliderBox: {
    gap: 8,
  },
  sliderHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  sliderValue: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.accentBright,
    fontVariant: ['tabular-nums'],
  },
  sliderControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  sliderTouchArea: {
    flex: 1,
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
    backgroundColor: colors.accent,
  },
  sliderThumb: {
    position: 'absolute',
    width: 22,
    height: 22,
    marginLeft: -11,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    borderWidth: 3,
    borderColor: colors.accent,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 17,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'transparent',
  },
  chipActive: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.surfaceRaised,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  chipTextActive: {
    fontWeight: '700',
    color: colors.textPrimary,
  },
  listItem: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
  },
  fileItem: {
    gap: 4,
    paddingBottom: 6,
  },
  fileOpen: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
  },
  besideThumb: {
    paddingLeft: 58,
  },
  fileThumb: {
    width: 48,
    height: 48,
    borderRadius: 10,
  },
  fileActions: {
    flexDirection: 'row',
    gap: 8,
    paddingLeft: 46,
  },
  listItemTimed: {
    gap: 12,
  },
  timeCol: {
    width: 66,
  },
  timeText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  timeSub: {
    fontSize: 11,
    color: colors.textMuted,
  },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 14,
    fontWeight: '700',
  },
  listBody: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  textShrink: {
    flexShrink: 1,
  },
  imageWrap: {
    gap: 4,
  },
  image: {
    width: '100%',
    borderRadius: 12,
    backgroundColor: '#EDF3F1',
  },
  imageCaption: {
    fontSize: 11,
    color: colors.textMuted,
  },
  stripRow: {
    gap: 8,
  },
  stripImage: {
    borderRadius: 12,
    backgroundColor: '#EDF3F1',
  },
  listTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  listTitle: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  listTitleDone: {
    color: colors.textMuted,
    textDecorationLine: 'line-through',
  },
  listSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  miniBadge: {
    height: 20,
    paddingHorizontal: 8,
    borderRadius: 10,
    justifyContent: 'center',
  },
  miniBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  listActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 30,
    paddingHorizontal: 10,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.accentBorder,
  },
  listActionText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.accentBright,
  },
  unknownBox: {
    padding: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceRecessed,
  },
  unknownText: {
    ...typography.caption,
    color: colors.textMuted,
  },
});
