import type {
  AutoRotateResult,
  BluetoothResult,
  DisableAccessibilityResult,
  DndResult,
  HotspotResult,
  MediaControlResult,
  RingerModeResult,
  SystemSettingTarget,
  WifiPanelResult,
} from '../native/DeviceAgent';
import { parsePick } from './AppSearch';
import { parseDuration, percents } from './Numbers';

export type HotspotRequest = {
  action: 'on' | 'off' | 'open';
};

export type MediaAction =
  | 'play'
  | 'pause'
  | 'toggle'
  | 'next'
  | 'previous'
  | 'stop'
  | 'mute'
  | 'unmute';

export type DeviceCommand =
  | { kind: 'banking_mode' }
  | { kind: 'hotspot'; action: 'on' | 'off' | 'open' }
  | { kind: 'dnd'; enabled: boolean }
  | { kind: 'ringer'; mode: 'normal' | 'vibrate' | 'silent' }
  | { kind: 'auto_rotate'; enabled: boolean }
  | { kind: 'flashlight'; enabled: boolean }
  | {
      kind: 'volume';
      stream: 'media' | 'ring' | 'alarm' | 'notification';
      percent: number;
    }
  | { kind: 'brightness'; percent: number }
  | { kind: 'volume_step'; stream: 'media' | 'ring' | 'alarm' | 'notification'; up: boolean; by: number }
  | { kind: 'brightness_step'; up: boolean; by: number }
  | { kind: 'media'; action: MediaAction }
  | { kind: 'wifi'; enabled: boolean; label: 'Wi-Fi' | 'Mobile data' }
  | { kind: 'bluetooth'; enabled: boolean }
  | {
      kind: 'open_setting';
      target: SystemSettingTarget;
      label: string;
      desired?: 'on' | 'off';
    }
  | { kind: 'now_playing' }
  | { kind: 'seek_media'; offsetSeconds: number }
  | { kind: 'play_query'; query: string; app?: 'spotify' | 'youtube' | 'youtube_music' }
  | { kind: 'navigate'; destination: string; mode: string }
  | { kind: 'maps_search'; query: string }
  | { kind: 'clock'; target: 'alarms' | 'timers' | 'dismiss' }
  | { kind: 'dismiss_notifs'; appFilter?: string }
  | { kind: 'ir_control'; deviceType: 'tv' | 'ac' | 'fan'; brand: string; action: string }
  | { kind: 'ring_phone'; stop: boolean };

const HOTSPOT_TARGET_RE =
  /\b(?:(?:mobile|wi-?fi|wifi|personal|portable)\s+)?hotspot\b|\btethering\b/i;

