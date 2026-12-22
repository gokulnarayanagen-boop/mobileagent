/**
 * One tidy-up for every request, typed or spoken, before anything tries to
 * understand it. "Hey Decks, can you please open what's app for me" and
 * "open WhatsApp" must reach the same place; before this, each reader took off
 * its own few polite words and one extra word sent a plain command to the model.
 *
 * The words of a message ("tell Ravi okay, thanks") are never touched.
 */

/** "Hey Dex", and the ways a microphone hears it. */
const WAKE_NAME = '(?:dex|decks?|deks|dax|dacks|dix|tex|dexter|texs)';
const WAKE_RE = new RegExp(
  `^(?:(?:hey|hay|hi|hello|ok|okay|yo|a)[\\s,]+${WAKE_NAME}\\b[\\s,:;.!-]*|dex\\s*[,:;.!-]+\\s*)`,
  'i',
);

/** Words that start something Dex does. */
const DOING =
  '(?:call|ring|dial|phone|text|message|msg|send|tell|inform|let|reply|answer|whatsapp|ask|open|launch|start|run|go|close|play|pause|resume|stop|skip|next|set|create|make|add|put|save|remember|forget|remind|wake|turn|switch|shut|enable|disable|activate|increase|decrease|raise|lower|reduce|mute|unmute|take|capture|read|show|check|list|find|search|look|google|navigate|get|give|translate|summari[sz]e|explain|calculate|convert|book|schedule|cancel|delete|remove|clear|dismiss|mark|track|copy|scan|scroll|click|tap|press|type|ring|brief|write|note|log|record|tick|count|split|how|what|when|where|who|which|why)';

