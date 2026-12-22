import React, { useMemo, useState } from 'react';
import { Alert, StyleSheet, TouchableOpacity, View } from 'react-native';
import {
  Bell,
  MessageSquare,
  MousePointer2,
  Phone,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react-native';
import { ActivityLog, useActivityLog } from '../../activity/ActivityLog';
import { TOOL_SPECS } from '../../tools/ToolRegistry';
import { DeviceAgent } from '../../native/DeviceAgent';
import { PlansStore } from '../../plans/PlansStore';
import type { ActivityCategory, ActivityEntry } from '../../types/ui';
import { colors, tints, type TintName } from '../theme';
import { BottomSheet, Section, SmallButton } from '../components/Sheet';
import { Text } from '../Text';

type Filter = 'all' | ActivityCategory;

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'messages', label: 'Messages' },
  { id: 'calls', label: 'Calls' },
  { id: 'phone', label: 'Phone settings' },
  { id: 'apps', label: 'In other apps' },
  { id: 'plans', label: 'Plans' },
];

const LOOK: Record<ActivityCategory, { icon: typeof Bell; tint: TintName }> = {
  messages: { icon: MessageSquare, tint: 'green' },
  calls: { icon: Phone, tint: 'blue' },
  phone: { icon: SlidersHorizontal, tint: 'amber' },
  apps: { icon: MousePointer2, tint: 'violet' },
  plans: { icon: Bell, tint: 'pink' },
};

const STATUS = {
  approved: { label: 'You approved', bg: 'rgba(45, 212, 191, 0.14)', fg: '#5EEAD4' },
  automatic: { label: 'Automatic', bg: 'rgba(166, 217, 209, 0.12)', fg: '#A6D9D1' },
  stopped: { label: 'You stopped it', bg: 'rgba(251, 191, 36, 0.14)', fg: '#FCD34D' },
  failed: { label: 'Failed', bg: 'rgba(251, 113, 133, 0.14)', fg: '#FDA4AF' },
} as const;

function timeLabel(ms: number): string {
  const d = new Date(ms);
  let h = d.getHours();
  const m = d.getMinutes();
  const ap = h >= 12 ? 'PM' : 'AM';
  h %= 12;
  if (h === 0) h = 12;
  return `${h}:${String(m).padStart(2, '0')} ${ap}`;
}

function dayKey(ms: number): string {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - d.getTime()) / 86400000);
  if (diff === 0) return 'TODAY';
  if (diff === 1) return 'YESTERDAY';
  return d
    .toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
    .toUpperCase();
}

interface ActivitySheetProps {
  visible: boolean;
  onClose: () => void;
}

