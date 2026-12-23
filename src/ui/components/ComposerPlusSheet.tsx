import React from 'react';
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import {
  Bell,
  Camera,
  Check,
  ChevronRight,
  FileText,
  Ghost,
  Globe,
  Image as ImageIcon,
  LayoutGrid,
  ListTodo,
  MessageSquareText,
  Plus,
  ScanEye,
  SlidersHorizontal,
  Sparkles,
  Timer,
  type LucideIcon,
} from 'lucide-react-native';
import type { ResponseStyleId, RoutineItem } from '../../types/ui';
import { routineLook } from '../routineLook';
import { colors, tints, type TintName } from '../theme';
import {
  BottomSheet,
  ListGroup,
  ListRow,
  Section,
  SegmentedControl,
} from './Sheet';
import { Text } from '../Text';

interface ComposerPlusSheetProps {
  visible: boolean;
  responseStyle: ResponseStyleId;
  onSelectStyle: (style: ResponseStyleId) => void;
  onClose: () => void;
  onRunPrompt: (prompt: string) => void;
  onOpenGallery: () => void;
  /** Opens Plans with the "Remind me to…" box ready. */
  onAddReminder?: () => void;
  /** Opens Plans: to-dos and reminders. */
  onOpenPlans?: () => void;
  routines?: RoutineItem[];
  activeRoutineId?: string;
  onPickRoutine?: (routine: RoutineItem) => void;
  onNewRoutine?: () => void;
  /** Photo / camera / document for the next message. */
  onAttach?: (kind: 'camera' | 'photo' | 'file') => void;
  /** 🌐 for the next message. */
  webSearchOn?: boolean;
  onToggleWebSearch?: () => void;
  /** ✦ cloud answer for the next message; label like "Claude Sonnet 5.5". */
  smartOn?: boolean;
  smartLabel?: string | null;
  onToggleSmart?: () => void;
  onSetupSmart?: () => void;
  /** Start a chat that is not saved and uses no memory. */
  onTemporaryChat?: () => void;
  temporaryActive?: boolean;
}

const ATTACH: Array<{ kind: 'camera' | 'photo' | 'file'; label: string; icon: LucideIcon; tint: TintName }> = [
  { kind: 'camera', label: 'Camera', icon: Camera, tint: 'blue' },
  { kind: 'photo', label: 'Photos', icon: ImageIcon, tint: 'green' },
  { kind: 'file', label: 'Files', icon: FileText, tint: 'amber' },
];

const STYLES: Array<{ id: ResponseStyleId; label: string; about: string }> = [
  { id: 'concise', label: 'Concise', about: 'Short and to the point. Just the answer.' },
  {
    id: 'natural',
    label: 'Natural',
    about: 'Balanced, conversational tone like a human assistant.',
  },
  {
    id: 'executive',
    label: 'Executive',
    about: 'The bottom line first, then the key details.',
  },
];

const ACTIONS: Array<{
  title: string;
  sub: string;
  prompt?: string;
  icon: LucideIcon;
  tint: TintName;
  reminder?: boolean;
}> = [
  {
    title: 'Catch up on messages',
    sub: 'WhatsApp, SMS and email digest',
    prompt: 'Summarize my unread messages',
    icon: MessageSquareText,
    tint: 'green',
  },
  {
    title: 'Summarize my screen',
    sub: 'Reads the app you had open',
    prompt: 'Summarize what is on my screen',
    icon: ScanEye,
    tint: 'blue',
  },
  {
    title: 'Phone controls',
    sub: 'Volume, brightness and torch',
    prompt: 'Check battery and device controls',
    icon: SlidersHorizontal,
    tint: 'amber',
  },
  {
    title: 'Set a timer',
    sub: 'Quick countdown card',
    prompt: 'Set a 15 minute timer',
    icon: Timer,
    tint: 'pink',
  },
  {
    title: 'Remind me',
    sub: 'Rings on time, even when the app is closed',
    icon: Bell,
    tint: 'violet',
    reminder: true,
  },
];

