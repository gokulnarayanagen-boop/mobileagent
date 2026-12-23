/**
 * Reads the actions a model asked for, however it wrote them. Small models
 * get the format slightly wrong all the time: a missing brace, "parameters"
 * for "arguments", two calls run together, "launch_app" for "open_app". None
 * of that should reach the user as code, or as a "Done" for nothing.
 */

export interface ToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface ReadCalls {
  calls: ToolCall[];
  /** Names asked for that don't exist, so the reply can say so. */
  unknown: string[];
  /** Something was meant as a call but couldn't be read. */
  broken: boolean;
}

/** Other names models use for Dex's actions. */
const ALIASES: Record<string, string> = {
  open_application: 'open_app', launch_app: 'open_app', start_app: 'open_app', launch_application: 'open_app',
  send_message: 'send_sms', send_text: 'send_sms', send_text_message: 'send_sms', text_message: 'send_sms', sms: 'send_sms',
  send_whatsapp_message: 'send_whatsapp', whatsapp: 'send_whatsapp', whatsapp_message: 'send_whatsapp',
  send_telegram_message: 'send_telegram',
  call: 'make_call', phone_call: 'make_call', make_phone_call: 'make_call', call_contact: 'make_call', dial: 'make_call',
  set_reminder: 'create_reminder', add_reminder: 'create_reminder', reminder: 'create_reminder',
  delete_reminder: 'cancel_reminder', remove_reminder: 'cancel_reminder',
  start_timer: 'set_timer', create_timer: 'set_timer', timer: 'set_timer', countdown: 'set_timer',
  create_alarm: 'set_alarm', add_alarm: 'set_alarm', alarm: 'set_alarm',
  toggle_flashlight: 'set_flashlight', flashlight: 'set_flashlight', torch: 'set_flashlight', turn_on_flashlight: 'set_flashlight',
  toggle_wifi: 'set_wifi', toggle_bluetooth: 'set_bluetooth', toggle_hotspot: 'set_hotspot', set_do_not_disturb: 'set_dnd',
  toggle_dnd: 'set_dnd', change_volume: 'set_volume', adjust_volume: 'set_volume', adjust_brightness: 'set_brightness',
  get_battery: 'get_device_status', get_battery_level: 'get_device_status', battery_status: 'get_device_status',
  get_notifications: 'get_recent_notifications', read_notifications: 'get_recent_notifications',
  get_sms: 'read_sms', read_messages: 'read_sms', get_messages: 'read_sms',
  play_music: 'play_media_query', play_song: 'play_media_query', play_video: 'play_media_query', play_media: 'play_media_query',
  media_control: 'control_media', pause_music: 'control_media',
  find_file: 'find_files', search_files: 'find_files', search_file: 'find_files', list_files: 'find_files', open_file: 'find_files',
  show_photos: 'find_photos', get_photos: 'find_photos', search_photos: 'find_photos', show_gallery: 'find_photos', get_screenshots: 'find_photos',
  navigate: 'navigate_to', get_directions: 'navigate_to', start_navigation: 'navigate_to',
  get_events: 'get_calendar_events', get_calendar: 'get_calendar_events', create_event: 'add_calendar_event',
  create_calendar_event: 'add_calendar_event', get_expenses: 'get_expense_summary', get_otp: 'get_latest_otp',
  click: 'perform_ui_action', tap: 'perform_ui_action', find_contact: 'search_contacts', get_contacts: 'search_contacts',
  add_contact: 'save_contact', create_contact: 'save_contact', email: 'send_email', compose_email: 'send_email',
  remember: 'save_memory', copy_to_clipboard: 'set_clipboard', open_website: 'open_url', open_link: 'open_url',
  open_settings: 'open_system_setting', read_screen: 'read_screen_text',
};

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** The action a written name means, or null. */
export function toolNamed(raw: string, names: string[]): string | null {
  const n = raw
    .trim()
    .replace(/^functions?[._]/i, '')
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (names.includes(n)) return n;
  if (ALIASES[n] && names.includes(ALIASES[n])) return ALIASES[n];
  if (n.length < 7) return null;
  const close = names.filter(x => distance(n, x) <= (n.length >= 12 ? 2 : 1));
  return close.length === 1 ? close[0] : null;
}

