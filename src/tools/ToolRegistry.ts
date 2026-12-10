import { DeviceAgent } from '../native/DeviceAgent';
import { PlansNativeApi } from '../native/NativeBridges';
import {
  buildAgenda,
  hasCalendarAccess,
  PlansStore,
  requestCalendarAccess,
} from '../plans/PlansStore';
import { dayLabel, parseDayRange, parseWhen, whenLabel } from '../plans/timeParser';
import { MemoryBank } from '../memory/MemoryBank';
import type { ToolPolicyItem, UserPreferences } from '../types/ui';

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
  'reply_to_notification',
  'make_call',
  'perform_ui_action',
]);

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
    execute: async (args, device) =>
      device.openApp(String(args.query ?? args.app ?? '')),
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
    description: 'Read visible text from the current or last external app screen.',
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
      device.setFlashlight(Boolean(args.enabled)),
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
        (q ? PlansStore.all().find(r => r.title.toLowerCase().includes(q)) : undefined);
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
        items: items.map(i => ({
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
  fetch_url: {
    name: 'fetch_url',
    description: 'Open a web link and return its readable text (title + body).',
    parametersHint: '{"url": "https://example.com/article"}',
    defaultConfirm: false,
    execute: async (args, device) => {
      const page = await device.fetchUrlText(String(args.url ?? ''));
      return { ...page, text: page.text.slice(0, 6000) };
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

export function buildSystemPrompt(
  preferences: UserPreferences,
  nowIso: string = new Date().toISOString(),
  opts: { exclude?: string[] } = {},
): string {
  const excluded = new Set(opts.exclude ?? []);
  const activeRoutine = preferences.routines.find(
    r => r.id === preferences.activeRoutineId,
  );
  const styleGuide =
    preferences.responseStyle === 'concise'
      ? 'Keep answers very concise (1-2 short sentences).'
      : preferences.responseStyle === 'executive'
        ? 'Lead with the top priority action and crisp bullet takeaways.'
        : 'Be warm, clear, and helpful.';

  const toolLines = Object.values(TOOL_SPECS)
    .filter(t => !excluded.has(t.name))
    .map(t => `- ${t.name}${t.parametersHint}: ${t.description}`)
    .join('\n');

  const memoriesBlock = !preferences.memoryEnabled
    ? ''
    : `${
        preferences.memories.length > 0
          ? `\nWhat the user asked you to remember (in their words):\n${preferences.memories
              .slice(0, 40)
              .map(m => `- ${m.text}`)
              .join('\n')}`
          : ''
      }\nWhen the user shares a lasting fact about themselves (family, work, diet, likes, routines), call save_memory. Never save passwords, codes or one-off details.`;
  const pastChatsLine = excluded.has('search_past_chats')
    ? ''
    : 'If the user mentions an earlier conversation, call search_past_chats.';

  const routineBlock =
    activeRoutine && activeRoutine.instructions
      ? `\nActive mode (${activeRoutine.name}): ${activeRoutine.instructions}`
      : '';

  const customBlock = preferences.customInstructions.trim()
    ? `\nUser instructions: ${preferences.customInstructions.trim()}`
    : '';

  // Order matters for speed: the model reuses whatever start of the prompt
  // it saw last turn, so what never changes goes first (tools), what changes
  // now and then next (style, memories), and the clock last.
  return [
    `You are Dex, an on-device Android assistant helping ${preferences.displayName || 'the user'}.`,
    `To call a device tool, output:\n<tool_call>{"name": "tool_name", "arguments": {...}}</tool_call>`,
    `Only call tools listed below. After receiving tool results, reply cleanly without mentioning internal tool names.\nAvailable tools:\n${toolLines}`,
    pastChatsLine,
    `\n${styleGuide}`,
    customBlock,
    routineBlock,
    memoriesBlock,
    `\nCurrent time: ${promptTime(nowIso)}`,
  ]
    .filter(Boolean)
    .join('\n');
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * Local time to the minute, e.g. "Thursday 2026-12-10 10:54". Seconds would
 * change the prompt every turn for nothing.
 */
export function promptTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${WEEKDAYS[d.getDay()]} ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function parseToolCalls(
  text: string,
  nativeCalls?: Array<{ name: string; arguments: Record<string, unknown> }>,
): { cleanText: string; calls: ParsedToolCall[] } {
  const calls: ParsedToolCall[] = [];

  if (Array.isArray(nativeCalls)) {
    for (const nc of nativeCalls) {
      if (nc.name && TOOL_SPECS[nc.name]) {
        calls.push({
          name: nc.name,
          arguments: nc.arguments ?? {},
        });
      }
    }
  }

  const tagRegex = /<tool_call>([\s\S]*?)<\/tool_call>/gi;
  let cleanText = text.replace(tagRegex, (_match, rawInner: string) => {
    const trimmed = rawInner.trim();
    try {
      const parsed = JSON.parse(trimmed) as {
        name?: string;
        arguments?: Record<string, unknown>;
      };
      if (parsed.name && TOOL_SPECS[parsed.name]) {
        calls.push({
          name: parsed.name,
          arguments: parsed.arguments ?? {},
        });
      }
    } catch {
      // Ignore malformed JSON tool call
    }
    return '';
  });

  // Fallback for ```json {"name": "...", "arguments": ...} ``` when model omits <tool_call> tags
  if (calls.length === 0) {
    const fencedRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
    cleanText = cleanText.replace(fencedRegex, (fullMatch, inner: string) => {
      try {
        const parsed = JSON.parse(inner.trim()) as {
          name?: string;
          arguments?: Record<string, unknown>;
        };
        if (parsed.name && TOOL_SPECS[parsed.name]) {
          calls.push({
            name: parsed.name,
            arguments: parsed.arguments ?? {},
          });
          return '';
        }
      } catch {
        // Keep regular code block
      }
      return fullMatch;
    });
  }

  // Small models sometimes write a call as plain text: send_sms{"recipient": …}
  // or send_sms({…}). Catch those for known tools instead of showing them.
  if (calls.length === 0) {
    const bareRegex = /\b([a-z_]{3,40})\s*\(?\s*(\{[^{}]*\})\s*\)?/g;
    let sawBare = false;
    cleanText = cleanText.replace(bareRegex, (fullMatch, name: string, json: string) => {
      if (!TOOL_SPECS[name]) return fullMatch;
      try {
        const args = JSON.parse(json) as Record<string, unknown>;
        calls.push({ name, arguments: args });
        sawBare = true;
        return '';
      } catch {
        return fullMatch;
      }
    });
    if (sawBare) {
      // "Performing the action:" and similar lead-ins say nothing to the user.
      cleanText = cleanText.replace(/^[^\n]*\b(?:performing|calling|executing|running)\b[^\n]*:\s*$/gim, '');
    }
  }

  return {
    cleanText: cleanText.replace(/\n{3,}/g, '\n\n').trim(),
    calls,
  };
}
