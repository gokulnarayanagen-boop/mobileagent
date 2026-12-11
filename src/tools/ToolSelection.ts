/**
 * Only the tools a request can need, instead of all of them every time.
 * A small model reads ~6–12 tools much faster than 50+, and picks the right
 * one far more often. Groups are matched from the words of the request and
 * the previous turn (for follow-ups like "also turn the volume up").
 */

export const TOOL_GROUPS: Record<string, { words: RegExp; tools: string[] }> = {
  messages: {
    words:
      /\b(message|msg|text|sms|whats\s?app|telegram|email|mail|reply|send|call|ring|dial|phone\s+number|contact|amma|appa|mom|dad|notifications?|inbox|unread)\b/i,
    tools: [
      'search_contacts',
      'send_sms',
      'send_whatsapp',
      'make_call',
      'read_sms',
      'get_recent_notifications',
      'reply_to_notification',
      'send_email',
      'send_telegram',
      'save_contact',
      'dismiss_notifications',
    ],
  },
  device: {
    words:
      /\b(battery|charging|torch|flash\s?light|hotspot|tethering|ringer|silent|vibrate|dnd|disturb|rotate|wi-?fi|bluetooth|volume|louder|quieter|mute|brightness|brighter|dimmer|settings?|status|storage|ram)\b/i,
    tools: [
      'get_device_status',
      'set_flashlight',
      'set_hotspot',
      'set_ringer_mode',
      'set_dnd',
      'set_auto_rotate',
      'set_wifi',
      'set_bluetooth',
      'set_volume',
      'set_brightness',
      'open_system_setting',
    ],
  },
  time: {
    words:
      /\b(alarm|timer|remind(er)?s?|wake|calendar|meeting|event|appointment|schedule|plans?|tomorrow|tonight|clock|agenda)\b/i,
    tools: [
      'set_alarm',
      'set_timer',
      'open_clock',
      'create_reminder',
      'list_reminders',
      'cancel_reminder',
      'get_calendar_events',
      'add_calendar_event',
      'delete_calendar_event',
    ],
  },
  apps: {
    words:
      /\b(open|launch|start|app|apps|screen|tap|click|scroll|type|clipboard|copy|paste|link|url|website|https?:)\b/i,
    tools: [
      'open_app',
      'list_installed_apps',
      'open_url',
      'read_screen_text',
      'get_screen_elements',
      'perform_ui_action',
      'get_clipboard',
      'set_clipboard',
      'fetch_url',
      'pause_accessibility',
    ],
  },
  media: {
    words:
      /\b(play|pause|music|song|songs|video|youtube|spotify|next|previous|skip|playing|navigate|directions?|route|maps?|nearby|near me|restaurants?|petrol pump)\b/i,
    tools: ['control_media', 'play_media_query', 'get_now_playing', 'navigate_to', 'search_maps'],
  },
  money: {
    words: /\b(otp|code|verification|spent|spend|expenses?|bank|upi|transactions?|money|paid)\b/i,
    tools: ['get_latest_otp', 'get_expense_summary'],
  },
  home: {
    words: /\b(tv|television|ac|air\s?con|fan|remote|ir|find my phone|ring my phone|lost my phone)\b/i,
    tools: ['control_ir_appliance', 'ring_phone'],
  },
  memory: {
    words: /\b(remember|forget|you know about me|earlier|yesterday|last time|we talked|we discussed|before)\b/i,
    tools: ['save_memory', 'forget_memory', 'search_past_chats'],
  },
};

/** Groups whose words appear in the text. */
export function groupsFor(text: string): string[] {
  return Object.entries(TOOL_GROUPS)
    .filter(([, g]) => g.words.test(text))
    .map(([name]) => name);
}

/**
 * Tools for this request: its own groups plus the previous user turn's (a
 * follow-up often leaves the subject out). Saving memories stays available
 * when memory is on, since the user may share a fact at any time. An empty
 * list means plain conversation: no tools at all.
 */
export function selectTools(
  prompt: string,
  previousUserText: string | null,
  opts: { memory: boolean; available: (name: string) => boolean },
): string[] {
  const groups = new Set(groupsFor(prompt));
  if (previousUserText) groupsFor(previousUserText).forEach(g => groups.add(g));
  const out: string[] = [];
  for (const g of Object.keys(TOOL_GROUPS)) {
    if (!groups.has(g)) continue;
    for (const t of TOOL_GROUPS[g].tools) if (!out.includes(t)) out.push(t);
  }
  if (opts.memory && !out.includes('save_memory')) out.push('save_memory');
  return out.filter(opts.available);
}
