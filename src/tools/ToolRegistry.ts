import { DeviceAgent, type SystemSettingTarget } from '../native/DeviceAgent';
import { PlansNativeApi } from '../native/NativeBridges';
import {
  buildAgenda,
  hasCalendarAccess,
  PlansStore,
  requestCalendarAccess,
} from '../plans/PlansStore';
import { dayLabel, parseDayRange, parseWhen, whenLabel } from '../plans/timeParser';
import { MemoryBank } from '../memory/MemoryBank';
import {
  extractLatestOtp,
  mergeOtpSources,
  periodCutoffMs,
  summarizeExpenses,
  type ExpensePeriod,
} from '../agent/OtpAndExpenses';
import { findInstalledApp } from '../agent/AppNames';
import { bestTitle } from '../plans/planRequests';
import { ExpenseExclusions, ManualExpenses } from '../agent/ExpenseExclusions';
import { withKinds } from '../day/ownKinds';
import type { FileToolResult } from '../files/fileCard';
import { askFromArgs } from '../files/findFile';
import { photoQuery, photosFromArgs, type PhotoToolResult } from '../files/photos';
import { searchFiles } from '../files/searchFiles';
import { PaymentChoices } from '../day/payments';
import type { ToolPolicyItem, UserPreferences } from '../types/ui';
import { callKey, closingAt, looseJson, readSegment, toolNamed, unknownCall, writtenCall } from './ToolCalls';

export interface ParsedToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface ToolSpec {
  name: string;
  description: string;
  parametersHint: string;
  defaultConfirm: boolean;
  execute: (
    args: Record<string, unknown>,
    device: typeof DeviceAgent,
  ) => Promise<unknown>;
}

const DEFAULT_CONFIRM_TOOLS = new Set([
  'send_sms',
  'send_whatsapp',
  'send_telegram',
  'reply_to_notification',
  'make_call',
  'perform_ui_action',
]);

function parseBoolArg(args: Record<string, unknown>, defaultVal = true): boolean {
  const raw =
    args.enabled !== undefined
      ? args.enabled
      : args.on !== undefined
        ? args.on
        : defaultVal;
  if (typeof raw === 'string') {
    const s = raw.trim().toLowerCase();
    return s === 'true' || s === 'on' || s === '1' || s === 'yes';
  }
  return raw === true || raw === 1;
}