export const ActivitySheet: React.FC<ActivitySheetProps> = ({ visible, onClose }) => {
  const entries = useActivityLog();
  const [filter, setFilter] = useState<Filter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  const startToday = new Date();
  startToday.setHours(0, 0, 0, 0);
  const todayEntries = entries.filter(e => e.at >= startToday.getTime());
  const approvedCount = todayEntries.filter(e => e.outcome === 'approved').length;
  const stoppedCount = todayEntries.filter(e => e.outcome === 'stopped').length;

  const groups = useMemo(() => {
    const shown = entries.filter(e => filter === 'all' || e.category === filter);
    const out: Array<{ label: string; items: ActivityEntry[] }> = [];
    for (const e of shown) {
      const key = dayKey(e.at);
      const last = out[out.length - 1];
      if (last && last.label === key) last.items.push(e);
      else out.push({ label: key, items: [e] });
    }
    return out;
  }, [entries, filter]);

  const undo = async (entry: ActivityEntry) => {
    if (!entry.undo) return;
    setBusyId(entry.id);
    try {
      if (entry.undo.tool === 'cancel_reminder') {
        await PlansStore.remove(String(entry.undo.args.id ?? ''));
      } else {
        await TOOL_SPECS[entry.undo.tool].execute(entry.undo.args, DeviceAgent);
      }
      ActivityLog.markUndone(entry.id);
    } catch (e) {
      Alert.alert('Couldn’t undo', e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      title="Activity"
      subtitle="Everything Dex did for you"
      onClose={onClose}
      tall>
      <View style={styles.stats}>
        <View style={styles.stat}>
          <Text style={styles.statValue}>{todayEntries.length}</Text>
          <Text style={styles.statLabel}>actions today</Text>
        </View>
        <View style={styles.stat}>
          <Text style={[styles.statValue, { color: colors.accentBright }]}>{approvedCount}</Text>
          <Text style={styles.statLabel}>you approved</Text>
        </View>
        <View style={styles.stat}>
          <Text style={[styles.statValue, { color: colors.statusWarn }]}>{stoppedCount}</Text>
          <Text style={styles.statLabel}>stopped</Text>
        </View>
      </View>

      <View style={styles.filters} accessibilityRole="radiogroup">
        {FILTERS.map(f => {
          const active = f.id === filter;
          return (
            <TouchableOpacity
              key={f.id}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={[styles.filter, active && styles.filterActive]}
              onPress={() => setFilter(f.id)}>
              <Text style={[styles.filterText, active && styles.filterTextActive]}>
                {f.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {groups.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText}>
            {entries.length === 0
              ? 'Nothing yet. When Dex sends, calls, changes a setting or sets a reminder, it shows up here.'
              : 'Nothing of this kind yet.'}
          </Text>
        </View>
      ) : null}

      {groups.map(g => (
        <Section key={g.label} label={g.label}>
          <View style={styles.group}>
            {g.items.map((it, i) => {
              const look = LOOK[it.category] ?? LOOK.apps;
              const Icon = look.icon;
              const status = it.undone
                ? { label: 'Undone', bg: 'rgba(166, 217, 209, 0.12)', fg: '#A6D9D1' }
                : STATUS[it.outcome];
              return (
                <View key={it.id} style={[styles.item, i > 0 && styles.itemDivider]}>
                  <View style={[styles.itemIcon, { backgroundColor: tints[look.tint].bg }]}>
                    <Icon size={19} color={tints[look.tint].fg} />
                  </View>
                  <View style={styles.itemText}>
                    <Text style={styles.itemTitle}>{it.title}</Text>
                    {it.detail ? (
                      <Text style={styles.itemDetail} numberOfLines={2}>
                        {it.detail}
                      </Text>
                    ) : null}
                    <View style={styles.metaRow}>
                      <Text style={styles.metaTime}>{timeLabel(it.at)}</Text>
                      <View style={[styles.badge, { backgroundColor: status.bg }]}>
                        <Text style={[styles.badgeText, { color: status.fg }]}>
                          {status.label}
                        </Text>
                      </View>
                    </View>
                  </View>
                  {it.undo && !it.undone ? (
                    <TouchableOpacity
                      accessibilityLabel={it.undo.label}
                      disabled={busyId === it.id}
                      style={styles.undoBtn}
                      onPress={() => undo(it)}>
                      <Text style={styles.undoText}>{busyId === it.id ? '…' : 'Undo'}</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              );
            })}
          </View>
        </Section>
      ))}

      <View style={styles.footerNote}>
        <ShieldCheck size={18} color={colors.accentBright} />
        <Text style={styles.footerText}>Kept on this phone for 30 days</Text>
        <SmallButton
          label="Clear history"
          tone="danger"
          disabled={entries.length === 0}
          onPress={() =>
            Alert.alert('Clear activity history?', 'This only removes the log, not what was done.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Clear', style: 'destructive', onPress: () => ActivityLog.clear() },
            ])
          }
        />
      </View>
    </BottomSheet>
  );
};

const styles = StyleSheet.create({
  stats: {
    flexDirection: 'row',
    gap: 8,
  },
  stat: {
    flex: 1,
    gap: 2,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  statValue: {
    fontSize: 22,
    lineHeight: 26,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  statLabel: {
    fontSize: 12,
    color: colors.textMuted,
  },
  filters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  filter: {
    height: 36,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  filterActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accent,
  },
  filterText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  filterTextActive: {
    fontWeight: '700',
    color: colors.onAccent,
  },
  group: {
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingVertical: 4,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  itemDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  itemIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  itemTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  itemDetail: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  metaRow: {
    height: 22,
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  metaTime: {
    fontSize: 12,
    color: colors.textMuted,
  },
  badge: {
    height: 22,
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderRadius: 11,
  },
  badgeText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  undoBtn: {
    alignSelf: 'center',
    height: 44,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  undoText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  empty: {
    paddingVertical: 28,
    paddingHorizontal: 16,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  emptyText: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.textMuted,
    textAlign: 'center',
  },
  footerNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: colors.surfaceRecessed,
  },
  footerText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
});