/** Where the {…} or […] starting at `from` closes; -1 when it never does. */
export function closingAt(text: string, from: number): number {
  let depth = 0;
  let quoted = false;
  for (let i = from; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '\\') i += 1;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === '{' || c === '[') depth += 1;
    else if (c === '}' || c === ']') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function tryJson(t: string): unknown {
  try {
    return JSON.parse(t) as unknown;
  } catch {
    return undefined;
  }
}

/** JSON as a small model writes it: quotes, commas and closing braces put right. */
export function looseJson(raw: string): unknown {
  const t = raw.trim();
  const plain = tryJson(t);
  if (plain !== undefined) return plain;
  let fixed = t
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\bTrue\b/g, 'true')
    .replace(/\bFalse\b/g, 'false')
    .replace(/\bNone\b/g, 'null')
    .replace(/([{,]\s*)([A-Za-z_]\w*)\s*:/g, '$1"$2":')
    .replace(/,\s*([}\]])/g, '$1');
  if (!/"\s*:/.test(fixed) || /:\s*'/.test(fixed)) fixed = fixed.replace(/'([^'"\n]*)'(?=\s*[:,}\]])/g, '"$1"');
  fixed = fixed.replace(/"((?:[^"\\]|\\.)*)"/gs, m => m.replace(/\r?\n/g, '\\n'));
  // Close whatever was left open.
  const open: string[] = [];
  let quoted = false;
  for (let i = 0; i < fixed.length; i += 1) {
    const c = fixed[i];
    if (quoted) {
      if (c === '\\') i += 1;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === '{') open.push('}');
    else if (c === '[') open.push(']');
    else if (c === '}' || c === ']') {
      if (open[open.length - 1] !== c) {
        // One too many: stop here.
        fixed = fixed.slice(0, i);
        break;
      }
      open.pop();
    }
  }
  const closed = `${fixed}${quoted ? '"' : ''}${open.reverse().join('')}`.replace(/,\s*([}\]])/g, '$1');
  return tryJson(closed);
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const ARGS = ['arguments', 'parameters', 'args', 'params', 'input', 'kwargs'];

function toCall(value: unknown, names: string[], out: ReadCalls): boolean {
  if (Array.isArray(value)) return value.map(v => toCall(v, names, out)).some(Boolean);
  if (!isObject(value)) return false;
  for (const list of ['function_calls', 'tool_calls', 'calls']) if (Array.isArray(value[list])) return toCall(value[list], names, out);
  const fn = isObject(value.function) ? value.function : value;
  const said = [fn.name, fn.tool, fn.tool_name, fn.function].find(x => typeof x === 'string') as string | undefined;
  if (!said) {
    // {"open_app": {"query": "YouTube"}}
    const keys = Object.keys(value);
    const only = keys.length === 1 && isObject(value[keys[0]]) ? toolNamed(keys[0], names) : null;
    if (!only) return false;
    out.calls.push({ name: only, arguments: value[keys[0]] as Record<string, unknown> });
    return true;
  }
  const key = ARGS.find(k => fn[k] !== undefined);
  let args: unknown = key ? fn[key] : Object.fromEntries(Object.entries(fn).filter(([k]) => !['name', 'tool', 'tool_name', 'function', 'id', 'type'].includes(k)));
  if (typeof args === 'string') args = args.trim() ? looseJson(args) ?? {} : {};
  const name = toolNamed(said, names);
  if (!name) {
    // {"name": "Asha", "age": 3} is somebody's data, not a call.
    if (!key && !/_/.test(said)) return false;
    out.unknown.push(said);
    return true;
  }
  out.calls.push({ name, arguments: isObject(args) ? args : {} });
  return true;
}