export const ComposerPlusSheet: React.FC<ComposerPlusSheetProps> = ({
  visible,
  responseStyle,
  onSelectStyle,
  onClose,
  onRunPrompt,
  onOpenGallery,
  onAddReminder,
  onOpenPlans,
  routines = [],
  activeRoutineId,
  onPickRoutine,
  onNewRoutine,
  onAttach,
  webSearchOn,
  onToggleWebSearch,
  smartOn,
  smartLabel,
  onToggleSmart,
  onSetupSmart,
  onTemporaryChat,
  temporaryActive,
}) => {
  const current = STYLES.find(s => s.id === responseStyle) ?? STYLES[1];
  const later = (fn?: () => void) => {
    onClose();
    if (fn) setTimeout(fn, 180);
  };
  const onBadge = (on?: boolean) =>
    on ? (
      <View style={styles.onBadge}>
        <Check size={12} color={colors.onAccent} strokeWidth={3} />
        <Text style={styles.onBadgeText}>On</Text>
      </View>
    ) : null;

  const run = (prompt: string) => {
    onClose();
    setTimeout(() => onRunPrompt(prompt), 180);
  };

  return (
    <BottomSheet
      visible={visible}
      title="Quick actions"
      subtitle="One tap, no typing"
      onClose={onClose}>
      {onAttach ? (
        <View style={styles.attachRow}>
          {ATTACH.map(a => {
            const Icon = a.icon;
            return (
              <TouchableOpacity
                key={a.kind}
                accessibilityRole="button"
                accessibilityLabel={`Attach from ${a.label}`}
                activeOpacity={0.8}
                style={styles.attachTile}
                onPress={() => later(() => onAttach(a.kind))}>
                <View style={[styles.attachIcon, { backgroundColor: tints[a.tint].bg }]}>
                  <Icon size={20} color={tints[a.tint].fg} />
                </View>
                <Text style={styles.attachLabel}>{a.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}

      {onToggleWebSearch || onToggleSmart || onSetupSmart || onTemporaryChat ? (
        <Section label="TOOLS">
          <ListGroup>
            {onToggleWebSearch ? (
              <ListRow
                title="Search the web"
                subtitle="Every question, until you turn it off. Only the search words leave your phone."
                icon={Globe}
                tint="blue"
                right={onBadge(webSearchOn)}
                accessibilityLabel={`Search the web for every question, ${webSearchOn ? 'on' : 'off'}`}
                onPress={() => later(onToggleWebSearch)}
              />
            ) : null}
            {smartLabel && onToggleSmart ? (
              <ListRow
                title="Smart answer"
                subtitle={`Ask ${smartLabel} in the cloud. Your phone data stays here.`}
                icon={Sparkles}
                tint="violet"
                right={onBadge(smartOn)}
                accessibilityLabel={`Smart answer from ${smartLabel}, ${smartOn ? 'on' : 'off'}`}
                onPress={() => later(onToggleSmart)}
              />
            ) : onSetupSmart ? (
              <ListRow
                title="Smart answer"
                subtitle="Use Claude or ChatGPT for hard questions. Set it up"
                icon={Sparkles}
                tint="violet"
                chevron
                onPress={() => later(onSetupSmart)}
              />
            ) : null}
            {onTemporaryChat ? (
              <ListRow
                title={temporaryActive ? 'Temporary chat is on' : 'Temporary chat'}
                subtitle="Not saved, no memory, not in history"
                icon={Ghost}
                tint="pink"
                chevron={!temporaryActive}
                disabled={temporaryActive}
                onPress={temporaryActive ? undefined : () => later(onTemporaryChat)}
              />
            ) : null}
          </ListGroup>
        </Section>
      ) : null}

      {routines.length ? (
        <Section label="MODE">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.modeScroll}
            contentContainerStyle={styles.modeRow}>
            {routines.map(r => {
              const look = routineLook(r.id);
              const Icon = look.icon;
              const active = r.id === activeRoutineId;
              return (
                <TouchableOpacity
                  key={r.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  activeOpacity={0.8}
                  style={[styles.modePill, active && styles.modePillActive]}
                  onPress={() => {
                    onClose();
                    setTimeout(() => onPickRoutine?.(r), 180);
                  }}>
                  <Icon size={14} color={active ? colors.onAccent : tints[look.tint].fg} />
                  <Text style={[styles.modeText, active && styles.modeTextActive]}>
                    {r.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
            {onNewRoutine ? (
              <TouchableOpacity
                accessibilityLabel="Create a custom mode"
                activeOpacity={0.8}
                style={[styles.modePill, styles.modePillDashed]}
                onPress={() => {
                  onClose();
                  setTimeout(onNewRoutine, 180);
                }}>
                <Plus size={14} color={colors.textSecondary} />
                <Text style={styles.modeText}>Custom</Text>
              </TouchableOpacity>
            ) : null}
          </ScrollView>
        </Section>
      ) : null}

      <Section label="REPLY STYLE">
        <SegmentedControl
          options={STYLES.map(s => ({ id: s.id, label: s.label }))}
          value={responseStyle}
          onChange={onSelectStyle}
        />
        <Text style={styles.about}>{current.about}</Text>
      </Section>

      <Section label="DO IT FOR ME">
        <ListGroup>
          {onOpenPlans ? (
            <ListRow
              title="Plans and to-dos"
              subtitle="See your day, or say it and get a list"
              icon={ListTodo}
              tint="teal"
              chevron
              onPress={() => later(onOpenPlans)}
            />
          ) : null}
          {ACTIONS.filter(a => !a.reminder || onAddReminder).map(a => (
            <ListRow
              key={a.title}
              title={a.title}
              subtitle={a.sub}
              icon={a.icon}
              tint={a.tint}
              chevron
              onPress={() => {
                if (a.reminder) {
                  onClose();
                  setTimeout(() => onAddReminder?.(), 180);
                } else if (a.prompt) {
                  run(a.prompt);
                }
              }}
            />
          ))}
        </ListGroup>
      </Section>

      <TouchableOpacity
        accessibilityRole="button"
        activeOpacity={0.75}
        style={styles.lab}
        onPress={() => {
          onClose();
          setTimeout(onOpenGallery, 180);
        }}>
        <View style={[styles.labIcon, { backgroundColor: tints.teal.bg }]}>
          <LayoutGrid size={19} color={tints.teal.fg} />
        </View>
        <View style={styles.labText}>
          <Text style={styles.labTitle}>Widget Lab</Text>
          <Text style={styles.labSub}>Preview interactive cards</Text>
        </View>
        <ChevronRight size={18} color={colors.textMuted} />
      </TouchableOpacity>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  attachRow: {
    flexDirection: 'row',
    gap: 10,
  },
  attachTile: {
    flex: 1,
    height: 88,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  attachIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attachLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  onBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 24,
    paddingHorizontal: 8,
    borderRadius: 12,
    backgroundColor: colors.accent,
  },
  onBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.onAccent,
  },
  modeScroll: {
    flexGrow: 0,
    marginHorizontal: -16,
  },
  modeRow: {
    gap: 8,
    paddingHorizontal: 16,
  },
  modePill: {
    height: 38,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  modePillActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accent,
  },
  modePillDashed: {
    borderStyle: 'dashed',
    borderColor: colors.borderDashed,
    backgroundColor: 'transparent',
  },
  modeText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textPrimary,
  },
  modeTextActive: {
    fontWeight: '700',
    color: colors.onAccent,
  },
  about: {
    paddingHorizontal: 4,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textMuted,
  },
  lab: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderDashed,
  },
  labIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  labText: {
    flex: 1,
    gap: 2,
  },
  labTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  labSub: {
    fontSize: 13,
    color: colors.textMuted,
  },
});