export const TOOL_SPECS: Record<string, ToolSpec> = {
  get_device_status: {
    name: 'get_device_status',
    description: 'Get live battery, charging, Wi-Fi, volume, brightness, DND, flashlight, and RAM.',
    parametersHint: '{}',
    defaultConfirm: false,
    execute: async (_args, device) => device.getDeviceStatus(),
  },
  list_installed_apps: {
    name: 'list_installed_apps',
    description: 'List installed launchable Android apps.',
    parametersHint: '{}',
    defaultConfirm: false,
    execute: async (_args, device) => {
      const apps = await device.listInstalledApps();
      return { count: apps.length, apps: apps.slice(0, 60) };
    },
  },
  open_app: {
    name: 'open_app',
    description: 'Open an installed app by name or package.',
    parametersHint: '{"query": "WhatsApp"}',
    defaultConfirm: false,
    execute: async (args, device) => {
      const query = String(args.query ?? args.app ?? '');
      // A nickname, or misheard: "insta", "brae" for Brave.
      const apps = await device.listInstalledApps().catch(() => []);
      const match = Array.isArray(apps) && apps.length > 0 ? findInstalledApp(query, apps) : null;
      if (match && 'choices' in match) throw new Error(`Did you mean ${match.choices.join(' or ')}?`);
      if (match) return device.openApp(match.app.packageName);
      try {
        return await device.openApp(query);
      } catch (err) {
        if ((err as { code?: string })?.code !== 'APP_NOT_FOUND') throw err;
        throw new Error(`I couldn't find an app called "${query}" on this device.`);
      }
    },
  },
  open_url: {
    name: 'open_url',
    description: 'Open a web URL in the browser.',
    parametersHint: '{"url": "https://example.com"}',
    defaultConfirm: false,
    execute: async (args, device) => device.openUrl(String(args.url ?? '')),
  },
  search_contacts: {
    name: 'search_contacts',
    description: 'Search phone contacts by name or number.',
    parametersHint: '{"query": "Mom", "limit": 5}',
    defaultConfirm: false,
    execute: async (args, device) =>
      device.searchContacts(
        String(args.query ?? ''),
        Number(args.limit ?? 8),
      ),
  },
  read_sms: {
    name: 'read_sms',
    description: 'Read recent SMS messages, optionally filtered by sender or keyword.',
    parametersHint: '{"limit": 10, "senderQuery": ""}',
    defaultConfirm: false,
    execute: async (args, device) =>
      device.readSms(
        Number(args.limit ?? 10),
        args.senderQuery ? String(args.senderQuery) : undefined,
      ),
  },
  send_sms: {
    name: 'send_sms',
    description:
      'Send an SMS. Put the contact name exactly as the user said it in "recipient"; the app finds the number. Never make up a phone number.',
    parametersHint: '{"recipient": "Amma", "message": "Hello"}',
    defaultConfirm: true,
    execute: async (args, device) =>
      device.sendSms(
        String(args.phoneNumber ?? args.recipient ?? ''),
        String(args.message ?? args.body ?? ''),
      ),
  },
  get_recent_notifications: {
    name: 'get_recent_notifications',
    description: 'Get recent unread notifications from WhatsApp, Telegram, Gmail, SMS, etc.',
    parametersHint: '{"appFilter": "", "limit": 15}',
    defaultConfirm: false,
    execute: async (args, device) =>
      device.getRecentNotifications(
        args.appFilter ? String(args.appFilter) : undefined,
        Number(args.limit ?? 15),
      ),
  },
  reply_to_notification: {
    name: 'reply_to_notification',
    description: 'Send an inline reply to a notification by its key.',
    parametersHint: '{"key": "...", "message": "On my way"}',
    defaultConfirm: true,
    execute: async (args, device) =>
      device.replyToNotification(
        String(args.key ?? ''),
        String(args.message ?? args.body ?? ''),
      ),
  },
  read_screen_text: {
    name: 'read_screen_text',
    description: 'Read visible text from the app on screen (only when the user asks).',
    parametersHint: '{}',
    defaultConfirm: false,
    execute: async (_args, device) => device.readScreenText(),
  },
  get_screen_elements: {
    name: 'get_screen_elements',
    description: 'List indexed clickable/editable UI elements on the current screen.',
    parametersHint: '{}',
    defaultConfirm: false,
    execute: async (_args, device) => device.getScreenElements(),
  },
  perform_ui_action: {
    name: 'perform_ui_action',
    description: 'Perform a UI action: click, type, scroll_down, scroll_up, back, home, recents.',
    parametersHint: '{"action": "click", "elementIndex": 1, "text": ""}',
    defaultConfirm: true,
    execute: async (args, device) =>
      device.performUiAction(
        String(args.action ?? 'click'),
        Number(args.elementIndex ?? 0),
        args.text ? String(args.text) : undefined,
      ),
  },
  get_clipboard: {
    name: 'get_clipboard',
    description: 'Read current text from the clipboard.',
    parametersHint: '{}',
    defaultConfirm: false,
    execute: async (_args, device) => ({
      text: await device.getClipboard(),
    }),
  },
  set_clipboard: {
    name: 'set_clipboard',
    description: 'Copy text to the clipboard.',
    parametersHint: '{"text": "..."}',
    defaultConfirm: false,
    execute: async (args, device) =>
      device.setClipboard(String(args.text ?? '')),
  },
  set_flashlight: {
    name: 'set_flashlight',
    description: 'Turn rear camera flashlight on or off.',
    parametersHint: '{"enabled": true}',
    defaultConfirm: false,
    execute: async (args, device) =>
      device.setFlashlight(parseBoolArg(args, true)),
  },
  set_hotspot: {
    name: 'set_hotspot',
    description:
      'Turn Mobile / Wi-Fi Hotspot on or off (or open Hotspot settings if automatic taps are off).',
    parametersHint: '{"enabled": true}',
    defaultConfirm: false,
    execute: async (args, device) =>
      device.setHotspot(parseBoolArg(args, true)),
  },
  set_ringer_mode: {
    name: 'set_ringer_mode',
    description: 'Switch phone sound mode between normal (ring), vibrate, and silent.',
    parametersHint: '{"mode": "normal|vibrate|silent"}',
    defaultConfirm: false,
    execute: async (args, device) => {
      const m = String(args.mode ?? 'normal').trim().toLowerCase();
      const mode = m === 'silent' || m === 'vibrate' ? m : 'normal';
      return device.setRingerMode(mode);
    },
  },
  set_dnd: {
    name: 'set_dnd',
    description: 'Turn Do Not Disturb mode on or off.',
    parametersHint: '{"enabled": true}',
    defaultConfirm: false,
    execute: async (args, device) => device.setDnd(parseBoolArg(args, true)),
  },
  set_auto_rotate: {
    name: 'set_auto_rotate',
    description: 'Turn screen auto-rotate on or off.',
    parametersHint: '{"enabled": true}',
    defaultConfirm: false,
    execute: async (args, device) =>
      device.setAutoRotate(parseBoolArg(args, true)),
  },
  control_media: {
    name: 'control_media',
    description:
      'Control music/media playback (play, pause, toggle, next, previous, stop, mute, unmute).',
    parametersHint: '{"action": "pause"}',
    defaultConfirm: false,
    execute: async (args, device) => {
      const a = String(args.action ?? 'toggle').trim().toLowerCase();
      const valid = ['play', 'pause', 'toggle', 'next', 'previous', 'stop', 'mute', 'unmute'];
      const action = (valid.includes(a) ? a : 'toggle') as
        | 'play'
        | 'pause'
        | 'toggle'
        | 'next'
        | 'previous'
        | 'stop'
        | 'mute'
        | 'unmute';
      return device.controlMedia(action);
    },
  },
  set_wifi: {
    name: 'set_wifi',
    description: 'Open Android\'s Internet / Wi-Fi quick toggle sheet over the app.',
    parametersHint: '{"enabled": true}',
    defaultConfirm: false,
    execute: async (_args, device) => device.openWifiPanel(),
  },
  set_bluetooth: {
    name: 'set_bluetooth',
    description: 'Turn Bluetooth on (prompt) or open Bluetooth settings.',
    parametersHint: '{"enabled": true}',
    defaultConfirm: false,
    execute: async (args, device) =>
      device.setBluetooth(parseBoolArg(args, true)),
  },
  open_system_setting: {
    name: 'open_system_setting',
    description:
      'Open an Android settings page (wifi, bluetooth, hotspot, airplane_mode, battery_saver, location, display, sound, storage, mobile_data, settings).',
    parametersHint: '{"target": "wifi"}',
    defaultConfirm: false,
    execute: async (args, device) => {
      const target = String(args.target ?? 'settings').trim() as SystemSettingTarget;
      const opened = await device.openSystemSetting(target);
      return { target, opened };
    },
  },
  pause_accessibility: {
    name: 'pause_accessibility',
    description:
      'Turn off Screen reader & taps (Accessibility) and hide the floating bubble so banking apps are not blocked.',
    parametersHint: '{}',
    defaultConfirm: false,
    execute: async (_args, device) => device.disableAccessibility(),
  },
  set_volume: {
    name: 'set_volume',
    description: 'Set media, ring, alarm, or notification volume percentage (0-100).',
    parametersHint: '{"stream": "media", "percent": 50}',
    defaultConfirm: false,
    execute: async (args, device) =>
      device.setVolume(
        (String(args.stream ?? 'media') as
          | 'media'
          | 'ring'
          | 'alarm'
          | 'notification'),
        Number(args.percent ?? 50),
      ),
  },
  set_brightness: {
    name: 'set_brightness',
    description: 'Set screen brightness percentage (10-100).',
    parametersHint: '{"percent": 70}',
    defaultConfirm: false,
    execute: async (args, device) =>
      device.setBrightness(Number(args.percent ?? 70)),
  },
  set_alarm: {
    name: 'set_alarm',
    description: 'Set an alarm for a 24h hour and minute.',
    parametersHint: '{"hour": 7, "minute": 30, "label": "Wake up"}',
    defaultConfirm: false,
    execute: async (args, device) =>
      device.setAlarm(
        Number(args.hour ?? 7),
        Number(args.minute ?? 0),
        String(args.label ?? ''),
        Array.isArray(args.days) ? args.days.map(Number).filter(d => d >= 1 && d <= 7) : [],
      ),
  },
  set_timer: {
    name: 'set_timer',
    description: 'Start a countdown timer in seconds.',
    parametersHint: '{"seconds": 300, "label": "Tea"}',
    defaultConfirm: false,
    execute: async (args, device) =>
      device.setTimer(
        Number(args.seconds ?? 60),
        String(args.label ?? ''),
      ),
  },
  make_call: {
    name: 'make_call',
    description:
      'Call someone. Put the contact name as the user said it in "recipient"; the app finds the number. Never make up a phone number.',
    parametersHint: '{"recipient": "Amma"}',
    defaultConfirm: true,
    execute: async (args, device) =>
      device.makeCall(String(args.phoneNumber ?? args.number ?? '')),
  },
  send_whatsapp: {
    name: 'send_whatsapp',
    description:
      'Send a WhatsApp message: opens the chat with the message typed in. Put the contact name as the user said it in "recipient". Never make up a phone number.',
    parametersHint: '{"recipient": "Amma", "message": "Hi"}',
    defaultConfirm: true,
    execute: async (args, device) =>
      device.openWhatsAppChat(
        String(args.phoneNumber ?? ''),
        String(args.message ?? args.body ?? ''),
      ),
  },
  create_reminder: {
    name: 'create_reminder',
    description:
      'Set a reminder that rings as a notification. "when" can be natural language like "tomorrow 9am" or "in 20 minutes".',
    parametersHint:
      '{"title": "Call Mom", "when": "today 7pm", "repeat": "none|daily|weekdays|weekly"}',
    defaultConfirm: false,
    execute: async args => {
      const title = String(args.title ?? args.text ?? 'Reminder');
      const whenText = String(args.when ?? args.time ?? '');
      let dueAt = Number(args.dueAt ?? NaN);
      let hadTime = true;
      if (!Number.isFinite(dueAt)) {
        const iso = Date.parse(whenText);
        if (Number.isFinite(iso) && /\d{4}-\d{2}-\d{2}/.test(whenText)) {
          dueAt = iso;
        } else {
          const parsed = parseWhen(whenText || title);
          dueAt = parsed.dueAt;
          hadTime = parsed.hadTime;
        }
      }
      const repeat = ['daily', 'weekdays', 'weekly'].includes(String(args.repeat))
        ? (String(args.repeat) as 'daily' | 'weekdays' | 'weekly')
        : 'none';
      const { item, exact } = await PlansStore.add({ title, dueAt, repeat });
      return {
        id: item.id,
        title: item.title,
        dueAt: item.dueAt,
        whenLabel: whenLabel(item.dueAt),
        repeat: item.repeat,
        exact,
        guessedTime: !hadTime,
      };
    },
  },
  list_reminders: {
    name: 'list_reminders',
    description: 'List upcoming reminders the user has set.',
    parametersHint: '{}',
    defaultConfirm: false,
    execute: async () => {
      const list = await PlansStore.refresh();
      return list
        .filter(r => !r.done)
        .map(r => ({ id: r.id, title: r.title, when: whenLabel(r.dueAt), repeat: r.repeat }));
    },
  },
  cancel_reminder: {
    name: 'cancel_reminder',
    description: 'Delete a reminder by id, or by matching its title.',
    parametersHint: '{"id": "rem_...", "title": "Call Mom"}',
    defaultConfirm: false,
    execute: async args => {
      await PlansStore.refresh();
      const id = String(args.id ?? '');
      const q = String(args.title ?? '').toLowerCase();
      const match =
        PlansStore.find(id) ??
        (q ? PlansStore.all().find(r => !r.done && r.title.toLowerCase().includes(q)) ?? bestTitle(q, PlansStore.all().filter(r => !r.done)) : undefined);
      if (!match) throw new Error('No matching reminder found');
      await PlansStore.remove(match.id);
      return { removed: true, id: match.id, title: match.title };
    },
  },
  get_calendar_events: {
    name: 'get_calendar_events',
    description:
      'Read calendar events and reminders for "today", "tomorrow", "this week" or a weekday.',
    parametersHint: '{"range": "tomorrow"}',
    defaultConfirm: false,
    execute: async args => {
      const range = parseDayRange(String(args.range ?? args.day ?? 'today'));
      const { items, calendarConnected } = await buildAgenda(range.start, range.end);
      return {
        label: range.label,
        calendarConnected,
        items: items.filter(i => !i.job).map(i => ({
          title: i.title,
          time: i.timeLabel,
          kind: i.kind,
          day: dayLabel(i.at),
        })),
      };
    },
  },
  add_calendar_event: {
    name: 'add_calendar_event',
    description: 'Add an event to the phone calendar.',
    parametersHint:
      '{"title": "Dentist", "when": "friday 5pm", "durationMinutes": 60, "location": ""}',
    defaultConfirm: false,
    execute: async args => {
      if (!(await hasCalendarAccess()) && !(await requestCalendarAccess())) {
        throw new Error('Calendar access is off');
      }
      const title = String(args.title ?? 'Event');
      const parsed = parseWhen(String(args.when ?? args.time ?? ''));
      const minutes = Math.max(5, Number(args.durationMinutes ?? 60) || 60);
      const res = await PlansNativeApi.addCalendarEvent({
        title,
        startAt: parsed.dueAt,
        endAt: parsed.dueAt + minutes * 60000,
        location: args.location ? String(args.location) : undefined,
      });
      return { ...res, title, whenLabel: whenLabel(res.startAt) };
    },
  },
  delete_calendar_event: {
    name: 'delete_calendar_event',
    description: 'Delete a calendar event by id, or by matching its title and day/range.',
    parametersHint: '{"title": "Dentist", "range": "tomorrow"}',
    defaultConfirm: false,
    execute: async args => {
      if (!(await hasCalendarAccess()) && !(await requestCalendarAccess())) {
        throw new Error('Calendar access is off');
      }
      const directId = String(args.id ?? '').trim();
      if (directId) {
        const deleted = await PlansNativeApi.deleteCalendarEvent(directId);
        if (!deleted) throw new Error('Could not delete that calendar event');
        return { deleted: true, id: directId, title: String(args.title ?? 'Event') };
      }
      const query = String(args.title ?? args.query ?? '').trim().toLowerCase();
      if (!query) throw new Error('Event title is required');
      const range = parseDayRange(String(args.range ?? args.when ?? 'this week'));
      const events = await PlansNativeApi.getCalendarEvents(range.start, range.end);
      const match = events.find(ev => ev.title.toLowerCase().includes(query)) ?? bestTitle(query, events);
      if (!match) {
        throw new Error(`No calendar event matching "${query}" in ${range.label.toLowerCase()}`);
      }
      const deleted = await PlansNativeApi.deleteCalendarEvent(match.id);
      if (!deleted) throw new Error(`Could not delete "${match.title}"`);
      return {
        deleted: true,
        id: match.id,
        title: match.title,
        whenLabel: whenLabel(match.startAt),
      };
    },
  },
  navigate_to: {
    name: 'navigate_to',
    description: 'Start turn-by-turn Google Maps navigation to a destination.',
    parametersHint: '{"destination": "Chennai Airport", "mode": "drive"}',
    defaultConfirm: false,
    execute: async (args, device) =>
      device.navigateTo(
        String(args.destination ?? args.place ?? args.query ?? ''),
        args.mode ? String(args.mode) : 'drive',
      ),
  },
  search_maps: {
    name: 'search_maps',
    description: 'Search Google Maps for nearby places, restaurants, ATMs, fuel stations, or addresses.',
    parametersHint: '{"query": "coffee shops near me"}',
    defaultConfirm: false,
    execute: async (args, device) =>
      device.searchMaps(String(args.query ?? args.place ?? '')),
  },
  play_media_query: {
    name: 'play_media_query',
    description: 'Search and play a song, artist, playlist, or video on Spotify, YouTube Music, or YouTube.',
    parametersHint: '{"query": "A R Rahman", "app": "spotify"}',
    defaultConfirm: false,
    execute: async (args, device) =>
      device.playMediaQuery(
        String(args.query ?? args.song ?? ''),
        args.app ? String(args.app) : undefined,
      ),
  },
  get_now_playing: {
    name: 'get_now_playing',
    description: 'Check what song, podcast, or media is currently playing on the phone.',
    parametersHint: '{}',
    defaultConfirm: false,
    execute: async (_args, device) => device.getNowPlaying(),
  },
  send_email: {
    name: 'send_email',
    description: 'Open the email app with a pre-filled recipient, subject, and body ready to review and send.',
    parametersHint: '{"to": "alex@example.com", "subject": "Update", "body": "Hi"}',
    defaultConfirm: false,
    execute: async (args, device) =>
      device.composeEmail(
        String(args.to ?? args.recipient ?? ''),
        String(args.subject ?? ''),
        String(args.body ?? args.message ?? ''),
      ),
  },
  send_telegram: {
    name: 'send_telegram',
    description:
      'Send a Telegram message: opens the Telegram chat with the message typed in. Put the contact name or @username in "recipient". Never make up a phone number.',
    parametersHint: '{"recipient": "Amma", "message": "Hi"}',
    defaultConfirm: true,
    execute: async (args, device) =>
      device.openTelegramChat(
        String(args.phoneNumber ?? args.target ?? args.recipient ?? ''),
        String(args.message ?? args.body ?? ''),
      ),
  },
  save_contact: {
    name: 'save_contact',
    description: 'Open the phone\'s Add Contact screen pre-filled with name, phone number, and optional email.',
    parametersHint: '{"name": "Rahul", "phone": "98765", "email": ""}',
    defaultConfirm: false,
    execute: async (args, device) =>
      device.insertContact(
        String(args.name ?? ''),
        String(args.phone ?? args.phoneNumber ?? ''),
        String(args.email ?? ''),
      ),
  },
  open_clock: {
    name: 'open_clock',
    description: 'Show active alarms, show timers, or dismiss a ringing alarm in the Clock app.',
    parametersHint: '{"target": "alarms"}',
    defaultConfirm: false,
    execute: async (args, device) => {
      const t = String(args.target ?? 'alarms').trim().toLowerCase();
      const target = (t === 'timers' || t === 'dismiss' ? t : 'alarms') as
        | 'alarms'
        | 'timers'
        | 'dismiss';
      return device.openClock(target);
    },
  },
  get_latest_otp: {
    name: 'get_latest_otp',
    description:
      'Find the latest verification code / OTP from recent notifications and SMS messages, and optionally copy it to the clipboard.',
    parametersHint: '{"copy": true}',
    defaultConfirm: false,
    execute: async (args, device) => {
      const notifs = await device
        .getRecentNotifications(undefined, 25)
        .catch(() => []);
      const sms = await device.readSms(25).catch(() => []);
      const found = extractLatestOtp(
        mergeOtpSources(
          Array.isArray(notifs) ? notifs : [],
          Array.isArray(sms) ? sms : [],
        ),
      );
      if (!found) {
        return { found: false };
      }
      const shouldCopy = args.copy !== false && args.copy !== 'false';
      if (shouldCopy) {
        await device.setClipboard(found.code).catch(() => false);
      }
      return { found: true, copied: shouldCopy, ...found };
    },
  },
  dismiss_notifications: {
    name: 'dismiss_notifications',
    description: 'Clear/dismiss active notifications, optionally filtered by app name.',
    parametersHint: '{"appFilter": ""}',
    defaultConfirm: false,
    execute: async (args, device) =>
      device.dismissNotifications(
        args.appFilter ? String(args.appFilter) : undefined,
      ),
  },
  get_expense_summary: {
    name: 'get_expense_summary',
    description:
      'Analyze bank and UPI SMS alerts locally on the phone to summarize spending and credits for today, yesterday, week, or month.',
    parametersHint: '{"period": "month"}',
    defaultConfirm: false,
    execute: async (args, device) => {
      const pRaw = String(args.period ?? 'month').trim().toLowerCase();
      const period: ExpensePeriod =
        pRaw === 'today' || pRaw === 'yesterday' ? pRaw : /week/.test(pRaw) ? 'week' : 'month';
      const { sinceMs } = periodCutoffMs(period);
      let sms = await device
        .readSmsSince?.(sinceMs, 1500)
        .catch(() => null);
      if (!Array.isArray(sms)) {
        sms = await device.readSms(100);
      }
      // Transactions the user left out stay out of the figures.
      const excluded = await ExpenseExclusions.load();
      const said = await PaymentChoices.load();
      const manual = withKinds(await ManualExpenses.list(), said);
      return summarizeExpenses(sms, period, new Date(), excluded, manual, said);
    },
  },
  find_files: {
    name: 'find_files',
    description: 'Find a file on this phone by its name: a resume, PDF, certificate, ticket, or the newest downloads.',
    parametersHint: '{"query": "resume", "type": "pdf"}',
    defaultConfirm: false,
    execute: async (args, device): Promise<FileToolResult> => {
      const ask = askFromArgs(args);
      if (!(await device.filesAllowed())) return { needsAccess: true, label: ask.label };
      return searchFiles(ask, q => device.findFiles(q));
    },
  },
  find_photos: {
    name: 'find_photos',
    description: 'Show photos or screenshots that are on this phone, by date or folder: the last ones, yesterday, last week, WhatsApp.',
    parametersHint: '{"when": "yesterday", "count": 10, "album": "screenshots"}',
    defaultConfirm: false,
    execute: async (args, device): Promise<PhotoToolResult> => {
      const ask = photosFromArgs(args);
      if (!(await device.filesAllowed())) return { needsAccess: true };
      return device.findPhotos(photoQuery(ask));
    },
  },
  fetch_url: {
    name: 'fetch_url',
    description: 'Open a web link and return its readable text (title + body).',
    parametersHint: '{"url": "https://example.com/article"}',
    defaultConfirm: false,
    execute: async (args, device) => {
      const page = await device.fetchUrlText(String(args.url ?? ''));
      return { ...page, text: page.text.slice(0, 20000) };
    },
  },
  save_memory: {
    name: 'save_memory',
    description:
      'Remember a lasting fact or preference about the user for future chats. One short sentence in the user\'s own voice.',
    parametersHint: '{"text": "My sister is Priya"}',
    defaultConfirm: false,
    execute: async args => {
      const r = MemoryBank.save(String(args.text ?? args.memory ?? args.fact ?? ''));
      if (r.status === 'off') throw new Error('Memory is turned off in Personalize');
      if (r.status === 'empty') throw new Error('Nothing to remember');
      return r.status === 'saved'
        ? { saved: true, memory: r.item }
        : { saved: false, alreadyRemembered: r.item.text };
    },
  },
  forget_memory: {
    name: 'forget_memory',
    description: 'Forget a saved memory that matches the words given.',
    parametersHint: '{"query": "sister"}',
    defaultConfirm: false,
    execute: async args => {
      const r = MemoryBank.forget(String(args.query ?? args.text ?? ''));
      if (r.status === 'not_found') throw new Error('No saved memory matches that');
      return { removed: true, memory: r.item };
    },
  },
  search_past_chats: {
    name: 'search_past_chats',
    description:
      'Search the user\'s earlier chats with you by keywords and/or time ("yesterday", "last week", "monday").',
    parametersHint: '{"query": "goa trip", "when": "last week"}',
    defaultConfirm: false,
    execute: async args => {
      const query = String(args.query ?? args.keywords ?? '').trim();
      const when = String(args.when ?? args.time ?? '').trim();
      const { range, hits } = MemoryBank.searchChats(query, when || undefined);
      return {
        searched: range ? range.label : 'all earlier chats',
        found: hits.length,
        chats: hits.map(h => ({ title: h.title, when: h.when, lines: h.snippets })),
      };
    },
  },
  control_ir_appliance: {
    name: 'control_ir_appliance',
    description:
      'Transmit an infrared (IR) remote signal via the phone built-in IR blaster to control a TV, AC, or fan.',
    parametersHint: '{"deviceType": "tv", "brand": "samsung", "action": "power"}',
    defaultConfirm: false,
    execute: async (args, device) =>
      device.sendIrCommand(
        String(args.deviceType ?? 'tv'),
        String(args.brand ?? 'generic'),
        String(args.action ?? 'power'),
      ),
  },
  ring_phone: {
    name: 'ring_phone',
    description:
      'Ring the phone loudly using the alarm speaker to help locate it (Find My Phone).',
    parametersHint: '{"durationSeconds": 8, "stop": false}',
    defaultConfirm: false,
    execute: async (args, device) => {
      const sec = Math.max(1, Math.min(20, Number(args.durationSeconds) || 8));
      const stop = args.stop === true || args.stop === 'true';
      return device.ringDevice(sec, stop);
    },
  },
};