const INFORMATIONAL_RE =
  /\b(?:what\s+is|what's|how\s+does|how\s+do|how\s+to|why\s+is|why\s+does|explain|define|password|ssid|limit|data\s+usage)\b|\bhotspot\s+name\b|\bchange\b.*\bname\b/i;

const OPEN_SETTINGS_RE =
  /\b(?:open|show|go\s+to)\b.*\bsettings\b|\b(?:hotspot|tethering)\s+settings\b/i;

const SWITCHES =
  '(?:hotspot|tethering|dnd|do\\s+not\\s+disturb|wi-?fi|bluetooth|flash\\s?light|torch(?:\\s*light)?|lights?|auto-?\\s?rotate|rotation|airplane\\s+mode|battery\\s+saver|power\\s+saving(?:\\s+mode)?|mobile\\s+data|data|internet|location|gps|dark\\s+mode|night\\s+mode)';

const TURN_OFF_RE = new RegExp(
  `\\b(?:turn|switch|shut|power|put)\\s+(?:it\\s+)?off\\b|\\b(?:turn|switch|shut|power|put)\\b.*\\boff\\b|\\b(?:disable|stop|close|deactivate|exit|disconnect|kill)\\b|\\b${SWITCHES}\\s+off\\b|^off\\s+(?:the\\s+|my\\s+)?${SWITCHES}\\b`,
  'i',
);

const TURN_ON_RE = new RegExp(
  `\\b(?:turn|switch|power|put)\\s+(?:it\\s+)?on\\b|\\b(?:turn|switch|power|put)\\b.*\\bon\\b|\\b(?:enable|start|activate|connect)\\b|\\bshare\\s+(?:my\\s+)?(?:mobile\\s+|wi-?fi\\s+|wifi\\s+)?hotspot\\b|\\b${SWITCHES}\\s+on\\b|^on\\s+(?:the\\s+|my\\s+)?${SWITCHES}\\b`,
  'i',
);

export function parseHotspotRequest(prompt: string): HotspotRequest | null {
  const normalized = prompt.trim().replace(/\s+/g, ' ').replace(/[?.!]+$/, '');
  if (!normalized || !HOTSPOT_TARGET_RE.test(normalized)) {
    return null;
  }
  if (INFORMATIONAL_RE.test(normalized)) {
    return null;
  }
  if (OPEN_SETTINGS_RE.test(normalized)) {
    return { action: 'open' };
  }
  if (TURN_OFF_RE.test(normalized)) {
    return { action: 'off' };
  }
  if (TURN_ON_RE.test(normalized)) {
    return { action: 'on' };
  }
  return null;
}

function wantsOnOrOff(text: string): boolean | null {
  if (TURN_OFF_RE.test(text) || /\b(?:off|lock|silence)\b/i.test(text)) {
    return false;
  }
  if (TURN_ON_RE.test(text) || /\b(?:on|unlock)\b/i.test(text)) {
    return true;
  }
  return null;
}

const WAKE_PREFIX_RE = /^(?:(?:hey|ok|okay|hi)\s+dex[\s,:.-]+|dex[,:;-]\s+)/i;

function normalizeCommandPrompt(prompt: string): string {
  const trimmed = prompt.trim();
  const stripped = trimmed.replace(WAKE_PREFIX_RE, '').trim();
  const base = stripped.length > 0 ? stripped : trimmed;
  return base.replace(/\s+/g, ' ').replace(/[?.!]+$/, '');
}

export function parseIrCommand(
  prompt: string,
  defaults?: { tvBrand?: string; acBrand?: string },
): { deviceType: 'tv' | 'ac' | 'fan'; brand: string; action: string } | null {
  const normalized = normalizeCommandPrompt(prompt);
  if (!normalized || INFORMATIONAL_RE.test(normalized)) return null;
  const lower = normalized.toLowerCase();

  let deviceType: 'tv' | 'ac' | 'fan' | null = null;
  if (/\b(?:tv|television|smart\s+tv)\b/i.test(lower)) deviceType = 'tv';
  else if (/\b(?:air\s*conditioner|aircon|a\/c|\bac\b)\b/i.test(lower)) deviceType = 'ac';
  else if (/\b(?:ceiling\s+fan|fan)\b/i.test(lower) && /\b(?:atomberg|turn|speed|power|off|on)\b/i.test(lower)) deviceType = 'fan';
  if (!deviceType) return null;

  const knownBrands = [
    'samsung', 'lg', 'sony', 'tcl', 'hisense', 'xiaomi', 'mi', 'redmi',
    'toshiba', 'voltas', 'daikin', 'bluestar', 'blue star', 'carrier', 'atomberg',
  ];
  let brand = '';
  for (const b of knownBrands) {
    if (new RegExp(`\\b${b.replace(/\s+/g, '\\s+')}\\b`, 'i').test(lower)) {
      brand = b === 'blue star' ? 'bluestar' : b;
      break;
    }
  }
  if (!brand) {
    brand = deviceType === 'ac'
      ? (defaults?.acBrand || 'lg')
      : deviceType === 'fan'
        ? 'atomberg'
        : (defaults?.tvBrand || 'samsung');
  }

  let action = '';
  if (/\bmute\b/i.test(lower)) action = 'mute';
  else if (/\b(?:vol(?:ume)?\s*(?:up|\+)|louder|increase\s+volume|raise\s+volume)\b/i.test(lower)) action = 'vol_up';
  else if (/\b(?:vol(?:ume)?\s*(?:down|-)|quieter|lower\s+volume|decrease\s+volume)\b/i.test(lower)) action = 'vol_down';
  else if (/\b(?:channel\s*up|next\s+channel|ch\s*\+)\b/i.test(lower)) action = 'ch_up';
  else if (/\b(?:channel\s*down|prev(?:ious)?\s+channel|ch\s*-)\b/i.test(lower)) action = 'ch_down';
  else if (/\b(?:input|hdmi|source)\b/i.test(lower)) action = 'input';
  else if (/\bhome\b/i.test(lower)) action = 'home';
  else if (/\b(?:temp(?:erature)?\s*(?:up|\+)|warmer|increase\s+temp)\b/i.test(lower)) action = 'temp_up';
  else if (/\b(?:temp(?:erature)?\s*(?:down|-)|cooler|decrease\s+temp|make\s+(?:the\s+)?ac\s+colder)\b/i.test(lower)) action = 'temp_down';
  else if (/\b(?:fan\s+speed|speed\s+up)\b/i.test(lower)) action = deviceType === 'fan' ? 'speed_up' : 'fan_speed';
  else if (/\b(?:speed\s+down)\b/i.test(lower)) action = 'speed_down';
  else if (TURN_OFF_RE.test(lower) || TURN_ON_RE.test(lower) || /\b(?:power|toggle)\b/i.test(lower)) {
    action = 'power';
  }

  if (!action) return null;
  return { deviceType, brand, action };
}

/** "Right up", "all the way down": the end of the scale, not one step. */
const ALL_THE_WAY = /\b(?:right|all\s+the\s+way|fully|completely)\s+(up|down)\b/i;

/** "Increase by 20", "turn it up", "louder": which way, and how much if said. */
function stepOf(lower: string, up: RegExp, down: RegExp): { up: boolean; by: number | null } | null {
  // "Increase the volume to 60%" is a level, not a step.
  if (/\bto\s+(?:\d|max|full|half|the\s+max|maximum|min|zero|the\s+(?:highest|lowest|full))/i.test(lower)) return null;
  if (ALL_THE_WAY.test(lower)) return null;
  const goesUp = up.test(lower) || /\b(?:increase|raise|boost|turn\b.*\bup|bump\s+up|up|more|higher)\b/i.test(lower);
  const goesDown = down.test(lower) || /\b(?:decrease|reduce|lower|turn\b.*\bdown|bring\s+down|down|less)\b/i.test(lower);
  if (goesUp === goesDown) return null;
  const by = lower.match(/\bby\s+(\d{1,3})\b/) ?? lower.match(/\b(\d{1,3})\s*%\s*(?:more|less|up|down)\b/);
  // "Volume up 60%" names a level all the same.
  if (!by && /\d/.test(lower)) return null;
  return { up: goesUp, by: by ? Math.min(100, Number(by[1])) : null };
}

/** "40%", "full", "half", "max": the level asked for. */
function levelOf(lower: string): number | null {
  const end = lower.match(ALL_THE_WAY);
  if (end) return end[1].toLowerCase() === 'up' ? 100 : 0;
  const pct = lower.match(/\b(\d{1,3})\s*%?/);
  if (pct) return Math.max(0, Math.min(100, Number(pct[1])));
  if (/\b(?:max|maximum|full|highest)\b/i.test(lower)) return 100;
  if (/\bhalf\b/i.test(lower)) return 50;
  return null;
}

/** Questions that are really requests: what is playing, the way somewhere, the nearest anything. */
function parsePhoneQuestion(normalized: string): DeviceCommand | null {
  if (
    /\b(?:what(?:['’]?s|\s+is)\s+(?:currently\s+|now\s+)?playing(?:\s+(?:now|right\s+now))?$|(?:what|which)\s+(?:song|music|track)\s+is\s+(?:this|playing|that)|now\s+playing|current(?:ly)?\s+playing\s+song|(?:what(?:['’]?s|\s+is)\s+)?(?:the\s+)?name\s+of\s+(?:this|the)\s+song)\b/i.test(normalized)
  ) {
    return { kind: 'now_playing' };
  }
  const way = normalized.match(/^how\s+(?:do|can)\s+(?:i|we)\s+(?:get|go|reach)\s+(?:to\s+)?(?:the\s+)?(.+)$/i);
  if (way && !/\b(?:rid|better|money|rich|started|my|job|visa)\b/i.test(way[1]) && way[1].split(' ').length <= 6) {
    return { kind: 'navigate', destination: way[1].trim(), mode: 'drive' };
  }
  const near =
    normalized.match(/^(?:where(?:['’]?s|\s+is|\s+are|\s+can\s+i\s+find)|find(?:\s+me)?|show(?:\s+me)?|search(?:\s+for)?|any|locate|get\s+me)\s+(?:the\s+|an?\s+|some\s+|my\s+)*(?:nearest|closest|nearby)\s+(.+)$/i) ??
    normalized.match(/^(?:where(?:['’]?s|\s+is|\s+are)|find(?:\s+me)?|show(?:\s+me)?|search(?:\s+for)?|any)\s+(?:the\s+|an?\s+|some\s+)*(.+?)\s+(?:near\s*by|near\s+me|near\s+here|around\s+(?:here|me)|close\s+(?:by|to\s+me))$/i) ??
    normalized.match(/^(?:the\s+)?(?:nearest|closest|nearby)\s+(.+)$/i);
  if (near) return { kind: 'maps_search', query: `${near[1].trim()} near me` };
  return null;
}

export function parseDeviceCommand(
  prompt: string,
  defaults?: { tvBrand?: string; acBrand?: string },
): DeviceCommand | null {
  const normalized = percents(normalizeCommandPrompt(prompt));
  if (!normalized) return null;
  const asked = parsePhoneQuestion(normalized);
  if (asked) return asked;
  if (INFORMATIONAL_RE.test(normalized)) return null;
  const lower = normalized.toLowerCase();

  // 1. Banking mode / pause Screen reader & taps (Accessibility)
  if (
    /\bbanking\s+mode\b/i.test(lower) ||
    (/\b(?:pause|disable|turn\s+off|stop)\b/i.test(lower) &&
      /\b(?:screen\s+reader(?:\s*(?:&|and)\s*taps)?|accessibility(?:\s+service)?)\b/i.test(
        lower,
      ))
  ) {
    return { kind: 'banking_mode' };
  }

  // 2. Hotspot
  const hotspot = parseHotspotRequest(normalized);
  if (hotspot) {
    return { kind: 'hotspot', action: hotspot.action };
  }

  // 3. Do Not Disturb
  if (/\b(?:do\s+not\s+disturb|dnd)\b/i.test(lower)) {
    if (/\bsettings\b/i.test(lower)) {
      return { kind: 'open_setting', target: 'dnd_access', label: 'Do Not Disturb' };
    }
    const desired = TURN_OFF_RE.test(lower)
      ? false
      : TURN_ON_RE.test(lower)
        ? true
        : null;
    if (desired !== null) {
      return { kind: 'dnd', enabled: desired };
    }
  }

  // 4. Silent / Vibrate / Ring mode
  if (
    /\b(?:silent(?:\s+mode)?|vibrate(?:\s+mode)?|ring(?:\s+mode)?|normal\s+mode|ringer)\b/i.test(
      lower,
    ) ||
    /\b(?:mute|unmute)\s+(?:the\s+)?(?:phone|ringer|ringtone|alerts?)\b/i.test(
      lower,
    ) ||
    /\bsound\s+on\b/i.test(lower) ||
    /\b(?:silence|quieten)\s+(?:my\s+|the\s+)?phone\b|\bgeneral\s+mode\b/i.test(lower)
  ) {
    if (
      /\b(?:turn|switch|shut)\s+off\s+(?:the\s+)?(?:silent|vibrate)\b/i.test(
        lower,
      ) ||
      /\b(?:disable|stop|exit|leave)\s+(?:the\s+)?(?:silent|vibrate)\b/i.test(
        lower,
      ) ||
      /\b(?:silent|vibrate)(?:\s+mode)?\s+off\b/i.test(lower) ||
      /\b(?:unmute\s+(?:the\s+)?(?:phone|ringer|ringtone)|ring\s+mode|normal\s+mode|general\s+mode|ringer\s+on|sound\s+on)\b/i.test(
        lower,
      ) ||
      /\bturn\s+on\s+(?:the\s+)?(?:ringer|ringtone|ring\s+mode)\b/i.test(lower)
    ) {
      return { kind: 'ringer', mode: 'normal' };
    }
    if (/\bvibrate\b/i.test(lower)) {
      return { kind: 'ringer', mode: 'vibrate' };
    }
    if (
      /\bsilent\b|\bsilence\b|\bquieten\b/i.test(lower) ||
      /\bmute\s+(?:the\s+)?(?:phone|ringer|ringtone|alerts?)\b/i.test(lower)
    ) {
      return { kind: 'ringer', mode: 'silent' };
    }
  }

  // 5. Auto-rotate / screen rotation
  if (/\b(?:auto[-\s]?rotate|screen\s+rotat(?:e|ion)|rotation)\b/i.test(lower)) {
    const desired = wantsOnOrOff(lower);
    if (desired !== null) {
      return { kind: 'auto_rotate', enabled: desired };
    }
  }

  // 6. Flashlight / torch. "Turn on the light" on a phone is the torch.
  if (/\b(?:flash\s?light|torch)\b/i.test(lower) || /^(?:(?:turn|switch|put)\s+(?:on|off)\s+(?:the\s+)?lights?|(?:turn|switch|put)\s+(?:the\s+)?lights?\s+(?:on|off)|(?:the\s+)?lights?\s+(?:on|off)|(?:on|off)\s+(?:the\s+)?lights?)$/i.test(lower)) {
    const desired = TURN_OFF_RE.test(lower)
      ? false
      : TURN_ON_RE.test(lower) || /^(?:the\s+|my\s+)?(?:flash\s?light|torch(?:\s*light)?)$/i.test(lower)
        ? true
        : null;
    if (desired !== null) {
      return { kind: 'flashlight', enabled: desired };
    }
  }

  // 7. Volume: a level, or a step up or down
  const cannotHear = /\b(?:can(?:['’]?t|not)|barely|hardly|unable\s+to)\s+(?:even\s+|really\s+|properly\s+)?hear\b(?!\s+(?:you|me|him|her|them|back|from)\b)/i.test(lower);
  const loudness = (cannotHear || /\b(?:louder|quieter|too\s+(?:loud|low|quiet))\b/i.test(lower)) && !/\b(?:tv|television)\b/i.test(lower);
  if (/\bvolume\b/i.test(lower) || loudness || /\b(?:increase|raise|decrease|reduce|lower)\s+(?:the\s+)?sound\b/i.test(lower)) {
    const stream = /\bring(?:er|tone|ing)?\b/i.test(lower)
      ? 'ring'
      : /\balarm\b/i.test(lower)
        ? 'alarm'
        : /\bnotif(?:ication)?s?\b/i.test(lower)
          ? 'notification'
          : 'media';
    const step = cannotHear ? { up: true, by: 25 } : stepOf(lower, /\b(?:louder|too\s+(?:low|quiet))\b/i, /\b(?:quieter|too\s+loud)\b/i);
    if (step && !/\b(?:tv|television)\b/i.test(lower)) return { kind: 'volume_step', stream, up: step.up, by: step.by ?? 15 };
    const level = levelOf(lower);
    if (level !== null) return { kind: 'volume', stream, percent: level };
    if (/\b(?:mute|zero|min|minimum|silent)\b/i.test(lower)) {
      return { kind: 'volume', stream, percent: 0 };
    }
  }

  // 8. Brightness: a level, or a step up or down
  const cannotSee = /\b(?:can(?:['’]?t|not)|barely|hardly|unable\s+to)\s+(?:even\s+|really\s+|properly\s+)?(?:see|read)\s+(?:anything\s+on\s+)?(?:my\s+|the\s+|this\s+)?(?:screen|display)\b/i.test(lower);
  if (
    /\bbrightness\b/i.test(lower) ||
    /\bdim\s+(?:the\s+|my\s+)?screen\b/i.test(lower) ||
    /\b(?:brighter|dimmer)\b/i.test(lower) ||
    /\bscreen\b.*\btoo\s+(?:dark|bright|dim)\b/i.test(lower) ||
    cannotSee
  ) {
    const step = cannotSee ? { up: true, by: 40 } : stepOf(lower, /\b(?:brighter|too\s+(?:dark|dim))\b/i, /\b(?:dimmer|darker|too\s+bright)\b/i);
    if (step) return { kind: 'brightness_step', up: step.up, by: step.by ?? 20 };
    const level = levelOf(lower);
    if (level !== null) return { kind: 'brightness', percent: Math.max(5, level) };
    if (/\b(?:dim|min|minimum|low|lowest)\b/i.test(lower)) {
      return { kind: 'brightness', percent: 15 };
    }
  }

  // 9. Media playback controls & Now Playing / Seek / Play Query
  const seek = /\b(?:skip\s+(?:forward|ahead)|(?:fast\s*)?forward|seek\s+forward|rewind|skip\s+back(?:ward)?|go\s+back)\b/i.test(lower)
    ? parseDuration(lower)
    : null;
  if (seek && seek.seconds <= 3600) {
    return { kind: 'seek_media', offsetSeconds: seek.seconds * (/\b(?:rewind|back(?:ward)?)\b/i.test(lower) ? -1 : 1) };
  }

  const playOnApp = normalized.match(
    /^(?:please\s+|can\s+you\s+)?(?:play|search(?:\s+for)?)\s+(.+?)\s+(?:on|in)\s+(spotify|youtube\s+music|yt\s+music|youtube)$/i,
  );
  if (playOnApp) {
    const q = playOnApp[1].replace(/^["']|["']$/g, '').trim();
    const rawApp = playOnApp[2].toLowerCase();
    const app =
      rawApp === 'spotify'
        ? 'spotify'
        : rawApp.includes('music')
          ? 'youtube_music'
          : 'youtube';
    if (q) return { kind: 'play_query', query: q, app };
  }

  const ytSearch = normalized.match(
    /^(?:please\s+|can\s+you\s+)?search\s+youtube\s+for\s+(.+)$/i,
  );
  if (ytSearch && ytSearch[1].trim()) {
    return { kind: 'play_query', query: ytSearch[1].trim(), app: 'youtube' };
  }

  // "Play Arijit Singh songs": something to find, not "press play".
  const wanted = normalized.match(/^play\s+(?:me\s+)?(?:the\s+song\s+|the\s+)?(.+)$/i)?.[1].replace(/\s+(?:please|now)$/i, '').trim();
  if (
    wanted &&
    !parsePick(normalized) &&
    !/^(?:(?:the|my|some|any|a|this|that|it|again|more|next|previous|last|good|nice)\s*)*(?:music|songs?|tracks?|audio|videos?|playback|media|something|anything|it|this|that|again|one|on|now)?$/i.test(wanted) &&
    !/\b(?:games?|store|next|previous|last|first|second|third)\b/i.test(wanted) &&
    !/^(?:spotify|netflix|you\s?tube(?:\s+music)?|jiosaavn|gaana|wynk|hotstar|prime(?:\s+video)?)$/i.test(wanted) &&
    !/\b(?:tv|television)\b/i.test(wanted)
  ) {
    return { kind: 'play_query', query: wanted.replace(/^["']|["']$/g, '') };
  }

  if (/^(?:skip|next|skip\s+(?:this|it))$/i.test(lower)) return { kind: 'media', action: 'next' };
  if (/^previous$/i.test(lower)) return { kind: 'media', action: 'previous' };
  if (/^mute(?:\s+it)?$/i.test(lower)) return { kind: 'media', action: 'mute' };
  if (/^unmute(?:\s+it)?$/i.test(lower)) return { kind: 'media', action: 'unmute' };
  if (
    /\b(?:music|song|songs|track|audio|video|playback|media|spotify)\b/i.test(lower) &&
    !/\b(?:open|launch|search|find|download|send|share)\b/i.test(lower)
  ) {
    if (/\bpause\b/i.test(lower)) return { kind: 'media', action: 'pause' };
    if (/\b(?:play|resume)\b/i.test(lower)) return { kind: 'media', action: 'play' };
    if (/\bstop\b/i.test(lower)) return { kind: 'media', action: 'stop' };
    if (/\b(?:next|skip)\b/i.test(lower)) return { kind: 'media', action: 'next' };
    if (/\b(?:prev|previous|back)\b/i.test(lower)) {
      return { kind: 'media', action: 'previous' };
    }
    if (/\bunmute\b/i.test(lower)) return { kind: 'media', action: 'unmute' };
    if (/\bmute\b/i.test(lower)) return { kind: 'media', action: 'mute' };
  }

  // 9b. Maps navigation & nearby search
  const navMatch = normalized.match(
    /^(?:please\s+|can\s+you\s+)?(?:navigate\s+to|start\s+navigation\s+to|(?:get\s+|give\s+me\s+|show\s+)?directions\s+to|take\s+me\s+to|get\s+me\s+to(?=\s+(?:the|my|home|work|office)\b)|route\s+to)\s+(.+)$/i,
  );
  if (navMatch && navMatch[1].trim()) {
    let dest = navMatch[1].trim();
    let mode = 'drive';
    const modeSuffix = dest.match(/\s+by\s+(walking|walk|bike|biking|cycling|transit|bus|train|car|driving)$/i);
    if (modeSuffix) {
      const m = modeSuffix[1].toLowerCase();
      mode = m.startsWith('walk') ? 'walk' : m.startsWith('bik') || m.startsWith('cycl') ? 'bike' : m === 'transit' || m === 'bus' || m === 'train' ? 'transit' : 'drive';
      dest = dest.slice(0, modeSuffix.index).trim();
    }
    if (dest) return { kind: 'navigate', destination: dest, mode };
  }

  const nearbyMatch = normalized.match(
    /^(?:please\s+|can\s+you\s+)?(?:find|search(?:\s+maps)?\s+for|show(?:\s+me)?|where\s+is\s+the\s+nearest)\s+(.+?\s+(?:near\s+me|nearby)|nearest\s+.+)$/i,
  );
  if (nearbyMatch && nearbyMatch[1].trim()) {
    return { kind: 'maps_search', query: nearbyMatch[1].trim() };
  }

  // 9c. Show / dismiss alarms & timers
  if (/\b(?:show|view|open|see|check|list|my|cancel|delete|remove|clear|edit|change|turn\s+off|switch\s+off|disable)\s+(?:me\s+)?(?:all\s+)?(?:my\s+|the\s+)?(?:all\s+)?alarms\b/i.test(lower) || /\b(?:cancel|delete|remove|edit|change)\s+(?:the\s+|my\s+)?(?:\S+\s+){0,3}alarm\b/i.test(lower)) {
    return { kind: 'clock', target: 'alarms' };
  }
  if (/\b(?:dismiss|stop|turn\s+off|switch\s+off|silence|snooze)\s+(?:the\s+|my\s+|this\s+)?alarm\b/i.test(lower)) {
    return { kind: 'clock', target: 'dismiss' };
  }
  if (/\b(?:show|view|open|see|check|my|cancel|stop|pause|delete|clear)\s+(?:me\s+)?(?:all\s+)?(?:my\s+|the\s+)?timers?\b/i.test(lower)) {
    return { kind: 'clock', target: 'timers' };
  }

  // 9d. Clear / dismiss notifications
  const clearNotifFrom = normalized.match(
    /^(?:clear|dismiss|remove|delete)\s+(?:all\s+)?(?:the\s+|my\s+)?notifications?\s+(?:from|for|of)\s+(.+)$/i,
  );
  if (clearNotifFrom && clearNotifFrom[1].trim()) {
    return { kind: 'dismiss_notifs', appFilter: clearNotifFrom[1].trim() };
  }
  if (/^(?:clear|dismiss|remove|delete)\s+(?:all\s+)?(?:the\s+|my\s+)?(?:all\s+)?notifications?$/i.test(lower)) {
    return { kind: 'dismiss_notifs' };
  }

  // 10. Wi-Fi / Mobile data
  if (
    /\b(?:wi-?fi|wifi|mobile\s+data|cellular\s+data|mobile\s+(?:internet|network))\b/i.test(lower) ||
    /^(?:(?:turn|switch|put)\s+(?:on|off)\s+(?:the\s+|my\s+)?(?:data|internet|net)|(?:turn|switch|put)\s+(?:the\s+|my\s+)?(?:data|internet|net)\s+(?:on|off)|(?:data|internet|net)\s+(?:on|off)|(?:on|off)\s+(?:the\s+|my\s+)?(?:data|internet|net))$/i.test(lower)
  ) {
    const isMobileData = !/\bwi-?fi\b/i.test(lower);
    const label = isMobileData ? 'Mobile data' : 'Wi-Fi';
    if (/\bsettings\b/i.test(lower)) {
      return {
        kind: 'open_setting',
        target: isMobileData ? 'mobile_data' : 'wifi',
        label,
      };
    }
    const desired = TURN_OFF_RE.test(lower)
      ? false
      : TURN_ON_RE.test(lower)
        ? true
        : null;
    if (desired !== null) {
      return { kind: 'wifi', enabled: desired, label };
    }
  }

  // 11. Bluetooth
  if (/\bbluetooth\b/i.test(lower)) {
    if (/\bsettings\b/i.test(lower)) {
      return { kind: 'open_setting', target: 'bluetooth', label: 'Bluetooth' };
    }
    const desired = TURN_OFF_RE.test(lower)
      ? false
      : TURN_ON_RE.test(lower)
        ? true
        : null;
    if (desired !== null) {
      return { kind: 'bluetooth', enabled: desired };
    }
  }

  // 11b. Local Ring Phone (when not routed to a paired peer)
  if (/\bstop\s+(?:ringing|ring)\b/i.test(lower) && /\bphone\b/i.test(lower)) {
    return { kind: 'ring_phone', stop: true };
  }
  if (/^\s*(?:please\s+)?(?:ring|ping|find|locate)\s+(?:this\s+|my\s+)?(?:phone|mobile)\s*$/i.test(normalized)) {
    return { kind: 'ring_phone', stop: false };
  }

  // 11c. Built-in IR Blaster (TV / AC / Fan)
  const ir = parseIrCommand(normalized, defaults);
  if (ir) {
    return { kind: 'ir_control', ...ir };
  }

  // 12. OS-locked toggles & system settings shortcuts
  const settingShortcuts: Array<{
    re: RegExp;
    target: SystemSettingTarget;
    label: string;
    supportsDesired?: boolean;
  }> = [
    {
      re: /\bairplane\s+mode\b/i,
      target: 'airplane_mode',
      label: 'Airplane mode',
      supportsDesired: true,
    },
    {
      re: /\bbattery\s+saver\b|\bpower\s+sav(?:ing|er)(?:\s+mode)?\b/i,
      target: 'battery_saver',
      label: 'Battery saver',
      supportsDesired: true,
    },
    {
      re: /\b(?:location|gps)\b/i,
      target: 'location',
      label: 'Location',
      supportsDesired: true,
    },
    {
      re: /\b(?:dark|night)\s+(?:mode|theme)\b/i,
      target: 'display',
      label: 'Dark mode',
      supportsDesired: true,
    },
    { re: /\bdisplay\s+settings\b/i, target: 'display', label: 'Display' },
    { re: /\bsound\s+settings\b/i, target: 'sound', label: 'Sound' },
    { re: /\bstorage\s+settings\b/i, target: 'storage', label: 'Storage' },
    {
      re: /^(?:(?:open|show|go\s+to)\s+(?:me\s+)?(?:the\s+|my\s+)?(?:phone\s+)?)?settings$/i,
      target: 'settings',
      label: 'Settings',
    },
  ];

  for (const s of settingShortcuts) {
    if (!s.re.test(lower)) continue;
    if (/\bsettings\b/i.test(lower)) {
      return { kind: 'open_setting', target: s.target, label: s.label };
    }
    if (s.supportsDesired) {
      const desired = TURN_OFF_RE.test(lower)
        ? 'off'
        : TURN_ON_RE.test(lower)
          ? 'on'
          : undefined;
      if (desired) {
        return { kind: 'open_setting', target: s.target, label: s.label, desired };
      }
    }
  }

  return null;
}

export function formatHotspotReply(result: HotspotResult): string {
  if (result.toggled && result.already) {
    return `Mobile hotspot is already ${result.enabled ? 'on' : 'off'}.`;
  }
  if (result.toggled) {
    return `✓ Turned ${result.enabled ? 'on' : 'off'} Mobile Hotspot.`;
  }
  if (result.opened && result.needsAccessibility) {
    return (
      `Opened Hotspot settings — tap the switch to turn it ${result.enabled ? 'on' : 'off'}.\n\n` +
      'To have Dex toggle it for you automatically, turn on Screen reader & taps in Phone access & safety.'
    );
  }
  if (result.opened) {
    return `Opened Hotspot settings — tap the switch to turn it ${result.enabled ? 'on' : 'off'}.`;
  }
  return "I couldn't change the hotspot just now.";
}

export function formatRingerReply(result: RingerModeResult): string {
  if (result.needsDndAccess) {
    return 'Opened Do Not Disturb access — allow Dex there once, then ask again to switch Silent / Ring mode.';
  }
  if (!result.applied) {
    return `Your phone kept sound mode on ${result.mode}.`;
  }
  if (result.mode === 'normal') return '✓ Sound mode set to Ring (Silent mode off).';
  if (result.mode === 'vibrate') return '✓ Sound mode set to Vibrate.';
  return '✓ Sound mode set to Silent.';
}

export function formatDndReply(result: DndResult): string {
  if (result.needsDndAccess) {
    return 'Opened Do Not Disturb access — allow Dex there once, then ask again.';
  }
  if (!result.applied) {
    return `Could not change Do Not Disturb (still ${result.enabled ? 'on' : 'off'}).`;
  }
  return `✓ Turned ${result.enabled ? 'on' : 'off'} Do Not Disturb.`;
}

export function formatAutoRotateReply(result: AutoRotateResult): string {
  if (result.needsWriteSettings) {
    return 'Opened Modify system settings — allow Dex there once, then ask again to change Auto-rotate.';
  }
  if (!result.applied) {
    return `Could not change Auto-rotate (still ${result.enabled ? 'on' : 'off'}).`;
  }
  return `✓ Turned ${result.enabled ? 'on' : 'off'} Auto-rotate.`;
}

export function formatMediaReply(result: MediaControlResult): string {
  const labels: Record<string, string> = {
    play: 'Resumed playback.',
    pause: 'Paused playback.',
    toggle: 'Toggled playback.',
    next: 'Skipped to next track.',
    previous: 'Went to previous track.',
    stop: 'Stopped playback.',
    mute: 'Muted media volume.',
    unmute: 'Unmuted media volume.',
  };
  return `✓ ${labels[result.action] ?? 'Updated media playback.'}`;
}

export function formatWifiReply(
  result: WifiPanelResult,
  enabled: boolean,
  label: string,
): string {
  if (result.mode === 'panel') {
    return `Opened the Internet panel — tap ${label} to turn it ${enabled ? 'on' : 'off'}.`;
  }
  return `Opened ${label} settings — tap the switch to turn it ${enabled ? 'on' : 'off'}.`;
}

export function formatBluetoothReply(result: BluetoothResult): string {
  if (result.toggled && result.already) {
    return `Bluetooth is already ${result.enabled ? 'on' : 'off'}.`;
  }
  if (result.toggled) {
    return `✓ Turned ${result.enabled ? 'on' : 'off'} Bluetooth.`;
  }
  if (result.mode === 'prompt') {
    return 'Tap Allow on the popup to turn Bluetooth on.';
  }
  return `Opened Bluetooth settings — tap the switch to turn it ${result.enabled ? 'on' : 'off'}.`;
}

export function formatBankingModeReply(
  result: DisableAccessibilityResult,
): string {
  if (result.disabled) {
    return '✓ Paused Screen reader & taps and hid the floating bubble for banking apps. You can turn it back on anytime in Phone access & safety.';
  }
  if (!result.wasEnabled) {
    return 'Screen reader & taps is already off, so banking apps will not be blocked by Dex.';
  }
  return 'Could not pause Screen reader & taps automatically — turn it off in Phone access & safety.';
}
