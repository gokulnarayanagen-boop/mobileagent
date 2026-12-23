/**
 * The activity log: a plain record of everything Dex did on the
 * phone, kept on the device for 30 days. Tools report here from the
 * orchestrator; the Activity sheet reads it.
 */
import { useSyncExternalStore } from 'react';
import type {
  ActivityCategory,
  ActivityEntry,
  ActivityOutcome,
  ActivityUndo,
} from '../types/ui';

const STORAGE_KEY = 'mobileagent.v4.activity';
const KEEP_MS = 30 * 24 * 3600 * 1000;
const MAX_ENTRIES = 400;

let entries: ActivityEntry[] = [];
let hydrated = false;
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let counter = 0;

type Storage = {
  getItem: (k: string) => Promise<string | null>;
  setItem: (k: string, v: string) => Promise<void>;
};

function storage(): Storage | null {
  try {
    const mod = require('@react-native-async-storage/async-storage');
    const resolved = mod?.default ?? mod;
    if (
      resolved &&
      typeof resolved.getItem === 'function' &&
      typeof resolved.setItem === 'function'
    ) {
      return resolved as Storage;
    }
  } catch {
    // no storage available (tests, previews)
  }
  return null;
}

function emit() {
  listeners.forEach(l => l());
}

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      storage()
        ?.setItem(STORAGE_KEY, JSON.stringify(entries))
        ?.catch(() => {});
    } catch {
      // ignore write errors
    }
  }, 400);
  // Never keep a test runner or headless JS task alive just to save.
  (saveTimer as { unref?: () => void }).unref?.();
}

function prune(list: ActivityEntry[]): ActivityEntry[] {
  const cutoff = Date.now() - KEEP_MS;
  return list.filter(e => e.at >= cutoff).slice(0, MAX_ENTRIES);
}

export const ActivityLog = {
  async hydrate(): Promise<void> {
    if (hydrated) return;
    hydrated = true;
    try {
      const raw = await storage()?.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as ActivityEntry[];
        // Merge with anything recorded before hydration finished.
        const ids = new Set(entries.map(e => e.id));
        entries = prune([...entries, ...saved.filter(e => !ids.has(e.id))]);
        emit();
      }
    } catch {
      // Start fresh if storage is unreadable.
    }
  },

  all(): ActivityEntry[] {
    return entries;
  },

  record(input: {
    category: ActivityCategory;
    toolName: string;
    title: string;
    detail?: string;
    outcome: ActivityOutcome;
    undo?: ActivityUndo;
  }): ActivityEntry {
    counter += 1;
    const entry: ActivityEntry = {
      id: `act_${Date.now()}_${counter}`,
      at: Date.now(),
      ...input,
    };
    entries = prune([entry, ...entries]);
    emit();
    scheduleSave();
    return entry;
  },

  markUndone(id: string) {
    entries = entries.map(e => (e.id === id ? { ...e, undone: true } : e));
    emit();
    scheduleSave();
  },

  clear() {
    entries = [];
    emit();
    scheduleSave();
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

export function useActivityLog(): ActivityEntry[] {
  return useSyncExternalStore(ActivityLog.subscribe, ActivityLog.all, ActivityLog.all);
}

// ---------------------------------------------------------------------------
// Describing tool runs in plain words

const SKIP = new Set([
  'get_device_status',
  'list_installed_apps',
  'get_screen_elements',
  'list_reminders',
  // Memory has its own Undo in the chat and its own list in Personalize.
  'save_memory',
  'forget_memory',
  'search_past_chats',
]);

function str(v: unknown, fallback = ''): string {
  if (v === undefined || v === null) return fallback;
  return String(v).trim() || fallback;
}

function quote(text: string, max = 70): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return `“${t.length > max ? `${t.slice(0, max - 1)}…` : t}”`;
}

function countOf(result: unknown): number | null {
  if (Array.isArray(result)) return result.length;
  if (result && typeof result === 'object') {
    for (const k of ['items', 'notifications', 'messages', 'events', 'contacts']) {
      const v = (result as Record<string, unknown>)[k];
      if (Array.isArray(v)) return v.length;
    }
  }
  return null;
}