export function requiresApproval(
  toolName: string,
  toolPolicies?: ToolPolicyItem[],
): boolean {
  const custom = toolPolicies?.find(p => p.name === toolName);
  if (custom) {
    return custom.requireApproval;
  }
  const spec = TOOL_SPECS[toolName];
  if (spec) {
    return spec.defaultConfirm;
  }
  return DEFAULT_CONFIRM_TOOLS.has(toolName);
}

/** How each tool is written for the model: what it takes, and what it is for. */
const TOOL_LINES: Record<string, string> = {
  get_device_status: '(): battery %, charging, Wi-Fi, volume, brightness',
  list_installed_apps: '(): apps on the phone',
  open_app: '(query: app name): open an app',
  open_url: '(url): open a web page',
  search_contacts: '(query: name): find a contact',
  read_sms: '(limit: number, senderQuery: name): read SMS',
  send_sms: '(recipient: name, message): send an SMS',
  get_recent_notifications: '(appFilter: app name or empty): new messages and alerts',
  reply_to_notification: '(key, message): reply to a notification',
  read_screen_text: '(): read the app on screen',
  get_screen_elements: '(): what can be tapped on screen',
  perform_ui_action: '(action: click|type|scroll_down|scroll_up|back|home, text: the button\'s words): tap or type on screen',
  get_clipboard: '(): read copied text',
  set_clipboard: '(text): copy text',
  set_flashlight: '(enabled: true|false): flashlight, for light in the dark',
  set_hotspot: '(enabled: true|false): share the phone\'s internet',
  set_ringer_mode: '(mode: normal|vibrate|silent): ring, vibrate or silent',
  set_dnd: '(enabled: true|false): Do Not Disturb, blocks calls and alerts',
  set_auto_rotate: '(enabled: true|false): screen turns when the phone is tilted',
  control_media: '(action: play|pause|next|previous|stop): control what is playing',
  set_wifi: '(enabled: true|false): Wi-Fi',
  set_bluetooth: '(enabled: true|false): Bluetooth',
  open_system_setting: '(target: wifi|bluetooth|hotspot|airplane_mode|battery_saver|location|display|sound|storage|mobile_data): open a settings page',
  pause_accessibility: '(): pause the screen reader for banking apps',
  set_volume: '(stream: media|ring|alarm|notification, percent: 0-100): volume',
  set_brightness: '(percent: 10-100): screen brightness',
  set_alarm: '(hour: 0-23, minute: 0-59, label): alarm at a clock time',
  set_timer: '(seconds: number, label): countdown',
  make_call: '(recipient: name): phone call',
  send_whatsapp: '(recipient: name, message): send a WhatsApp message',
  create_reminder: '(title: what to do, when: time in words, repeat: none|daily|weekdays|weekly): remind the user to do something',
  list_reminders: '(): the user\'s reminders',
  cancel_reminder: '(title): delete a reminder',
  get_calendar_events: '(range: today|tomorrow|this week|weekday): the user\'s plans',
  add_calendar_event: '(title, when: day and time in words, durationMinutes: number): add to the calendar',
  delete_calendar_event: '(title, range: day): delete from the calendar',
  navigate_to: '(destination: place, mode: drive|walk|bike|transit): directions to a place',
  search_maps: '(query: kind of place): find places nearby',
  play_media_query: '(query: song, artist or video, app: spotify|youtube): play it',
  get_now_playing: '(): the song playing now',
  send_email: '(to, subject, body): write an email',
  send_telegram: '(recipient: name, message): send a Telegram message',
  save_contact: '(name, phone, email): save a new contact',
  open_clock: '(target: alarms|timers|dismiss): show alarms, or stop one ringing',
  get_latest_otp: '(copy: true|false): the latest OTP or code received',
  dismiss_notifications: '(appFilter: app name or empty): clear notifications',
  get_expense_summary: '(period: today|yesterday|week|month): money spent',
  find_photos: '(when, count, album: camera|screenshots|whatsapp): show photos on this phone',
  find_files: '(query: words in the file name, type: pdf|word|excel|image|any): find a file on this phone',
  fetch_url: '(url): read a web page',
  save_memory: '(text): remember a lasting fact about the user, never passwords or OTPs',
  forget_memory: '(query): forget a saved fact',
  search_past_chats: '(query: words, when: day): search earlier chats',
  control_ir_appliance: '(deviceType: tv|ac|fan, brand, action: power|volume_up|volume_down|mute): TV, AC or fan remote',
  ring_phone: '(durationSeconds: number): ring loudly to find this phone',
};

