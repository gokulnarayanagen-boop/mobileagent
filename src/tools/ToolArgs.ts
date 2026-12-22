/**
 * Checks what a model filled in before anything runs. A small model leaves
 * things out or writes them its own way ("50%", {"minutes": 10}); a missing
 * time must become a question, never a silent 7:00 alarm.
 */
import { resolveAlarm } from '../agent/LocalAnswers';
import { clockLabel, digits, durationWords, parseClock, parseDuration } from '../agent/Numbers';

type Args = Record<string, unknown>;

export type CheckedArgs =
  | { args: Args }
  /** What to ask the user, and which part is missing. */
  | { ask: string; missing: string };

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const PLACEHOLDER = /^(?:\.\.\.|…|none|null|undefined|n\/a|unknown|string|name|contact|contact\s+name|recipient|message|your\s+message|text|query|title|app\s+name|<.*>|\[.*\]|\{.*\})$/i;

/** The first of these that holds real words. */
function words(args: Args, ...keys: string[]): string {
  for (const k of keys) {
    const v = str(args[k]);
    if (v && !PLACEHOLDER.test(v)) return v;
  }
  return '';
}

function numberOf(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const m = digits(str(v)).match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

const ON = /^(?:true|on|1|yes|enable[d]?|start|activate[d]?)$/i;
const OFF = /^(?:false|off|0|no|disable[d]?|stop|deactivate[d]?)$/i;

function switchOf(args: Args, said: string): boolean | null {
  for (const k of ['enabled', 'on', 'state', 'status', 'enable', 'value', 'action', 'mode', 'turn_on']) {
    const v = args[k];
    if (typeof v === 'boolean') return v;
    const t = str(v);
    if (ON.test(t)) return true;
    if (OFF.test(t)) return false;
  }
  // Left out: the user's own words say which way.
  const off = /\b(?:off|disable|stop|deactivate)\b/i.test(said);
  const on = /\b(?:on|enable|start|activate)\b/i.test(said);
  return off === on ? null : on;
}

const SWITCHES: Record<string, string> = {
  set_flashlight: 'the flashlight', set_hotspot: 'the hotspot', set_dnd: 'Do Not Disturb', set_auto_rotate: 'auto-rotate',
  set_bluetooth: 'Bluetooth', set_wifi: 'Wi-Fi',
};
const UI_ACTIONS = ['click', 'type', 'scroll_down', 'scroll_up', 'back', 'home', 'recents', 'enter', 'lock', 'screenshot'];

/**
 * The arguments put right, or the question to ask. `said` is what the user
 * wrote: a time or length in their own words wins over the model's.
 */
export function checkToolArgs(name: string, raw: Args, said = '', now = new Date()): CheckedArgs {
  const args: Args = { ...raw };
  const need = (missing: string, ask: string): CheckedArgs => ({ missing, ask });

  if (SWITCHES[name]) {
    const on = switchOf(args, said);
    return on === null ? need('enabled', `Should I turn ${SWITCHES[name]} on or off?`) : { args: { ...args, enabled: on } };
  }
  switch (name) {
    case 'set_alarm': {
      const theirs = /\balarm\b|\bwake\b/i.test(said) ? resolveAlarm(said, now) : null;
      if (theirs && !theirs.laterAt) return { args: { ...args, hour: theirs.hour, minute: theirs.minute, ...(theirs.days ? { days: theirs.days } : null) } };
      const clock = parseClock([str(args.hour), str(args.time)].find(t => /:|am|pm/i.test(t)) ?? '');
      const hour = clock ? (clock.half === 'pm' && clock.hour < 12 ? clock.hour + 12 : clock.half === 'am' && clock.hour === 12 ? 0 : clock.hour) : numberOf(args.hour);
      if (hour === null || hour < 0 || hour > 23) return need('hour', 'What time should I set the alarm for?');
      const minute = clock ? clock.minute : numberOf(args.minute ?? args.minutes) ?? 0;
      return { args: { ...args, hour, minute: Math.max(0, Math.min(59, minute)) } };
    }
    case 'set_timer': {
      // The length they said, not the model's sum: it makes 780 seconds of twelve minutes.
      const theirs = said ? parseDuration(said) : null;
      const given = [args.duration, args.time, args.length].map(str).filter(Boolean).map(t => parseDuration(t)).find(Boolean);
      const seconds =
        theirs?.seconds ??
        given?.seconds ??
        (numberOf(args.seconds) || (numberOf(args.minutes) ?? 0) * 60 + (numberOf(args.hours) ?? 0) * 3600 || (numberOf(args.duration) ?? 0) * 60);
      return seconds > 0 ? { args: { ...args, seconds: Math.round(seconds) } } : need('seconds', 'How long should the timer be?');
    }
    case 'set_volume': {
      const percent = numberOf(args.percent ?? args.level ?? args.volume ?? args.value);
      if (percent === null) return need('percent', 'What volume should I set, from 0 to 100%?');
      const s = str(args.stream).toLowerCase();
      const stream = /ring/.test(s) ? 'ring' : /alarm/.test(s) ? 'alarm' : /notif/.test(s) ? 'notification' : 'media';
      return { args: { ...args, stream, percent: Math.max(0, Math.min(100, percent)) } };
    }
    case 'get_calendar_events': {
      const day = said.match(/\b(?:today|tonight|tomorrow|(?:this|next)\s+week(?:end)?|weekend|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i)?.[0];
      return { args: { ...args, range: day ?? (str(args.range) || 'today') } };
    }
    case 'get_expense_summary': {
      const span = said.match(/\b(?:today|yesterday|week|month)\b/i)?.[0]?.toLowerCase();
      return { args: { ...args, period: span ?? (str(args.period) || 'today') } };
    }
    case 'set_brightness': {
      const percent = numberOf(args.percent ?? args.level ?? args.brightness ?? args.value);
      return percent === null ? need('percent', 'How bright should the screen be, from 10 to 100%?') : { args: { ...args, percent: Math.max(5, Math.min(100, percent)) } };
    }
    case 'set_ringer_mode': {
      const m = `${str(args.mode)} ${str(args.value)}`.toLowerCase();
      const mode = /silent|mute/.test(m) ? 'silent' : /vibrat/.test(m) ? 'vibrate' : /normal|ring|sound|loud|general/.test(m) ? 'normal' : null;
      return mode ? { args: { ...args, mode } } : need('mode', 'Ring, vibrate or silent?');
    }
    case 'open_app': {
      const query = words(args, 'query', 'app', 'app_name', 'appName', 'name', 'package', 'packageName', 'application');
      return query ? { args: { ...args, query } } : need('query', 'Which app should I open?');
    }
    case 'open_url':
    case 'fetch_url': {
      const url = words(args, 'url', 'link', 'website', 'site');
      return /^(?:https?:\/\/\S+|(?:[\w-]+\.)+[a-z]{2,}(?:\/\S*)?)$/i.test(url)
        ? { args: { ...args, url: /^https?:/i.test(url) ? url : `https://${url}` } }
        : need('url', 'Which web page? Send me its link.');
    }
    case 'send_sms':
    case 'send_whatsapp':
    case 'send_telegram': {
      const recipient = words(args, 'recipient', 'to', 'contactName', 'contact', 'contact_name', 'name');
      const message = words(args, 'message', 'body', 'text', 'content');
      const phoneNumber = words(args, 'phoneNumber', 'phone_number', 'number', 'phone');
      if (!recipient && !phoneNumber) return need('recipient', 'Who should I send it to?');
      if (!message) return need('message', `What should I say to ${recipient || phoneNumber}?`);
      return { args: { ...args, recipient, message, ...(phoneNumber ? { phoneNumber } : null) } };
    }
    case 'make_call': {
      const recipient = words(args, 'recipient', 'to', 'contactName', 'contact', 'contact_name', 'name');
      const phoneNumber = words(args, 'phoneNumber', 'phone_number', 'number', 'phone');
      if (!recipient && !phoneNumber) return need('recipient', 'Who should I call?');
      return { args: { ...args, recipient, ...(phoneNumber ? { phoneNumber } : null) } };
    }
    case 'reply_to_notification': {
      const message = words(args, 'message', 'body', 'text');
      if (!message) return need('message', 'What should I reply?');
      return { args: { ...args, message } };
    }
    case 'create_reminder': {
      const title = words(args, 'title', 'text', 'task', 'reminder', 'message', 'name');
      const when = words(args, 'when', 'time', 'date', 'datetime', 'at');
      return title ? { args: { ...args, title, ...(when ? { when } : null) } } : need('title', 'What should I remind you about?');
    }
    case 'add_calendar_event': {
      const title = words(args, 'title', 'name', 'event', 'summary');
      const when = [words(args, 'when', 'start', 'datetime', 'date'), words(args, 'time')].filter(Boolean).join(' ');
      if (!title) return need('title', 'What should I call the event?');
      return when ? { args: { ...args, title, when } } : need('when', `When is “${title}”?`);
    }
    case 'delete_calendar_event': {
      const title = words(args, 'title', 'query', 'name', 'event');
      return title || str(args.id) ? { args: { ...args, title } } : need('title', 'Which event should I delete?');
    }
    case 'cancel_reminder': {
      const title = words(args, 'title', 'query', 'name', 'reminder');
      return title || /^rem_\w{3,}/.test(str(args.id)) ? { args: { ...args, title } } : need('title', 'Which reminder should I delete?');
    }
    case 'navigate_to': {
      const destination = words(args, 'destination', 'place', 'location', 'address', 'to', 'query');
      return destination ? { args: { ...args, destination } } : need('destination', 'Where do you want to go?');
    }
    case 'search_maps': {
      const query = words(args, 'query', 'place', 'location');
      return query ? { args: { ...args, query } } : need('query', 'What should I look for on the map?');
    }
    case 'play_media_query': {
      const query = words(args, 'query', 'song', 'track', 'artist', 'video', 'name');
      return query ? { args: { ...args, query } } : need('query', 'What should I play?');
    }
    case 'control_media': {
      // "Skip this one": their word, whatever the model picked.
      const theirs = /\b(?:skip|next)\b/i.test(said) ? 'next' : /\b(?:previous|last\s+song)\b/i.test(said) ? 'previous' : /\b(?:pause|stop)\b/i.test(said) ? 'pause' : null;
      if (theirs) return { args: { ...args, action: theirs } };
      const a = str(args.action ?? args.command).toLowerCase().replace(/[\s-]+/g, '_');
      const action = ({ resume: 'play', next_track: 'next', skip: 'next', previous_track: 'previous', prev: 'previous' } as Record<string, string>)[a] ?? a;
      return ['play', 'pause', 'toggle', 'next', 'previous', 'stop', 'mute', 'unmute'].includes(action) ? { args: { ...args, action } } : need('action', 'Play, pause or skip?');
    }
    case 'set_clipboard': {
      const text = words(args, 'text', 'content', 'value');
      return text ? { args: { ...args, text } } : need('text', 'What should I copy?');
    }
    case 'save_contact': {
      const phone = words(args, 'phone', 'phoneNumber', 'phone_number', 'number');
      const contact = words(args, 'contactName', 'full_name') || (str(args.name) && !PLACEHOLDER.test(str(args.name)) ? str(args.name) : '');
      if (!contact) return need('name', 'What name should I save it under?');
      return phone ? { args: { ...args, name: contact, phone } } : need('phone', `What is ${contact}'s number?`);
    }
    case 'save_memory': {
      const text = words(args, 'text', 'memory', 'fact', 'content');
      return text ? { args: { ...args, text } } : need('text', 'What should I remember?');
    }
    case 'forget_memory': {
      const query = words(args, 'query', 'text', 'memory');
      return query ? { args: { ...args, query } } : need('query', 'What should I forget?');
    }
    case 'perform_ui_action': {
      const a = str(args.action || 'click').toLowerCase().replace(/[\s-]+/g, '_');
      const action = ({ tap: 'click', press: 'click', select: 'click', scroll: 'scroll_down', input: 'type', enter_text: 'type', go_back: 'back', go_home: 'home' } as Record<string, string>)[a] ?? a;
      if (!UI_ACTIONS.includes(action)) return need('action', 'What should I do on that screen?');
      const text = words(args, 'text', 'label', 'target', 'element', 'name');
      const index = numberOf(args.elementIndex ?? args.index);
      if (action === 'type' && !text) return need('text', 'What should I type?');
      if (action === 'click' && index === null && !text) return need('target', 'What should I tap on that screen?');
      return { args: { ...args, action, ...(text ? { text } : null), ...(index !== null ? { elementIndex: index } : null) } };
    }
    default:
      return { args };
  }
}

/** What an action did, in a few words: the reply when no model writes one. */
export function doneInWords(name: string, args: Args, result: unknown): string | null {
  const r = (result && typeof result === 'object' && !Array.isArray(result) ? result : {}) as Record<string, unknown>;
  const pick = (...v: unknown[]) => v.map(str).find(Boolean) ?? '';
  switch (name) {
    case 'open_app': return `Opened ${pick(r.label, args.query)}.`;
    case 'open_url': return `Opened ${pick(args.url)}.`;
    case 'set_timer': return `Timer started for ${durationWords(Number(args.seconds)).words}.`;
    case 'set_alarm': return `Alarm set for ${clockLabel(Number(args.hour), Number(args.minute ?? 0))}.`;
    case 'set_volume': return `${pick(args.stream, 'media').replace(/^./, c => c.toUpperCase())} volume is at ${pick(args.percent)}%.`;
    case 'set_brightness': return `Brightness is at ${pick(args.percent)}%.`;
    case 'set_flashlight': return `Flashlight is ${args.enabled ? 'on' : 'off'}.`;
    case 'create_reminder': return `I'll remind you: ${pick(r.title, args.title)}${r.whenLabel ? `, ${pick(r.whenLabel).replace(' · ', ' at ')}` : ''}.`;
    case 'cancel_reminder': return `Deleted the reminder “${pick(r.title)}”.`;
    case 'add_calendar_event': return `Added “${pick(r.title, args.title)}” to your calendar${r.whenLabel ? ` for ${pick(r.whenLabel).replace(' · ', ' at ')}` : ''}.`;
    case 'delete_calendar_event': return `Deleted “${pick(r.title)}” from your calendar.`;
    case 'set_clipboard': return 'Copied.';
    case 'make_call': return `Calling ${pick(args.recipient, args.contactName, args.phoneNumber)}.`;
    case 'send_sms': return `Sent to ${pick(args.recipient, args.phoneNumber)}.`;
    case 'dismiss_notifications': return typeof r.dismissed === 'number' ? `Cleared ${r.dismissed} notification${r.dismissed === 1 ? '' : 's'}.` : null;
    default: return null;
  }
}

/** A result cut to size without breaking it: long texts and lists are shortened, and it says so. */
export function fitResult(value: unknown, max: number): string {
  const whole = JSON.stringify(value) ?? 'null';
  if (whole.length <= max) return whole;
  const cut = (v: unknown, text: number, items: number): unknown => {
    if (typeof v === 'string') return v.length > text ? `${v.slice(0, text).trimEnd()}…` : v;
    if (Array.isArray(v)) {
      const kept = v.slice(0, items).map(x => cut(x, text, items));
      return v.length > items ? [...kept, `…and ${v.length - items} more`] : kept;
    }
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cut(x, text, items)]));
    return v;
  };
  for (const [text, items] of [[600, 20], [300, 12], [160, 8], [100, 5], [60, 3], [30, 2]] as const) {
    const t = JSON.stringify(cut(value, text, items));
    if (t.length <= max) return t;
  }
  return JSON.stringify({ note: 'The result was too long to show.' });
}