/** Every call written in a piece of text that is meant to hold calls. */
export function readSegment(segment: string, names: string[], hintKeys: (name: string) => string[]): ReadCalls {
  const out: ReadCalls = { calls: [], unknown: [], broken: false };
  let rest = segment.replace(/<\/?tool_call>/gi, ' ').replace(/^```(?:json)?|```$/g, '').trim();
  for (let i = 0; i < 6 && rest; i += 1) {
    const at = rest.search(/[{[]/);
    // open_app{"query": …}, open_app({"query": …})
    const before = at > 0 ? rest.slice(0, at).match(/([A-Za-z_]{3,40})\s*\(?\s*$/)?.[1] : undefined;
    if (at < 0) break;
    const end = closingAt(rest, at);
    const json = looseJson(end < 0 ? rest.slice(at) : rest.slice(at, end + 1));
    const named = before ? toolNamed(before, names) : null;
    if (json === undefined) out.broken = true;
    else if (named && isObject(json) && json.name === undefined) out.calls.push({ name: named, arguments: json });
    else if (!toCall(json, names, out)) out.broken = out.broken || /"?name"?\s*:/.test(rest);
    if (end < 0) {
      rest = '';
      break;
    }
    rest = rest.slice(end + 1).replace(/^[\s}\])>,;]+/, '');
  }
  if (!out.calls.length && !out.unknown.length) {
    const written = writtenCall(segment.replace(/<\/?tool_call>/gi, '').trim(), names, hintKeys);
    if (written) return { calls: [written], unknown: [], broken: false };
    if (/[{(]/.test(segment)) out.broken = true;
  }
  // A native call and its text copy, or a stutter: once is enough.
  const seen = new Set<string>();
  out.calls = out.calls.filter(c => {
    const id = callKey(c);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  return out;
}

/** A name written where a call was meant, for something that does not exist: find_nearby_atms() */
export const unknownCall = (text: string): string | null => text.match(/^([a-z]+(?:_[a-z]+)+)\((?:[^()\n]*)\)[.;]?$/i)?.[1] ?? null;

/** The start of something that may yet turn out to be a call: not shown while it is being written. */
export const mayBeCall = (text: string): boolean =>
  /^[\s>`*]*(?:(?:call|calling|tool|action)\s*:?\s*)?(?:$|[{<[]|[a-z]+_[a-z_]*(?:$|\s*[({:]))/i.test(text) && !/^\s*\[[^\]]*\]\(/.test(text);

export const callKey = (c: ToolCall): string =>
  `${c.name}|${JSON.stringify(Object.entries(c.arguments).sort(([a], [b]) => a.localeCompare(b)))}`.toLowerCase();

/** get_clipboard() or search_contacts(Ravi, 5) or set_volume(percent=40) */
export function writtenCall(text: string, names: string[], hintKeys: (name: string) => string[]): ToolCall | null {
  const loose = text.match(/^([A-Za-z_]{3,40})\s*[,:]\s*((?:[a-z]\w*\s*[:=]\s*[^,:=\n]+)(?:,\s*[a-z]\w*\s*[:=]\s*[^,:=\n]+)*)[.;]?$/i);
  const m = text.match(/^([A-Za-z_]{3,40})\(([^()\n]*)\)[.;]?$/) ?? loose;
  const name = m && (loose || /_/.test(m[1])) ? toolNamed(m[1], names) : null;
  if (!m || !name) return null;
  const keys = hintKeys(name);
  const parts = m[2].trim() ? m[2].split(',').map(x => x.trim()) : [];
  if (parts.length > keys.length) return null;
  // "Reminder, time: 5 pm" is a sentence unless every word before a colon is one of its settings.
  if (loose && !parts.every(x => keys.includes(x.split(/[:=]/)[0].trim()))) return null;
  const args: Record<string, unknown> = {};
  parts.forEach((part, i) => {
    const pair = part.match(/^(\w+)\s*[=:]\s*(.+)$/);
    const raw = pair ? pair[2] : part;
    const key = pair ? pair[1] : keys[i];
    if (/^(?:true|false)$/i.test(raw)) args[key] = /^true$/i.test(raw);
    else if (/^-?\d{1,9}(?:\.\d+)?$/.test(raw)) args[key] = Number(raw);
    else args[key] = raw.replace(/^["']|["']$/g, '');
  });
  return { name, arguments: args };
}