function compactToolLine(t: ToolSpec): string {
  return `- ${t.name}${TOOL_LINES[t.name] ?? `(): ${t.description}`}`;
}

/**
 * The same line in the shape Qwen and most small models were trained on. In
 * tests on the phone's own model it was right clearly more often than a short
 * "name(argument)" list, for about 40 more tokens a tool.
 */
function trainedToolLine(t: ToolSpec): string {
  const [, inside = '', description = t.description] = (TOOL_LINES[t.name] ?? '').match(/^\((.*?)\): (.*)$/) ?? [];
  const properties: Record<string, Record<string, unknown>> = {};
  for (const part of inside ? inside.split(/, (?=\w+(?::|,|$))/) : []) {
    const [key, ...rest] = part.split(': ');
    const hint = rest.join(': ');
    properties[key] =
      hint === 'true|false'
        ? { type: 'boolean' }
        : hint === 'number'
          ? { type: 'integer' }
          : /^\d+-\d+$/.test(hint)
            ? { type: 'integer', description: hint }
            : hint.includes('|')
              ? { type: 'string', enum: hint.split('|') }
              : { type: 'string', ...(hint ? { description: hint } : null) };
  }
  return JSON.stringify({
    type: 'function',
    function: { name: t.name, description, parameters: { type: 'object', properties, required: Object.keys(properties) } },
  });
}

