import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import {
  BatteryCharging,
  Bell,
  BellOff,
  CalendarDays,
  FolderSearch,
  Layers,
  Lock,
  MessageSquare,
  Mic,
  Phone,
  ScanEye,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react-native';
import type {
  PermissionItem,
  ToolPolicyItem,
  WebSearchSettings as WebSearchSettingsValue,
} from '../../types/ui';
import { WebSearchSettings } from '../components/WebSearchSettings';
import { BottomSheet, Section } from '../components/Sheet';
import { ToggleSwitch } from '../components/ToggleSwitch';
import { colors, tints, type TintName } from '../theme';
import { Text } from '../Text';

interface AccessSheetProps {
  visible: boolean;
  permissions: PermissionItem[];
  toolPolicies: ToolPolicyItem[];
  onTogglePermission: (id: string) => void;
  onEnableAllPermissions: () => void;
  onToggleToolPolicy: (toolName: string) => void;
  onOpenGallery?: () => void;
  onClose: () => void;
  webSearch?: WebSearchSettingsValue;
  onUpdateWebSearch?: (next: Partial<WebSearchSettingsValue>) => void;
  onSaveBraveKey?: (key: string) => Promise<void>;
}

const LOOK: Record<string, { icon: LucideIcon; tint: TintName; why: string }> = {
  sms_contacts: {
    icon: MessageSquare,
    tint: 'green',
    why: 'Turn on Messages & contacts so I can read and send texts for you.',
  },
  phone_calls: {
    icon: Phone,
    tint: 'blue',
    why: 'Turn on Phone calls so I can call people when you ask.',
  },
  microphone: {
    icon: Mic,
    tint: 'teal',
    why: 'Turn on the microphone so you can talk to Dex.',
  },
  calendar: {
    icon: CalendarDays,
    tint: 'cyan',
    why: 'Turn on Calendar to see your events next to your reminders.',
  },
  notif_listener: {
    icon: Bell,
    tint: 'pink',
    why: 'Turn on App notifications so I can catch you up on WhatsApp and email.',
  },
  dnd_access: {
    icon: BellOff,
    tint: 'teal',
    why: 'Turn on Do Not Disturb access so I can switch Silent, Vibrate, Ring & Do Not Disturb.',
  },
  write_settings: {
    icon: SlidersHorizontal,
    tint: 'blue',
    why: 'Turn on Modify system settings so I can adjust screen brightness and auto-rotate.',
  },
  accessibility: {
    icon: ScanEye,
    tint: 'amber',
    why: 'Turn on Screen reader & taps so I can tap and read in other apps when you ask. If Android says it was denied: Settings › Apps › Dex › ⋮ › Allow restricted settings, then try again.',
  },
  overlay: {
    icon: Layers,
    tint: 'violet',
    why: 'Turn on Floating overlay to get a Stop button over other apps.',
  },
  files: {
    icon: FolderSearch,
    tint: 'cyan',
    why: 'Turn on Files so I can find a file by its name when you ask.',
  },
  battery_unrestricted: {
    icon: BatteryCharging,
    tint: 'green',
    why: 'Keep scheduled tasks and Dex Mesh running in the background on Vivo / iQOO.',
  },
};

const FALLBACK = { icon: Layers, tint: 'violet' as TintName, why: '' };

const OPTIONAL_PERMISSION_IDS = new Set(['files', 'accessibility', 'overlay', 'battery_unrestricted']);

export const AccessSheet: React.FC<AccessSheetProps> = ({
  visible,
  permissions,
  toolPolicies,
  onTogglePermission,
  onToggleToolPolicy,
  onClose,
  webSearch,
  onUpdateWebSearch,
  onSaveBraveKey,
}) => {
  const corePermissions = permissions.filter(
    p => !OPTIONAL_PERMISSION_IDS.has(p.id),
  );
  const total = corePermissions.length;
  const on = corePermissions.filter(p => p.enabled).length;
  const done = total > 0 && on === total;
  const firstMissing = corePermissions.find(p => !p.enabled);
  const missingLook = firstMissing ? LOOK[firstMissing.id] ?? FALLBACK : null;

  return (
    <BottomSheet
      visible={visible}
      title="Phone access & safety"
      subtitle="You decide what it can touch"
      onClose={onClose}
      tall
      contentGap={20}>
      <View style={[styles.status, done ? styles.statusDone : styles.statusWarn]}>
        <View style={styles.statusHead}>
          <View
            style={[
              styles.statusIcon,
              { backgroundColor: done ? tints.green.bg : 'rgba(251, 191, 36, 0.14)' },
            ]}>
            {done ? (
              <ShieldCheck size={22} color={tints.green.fg} />
            ) : (
              <ShieldAlert size={22} color={colors.statusWarn} />
            )}
          </View>
          <View style={styles.flex}>
            <Text style={styles.statusTitle}>
              {done ? 'All set' : on >= total - 1 ? 'Almost set up' : 'Let’s finish setting up'}
            </Text>
            <Text style={[styles.statusSub, { color: done ? tints.green.fg : colors.statusWarn }]}>
              {on} of {total} turned on
            </Text>
          </View>
        </View>
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={`${on} of ${total} permissions turned on`}
          style={styles.segments}>
          {corePermissions.map(p => (
            <View
              key={p.id}
              style={[styles.segment, { backgroundColor: p.enabled ? colors.accent : colors.track }]}
            />
          ))}
        </View>
        <Text style={styles.statusText}>
          {done
            ? 'Everything is on. You can still choose below what needs your OK first.'
            : missingLook?.why}
        </Text>
        {firstMissing ? (
          <TouchableOpacity
            accessibilityRole="button"
            style={styles.finishBtn}
            onPress={() => onTogglePermission(firstMissing.id)}>
            <Text style={styles.finishText}>Finish setup</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <Section label="WHAT IT CAN ACCESS">
        <View style={styles.group}>
          {permissions.map((p, i) => {
            const look = LOOK[p.id] ?? FALLBACK;
            const Icon = look.icon;
            const isOptional = OPTIONAL_PERMISSION_IDS.has(p.id);
            const offService =
              !p.enabled && p.kind === 'system_service' && !isOptional;
            const subtitle =
              p.id === 'accessibility' && p.enabled
                ? 'On · tap to pause for banking'
                : offService
                  ? 'Off · tap to allow in Settings'
                  : p.subtitle;
            return (
              <View key={p.id}>
                {i > 0 ? <View style={styles.dividerInset} /> : null}
                <TouchableOpacity
                  activeOpacity={0.75}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: p.enabled }}
                  accessibilityLabel={p.title}
                  style={styles.row}
                  onPress={() => onTogglePermission(p.id)}>
                  <View style={[styles.rowIcon, { backgroundColor: tints[look.tint].bg }]}>
                    <Icon size={19} color={tints[look.tint].fg} />
                  </View>
                  <View style={styles.flex}>
                    <Text style={styles.rowTitle}>{p.title}</Text>
                    <Text
                      style={[styles.rowSub, offService && { color: colors.statusWarn }]}
                      numberOfLines={2}>
                      {subtitle}
                    </Text>
                  </View>
                  <ToggleSwitch
                    value={p.enabled}
                    accessibilityLabel={p.title}
                    onValueChange={() => onTogglePermission(p.id)}
                  />
                </TouchableOpacity>
              </View>
            );
          })}
        </View>
      </Section>

      {webSearch && onUpdateWebSearch && onSaveBraveKey ? (
        <Section label="WEB SEARCH">
          <WebSearchSettings
            settings={webSearch}
            onChange={onUpdateWebSearch}
            onSaveBraveKey={onSaveBraveKey}
          />
        </Section>
      ) : null}

      <Section label="ASK ME BEFORE">
        <View style={styles.group}>
          {toolPolicies.map((t, i) => (
            <View key={t.name}>
              {i > 0 ? <View style={styles.divider} /> : null}
              <View style={styles.policyRow}>
                <View style={styles.flex}>
                  <Text style={styles.rowTitle}>{t.label}</Text>
                  <Text
                    style={[styles.rowSub, !t.requireApproval && { color: tints.green.fg }]}>
                    {t.requireApproval ? 'Asks you to confirm first' : 'Runs automatically'}
                  </Text>
                </View>
                <ToggleSwitch
                  value={t.requireApproval}
                  accessibilityLabel={`Ask before ${t.label.toLowerCase()}`}
                  onValueChange={() => onToggleToolPolicy(t.name)}
                />
              </View>
            </View>
          ))}
        </View>
      </Section>

      <View style={styles.note}>
        <Lock size={17} color={colors.accentBright} />
        <Text style={styles.noteText}>
          The AI runs on this phone, so what it reads stays on this phone. Web search sends
          only the search words.
        </Text>
      </View>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  status: {
    gap: 12,
    padding: 16,
    borderRadius: 22,
    borderWidth: 1,
    backgroundColor: colors.surface,
  },
  statusWarn: {
    borderColor: 'rgba(251, 191, 36, 0.30)',
  },
  statusDone: {
    borderColor: colors.statusLiveBorder,
  },
  statusHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  statusIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  statusSub: {
    fontSize: 13,
  },
  segments: {
    flexDirection: 'row',
    gap: 4,
  },
  segment: {
    flex: 1,
    height: 6,
    borderRadius: 3,
  },
  statusText: {
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.textSecondary,
  },
  finishBtn: {
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
  },
  finishText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.onAccent,
  },
  group: {
    paddingVertical: 4,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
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
  dividerInset: {
    height: 1,
    marginLeft: 66,
    marginRight: 14,
    backgroundColor: colors.borderSubtle,
  },
  divider: {
    height: 1,
    marginHorizontal: 14,
    backgroundColor: colors.borderSubtle,
  },
  policyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 18,
    backgroundColor: colors.surfaceRecessed,
  },
  noteText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
});
