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
  files: {
    words: /\b(?:files?|pdfs?|documents?|downloads?|resume|cv|certificates?|marksheets?|aadhaa?r|payslips?)\b/i,
    tools: ['find_files'],
  },
  photos: {
    words: /\b(?:photos?|pictures?|pics?|screenshots?|selfies?|gallery)\b/i,
    tools: ['find_photos'],
  },
  memory: {
    words: /\b(remember|forget|you know about me|earlier|yesterday|last time|we talked|we discussed|before)\b/i,
    tools: ['save_memory', 'forget_memory', 'search_past_chats'],
  },
};

/**
 * What people say when they want one of these, mostly without its name: "it's
 * too dark here" is the flashlight, "is my phone about to die" the battery.
 */
const HINTS: Record<string, RegExp> = {
  get_device_status: /\b(?:battery|charge[ds]?|charging|power\s+left|plugged|about\s+to\s+die|dying|dead|storage|ram|space\s+left|signal)\b/i,
  set_flashlight: /\b(?:torch|flash\s?light|lights?|dark|lamp)\b/i,
  set_hotspot: /\b(?:hot\s?spot|tether\w*)\b|\b(?:share|use|give|borrow|lend)\b.*\b(?:internet|data|net|wi-?fi)\b/i,
  set_ringer_mode: /\b(?:silen(?:t|ce)|vibrat\w*|ringer|ring\s?tone|quiet|loud|mute|no\s+sounds?|meeting|movie|cinema|theatre|temple|class|library|exam)\b/i,
  set_dnd: /\b(?:dnd|disturb\w*|focus|interrupt\w*|peace|sleep(?:ing)?|no\s+(?:calls|alerts|notifications)|(?:not|don['’]?t)\s+want\s+(?:any\s+)?(?:calls|alerts|notifications))\b/i,
  set_auto_rotate: /\brotat\w*|\b(?:turning|turns?\s+(?:sideways|when)|sideways|landscape|portrait|tilt\w*|flip\w*|orientation)\b/i,
  set_wifi: /\b(?:wi-?fi|wireless|internet|network|online)\b/i,
  set_bluetooth: /\b(?:blue\s?tooth|head\s?(?:phones?|set)|ear\s?(?:buds?|phones?)|air\s?pods?|buds)\b/i,
  set_volume: /\b(?:volume|loud(?:er)?|quiet(?:er)?|sounds?|noisy?|hear|mute|audible)\b/i,
  set_brightness: /\b(?:bright\w*|dim(?:mer)?|glare|eyes)\b|\b(?:screen|display)\b.*\b(?:light|dark\w*|low\w*|high\w*)\b|\b(?:light|dark\w*)\b.*\b(?:screen|display)\b/i,
  open_system_setting: /\b(?:settings?|airplane|aeroplane|flight\s+mode|location|gps|(?:mobile\s+)?data|battery\s+saver|power\s+saving|dark\s+mode|display|storage)\b/i,
  set_alarm: /\balarms?\b|\bwake\b|\bget(?:ting)?\s+(?:me\s+)?up\b|\bbe\s+up\b|\bup\s+(?:by|at)\b/i,
  set_timer: /\btimer\b|\bcount\s?down\b|\bstop\s?watch\b|\btime\s+me\b|\b(?:minutes?|mins?|seconds?|secs?|hours?)\b/i,
  open_clock: /\b(?:alarms|timers|snooze)\b|\b(?:stop|dismiss|turn\s+off)\b.*\balarm\b/i,
  create_reminder: /\bremind\w*|\b(?:forget|nudge|remember\s+to)\b|\b(?:tell|alert|ping|notify)\s+me\s+(?:then|at|when|in|on|to)\b|\blet\s+me\s+know\s+(?:at|when|in)\b|\b(?:must|have\s+to|need\s+to)\b.*\b(?:at\s+\d|tonight|tomorrow|today|\d\s*[ap]m)\b/i,
  list_reminders: /\breminders\b/i,
  cancel_reminder: /\b(?:cancel|delete|remove|stop|clear)\b.*\bremind\w*/i,
  get_calendar_events: /\b(?:calendar|schedule|agenda|planned|plans?|free|busy|meetings?|appointments?|events?)\b|\b(?:anything|something|what|much)\b.*\b(?:on|doing|happening|lined\s+up)\b.*\b(?:today|tonight|tomorrow|week(?:end)?|\w+day)\b/i,
  add_calendar_event: /\b(?:meeting|appointment|event|calendar|schedule|book|block)\b/i,
  delete_calendar_event: /\b(?:cancel|delete|remove|call\s+off)\b.*\b(?:meeting|appointment|event)\b/i,
  open_app: /\b(?:open|launch|start|apps?|watch|browse|go\s+to|youtube|netflix|insta(?:gram)?|whats\s?app|facebook|spotify|swiggy|zomato|amazon|flipkart|gpay|phonepe|paytm|chrome|gmail|maps|camera|photos|gallery|hotstar|prime|telegram|snapchat|twitter|linkedin|uber|ola|rapido|cab|taxi)\b/i,
  list_installed_apps: /\b(?:which|what|list|show|all)\b.*\bapps\b|\binstalled\b/i,
  open_url: /\b(?:website|site|link|url|https?:|www)\b|\.(?:com|in|org|net|gov)\b/i,
  fetch_url: /\b(?:link|article|https?:)\b/i,
  read_screen_text: /\b(?:screen|this\s+page|on\s+here)\b/i,
  get_screen_elements: /\b(?:click|tap|press|button)\b/i,
  perform_ui_action: /\b(?:click|tap|press|scroll|type|button|swipe|go\s+back)\b/i,
  get_clipboard: /\b(?:clipboard|copied|paste)\b/i,
  set_clipboard: /\bcopy\b/i,
  pause_accessibility: /\baccessibility\b|\bbank\w*\s+app\b|\bscreen\s+reader\b/i,
  play_media_query: /\b(?:play|hear|listen|songs?|music|put\s+on|album|playlist|podcast|video|youtube|spotify)\b/i,
  control_media: /\b(?:pause|resume|stop|next|previous|skip|rewind|forward|songs?|music|track|playing)\b/i,
  get_now_playing: /\b(?:what|which|who|whose)\b.*\b(?:songs?|track|sing(?:s|ing|er)?|sang|playing|music)\b/i,
  navigate_to: /\b(?:navigat\w*|directions?|route|take\s+me|drive|way\s+to|reach|get\s+to|go\s+to|bike|walk\s+to)\b/i,
  search_maps: /\b(?:near(?:by|est)?|close\s+by|closest|around\s+(?:here|me)|maps?|atm|petrol|fuel|pharmac\w*|medical\s+shop|hospital|restaurants?|cafe|coffee|hotels?|shops?|parking)\b|\bwhere\s+(?:can|is|are)\b/i,
  get_latest_otp: /\b(?:otp|codes?|verification|one\s+time\s+password)\b/i,
  find_files:
    /\b(?:files?|pdfs?|documents?|downloads?|downloaded|excel|ppt|cv|marksheets?|certificates?|aadhaa?r|payslips?|hall\s?ticket)\b|\b(?:my|the)\s+resume\b/i,
  find_photos: /\b(?:my|last|latest|recent|yesterday|today|week|month|took|taken|gallery)\b.*\b(?:photos?|pictures?|pics?|screenshots?|selfies?)\b|\b(?:photos?|pictures?|pics?|screenshots?|selfies?)\b.*\b(?:i\s+(?:took|clicked)|from|yesterday|today|last|gallery|phone)\b/i,
  get_expense_summary: /\b(?:spen[dt]\w*|expens\w*|money|paid|payments?|bank|upi|transactions?|cost\s+me)\b/i,
  control_ir_appliance: /\b(?:tv|television|ac|air\s?con\w*|fan|remote)\b/i,
  ring_phone: /\b(?:find|lost|cannot\s+find|can['’]?t\s+find|where['’]?s|where\s+is)\b.*\b(?:phone|mobile)\b|\b(?:phone|mobile)\b.*\bring\b|\bring\s+(?:my\s+)?(?:phone|mobile)\b/i,
  search_contacts: /\b(?:contacts?|(?:phone\s+)?number\s+of|['’]s\s+number)\b/i,
  send_sms: /\b(?:text|message|msg|sms|(?:tell|inform)\s+(?!me\b|us\b)\w+|send|ping|let\s+.{1,30}\s+know|drop\s+.{1,30}\s+line|say\s+.{1,30}\s+to)\b/i,
  send_whatsapp: /\b(?:whats\s?app|text|message|msg|tell\s+(?!me\b|us\b)\w+|send|let\s+.{1,30}\s+know)\b/i,
  send_telegram: /\btelegram\b/i,
  send_email: /\b(?:e-?mail|mail|gmail)\b/i,
  make_call: /\b(?:call|ring|dial|(?<!\b(?:my|the|this|your|a)\s)phone\s+(?:up\s+)?(?!is\b|about\b)\w+|talk\s+to|speak\s+(?:to|with)|on\s+the\s+(?:line|phone))\b/i,
  save_contact: /\b(?:save|store|add|keep)\b.*(?:\b(?:number|contacts?)\b|\d{6,})/i,
  read_sms: /\b(?:sms|texts?|messages?|msgs?)\b/i,
  get_recent_notifications: /\b(?:notifications?|unread|missed|inbox|alerts?|whats\s?app|anything\s+new)\b|\b(?:did|has|any)\b.*\b(?:message[ds]?|text(?:ed)?|write|written|repl(?:y|ied)|say|said)\b/i,
  reply_to_notification: /\b(?:reply|respond|answer\s+(?:him|her|them)|write\s+back|text\s+back)\b/i,
  dismiss_notifications: /\b(?:clear|dismiss|remove|delete|get\s+rid|clean)\b.*\b(?:notifications?|alerts?)\b/i,
  // Only a lasting fact is worth keeping: "my day was awful" is not one.
  save_memory:
    /\bremember\s+(?:that|this|my|i)\b|\bkeep\s+in\s+mind\b|\b(?:call\s+me\s+(?!back|later|when|at|in|if)\w+)|\bmy\s+(?:\w+(?:['’]s)?\s+){0,2}(?:name|birthday|anniversary|job|address|favou?rite(?:\s+\w+)?|car|bike|blood\s+group|hobby|native|home\s?town|college|school|company|office|wife|husband|son|daughter|brother|sister|boss|doctor|dog|cat|size|diet)\s+(?:is|are|was\s+born|works|lives|studies)\b|\bi\s+(?:live|work|study|was\s+born|usually|always|never|prefer|like|love|hate|don['’]?t\s+(?:eat|drink|like))\b(?!.*\?)|\bi(?:['’]m|\s+am)\s+(?:allergic|(?:a\s+)?(?:vegetarian|vegan|diabetic)|from|an?\s+\w+(?:er|or|ist|ian|ent)\b)/i,
  forget_memory: /\bforget\b.*\b(?:that|about|my|i)\b|\bmemor(?:y|ies)\b/i,
  search_past_chats: /\b(?:earlier|last\s+(?:time|week|month)|yesterday|the\s+other\s+day|before)\b.*\b(?:we|you|i\s+(?:said|told|asked)|talk\w*|discuss\w*|chat\w*)\b|\b(?:we|you)\b.*\b(?:talked|discussed|spoke|said|told|chatted|decided)\b/i,
};

/** Never just because something close to it was mentioned. */
const ONLY_WHEN_MEANT = new Set([
  'perform_ui_action', 'get_screen_elements', 'pause_accessibility', 'list_installed_apps', 'fetch_url', 'open_url', 'send_telegram', 'send_email', 'save_contact',
  'dismiss_notifications', 'cancel_reminder', 'delete_calendar_event', 'open_clock', 'set_clipboard', 'get_clipboard', 'ring_phone', 'control_ir_appliance',
  'reply_to_notification', 'save_memory', 'forget_memory', 'search_past_chats', 'open_system_setting', 'list_reminders', 'find_files', 'find_photos',
]);

/** More than this and a small model gets slower and picks worse. */
const MOST = 9;

/** Groups whose words appear in the text. */
export function groupsFor(text: string): string[] {
  return Object.entries(TOOL_GROUPS)
    .filter(([, g]) => g.words.test(text))
    .map(([name]) => name);
}

/**
 * Tools for this request, the likeliest first: the ones its words mean, then
 * others of the same kind, then the previous turn's (a follow-up often leaves
 * the subject out). An empty list means plain conversation: no tools at all.
 */
export function selectTools(
  prompt: string,
  previousUserText: string | null,
  opts: { memory: boolean; available: (name: string) => boolean },
): string[] {
  const now = new Set(groupsFor(prompt));
  const before = new Set(previousUserText ? groupsFor(previousUserText) : []);
  const scores: Array<{ tool: string; score: number }> = [];
  for (const [group, { tools }] of Object.entries(TOOL_GROUPS)) {
    for (const tool of tools) {
      if (!opts.available(tool) || scores.some(s => s.tool === tool)) continue;
      if (group === 'memory' && !opts.memory && tool !== 'search_past_chats') continue;
      const meant = HINTS[tool]?.test(prompt) ?? false;
      const meantBefore = previousUserText ? HINTS[tool]?.test(previousUserText) ?? false : false;
      if (!meant && !meantBefore && ONLY_WHEN_MEANT.has(tool)) continue;
      const score = (meant ? 4 : 0) + (now.has(group) ? 1 : 0) + (tool === 'save_memory' ? 0 : meantBefore ? 1.5 : before.has(group) ? 0.5 : 0);
      if (score > 0) scores.push({ tool, score });
    }
  }
  // What its words mean is enough; others of the same kind only when that is unclear.
  // "Make it louder" is still about the music of a moment ago.
  const refersBack = /\b(?:it|that|this|them|those|again|one|same)\b/i.test(prompt);
  const clear = scores.filter(s => s.score >= 4 || (refersBack && s.score >= 1.5));
  const pool = clear.some(s => s.score >= 4) ? clear : scores;
  return pool
    .map((s, at) => ({ ...s, at }))
    .sort((a, b) => b.score - a.score || a.at - b.at)
    .slice(0, MOST)
    .map(s => s.tool);
}

/** Only look something up, and need nothing filled in: safe to run without the model asking. */
const READERS = new Set([
  'get_device_status', 'get_now_playing', 'get_latest_otp', 'get_recent_notifications', 'get_calendar_events', 'get_expense_summary', 'get_clipboard', 'list_reminders',
]);

/** Asks how something works, not what is on this phone. */
const GENERAL =
  /^(?:(?:can|could)\s+you\s+)?(?:how\s+(?:do|does|did|to|can|should|many\s+\w+\s+(?:are|in))|what\s+(?:is|are|does|was)\s+(?:an?\s|the\s+(?:difference|meaning|capital|best)|\w+\s*\??$)|why|explain|define|describe|write|compose|draft|translate|suggest|tell\s+me\s+(?:a|about)|who\s+(?:invented|wrote|made|is|was)|give\s+me\s+\d*\s*(?:tips|ideas))\b/i;

/**
 * What the words of a request plainly ask the phone for. `look`: something to
 * read first, so the answer is never made up. `act`: something it can do, so
 * "I can't" is wrong.
 */
export function plainlyMeant(prompt: string, available: (name: string) => boolean): { look: string | null; act: string | null } {
  if (GENERAL.test(prompt.trim())) return { look: null, act: null };
  const meant = selectTools(prompt, null, { memory: false, available }).filter(t => HINTS[t]?.test(prompt));
  // A question is not a request to change something: "who sang this" does not pause the music.
  const asks = /^(?:who|what|which|when|where|whose|is|are|am|was|were|do|does|did|has|have|how)\b/i.test(prompt.trim());
  const look = meant.find(t => READERS.has(t)) ?? null;
  if (look && (asks || meant.every(t => READERS.has(t)))) return { look, act: null };
  return { look: null, act: meant.find(t => !READERS.has(t)) ?? null };
}