/**
 * The tools a message may use, put with that message instead of in the
 * instructions, so the instructions and the chat so far stay exactly the same
 * from turn to turn and the model doesn't have to read them again.
 */
export function toolNote(names: string[]): string {
  const lines = names.filter(n => TOOL_SPECS[n]).map(n => trainedToolLine(TOOL_SPECS[n]));
  return lines.length ? `<tools>\n${lines.join('\n')}\n</tools>\n\n` : '';
}

export function buildSystemPrompt(
  preferences: UserPreferences,
  nowIso: string = new Date().toISOString(),
  opts: {
    exclude?: string[];
    /** Only these tools (picked for the request); [] = plain chat, no tools. */
    only?: string[];
    /** Tools are listed in the messages (see toolNote): only say how to call one. */
    toolsInMessages?: boolean;
  } = {},
): string {
  const excluded = new Set(opts.exclude ?? []);
  const only = opts.only ? new Set(opts.only) : null;
  const activeRoutine = preferences.routines.find(
    r => r.id === preferences.activeRoutineId,
  );
  const styleGuide =
    preferences.responseStyle === 'concise'
      ? 'Keep answers very concise (1-2 short sentences).'
      : preferences.responseStyle === 'executive'
        ? 'Lead with top priority action and crisp bullets.'
        : 'Be warm, clear, and helpful.';

  const toolLines = Object.values(TOOL_SPECS)
    .filter(t => !excluded.has(t.name) && (!only || only.has(t.name)))
    .map(compactToolLine)
    .join('\n');

  const memoriesBlock = !preferences.memoryEnabled
    ? ''
    : `${
        preferences.memories.length > 0
          ? `\nMemories:\n${preferences.memories
              .slice(0, 40)
              .map(m => `- ${m.text}`)
              .join('\n')}`
          : ''
      }${opts.toolsInMessages ? '' : '\nCall save_memory only for lasting user facts (never passwords/OTPs).'}`;
  const pastChatsLine =
    excluded.has('search_past_chats') || (only && !only.has('search_past_chats'))
      ? ''
      : 'Call search_past_chats if the user references an earlier chat.';

  const routineBlock =
    activeRoutine && activeRoutine.instructions
      ? `\nMode (${activeRoutine.name}): ${activeRoutine.instructions}`
      : '';

  const customBlock = preferences.customInstructions.trim()
    ? `\nUser instructions: ${preferences.customInstructions.trim()}`
    : '';

  // Order matters for KV-cache reuse: what never changes first (who Dex is,
  // style, the user's own instructions and memories), then the tools picked
  // for this request (they change), then the date. No tools = plain chat.
  const toolSection = opts.toolsInMessages
    ? [
        `\n# Tools\n\nYou may call one or more functions to assist with the user query. Function signatures are given in the user's messages within <tools></tools> XML tags. For each function call, return a json object with function name and arguments within <tool_call></tool_call> XML tags:\n<tool_call>\n{"name": <function-name>, "arguments": <args-json-object>}\n</tool_call>`,
        'Put contact names in recipient; never invent phone numbers. When no function fits, just answer, without mentioning functions.',
      ]
    : toolLines
    ? [
        `\nCall a tool via:\n<tool_call>{"name":"tool_name","arguments":{...}}</tool_call>`,
        `Use contact names in recipient; never invent phone numbers. Reply cleanly without naming tools.\nAvailable tools:\n${toolLines}`,
        pastChatsLine,
      ]
    : ['\nNo phone tools are needed for this: just answer.'];
  return [
    `You are Dex, an on-device Android assistant helping ${preferences.displayName || 'the user'}.`,
    styleGuide,
    customBlock,
    routineBlock,
    memoriesBlock,
    ...toolSection,
    `\nCurrent date: ${promptTime(nowIso)}`,
  ]
    .filter(Boolean)
    .join('\n');
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * Local date string, e.g. "Thursday 2026-12-10". Keeping minutes out prevents
 * invalidating the KV cache every 60 seconds across conversation turns.
 */
export function promptTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${WEEKDAYS[d.getDay()]} ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** The names an action takes, in the order of its example. */
function hintKeys(name: string): string[] {
  try {
    return Object.keys(JSON.parse(TOOL_SPECS[name].parametersHint) as Record<string, unknown>);
  } catch {
    return [];
  }
}

export interface ParsedReply {
  cleanText: string;
  calls: ParsedToolCall[];
  /** Actions asked for that Dex doesn't have. */
  unknown?: string[];
  /** A call was meant, but nothing in it could be read. */
  broken?: boolean;
}

export function parseToolCalls(
  text: string,
  nativeCalls?: Array<{ name: string; arguments: Record<string, unknown> }>,
): ParsedReply {
  const names = Object.keys(TOOL_SPECS);
  const calls: ParsedToolCall[] = [];
  const unknown: string[] = [];
  let broken = false;
  const seen = new Set<string>();
  const add = (list: ParsedToolCall[]) => {
    for (const c of list) {
      const id = callKey(c);
      if (seen.has(id)) continue;
      seen.add(id);
      calls.push(c);
    }
  };
  const take = (segment: string): boolean => {
    const got = readSegment(segment, names, hintKeys);
    add(got.calls);
    unknown.push(...got.unknown);
    if (got.broken && !got.calls.length) broken = true;
    return got.calls.length > 0 || got.unknown.length > 0;
  };

  for (const nc of nativeCalls ?? []) {
    const name = nc.name ? toolNamed(nc.name, names) : null;
    if (name) add([{ name, arguments: nc.arguments ?? {} }]);
    else if (nc.name) unknown.push(nc.name);
  }

  // <tool_call>…</tool_call>, or an opening tag that was never closed.
  let cleanText = text.replace(/<tool_call>([\s\S]*?)(?:<\/tool_call>|(?=<tool_call>)|$)/gi, (_m, inner: string) => {
    if (inner.trim()) take(inner);
    return '';
  });
  const none = () => calls.length === 0 && unknown.length === 0;

  // ```json {"name": …} ```, without the tags
  if (none()) {
    cleanText = cleanText.replace(/```(?:json|tool_call|python)?\s*([\s\S]*?)```/gi, (block, inner: string) => {
      const got = readSegment(inner, names, hintKeys);
      if (!got.calls.length) return block;
      add(got.calls);
      return '';
    });
  }

  // send_sms{"recipient": …} or send_sms({…}) in the text
  if (none()) {
    const before = calls.length;
    cleanText = cleanText.replace(/\b([a-z_]{3,40})\s*\(?\s*(\{[^{}]*\})\s*\)?/g, (full, name: string, json: string) => {
      if (!TOOL_SPECS[name]) return full;
      const args = looseJson(json);
      if (!args || typeof args !== 'object') return full;
      add([{ name, arguments: args as Record<string, unknown> }]);
      return '';
    });
    if (calls.length > before) {
      // "Performing the action:" and similar lead-ins say nothing to the user.
      cleanText = cleanText.replace(/^[^\n]*\b(?:performing|calling|executing|running)\b[^\n]*:\s*$/gim, '');
    }
  }

  // A reply that is nothing but calls, with no tags at all or only a closing one.
  if (none()) {
    const whole = cleanText
      .replace(/<\/?tool_call>/gi, '')
      .trim()
      .replace(/^(?:[>`*\s]+|(?:call|calling|use|using|action|tool)\b\s*:?\s*(?=[{[]|[a-z]+_[a-z_]+\b))+/i, '');
    // Code from start to end; words around it say the model was not sure.
    const outside = whole.replace(/"(?:[^"\\]|\\.)*"/g, '').replace(/[\s{}[\]()<>:,;.\d-]|\b(?:true|false|null|[a-z]+(?:_[a-z]+)+)\b/gi, '');
    if (/^[{[]/.test(whole) && CALL_START.test(whole) && !outside) {
      if (take(whole)) cleanText = '';
    } else {
      // One call a line, or "call check_battery" with nothing filled in.
      const lines = whole.split('\n').map(l => l.trim()).filter(Boolean);
      const written = lines.map(l => writtenCall(l, names, hintKeys));
      const bare = unknownCall(whole) ?? (/^call\b/i.test(cleanText.trim()) ? whole.match(/^([a-z]+(?:_[a-z]+)+)[.;]?$/i)?.[1] : undefined);
      if (lines.length > 0 && written.every(Boolean)) {
        add(written as ParsedToolCall[]);
        cleanText = '';
      } else if (bare) {
        const name = toolNamed(bare, names);
        if (name) add([{ name, arguments: {} }]);
        else unknown.push(bare);
        cleanText = '';
      }
    }
  }

  // "Call" or ">" is all that is left in front of a call.
  if (!none() && /^(?:[>`*\s]|call(?:ing)?|tool|action|:)*$/i.test(cleanText)) cleanText = '';

  // A call written in the middle of a sentence is never shown. It isn't run
  // either: the words around it say the model was not sure.
  cleanText = dropWrittenCalls(cleanText);

  return {
    cleanText: cleanText.replace(/\n{3,}/g, '\n\n').trim(),
    calls,
    ...(unknown.length ? { unknown } : null),
    ...(broken && !calls.length ? { broken } : null),
  };
}

const CALL_START = /\{\s*"name"\s*:\s*"([A-Za-z_]{3,40})"/;

/** Takes {"name":"some_tool",…} out of a reply, with any stray braces after it. */
export function dropWrittenCalls(text: string): string {
  let out = text;
  for (let i = 0; i < 5; i += 1) {
    const m = out.match(CALL_START);
    if (!m || m.index === undefined || !(TOOL_SPECS[m[1]] || /_/.test(m[1]))) return out;
    const end = closingAt(out, m.index);
    const rest = end < 0 ? '' : out.slice(end + 1).replace(/^[\s}>]+/, '');
    out = `${out.slice(0, m.index).replace(/<\/?tool_call>\s*$/i, '')}${rest.replace(/^<\/tool_call>\s*/i, '')}`;
  }
  return out;
}

/** Leaves out sentences that name a tool, such as "Call search_past_chats to…". */
export function dropToolNames(text: string): string {
  const names = (t: string) => (t.match(/\b[a-z]+(?:_[a-z0-9]+)+\b/g) ?? []).some(n => TOOL_SPECS[n]);
  if (!names(text) || text.includes('```')) return text;
  return text
    .split('\n')
    .map(line => (names(line) ? line.split(/(?<=[.!?])\s+/).filter(x => !names(x)).join(' ') : line))
    .join('\n')
    .trim();
}
