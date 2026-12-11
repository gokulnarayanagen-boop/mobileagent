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

const TURN_OFF_RE =
  /\b(?:turn|switch|shut|power)\s+off\b|\b(?:turn|switch|shut|power)\b.*\boff\b|\b(?:disable|stop|close|deactivate|exit)\b|\b(?:hotspot|tethering|dnd|wi-?fi|wifi|bluetooth|flashlight|torch|auto-?rotate|airplane\s+mode|battery\s+saver|mobile\s+data)\s+off\b/i;

const TURN_ON_RE =
  /\b(?:turn|switch|power)\s+on\b|\b(?:turn|switch|power)\b.*\bon\b|\b(?:enable|start|activate)\b|\bshare\s+(?:my\s+)?(?:mobile\s+|wi-?fi\s+|wifi\s+)?hotspot\b|\b(?:hotspot|tethering|dnd|wi-?fi|wifi|bluetooth|flashlight|torch|auto-?rotate|airplane\s+mode|battery\s+saver|mobile\s+data)\s+on\b/i;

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

export function parseDeviceCommand(
  prompt: string,
  defaults?: { tvBrand?: string; acBrand?: string },
): DeviceCommand | null {
  const normalized = normalizeCommandPrompt(prompt);
  if (!normalized || INFORMATIONAL_RE.test(normalized)) {
    return null;
  }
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
    /\bsound\s+on\b/i.test(lower)
  ) {
    if (
      /\b(?:turn|switch|shut)\s+off\s+(?:the\s+)?(?:silent|vibrate)\b/i.test(
        lower,
      ) ||
      /\b(?:disable|stop|exit|leave)\s+(?:the\s+)?(?:silent|vibrate)\b/i.test(
        lower,
      ) ||
      /\b(?:silent|vibrate)(?:\s+mode)?\s+off\b/i.test(lower) ||
      /\b(?:unmute\s+(?:the\s+)?(?:phone|ringer|ringtone)|ring\s+mode|normal\s+mode|ringer\s+on|sound\s+on)\b/i.test(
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
      /\bsilent\b/i.test(lower) ||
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

  // 6. Flashlight / torch
  if (/\b(?:flashlight|torch)\b/i.test(lower)) {
    const desired = TURN_OFF_RE.test(lower)
      ? false
      : TURN_ON_RE.test(lower)
        ? true
        : null;
    if (desired !== null) {
      return { kind: 'flashlight', enabled: desired };
    }
  }

  // 7. Volume (only when an explicit level or mute/max is given)
  if (/\bvolume\b/i.test(lower)) {
    const stream = /\bring(?:er)?\b/i.test(lower)
      ? 'ring'
      : /\balarm\b/i.test(lower)
        ? 'alarm'
        : /\bnotif(?:ication)?\b/i.test(lower)
          ? 'notification'
          : 'media';
    const pctMatch = lower.match(/\b(\d{1,3})\s*%?/);
    if (pctMatch) {
      const percent = Math.max(0, Math.min(100, Number(pctMatch[1])));
      return { kind: 'volume', stream, percent };
    }
    if (/\b(?:max|full|highest)\b/i.test(lower)) {
      return { kind: 'volume', stream, percent: 100 };
    }
    if (/\b(?:mute|zero|min|minimum|silent)\b/i.test(lower)) {
      return { kind: 'volume', stream, percent: 0 };
    }
  }

  // 8. Brightness (only when an explicit level or max/dim is given)
  if (
    /\bbrightness\b/i.test(lower) ||
    /\bdim\s+(?:the\s+)?screen\b/i.test(lower)
  ) {
    const pctMatch = lower.match(/\b(\d{1,3})\s*%?/);
    if (pctMatch) {
      const percent = Math.max(5, Math.min(100, Number(pctMatch[1])));
      return { kind: 'brightness', percent };
    }
    if (/\b(?:max|full|highest)\b/i.test(lower)) {
      return { kind: 'brightness', percent: 100 };
    }
    if (/\b(?:dim|min|minimum|low)\b/i.test(lower)) {
      return { kind: 'brightness', percent: 15 };
    }
  }

  // 9. Media playback controls & Now Playing / Seek / Play Query
  if (
    /\b(?:what(?:'s|\s+is)\s+(?:currently\s+)?playing|what\s+song\s+is\s+(?:this|playing)|now\s+playing|current(?:ly)?\s+playing\s+song)\b/i.test(
      lower,
    )
  ) {
    return { kind: 'now_playing' };
  }

  const seekMatch = lower.match(
    /\b(?:skip\s+(?:forward|ahead)|fast\s*forward|seek\s+forward|rewind|skip\s+back(?:ward)?|go\s+back)\s+(\d+)\s*(?:s|sec|secs|seconds?|m|min|mins|minutes?)\b/i,
  );
  if (seekMatch) {
    const val = Number(seekMatch[1]);
    const isMin = /\b(?:m|min|mins|minutes?)\b/i.test(seekMatch[0]);
    const isBack = /\b(?:rewind|back)\b/i.test(seekMatch[0]);
    const secs = (isMin ? val * 60 : val) * (isBack ? -1 : 1);
    return { kind: 'seek_media', offsetSeconds: secs };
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

  if (
    /\b(?:music|song|songs|track|audio|video|playback|media)\b/i.test(lower)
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
    /^(?:please\s+|can\s+you\s+)?(?:navigate\s+to|start\s+navigation\s+to|(?:get\s+|give\s+me\s+|show\s+)?directions\s+to|take\s+me\s+to|route\s+to)\s+(.+)$/i,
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
  if (/\b(?:show|view|open|my)\s+(?:my\s+)?alarms\b/i.test(lower)) {
    return { kind: 'clock', target: 'alarms' };
  }
  if (/\b(?:dismiss|stop|turn\s+off)\s+(?:the\s+|my\s+)?alarm\b/i.test(lower)) {
    return { kind: 'clock', target: 'dismiss' };
  }
  if (/\b(?:show|view|open|my)\s+(?:my\s+)?timers\b/i.test(lower)) {
    return { kind: 'clock', target: 'timers' };
  }

  // 9d. Clear / dismiss notifications
  const clearNotifFrom = normalized.match(
    /^(?:clear|dismiss)\s+(?:all\s+)?(?:my\s+)?notifications?\s+(?:from|for)\s+(.+)$/i,
  );
  if (clearNotifFrom && clearNotifFrom[1].trim()) {
    return { kind: 'dismiss_notifs', appFilter: clearNotifFrom[1].trim() };
  }
  if (/^(?:clear|dismiss)\s+(?:all\s+)?(?:my\s+)?notifications?$/i.test(lower)) {
    return { kind: 'dismiss_notifs' };
  }

  // 10. Wi-Fi / Mobile data
  if (/\b(?:wi-?fi|wifi|mobile\s+data|cellular\s+data)\b/i.test(lower)) {
    const isMobileData = /\b(?:mobile|cellular)\s+data\b/i.test(lower);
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
  if (/^\s*(?:please\s+)?(?:ring|ping|find)\s+(?:this\s+|my\s+)?phone\s*$/i.test(normalized)) {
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
      re: /\bbattery\s+saver\b/i,
      target: 'battery_saver',
      label: 'Battery saver',
      supportsDesired: true,
    },
    {
      re: /\blocation\b/i,
      target: 'location',
      label: 'Location',
      supportsDesired: true,
    },
    { re: /\bdisplay\s+settings\b/i, target: 'display', label: 'Display' },
    { re: /\bsound\s+settings\b/i, target: 'sound', label: 'Sound' },
    { re: /\bstorage\s+settings\b/i, target: 'storage', label: 'Storage' },
    {
      re: /^(?:open|show)\s+(?:phone\s+)?settings$/i,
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