export interface ToolRunInfo {
  ok: boolean;
  result: unknown;
  error?: string;
  /** Device state captured before a settings change, for Undo. */
  before?: Record<string, unknown> | null;
}

export function describeToolRun(
  toolName: string,
  args: Record<string, unknown>,
  run: ToolRunInfo,
  approved: boolean,
): Parameters<typeof ActivityLog.record>[0] | null {
  if (SKIP.has(toolName)) return null;
  const outcome: ActivityOutcome = !run.ok
    ? 'failed'
    : approved
    ? 'approved'
    : 'automatic';
  const fail = run.error ? run.error.slice(0, 90) : 'Something went wrong';
  const n = countOf(run.result);

  switch (toolName) {
    case 'send_sms': {
      const who = str(args.contactName ?? args.recipient ?? args.phoneNumber, 'a contact');
      return {
        category: 'messages',
        toolName,
        title: run.ok ? `Sent SMS to ${who}` : `Couldn’t text ${who}`,
        detail: run.ok ? quote(str(args.body ?? args.message)) : fail,
        outcome,
      };
    }
    case 'reply_to_notification': {
      const who = str(args.recipient ?? args.title, 'a chat');
      const app = str(args.appName ?? args.channel);
      return {
        category: 'messages',
        toolName,
        title: run.ok ? `Replied to ${who}` : `Couldn’t reply to ${who}`,
        detail: run.ok
          ? `${quote(str(args.text ?? args.body ?? args.message))}${app ? ` · ${app}` : ''}`
          : fail,
        outcome,
      };
    }
    case 'read_sms':
      return {
        category: 'messages',
        toolName,
        title: run.ok ? `Read ${n ?? 'recent'} text messages` : 'Couldn’t read texts',
        detail: run.ok ? 'From your SMS inbox' : fail,
        outcome,
      };
    case 'get_recent_notifications':
      return {
        category: 'messages',
        toolName,
        title: run.ok ? `Read ${n ?? 'recent'} notifications` : 'Couldn’t read notifications',
        detail: run.ok ? 'To catch you up' : fail,
        outcome,
      };
    case 'search_contacts':
      return {
        category: 'messages',
        toolName,
        title: `Looked up ${quote(str(args.query, 'a contact'), 30)}`,
        detail: run.ok ? `${n ?? 0} matching contacts` : fail,
        outcome,
      };
    case 'make_call': {
      const who = str(args.contactName ?? args.phoneNumber ?? args.number, 'a number');
      return {
        category: 'calls',
        toolName,
        title: run.ok ? `Call to ${who}` : `Couldn’t call ${who}`,
        detail: run.ok ? 'Started from Dex' : fail,
        outcome,
      };
    }
    case 'set_volume': {
      const pct = str(args.percent ?? args.level ?? args.value);
      const stream = str(args.stream, 'media');
      const prev = run.before?.[stream === 'ring' ? 'ringVolumePct' : 'mediaVolumePct'];
      return {
        category: 'phone',
        toolName,
        title: run.ok ? `Set ${stream} volume to ${pct}%` : 'Couldn’t change the volume',
        detail: run.ok ? (typeof prev === 'number' ? `Was ${prev}%` : 'Phone settings') : fail,
        outcome,
        undo:
          run.ok && typeof prev === 'number'
            ? {
                tool: 'set_volume',
                args: { ...args, percent: prev, level: prev },
                label: `Undo: set ${stream} volume back to ${prev}%`,
              }
            : undefined,
      };
    }
    case 'set_brightness': {
      const pct = str(args.percent ?? args.level ?? args.value);
      const prev = run.before?.brightnessPct;
      return {
        category: 'phone',
        toolName,
        title: run.ok ? `Set brightness to ${pct}%` : 'Couldn’t change brightness',
        detail: run.ok ? (typeof prev === 'number' ? `Was ${prev}%` : 'Phone settings') : fail,
        outcome,
        undo:
          run.ok && typeof prev === 'number'
            ? {
                tool: 'set_brightness',
                args: { ...args, percent: prev, level: prev },
                label: `Undo: set brightness back to ${prev}%`,
              }
            : undefined,
      };
    }
    case 'set_flashlight': {
      const on = args.enabled === true || args.enabled === 'true' || args.on === true;
      return {
        category: 'phone',
        toolName,
        title: run.ok
          ? `Turned ${on ? 'on' : 'off'} the flashlight`
          : 'Couldn’t switch the flashlight',
        detail: run.ok ? 'Phone settings' : fail,
        outcome,
        undo: run.ok
          ? {
              tool: 'set_flashlight',
              args: { enabled: !on },
              label: `Undo: turn the flashlight ${on ? 'off' : 'on'}`,
            }
          : undefined,
      };
    }
    case 'set_hotspot': {
      const res = run.result as { enabled?: boolean; toggled?: boolean; already?: boolean } | null;
      const on = res?.enabled ?? (args.enabled === true || args.enabled === 'true' || args.on === true);
      if (!run.ok) {
        return {
          category: 'phone',
          toolName,
          title: 'Couldn’t switch the hotspot',
          detail: fail,
          outcome,
        };
      }
      if (res?.toggled) {
        return {
          category: 'phone',
          toolName,
          title: `Turned ${on ? 'on' : 'off'} the hotspot`,
          detail: res.already ? 'Already in that state' : 'Phone settings',
          outcome,
          undo: {
            tool: 'set_hotspot',
            args: { enabled: !on },
            label: `Undo: turn the hotspot ${on ? 'off' : 'on'}`,
          },
        };
      }
      return {
        category: 'phone',
        toolName,
        title: 'Opened Hotspot settings',
        detail: `Tap the switch to turn it ${on ? 'on' : 'off'}`,
        outcome,
      };
    }
    case 'set_ringer_mode': {
      const res = run.result as { mode?: string; applied?: boolean; needsDndAccess?: boolean } | null;
      const mode = str(res?.mode ?? args.mode, 'normal');
      return {
        category: 'phone',
        toolName,
        title: !run.ok
          ? 'Couldn’t change sound mode'
          : res?.applied
            ? `Set sound mode to ${mode}`
            : 'Opened Do Not Disturb access',
        detail: !run.ok
          ? fail
          : res?.applied
            ? 'Phone settings'
            : 'Needed to switch Silent mode',
        outcome,
      };
    }
    case 'set_dnd': {
      const res = run.result as { enabled?: boolean; applied?: boolean; needsDndAccess?: boolean } | null;
      const on = res?.enabled ?? (args.enabled === true || args.enabled === 'true' || args.on === true);
      return {
        category: 'phone',
        toolName,
        title: !run.ok
          ? 'Couldn’t change Do Not Disturb'
          : res?.applied
            ? `Turned ${on ? 'on' : 'off'} Do Not Disturb`
            : 'Opened Do Not Disturb access',
        detail: !run.ok
          ? fail
          : res?.applied
            ? 'Phone settings'
            : 'Allow Dex to toggle Do Not Disturb',
        outcome,
        undo:
          run.ok && res?.applied
            ? {
                tool: 'set_dnd',
                args: { enabled: !on },
                label: `Undo: turn ${on ? 'off' : 'on'} Do Not Disturb`,
              }
            : undefined,
      };
    }
    case 'set_auto_rotate': {
      const res = run.result as { enabled?: boolean; applied?: boolean } | null;
      const on = res?.enabled ?? (args.enabled === true || args.enabled === 'true' || args.on === true);
      return {
        category: 'phone',
        toolName,
        title: !run.ok
          ? 'Couldn’t change Auto-rotate'
          : res?.applied
            ? `Turned ${on ? 'on' : 'off'} Auto-rotate`
            : 'Opened Modify system settings',
        detail: !run.ok
          ? fail
          : res?.applied
            ? 'Phone settings'
            : 'Allow Dex to change rotation',
        outcome,
        undo:
          run.ok && res?.applied
            ? {
                tool: 'set_auto_rotate',
                args: { enabled: !on },
                label: `Undo: turn ${on ? 'off' : 'on'} Auto-rotate`,
              }
            : undefined,
      };
    }
    case 'control_media': {
      const action = str(args.action, 'toggle');
      return {
        category: 'phone',
        toolName,
        title: run.ok ? `Media: ${action}` : 'Couldn’t control playback',
        detail: run.ok ? 'Media controls' : fail,
        outcome,
      };
    }
    case 'set_wifi': {
      const label = str(args.label, 'Wi-Fi');
      return {
        category: 'phone',
        toolName,
        title: run.ok ? `Opened ${label} controls` : `Couldn’t open ${label} controls`,
        detail: run.ok ? 'Tap to toggle' : fail,
        outcome,
      };
    }
    case 'set_bluetooth': {
      const res = run.result as { mode?: string } | null;
      return {
        category: 'phone',
        toolName,
        title: run.ok
          ? res?.mode === 'prompt'
            ? 'Asked to turn on Bluetooth'
            : 'Opened Bluetooth settings'
          : 'Couldn’t open Bluetooth controls',
        detail: run.ok ? 'Phone settings' : fail,
        outcome,
      };
    }
    case 'open_system_setting': {
      const label = str(args.label ?? args.target, 'Phone');
      return {
        category: 'phone',
        toolName,
        title: run.ok ? `Opened ${label} settings` : `Couldn’t open ${label} settings`,
        detail: run.ok ? 'Android Settings' : fail,
        outcome,
      };
    }
    case 'pause_accessibility':
      return {
        category: 'phone',
        toolName,
        title: run.ok ? 'Paused Screen reader & taps' : 'Couldn’t pause Screen reader & taps',
        detail: run.ok ? 'Banking-safe mode' : fail,
        outcome,
      };
    case 'navigate_to':
      return {
        category: 'apps',
        toolName,
        title: run.ok
          ? `Started navigation to ${str(args.destination, 'destination')}`
          : 'Couldn’t start navigation',
        detail: run.ok ? 'Google Maps' : fail,
        outcome,
      };
    case 'search_maps':
      return {
        category: 'apps',
        toolName,
        title: run.ok
          ? `Searched Maps for ${quote(str(args.query), 40)}`
          : 'Couldn’t search Maps',
        detail: run.ok ? 'Google Maps' : fail,
        outcome,
      };
    case 'play_media_query':
      return {
        category: 'apps',
        toolName,
        title: run.ok
          ? `Played ${quote(str(args.query), 40)}`
          : 'Couldn’t play media',
        detail: run.ok ? str((run.result as Record<string, unknown> | null)?.app, 'Media app') : fail,
        outcome,
      };
    case 'get_now_playing':
      return {
        category: 'phone',
        toolName,
        title: run.ok ? 'Checked what’s playing' : 'Couldn’t check Now Playing',
        detail: run.ok
          ? str((run.result as Record<string, unknown> | null)?.title, 'Media session')
          : fail,
        outcome,
      };
    case 'send_email':
      return {
        category: 'messages',
        toolName,
        title: run.ok
          ? `Drafted email${args.to ? ` to ${str(args.to)}` : ''}`
          : 'Couldn’t open email app',
        detail: run.ok ? str(args.subject, 'In your email app') : fail,
        outcome,
      };
    case 'send_telegram':
      return {
        category: 'messages',
        toolName,
        title: run.ok
          ? `Opened Telegram chat with ${str(args.recipient ?? args.contactName ?? args.phoneNumber, 'a contact')}`
          : 'Couldn’t open Telegram',
        detail: run.ok ? quote(str(args.message ?? args.body)) : fail,
        outcome,
      };
    case 'save_contact':
      return {
        category: 'phone',
        toolName,
        title: run.ok
          ? `Opened Add Contact for ${str(args.name, 'new contact')}`
          : 'Couldn’t open Add Contact',
        detail: run.ok ? str(args.phone, 'Contacts') : fail,
        outcome,
      };
    case 'delete_calendar_event':
      return {
        category: 'plans',
        toolName,
        title: run.ok
          ? `Deleted “${str((run.result as Record<string, unknown> | null)?.title ?? args.title, 'Event')}”`
          : 'Couldn’t delete calendar event',
        detail: run.ok ? 'Phone calendar' : fail,
        outcome,
      };
    case 'open_clock':
      return {
        category: 'phone',
        toolName,
        title: run.ok ? `Opened Clock (${str(args.target, 'alarms')})` : 'Couldn’t open Clock',
        detail: run.ok ? 'Clock app' : fail,
        outcome,
      };
    case 'get_latest_otp':
      return {
        category: 'messages',
        toolName,
        title: run.ok ? 'Checked for latest OTP' : 'Couldn’t read OTP',
        detail: run.ok
          ? (run.result as { found?: boolean } | null)?.found
            ? 'Copied verification code'
            : 'No recent OTP found'
          : fail,
        outcome,
      };
    case 'dismiss_notifications':
      return {
        category: 'messages',
        toolName,
        title: run.ok ? 'Cleared notifications' : 'Couldn’t clear notifications',
        detail: run.ok
          ? `${Number((run.result as { dismissed?: number } | null)?.dismissed ?? 0)} cleared`
          : fail,
        outcome,
      };
    case 'control_ir_appliance':
      return {
        category: 'phone',
        toolName,
        title: run.ok
          ? `Sent IR signal (${str(args.brand)} ${str(args.deviceType)} ${str(args.action)})`.trim()
          : 'Couldn’t send IR signal',
        detail: run.ok
          ? str((run.result as { label?: string } | null)?.label, 'Infrared remote')
          : fail,
        outcome,
      };
    case 'ring_phone':
      return {
        category: 'phone',
        toolName,
        title: args.stop === true || args.stop === 'true' ? 'Stopped phone ring' : 'Rang phone alarm',
        detail: run.ok ? 'Local speaker' : fail,
        outcome,
      };
    case 'find_files': {
      const r = run.result as { needsAccess?: boolean; files?: unknown[] } | null;
      if (r?.needsAccess) return null;
      return {
        category: 'phone',
        toolName,
        title: run.ok ? 'Looked for a file' : 'Couldn’t look for files',
        detail: run.ok ? [str(args.query) && quote(str(args.query)), 'names only, on this phone'].filter(Boolean).join(' · ') : fail,
        outcome,
      };
    }
    case 'find_photos':
      if ((run.result as { needsAccess?: boolean } | null)?.needsAccess) return null;
      return {
        category: 'phone',
        toolName,
        title: run.ok ? 'Showed photos' : 'Couldn’t look for photos',
        detail: run.ok ? 'by date and folder, on this phone' : fail,
        outcome,
      };
    case 'get_expense_summary':
      return {
        category: 'messages',
        toolName,
        title: run.ok ? 'Summarized bank & UPI expenses' : 'Couldn’t read expense SMS',
        detail: run.ok ? 'Analyzed locally on your phone' : fail,
        outcome,
      };
    case 'set_timer':
    case 'set_alarm':
      return {
        category: 'phone',
        toolName,
        title: run.ok
          ? toolName === 'set_timer'
            ? `Started a ${str(args.minutes ?? args.durationMinutes, '')} min timer`.replace('  ', ' ')
            : `Set an alarm for ${str(args.time ?? `${str(args.hour)}:${str(args.minute, '00')}`)}`
          : `Couldn’t set the ${toolName === 'set_timer' ? 'timer' : 'alarm'}`,
        detail: run.ok ? str(args.label, 'In your clock app') : fail,
        outcome,
      };
    case 'set_clipboard':
      return {
        category: 'phone',
        toolName,
        title: 'Copied text',
        detail: quote(str(args.text)),
        outcome,
      };
    case 'open_app':
      return {
        category: 'apps',
        toolName,
        title: run.ok
          ? `Opened ${str(args.query ?? args.appName ?? args.packageName, 'an app')}`
          : `Couldn’t open ${str(args.query ?? args.appName, 'the app')}`,
        detail: run.ok ? 'From Dex' : fail,
        outcome,
      };
    case 'open_url':
      return {
        category: 'apps',
        toolName,
        title: run.ok ? 'Opened a link' : 'Couldn’t open the link',
        detail: run.ok ? str(args.url) : fail,
        outcome,
      };
    case 'read_screen_text':
      return {
        category: 'apps',
        toolName,
        title: run.ok ? 'Read your screen' : 'Couldn’t read the screen',
        detail: run.ok ? 'To summarize what’s open' : fail,
        outcome,
      };
    case 'perform_ui_action': {
      const target = str(args.text ?? args.label ?? args.target ?? args.description);
      return {
        category: 'apps',
        toolName,
        title: run.ok
          ? target
            ? `Tapped ${quote(target, 40)}`
            : 'Did an on-screen action'
          : 'Couldn’t do the on-screen action',
        detail: run.ok ? 'In another app' : fail,
        outcome,
      };
    }
    case 'web_search': {
      const removed = Array.isArray(args.removed) ? (args.removed as string[]) : [];
      return {
        category: 'apps',
        toolName,
        title: run.ok ? 'Searched the web' : 'Web search didn’t work',
        detail: run.ok
          ? `${quote(str(args.query))}${removed.length ? ` · kept private: ${removed.join(', ')}` : ''}`
          : fail,
        outcome,
      };
    }
    case 'fetch_url':
      return {
        category: 'apps',
        toolName,
        title: run.ok ? 'Opened a web page' : 'Couldn’t open the web page',
        detail: run.ok ? str(args.url) : fail,
        outcome,
      };
    case 'create_reminder': {
      const title = str(args.title, 'Reminder');
      const id = str((run.result as Record<string, unknown> | null)?.id);
      return {
        category: 'plans',
        toolName,
        title: run.ok ? `Set a reminder: ${title}` : 'Couldn’t set the reminder',
        detail: run.ok
          ? str((run.result as Record<string, unknown> | null)?.whenLabel, 'Reminder')
          : fail,
        outcome,
        undo:
          run.ok && id
            ? { tool: 'cancel_reminder', args: { id }, label: `Undo: delete reminder ${title}` }
            : undefined,
      };
    }
    case 'cancel_reminder':
      return {
        category: 'plans',
        toolName,
        title: run.ok ? 'Deleted a reminder' : 'Couldn’t delete the reminder',
        detail: run.ok ? str(args.title, 'Reminder') : fail,
        outcome,
      };
    case 'add_calendar_event':
      return {
        category: 'plans',
        toolName,
        title: run.ok
          ? `Added “${str(args.title, 'Event')}” to your calendar`
          : 'Couldn’t add the event',
        detail: run.ok
          ? str((run.result as Record<string, unknown> | null)?.whenLabel, 'Calendar')
          : fail,
        outcome,
      };
    case 'get_calendar_events':
      return {
        category: 'plans',
        toolName,
        title: run.ok ? `Checked your calendar` : 'Couldn’t read the calendar',
        detail: run.ok ? `${n ?? 0} events` : fail,
        outcome,
      };
    default:
      return {
        category: 'apps',
        toolName,
        title: run.ok ? toolName.replace(/_/g, ' ') : `Couldn’t run ${toolName.replace(/_/g, ' ')}`,
        detail: run.ok ? undefined : fail,
        outcome,
      };
  }
}

/** Every request that leaves the phone goes in the Activity log. */
export function logOutgoing(what: string, ok = true, error?: string): void {
  try {
    const entry = describeToolRun('web_search', { query: what, removed: [] }, { ok, result: null, error }, false);
    if (entry) ActivityLog.record(entry);
  } catch {
    // Logging must never break an answer.
  }
}