const LEAD_INS: RegExp[] = [
  /^(?:please|pls|plz|kindly|just|um+|uh+|hmm+|er+|erm|ah+|oh|so|well|alright|actually|basically|listen|quickly|yeah|yes|yep|and|then|also)[\s,.]+(?=\S+\s|\S+$)/i,
  /^(?:ok|okay|now)[\s,.]+(?=\S+\s)/i,
  /^(?:can|could|would|will|can't|won't)\s+(?:you|u|ya)\s+(?:(?:please|pls|plz|kindly|just|quickly|also|now|maybe)\s+)*/i,
  /^(?:would|do)\s+you\s+mind\s+/i,
  /^(?:i\s+(?:want|need|would\s+like|like)|i'?d\s+like|i\s+wanna|i\s+just\s+(?:want|need))\s+(?:you\s+)to\s+(?:(?:please|just)\s+)*/i,
  /^(?:go\s+ahead\s+and|try\s+(?:to|and)|be\s+(?:kind|nice)\s+and|do\s+me\s+a\s+favou?r\s+and)\s+/i,
];
/** "I want to call Ravi": only when it isn't a plan for later. */
const WANT_TO = new RegExp(`^(?:i\\s+(?:want|wanna|would\\s+like)|i'?d\\s+like|i\\s+am\\s+trying|help\\s+me|let\\s+me|let'?s)\\s+(?:to\\s+)?(?=${DOING}\\b)`, 'i');
const LATER =
  /\b(?:tomorrow|tonight|later|next\s+\w+|on\s+(?:mon|tues|wednes|thurs|fri|satur|sun)day|this\s+(?:evening|weekend|week)|some\s?day|in\s+\d+\s+(?:min|hour|day)|at\s+\d)/i;

/** A message to someone: what follows is theirs, so it stays as said. */
const TO_SOMEONE =
  /^(?:(?:send|text|message|msg|tell|inform|let|reply|answer|respond|whatsapp|ask|say|write|drop|ping)\b|(?:remember|note|don'?t\s+forget|translate|type|add|put|make\s+a\s+(?:to|note|list)|remind)\b)/i;

const TRAILING =
  /[\s,]+(?:please|pls|plz|thanks|thank\s+you|thanx|thx|for\s+me|right\s+now|now|ok|okay|asap|quickly|immediately|dex|bro|yaar|yar|man|buddy)$/i;

/** Names of things that get split or misspelt, wherever they come up. */
const SPELLINGS: Array<[RegExp, string]> = [
  [/\bwhat(?:['’]?s|\s+is)?\s*-?\s?app\b(?!\s+(?:is|are|was|do|does|should|can|would)\b)/gi, 'WhatsApp'],
  [/\b(?:wats|wat's|watz|whatz|vats|vat's|watts)\s?-?app\b/gi, 'WhatsApp'],
  [/\byou\s+tube\b/gi, 'YouTube'],
  [/\bhot\s+spot\b/gi, 'hotspot'],
  [/\bscreen\s+shot\b/gi, 'screenshot'],
  [/\bflash\s+light\b/gi, 'flashlight'],
  [/\bblue\s+tooth\b/gi, 'Bluetooth'],
  [/\b(?:wi\s+fi|why\s+fi|wy\s?fi|y\s?fi)\b/gi, 'Wi-Fi'],
  // "turn on wife I", but never "tell my wife I'll be late".
  [/\b((?:turn|switch|put)\s+(?:on|off)\s+(?:the\s+)?)wife\s+i\b(?!['’])/gi, '$1Wi-Fi'],
  [/\bo\.\s?t\.\s?p\b\.?|\bo\s+t\s+p\b/gi, 'OTP'],
  [/\b(?:phone\s?pay|phone\s+pe|phon\s?pe|fone\s?pay|fone\s?pe|phone\s+pae)\b/gi, 'PhonePe'],
  [/\b(?:g\s+pay|g-pay|gee\s+pay)\b/gi, 'GPay'],
  [/\bpay\s+tm\b/gi, 'Paytm'],
  [/\binsta\s+gram\b/gi, 'Instagram'],
  [/\bface\s+book\b/gi, 'Facebook'],
  [/\bdo\s+not\s+disturb(?:ed|ing|ance)\b/gi, 'do not disturb'],
  [/\bto\s+do\s+list\b/gi, 'to-do list'],
  [/\b(in|on)\s?(tab|tablet)\b(?!\s+\w+\s+(?:bar|key))/gi, '$1 $2'],
  [/\b(?:aero\s?plane|flight)\s+mode\b/gi, 'airplane mode'],
];

function spellings(text: string): string {
  return SPELLINGS.reduce((t, [re, to]) => t.replace(re, to), text);
}

/** Takes "Hey Dex," off the front when a request follows it. */
export function stripWake(raw: string): string {
  const trimmed = raw.trim();
  const rest = trimmed.replace(WAKE_RE, '').trim();
  if (rest && rest !== trimmed) return rest;
  // "Dex open YouTube", with no pause after the name.
  const plain = trimmed.match(new RegExp(`^dex\\s+(${DOING}\\b[\\s\\S]*)$`, 'i'));
  return plain ? plain[1] : trimmed;
}

/** The request itself: no wake word, no polite words, one spelling for each app. */
export function tidyRequest(raw: string): string {
  const first = stripWake(raw).replace(/[ \t]+/g, ' ');
  if (!first) return raw.trim();
  let t = first;
  for (let i = 0; i < 6; i += 1) {
    const before = t;
    for (const re of LEAD_INS) t = t.replace(re, '');
    if (!LATER.test(t)) t = t.replace(WANT_TO, '');
    if (t === before) break;
  }
  // "Okay" or "please" alone is an answer, not a lead-in.
  if (!t.trim()) t = first;

  // Speech puts a comma or a full stop where the speaker breathed.
  t = t
    .replace(/^(open|launch|call|dial|play|search|find|text|message|tell|send|navigate|translate|remind\s+me|turn\s+(?:on|off)|show(?:\s+me)?|what\s+is|what's|set)\s*[,.;]\s+/i, '$1 ')
    .replace(/\b(saying|says?|that)\s*,\s+/i, '$1 ');

  if (TO_SOMEONE.test(t)) {
    // "… on what's app" at the end says how to send it, not what to say.
    t = t.replace(/(\s(?:on|via|in|through|using|by)\s+)(\S+(?:\s\S+)?)([.!?]*)$/i, (_m, a: string, w: string, end: string) => `${a}${spellings(w)}${end}`);
    // Only the part before the message is Dex's to tidy.
    const mark = t.search(/\s(?:saying|that|says?)\s|:/i);
    const head = mark > 0 ? t.slice(0, mark) : t.split(' ').slice(0, 6).join(' ');
    return `${spellings(head)}${t.slice(head.length)}`.trim();
  }
  t = spellings(t)
    .replace(/[,.;]\s+(and|then|for|at|to|on|in|by|with|tomorrow|today|tonight|every)\b/gi, (_m, w: string) => ` ${w.toLowerCase()}`)
    .replace(/\b(the|a|to|set|call|open|turn|on|my|is|what|play)\s+\1\b/gi, '$1');
  for (let i = 0; i < 3; i += 1) {
    const cut = t.replace(/[?.!,\s]+$/, '').replace(TRAILING, '');
    if (!cut.trim() || cut === t) break;
    // "Turn it on now" → "turn it on"; "play it again now" stays a request.
    if (cut.replace(/[?.!,\s]+$/, '') === t.replace(/[?.!,\s]+$/, '')) break;
    t = cut;
  }
  return t.trim() || first;
}
