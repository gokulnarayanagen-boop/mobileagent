/**
 * The steps the agent took for a reply, shown as small chips
 * ("✓ Read notifications"). Tap to see what each step found.
 */
import React, { useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { Check, ChevronDown, ChevronUp, CircleAlert, Minus } from 'lucide-react-native';
import type { ToolCallStatus, ToolCallTrace } from '../../types/ui';
import { colors, tints } from '../theme';
import { Text } from '../Text';

interface StepTimelinePillProps {
  traces: ToolCallTrace[];
}

/** [while running, when done] */
const STEP_LABELS: Record<string, [string, string]> = {
  get_device_status: ['Checking your phone', 'Checked your phone'],
  morning_brief: ['Putting your brief together', 'Brief ready'],
  live_price: ['Getting the live price', 'Got the live price'],
  send_whatsapp: ['Opening WhatsApp', 'Opened WhatsApp'],
  list_installed_apps: ['Looking at your apps', 'Checked your apps'],
  open_app: ['Opening the app', 'Opened the app'],
  open_url: ['Opening the link', 'Opened the link'],
  search_contacts: ['Finding the contact', 'Found the contact'],
  read_sms: ['Reading texts', 'Read texts'],
  send_sms: ['Sending the text', 'Sent the text'],
  get_recent_notifications: ['Reading notifications', 'Read notifications'],
  reply_to_notification: ['Sending the reply', 'Sent the reply'],
  read_screen_text: ['Reading the screen', 'Read the screen'],
  get_screen_elements: ['Looking at the screen', 'Looked at the screen'],
  perform_ui_action: ['Tapping in the app', 'Tapped in the app'],
  get_clipboard: ['Reading the clipboard', 'Read the clipboard'],
  set_clipboard: ['Copying', 'Copied'],
  set_flashlight: ['Switching the torch', 'Switched the torch'],
  set_hotspot: ['Switching the hotspot', 'Updated hotspot'],
  set_ringer_mode: ['Changing sound mode', 'Updated sound mode'],
  set_dnd: ['Switching Do Not Disturb', 'Updated Do Not Disturb'],
  set_auto_rotate: ['Changing Auto-rotate', 'Updated Auto-rotate'],
  control_media: ['Controlling playback', 'Updated playback'],
  set_wifi: ['Opening Internet controls', 'Opened Internet controls'],
  set_bluetooth: ['Opening Bluetooth controls', 'Opened Bluetooth controls'],
  pause_accessibility: ['Pausing screen reader', 'Paused screen reader'],
  open_system_setting: ['Opening settings', 'Opened settings'],
  navigate_to: ['Starting navigation', 'Started navigation'],
  search_maps: ['Opening Maps', 'Opened Maps'],
  play_media_query: ['Opening media player', 'Opened media player'],
  get_now_playing: ['Checking what’s playing', 'Checked what’s playing'],
  send_email: ['Opening email draft', 'Opened email draft'],
  send_telegram: ['Opening Telegram', 'Opened Telegram'],
  save_contact: ['Opening Add Contact', 'Opened Add Contact'],
  delete_calendar_event: ['Removing calendar event', 'Removed calendar event'],
  open_clock: ['Opening Clock', 'Opened Clock'],
  get_latest_otp: ['Finding your latest OTP', 'Checked for OTP'],
  dismiss_notifications: ['Clearing notifications', 'Cleared notifications'],
  get_expense_summary: ['Scanning expense SMS locally', 'Summarized expenses'],
  control_ir_appliance: ['Sending IR remote signal', 'Sent IR remote signal'],
  ring_phone: ['Ringing phone', 'Rang phone'],
  dex_mesh: ['Asking your other device', 'Answered from your other device'],
  set_volume: ['Changing the volume', 'Changed the volume'],
  set_brightness: ['Changing brightness', 'Changed brightness'],
  set_alarm: ['Setting the alarm', 'Set the alarm'],
  set_timer: ['Starting the timer', 'Started the timer'],
  make_call: ['Calling', 'Placed the call'],
  create_reminder: ['Setting the reminder', 'Set the reminder'],
  list_reminders: ['Checking reminders', 'Checked reminders'],
  cancel_reminder: ['Removing the reminder', 'Removed the reminder'],
  get_calendar_events: ['Reading your calendar', 'Read your calendar'],
  add_calendar_event: ['Adding the event', 'Added the event'],
  find_photos: ['Looking through your photos', 'Looked through your photos'],
  find_files: ['Looking through file names', 'Looked through file names'],
  fetch_url: ['Reading the page', 'Read the page'],
  save_memory: ['Saving to memory', 'Saved to memory'],
  forget_memory: ['Forgetting it', 'Forgot it'],
  search_past_chats: ['Searching earlier chats', 'Searched earlier chats'],
  summarize_chat: ['Catching up on earlier messages', 'Caught up on earlier messages'],
  read_attachment: ['Reading what you attached', 'Read what you attached'],
  schedule_task: ['Scheduling the task', 'Scheduled the task'],
  map_search: ['Looking at the map', 'Looked at the map'],
};

export function stepLabel(trace: ToolCallTrace): string {
  if (trace.toolName === 'ask_cloud') {
    const model = String(trace.args.model ?? 'Claude');
    if (trace.status === 'running') return `Asking ${model}`;
    if (trace.status === 'error') return `${model} couldn’t answer`;
    return `Answered by ${model}`;
  }
  if (trace.toolName === 'web_search') {
    // Safeguard: always show the exact words that left the phone.
    const q = String(trace.args.query ?? '');
    const shown = q.length > 42 ? `${q.slice(0, 41)}…` : q;
    if (trace.status === 'running') return `Searching the web for “${shown}”`;
    if (trace.status === 'error') return 'Web search failed';
    return `Searched: “${shown}”`;
  }
  const pair = STEP_LABELS[trace.toolName];
  const base = pair
    ? pair[trace.status === 'running' ? 0 : 1]
    : trace.toolName.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
  if (trace.status === 'error') return `${pair ? pair[0] : base} failed`;
  if (trace.status === 'denied') return `${pair ? pair[0] : base} · skipped`;
  return base;
}

const STATUS_TEXT: Record<ToolCallStatus, string> = {
  running: 'Working',
  success: 'Done',
  error: 'Didn’t work',
  denied: 'Skipped',
};

export const StepTimelinePill: React.FC<StepTimelinePillProps> = ({ traces }) => {
  const [expanded, setExpanded] = useState(false);
  if (!traces.length) return null;

  // Repeated calls of the same tool read as one step.
  const chips: ToolCallTrace[] = [];
  for (const t of traces) {
    const prev = chips[chips.length - 1];
    if (prev && prev.toolName === t.toolName && prev.status === t.status) continue;
    chips.push(t);
  }
  const hasDetails = traces.some(t => t.resultSummary);

  return (
    <View style={styles.wrap}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`Steps: ${chips.map(stepLabel).join(', ')}`}
        accessibilityHint={hasDetails ? (expanded ? 'Hide details' : 'Show details') : undefined}
        accessibilityState={{ expanded }}
        activeOpacity={hasDetails ? 0.7 : 1}
        disabled={!hasDetails}
        onPress={() => setExpanded(v => !v)}
        style={styles.chips}>
        {chips.map(t => {
          const running = t.status === 'running';
          const bad = t.status === 'error';
          const skipped = t.status === 'denied';
          return (
            <View
              key={t.id}
              style={[
                styles.chip,
                running && styles.chipRunning,
                bad && styles.chipBad,
              ]}>
              {running ? (
                <ActivityIndicator size={12} color={colors.accentBright} />
              ) : bad ? (
                <CircleAlert size={13} color={colors.statusDanger} />
              ) : skipped ? (
                <Minus size={13} color={colors.statusWarn} />
              ) : (
                <Check size={13} color={tints.green.fg} strokeWidth={2.6} />
              )}
              <Text
                style={[styles.chipText, running && styles.chipTextRunning]}
                numberOfLines={1}>
                {stepLabel(t)}
              </Text>
            </View>
          );
        })}
        {hasDetails ? (
          <View style={styles.more}>
            {expanded ? (
              <ChevronUp size={14} color={colors.textMuted} />
            ) : (
              <ChevronDown size={14} color={colors.textMuted} />
            )}
          </View>
        ) : null}
      </TouchableOpacity>

      {expanded ? (
        <View style={styles.details}>
          {traces.map(t => (
            <View key={t.id} style={styles.detailRow}>
              <View style={styles.detailHead}>
                <Text style={styles.detailTitle}>{stepLabel(t)}</Text>
                <Text style={styles.detailMeta}>
                  {STATUS_TEXT[t.status]}
                  {t.durationMs ? ` · ${(t.durationMs / 1000).toFixed(1)} s` : ''}
                </Text>
              </View>
              {t.resultSummary ? (
                <Text style={styles.detailText} numberOfLines={4}>
                  {t.resultSummary}
                </Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    gap: 8,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  chip: {
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipRunning: {
    borderColor: colors.accentBorder,
    backgroundColor: colors.accentSofter,
  },
  chipBad: {
    borderColor: colors.statusDangerBorder,
    backgroundColor: colors.statusDangerSoft,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  chipTextRunning: {
    color: colors.accentBright,
  },
  more: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  details: {
    gap: 10,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.surfaceRecessed,
  },
  detailRow: {
    gap: 3,
  },
  detailHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  detailTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  detailMeta: {
    fontSize: 12,
    color: colors.textMuted,
  },
  detailText: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.textSecondary,
  },
});
