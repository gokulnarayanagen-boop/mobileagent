/**
 * "Send hi to Amma on WhatsApp" → who, what and how, read straight from the
 * words, so a small model never has to guess (or invent) a phone number.
 */

export type MessageChannel = 'SMS' | 'WhatsApp' | 'Telegram';

export interface MessageRequest {
  recipient: string;
  body: string;
  /** Null when the user didn't say; the card lets them pick. */
  channel: MessageChannel | null;
  /** Dex put it in other words ("ask Ravi if he's coming" → "Are you coming?"): show it first. */
  reworded?: boolean;
  /** "Tell him I'm late": whoever was last talked about. */
  refersBack?: boolean;
  /** Asked for an app Dex can't write in, such as Instagram. */
  otherApp?: string;
  /** Only looks like a name ("text ravi meeting postponed"): counts if they are in contacts. */
  unsure?: boolean;
}

const CHANNEL_WORDS: Record<string, MessageChannel> = {
  whatsapp: 'WhatsApp',
  'whats app': 'WhatsApp',
  wa: 'WhatsApp',
  sms: 'SMS',
  text: 'SMS',
  'text message': 'SMS',
  'normal message': 'SMS',
  telegram: 'Telegram',
};

const NOT_A_PERSON =
  /^(?:me|myself|you|yourself|us|it|this|that|these|those|everyone|everybody|all|someone|somebody|anyone|anybody|nobody|people|world|dex|google|alexa|siri|gemini|claude|chat\s?gpt|gpt|ai|meta(?:\s+ai)?|a|an|the|one|some|about|if|whether|what|why|how|where|when|who|which)$/i;
const BACK = /^(?:him|her|them)$/i;

function clean(s: string): string {
  return s
    .trim()
    .replace(/^["“'‘]+|["”'’]+$/g, '')
    .replace(/[.!?]+$/, '')
    .trim();
}

/** Polite words around a name that aren't saved in contacts: "Yugendher sir" → "Yugendher". */
const HONORIFIC_BEFORE = /^(?:mr|mrs|ms|miss|dr|prof|sri|shri|smt|thiru|thirumathi)\.?\s+/i;
const HONORIFICS =
  'sir|madam|mam|maam|ma\'am|ji|garu|gaaru|avargal|saab|sahab|uncle|aunty|auntie|anna|akka|bhai|bhaiya|didi|bro|sis';
const HONORIFIC_AFTER = new RegExp(`\\s+(?:${HONORIFICS})$`, 'i');

export function stripHonorifics(name: string): string {
  let n = name.trim();
  // Only when a name is left: "Anna" alone is a person (or a family word).
  for (let i = 0; i < 2; i++) {
    const before = n.replace(HONORIFIC_BEFORE, '');
    if (before && before !== n) n = before;
    const after = n.replace(HONORIFIC_AFTER, '');
    if (after && after !== n) n = after;
  }
  return n.trim();
}

function cleanRecipient(s: string): string {
  return stripHonorifics(
    clean(s)
      .replace(/^(?:my|our|the)\s+(?=\S)/i, '')
      .replace(/[\s,]+(?:please|pls|now|right now|quickly|immediately|again)$/i, '')
      .replace(/,+$/, '')
      .trim(),
  );
}

const usableName = (name: string) =>
  !!name && name.split(/\s+/).length <= 4 && !NOT_A_PERSON.test(name) && !/^(?:me|us|you|it|back|to|for|from|of|with)\b/i.test(name);

/** The polite and wake words in front, for readers called on their own. */
function request(prompt: string): string {
  return prompt
    .trim()
    .replace(/^(?:hey\s+dex[,\s]+)?/i, '')
    .replace(/^(?:can|could|would|will)\s+(?:you|u)\s+(?:please\s+|pls\s+)?/i, '')
    .replace(/^(?:please|pls)\s+/i, '')
    .replace(/[\s,]+(?:please|pls)([?.!]*)$/i, '$1')
    .trim();
}

// ---------------------------------------------------------------- calls

export interface CallRequest {
  recipient: string;
  /** Said to put it on loudspeaker, or to use WhatsApp or video: normal calls only. */
  how?: 'speaker' | 'whatsapp' | 'video';
  refersBack?: boolean;
  /** Police, ambulance or fire: 112 in the dialer. */
  emergency?: string;
}

const EMERGENCY =
  /^(?:the\s+|an?\s+)?(police|ambulance|fire(?:\s+(?:brigade|engine|service|station|department))?|emergency(?:\s+(?:number|services?))?|100|101|102|108|112|911)$/i;

/** "Call to Yugendher sir", "give amma a call", "phone Ravi now" → who to call. */
export function parseCallRequest(prompt: string): CallRequest | null {
  const text = request(prompt).replace(/[?.!]+$/, '').trim();
  const m =
    text.match(/^(?:make\s+an?\s+|place\s+an?\s+|start\s+an?\s+|do\s+an?\s+)?((?:whats\s?app|video|voice|phone|normal)\s+)?(?:call|dial|ring|phone)(?:\s+up)?\s+(?:back\s+)?(?:to\s+|for\s+)?(.+)$/i) ??
    text.match(/^()(?:give|connect|get)\s+(?:me\s+(?:to|on\s+(?:a\s+)?call\s+with)\s+)?(.+?)\s+(?:an?\s+(?:call|ring|buzz)|on\s+(?:the\s+)?(?:phone|call|line))$/i) ??
    text.match(/^()connect\s+(?:me\s+)?(?:to|with)\s+(.+)$/i);
  if (!m) return null;
  let how: CallRequest['how'];
  if (/whats/i.test(m[1] ?? '')) how = 'whatsapp';
  if (/video/i.test(m[1] ?? '')) how = 'video';
  const who = m[2]
    .replace(/[\s,]+(?:on|in|via|using|through|with|by)\s+(?:the\s+|my\s+|a\s+)?(whats\s?app|video(?:\s+call)?|loud\s?speaker|speaker(?:\s?phone)?|phone|mobile|sim\s*\d?)$/i, (_all, w: string) => {
      if (/whats/i.test(w)) how = how ?? 'whatsapp';
      else if (/video/i.test(w)) how = 'video';
      else if (/speaker/i.test(w)) how = how ?? 'speaker';
      return '';
    })
    .replace(/\s+(?:back|again|once(?:\s+more)?|quickly|urgently)$/i, '')
    .trim();
  const extra = how ? { how } : null;
  const urgent = who.match(EMERGENCY);
  if (urgent) return { recipient: urgent[1].toLowerCase(), emergency: urgent[1].toLowerCase() };
  if (BACK.test(who)) return { recipient: '', refersBack: true, ...extra };
  const recipient = cleanRecipient(who);
  if (!usableName(recipient)) return null;
  if (/^(?:taxi|cab|uber|ola|rapido|meeting|function|phone|mobile|number|log|logs|history|list|settings|recording|forwarding|center|centre|off|on|it\s+a\s+day)$/i.test(recipient)) return null;
  if (/^(?:an?\s+)?(?:taxi|cab|meeting|function)\b/i.test(recipient)) return null;
  // "Ring this phone", "ring my mobile": to find it.
  if (/^(?:(?:this|that|the|my|other)\s+)*(?:phone|mobile|tablet|device)\b/i.test(who)) return null;
  // "Call the bank tomorrow", "call Ravi when I reach": a plan, not a call now.
  if (/\b(?:tomorrow|tonight|later|when|after|before|at\s+\d|in\s+\d|if|and|about|that)\b/i.test(recipient)) return null;
  return { recipient, ...extra };
}

// ---------------------------------------------------------------- what the message says

const CLAUSE =
  /^(?:i|i'm|i’m|im|i'll|i’ll|i've|i’ve|i'd|i’d|we|we're|we’re|we'll|we’ll|we've|you|you're|you’re|u|your|ur|he|she|they|it|it's|it’s|its|the|a|an|my|our|this|that's|that’s|there|there's|please|pls|sorry|ok|okay|yes|yeah|yep|no|nope|hi|hello|hey|hii+|happy|good|gud|thanks|thank|congrats|congratulations|welcome|don't|don’t|dont|do|did|does|can|could|will|would|shall|should|are|is|am|was|were|have|has|had|what|what's|what’s|when|where|where's|why|how|how's|who|which|if|whether|to|not|just|let|let's|let’s|come|call|send|bring|get|give|meet|wait|be|see|take|buy|check|make|go|going|gone|reached|reaching|coming|came|leaving|left|running|stuck|almost|on|in|at|from|with|all|everything|nothing|dinner|lunch|breakfast|food|meeting|class|exam|today|tomorrow|tonight|now|later|never|sure|great|nice|well|miss|love|by|as|about|for|because|and|but|so|also|good\s*night|good\s*morning|morning|bye|busy|done|free|home|office|bus|train|traffic|need|want|having|had|keep|start|stop|open|close|pick|drop|pay|reply|text|happy|merry|best|wish|get\s+well|take\s+care|saw|got|will|won't|won’t|can't|can’t|cant)$/i;

/**
 * "Ravi I will reach in ten minutes" → Ravi, and what to tell them. People
 * leave out "that", so the name ends where a sentence starts; failing that,
 * where the capital letters do.
 */
export function splitNameBody(rest: string, strict = false): { name: string; body: string } | null {
  const w = rest.trim().split(/\s+/);
  const from = /^(?:my|our|the)$/i.test(w[0] ?? '') ? 1 : 0;
  if (w.length - from < 2) return null;
  // "Ravi, I'm late", "Ravi: ok"
  for (let i = from; i < Math.min(from + 3, w.length - 1); i += 1) {
    if (/[,:]$/.test(w[i])) return { name: w.slice(from, i + 1).join(' ').replace(/[,:]+$/, ''), body: w.slice(i + 1).join(' ') };
  }
  if (CLAUSE.test(w[from]) && !BACK.test(w[from])) return null;
  let most = from + 3;
  for (let i = from + 1; i <= Math.min(most, w.length - 1); i += 1) {
    // "Ravi and Priya I'm home": two people, then the message.
    if (/^(?:and|&)$/i.test(w[i]) && w[i + 2] && !CLAUSE.test(w[i + 1])) {
      i += 1;
      most = i + 2;
      continue;
    }
    if (CLAUSE.test(w[i].replace(/[,.!?]+$/, ''))) return { name: w.slice(from, i).join(' '), body: w.slice(i).join(' ') };
  }
  if (strict || from === 1) return null;
  // "text Ravi Kumar meeting postponed"
  let end = 1;
  while (end < 3 && end < w.length - 1 && /^[A-Z]/.test(w[0]) && /^[A-Z][a-z]/.test(w[end])) end += 1;
  if (end < w.length - 1 && new RegExp(`^(?:${HONORIFICS})$`, 'i').test(w[end])) end += 1;
  return { name: w.slice(0, end).join(' '), body: w.slice(end).join(' ') };
}

const PAST: Record<string, string> = {
  got: 'get', went: 'go', sent: 'send', came: 'come', saw: 'see', ate: 'eat', took: 'take', made: 'make', found: 'find',
  bought: 'buy', paid: 'pay', left: 'leave', told: 'tell', did: 'do', spoke: 'speak', heard: 'hear', read: 'read', slept: 'sleep',
  had: 'have', wrote: 'write', brought: 'bring', gave: 'give', lost: 'lose', met: 'meet', knew: 'know',
};

function baseVerb(verb: string): { did: boolean; verb: string } | null {
  const v = verb.toLowerCase();
  if (PAST[v]) return { did: true, verb: PAST[v] };
  if (/(?:ched|shed|ssed|xed|ked|led|ned|ted|ped|red|yed|wed|ved|sed|ded|ged|bed|med)$/.test(v)) {
    const cut = v.replace(/ed$/, '');
    if (/(?:v|s|g|c)$/.test(cut) && !/ss$/.test(cut)) return { did: true, verb: `${cut}e` };
    return { did: true, verb: cut.replace(/([pntbgm])\1$/, '$1').replace(/i$/, 'y') };
  }
  if (/(?:ches|shes|sses|xes|oes)$/.test(v)) return { did: false, verb: v.replace(/es$/, '') };
  if (/ies$/.test(v)) return { did: false, verb: v.replace(/ies$/, 'y') };
  if (/[^s]s$/.test(v)) return { did: false, verb: v.replace(/s$/, '') };
  return null;
}

const FOR_YOU: Record<string, string> = { is: 'are', was: 'were', has: 'have', does: 'do' };

/** "if he is coming" → "Are you coming?", "where the bus is" → "Where is the bus?" */
export function askDirectly(said: string): string {
  const text = said.trim().replace(/[?.!]+$/, '').replace(/^whether\b/i, 'if').replace(/\s+or\s+not$/i, '');
  const cap = (t: string) => `${t[0].toUpperCase()}${t.slice(1)}?`;
  const you = (t: string) => t.replace(/\b(?:his|her|their)\b/gi, 'your').replace(/\b(?:he|she|they)\b/gi, 'you').replace(/\bhim\b/gi, 'you');
  // "is he coming", "are you free": already a question.
  const direct = text.match(/^(is|are|was|were|has|have|had|will|would|can|could|should|does|do|did)\s+(he|she|they)\b\s*(.*)$/i);
  if (direct) return cap(`${FOR_YOU[direct[1].toLowerCase()] ?? direct[1].toLowerCase()} you ${you(direct[3])}`.trim());
  const m = text.match(/^(if|when|where|why|how(?:\s+(?:much|many|long|far)(?:\s+\w+)?)?|what(?:\s+(?:time|day|kind\s+of\s+\w+))?|which\s+\w+|who)\s+(he|she|they|i|we|it|there|(?:the|his|her|their|my|our)\s+\w+)\s+(.+)$/i);
  if (!m) return cap(text.replace(/^if\s+/i, ''));
  const [, wh, rawSubject, rest] = m;
  const third = /^(?:he|she|they)$/i.test(rawSubject);
  const subject = third ? 'you' : you(rawSubject).replace(/^i$/i, 'I');
  const lead = /^if$/i.test(wh) ? '' : `${wh.toLowerCase()} `;
  const aux = rest.match(/^(is|are|am|was|were|has|have|had|will|would|can|could|should|does|do|did)(n['’]?t)?\b\s*(.*)$/i);
  if (aux && !/^(?:has|have|had|do|does|did)$/i.test(aux[1]) ) {
    const a = third ? FOR_YOU[aux[1].toLowerCase()] ?? aux[1].toLowerCase() : aux[1].toLowerCase();
    return cap(`${lead}${a}${aux[2] ?? ''} ${subject} ${you(aux[3])}`.replace(/\s+/g, ' ').trim());
  }
  if (aux && /^(?:has|have|had)$/i.test(aux[1]) && /^(?:\w+(?:ed|en)|already|got|gone|been|done|seen|come|left|sent|paid|made|had|taken|eaten|reached|bought|found)\b/i.test(aux[3])) {
    const a = third ? FOR_YOU[aux[1].toLowerCase()] ?? aux[1].toLowerCase() : aux[1].toLowerCase();
    return cap(`${lead}${a} ${subject} ${you(aux[3])}`.replace(/\s+/g, ' ').trim());
  }
  const [verb, ...more] = rest.split(' ');
  const base = /^(?:has|have)$/i.test(verb) ? { did: false, verb: 'have' } : baseVerb(verb);
  const helper = base?.did ? 'did' : /^(?:he|she|it|the|my|our|his|her|their)\b/i.test(rawSubject) && !third ? 'does' : 'do';
  return cap(`${lead}${helper} ${subject} ${base?.verb ?? verb} ${you(more.join(' '))}`.replace(/\s+/g, ' ').trim());
}

// ---------------------------------------------------------------- messages

const CHANNEL = 'whats\\s?app|sms|text message|normal message|text|telegram|wa';
const OTHER_APPS = 'instagram|insta|messenger|facebook|snap\\s?chat|signal|discord|slack|linkedin|teams|twitter|x|snap';
const LEAD_VERB =
  /^(?:send|text|message|msg|whats\s?app|telegram|sms|tell|ping|ask|inform|let|say|wish|write|drop|shoot|convey|notify|update|share|forward)\b/i;
/** Money, files and places aren't messages Dex can send; "that I'll pay" inside one is. */
const NOT_A_MESSAGE =
  /^(?:send|share|forward|write|drop|text|whats\s?app)\s+(?:\S+\s+){0,3}?(?:(?:the|my|a|an|some|this|that|these|those)\s+)*(?:money|payment|cash|₹|rs\.?|rupees?|\d+\s*(?:rs|rupees?|k|bucks|\/-)|₹\s*\d+|e-?mails?|mails?|files?|invoice|photos?|pics?|pictures?|images?|videos?|documents?|pdfs?|location|contacts?|screenshots?|links?|songs?|clipboard|otp|password)\b/i;

const wantsChannel = (w: string): MessageChannel | null => CHANNEL_WORDS[w.toLowerCase().replace(/\s+/g, ' ')] ?? CHANNEL_WORDS[w.toLowerCase().replace(/\s+/g, '')] ?? null;

/** What Dex can't send, said plainly instead of a wrong message. */
export function parseCannotSend(prompt: string): { what: 'money' | 'file' | 'location' | 'otp'; to: string } | null {
  const text = request(prompt).replace(/[?.!]+$/, '');
  if (/\b(?:saying|that\s+(?:i|we|he|she|it|the))\b|:/i.test(text)) return null;
  const to = text.match(/\s(?:to|with)\s+(?:my\s+)?([^,]+?)(?:\s+(?:on|via|through|using|by)\s+\S+(?:\s+pay)?)?$/i)?.[1];
  const name = to && usableName(cleanRecipient(to)) ? cleanRecipient(to) : '';
  if (/^(?:send|share|forward|tell|give|text|message)\s+(?:\S+\s+){0,2}?(?:the\s+|my\s+|this\s+|latest\s+)*(?:otp|one\s+time\s+password|verification\s+code|password|pin|cvv)\b/i.test(text) && !/^(?:send|tell|give|text|message)\s+me\b/i.test(text)) {
    return { what: 'otp', to: name };
  }
  if (/^(?:send|transfer|pay|give)\s+(?:\S+\s+){0,2}?(?:money|cash|₹\s*\d|rs\.?\s*\d|\d+\s*(?:rs|rupees?|bucks|₹|\/-)|payment)/i.test(text) || /^(?:pay|transfer)\s+\S+\s+(?:₹\s*)?\d+$/i.test(text) || /^send\s+₹?\s*\d+\s+to\s+/i.test(text)) {
    return { what: 'money', to: name };
  }
  if (/^(?:send|share)\s+(?:\S+\s+)??(?:my\s+)?(?:current\s+|live\s+)?location\b/i.test(text)) return { what: 'location', to: name };
  if (/^(?:send|share|forward)\s+(?:\S+\s+)??(?:(?:the|my|a|an|some|this|that|these|those|last|latest|recent)\s+)*(?:photos?|pics?|pictures?|images?|videos?|documents?|pdfs?|files?|screenshots?)\b/i.test(text) && name) {
    return { what: 'file', to: name };
  }
  return null;
}

/** A message can have several lines. The reader sees one, and the breaks go back in after. */
export function parseMessageRequest(prompt: string): MessageRequest | null {
  const got = readMessageRequest(prompt.trim().replace(/[ \t]*\n[ \t]*/g, ' \u0001 '));
  return got && { ...got, body: got.body.replace(/ *\u0001 */g, '\n') };
}

function readMessageRequest(prompt: string): MessageRequest | null {
  let text = request(prompt).trim();
  if (/^(?:whats\s?app|telegram|sms|text)\s+(?:message|msg)?\s*to\s/i.test(text)) text = `send a ${text}`;
  else if (/^(?:message|msg)\s+to\s/i.test(text)) text = `send a ${text}`;
  if (!LEAD_VERB.test(text)) return null;
  if (NOT_A_MESSAGE.test(text) || parseCannotSend(text)) return null;
  if (/^(?:write|drop|shoot|share|forward|update|convey)\b/i.test(text) && !/^(?:write|drop|shoot)\s+(?:\S+\s+){0,3}?(?:message|text|msg|note|line)\b/i.test(text) && !/^convey\b/i.test(text)) return null;
  if (/\s(?:by|via|on|through)\s+(?:e-?mail|gmail|mail)[.!?]*$/i.test(text)) return null;
  // "Write a message for my boss about leave": words to use, not a message to send.
  if (/^(?:write|draft)\b/i.test(text) && /\bfor\b/i.test(text) && !/\bto\s+\S+/i.test(text)) return null;
  // "Tell me a joke", "ask me anything", "let me know": for Dex, not for someone.
  if (/^(?:tell|ask|inform|let|say|wish|write|notify|update|share|send|text)\s+(?:me|us|it|you)\b/i.test(text)) return null;

  // "on WhatsApp" / "via SMS" / "a WhatsApp message", before the message or at the very end.
  let channel: MessageChannel | null = null;
  let otherApp: string | undefined;
  const split = text.search(/\s(?:saying|that|says)\s|:/i);
  let first = split > 0 ? text.slice(0, split) : text;
  let after = split > 0 ? text.slice(split) : '';
  const onApp = (part: string, atEnd: boolean) =>
    part
      .replace(new RegExp(`[\\s,]+(?:on|via|in|through|over|using|by|as)\\s+(?:an?\\s+|the\\s+)?(${CHANNEL})(?:\\s+(?:message|app))?${atEnd ? '[?.!]*$' : '\\b'}`, 'i'), (_m, w: string) => {
        channel = channel ?? wantsChannel(w);
        return '';
      })
      .replace(new RegExp(`[\\s,]+(?:on|via|in|through|using)\\s+(${OTHER_APPS})${atEnd ? '[?.!]*$' : '\\b'}`, 'i'), (_m, w: string) => {
        otherApp = w[0].toUpperCase() + w.slice(1).toLowerCase();
        return '';
      });
  if (after) {
    first = onApp(first, false);
    after = onApp(after, true);
  } else first = onApp(first, true);
  text = `${first}${after}`
    .replace(new RegExp(`\\b((?:a|an|the)\\s+)?(whats\\s?app|telegram|sms)\\s+(?:message|msg|text)\\b`, 'i'), (_m, _a, w: string) => {
      channel = channel ?? wantsChannel(w);
      return 'a message';
    })
    .replace(/^(send\s+(?:\S+\s+){1,3}?)an?\s+(whats\s?app|telegram|sms|text)\b(?!\s+message)/i, (_m, a: string, w: string) => {
      channel = channel ?? wantsChannel(w);
      return `${a}a message`;
    })
    .replace(/^send\s+an?\s+(whats\s?app|telegram|sms|text)\s+to\b/i, (_m, w: string) => {
      channel = channel ?? wantsChannel(w);
      return 'send a message to';
    })
    .trim();
  if (/^whats\s?app\b/i.test(text)) channel = channel ?? 'WhatsApp';
  if (/^telegram\b/i.test(text)) channel = channel ?? 'Telegram';
  if (/^sms\b/i.test(text)) channel = channel ?? 'SMS';

  const done = (rawName: string, rawBody: string, reworded = false, asked = false): MessageRequest | null => {
    const back = BACK.test(rawName.trim());
    const recipient = back ? '' : cleanRecipient(rawName);
    // "Send https://… to Amma": the link is what to send.
    if (!back && (!usableName(recipient) || /^https?\b/i.test(recipient))) return null;
    let body = asked ? rawBody.trim() : clean(rawBody);
    if (/^(?:an?\s+|the\s+)?(?:message|text|msg|note)$/i.test(body)) body = '';
    // "Send it to Ravi": what "it" is, only the chat knows.
    if (/^(?:it|this|that|them|these|those|something|anything)$/i.test(body)) return null;
    return {
      recipient,
      body,
      channel,
      ...(reworded ? { reworded: true } : null),
      ...(back ? { refersBack: true } : null),
      ...(otherApp ? { otherApp } : null),
    };
  };
  const MSG = '(?:an?\\s+|the\\s+|one\\s+)?(?:quick\\s+|short\\s+)?(?:message|text|msg|note|line)';
  let m: RegExpMatchArray | null;

  // "ask Ravi if he's coming", "ask Amma to call me", "ask Priya for the address"
  if ((m = text.match(/^ask\s+(.+)$/i))) {
    const parts = splitNameBody(m[1].replace(/\b(he|she|they)['’]s\b/gi, '$1 is').replace(/\bthey['’]re\b/gi, 'they are').replace(/\b(he|she|they)['’]ll\b/gi, '$1 will'));
    if (!parts) return null;
    const { name, body } = parts;
    if (/^to\s+/i.test(body)) {
      const what = body.replace(/^to\s+/i, '');
      return done(name, `${/^not\s+/i.test(what) ? `Please don't ${what.replace(/^not\s+/i, '')}` : `Can you ${what}`}${/^not\s/i.test(what) ? '' : '?'}`.replace(/[.!]+(\??)$/, '$1').replace(/\?+$/, '?'), true, true);
    }
    if (/^for\s+/i.test(body)) return done(name, `Can you send me ${body.replace(/^for\s+/i, '').replace(/[?.!]+$/, '')}?`, true, true);
    if (/^about\s+/i.test(body)) return done(name, `What about ${body.replace(/^about\s+/i, '').replace(/[?.!]+$/, '')}?`, true, true);
    if (/^(?:if|whether|when|where|what|what's|what’s|why|how|which|who|is|are|was|were|has|have|will|would|can|could|should|does|do|did)\b/i.test(body)) {
      return done(name, askDirectly(body), true, true);
    }
    return null;
  }
  // "let Ravi know I'm late", "inform Ravi that …", "tell Ravi that …"
  if ((m = text.match(/^let\s+(.+?)\s+know\b\s*(?:that\s+|:\s*|,\s*)?(.*)$/i))) {
    const about = m[2].match(/^about\s+(.+)$/i);
    return done(m[1], about ? about[1] : m[2]);
  }
  if (/^let\b/i.test(text)) return null;
  // "wish Priya happy birthday", "wish Ravi for his birthday"
  if ((m = text.match(/^wish\s+(.+)$/i))) {
    const day = m[1].match(/^(.+?)\s+(?:a\s+)?(?:for|on)\s+(?:his|her|their|the)?\s*(birthday|anniversary|new\s+year|diwali|christmas|pongal|eid|onam)$/i);
    if (day) return done(day[1], `Happy ${/^(?:birthday|anniversary)$/i.test(day[2]) ? day[2].toLowerCase() : day[2].replace(/\b\w/g, c => c.toUpperCase())}!`, true, true);
    const parts = m[1].match(/^(.+?)\s+(?:an?\s+)?(?:very\s+)?((?:happy|good|merry|all\s+the\s+best|best\s+of\s+luck|good\s+luck|congratulations|many)\b.*)$/i);
    return parts ? done(parts[1], parts[2]) : null;
  }
  // "say hi to Ravi", "convey my regards to Ravi"
  if ((m = text.match(/^(?:say|convey)\s+(.+)\s+to\s+(.+)$/i))) return done(m[2], m[1]);
  if (/^(?:say|convey)\b/i.test(text)) return null;

  const verb = '(?:send|text|message|msg|whats\\s?app|telegram|sms|tell|ping|inform|write|drop|shoot|notify|update|share|forward)';
  // "send a message to Amma saying hi", "message Amma that I'm late", "send Amma a message: hi"
  if ((m = text.match(new RegExp(`^${verb}\\s+(?:${MSG}\\s+)?(?:to\\s+)?(.+?)(?:\\s+${MSG})?(?:\\s+(?:saying|that|says)\\s+|\\s*:\\s*)(.+)$`, 'i')))) {
    const name = m[1].replace(/^(?:an?\s+)?message\s+to\s+/i, '');
    if (!/^(?:saying|that)\b/i.test(name)) {
      const got = done(name, m[2].replace(/^that\s+/i, ''));
      if (got) return got;
    }
  }
  // "send a message saying hello to Kiran"
  if ((m = text.match(new RegExp(`^${verb}\\s+(?:${MSG}\\s+)?(?:saying\\s+|that\\s+)(.+?)\\s+to\\s+(.+)$`, 'i')))) return done(m[2], m[1]);
  // "send a message to Ravi I'm late", "send Ravi a message", "drop a message to Ravi"
  if ((m = text.match(new RegExp(`^${verb}\\s+${MSG}\\s+(?:to|for)\\s+(.+)$`, 'i')))) {
    const parts = splitNameBody(m[1], true);
    return parts ? done(parts.name, parts.body) : done(m[1], '');
  }
  if ((m = text.match(new RegExp(`^${verb}\\s+(.+?)\\s+${MSG}$`, 'i'))) && !/\sto\s/i.test(m[1]) && usableName(cleanRecipient(m[1])) && !/^(?:hi|hello|this|that)\b/i.test(m[1])) return done(m[1], '');
  // "send hi message to Amma", "send 'good morning' to Dad"
  if (/^(?:send|text|message|msg|whats\s?app|drop|write|shoot)\b/i.test(text) && (m = text.match(new RegExp(`^${verb}\\s+(.+?)\\s+(?:message\\s+|msg\\s+|text\\s+)?to\\s+(.+)$`, 'i')))) {
    const named = splitNameBody(m[1]);
    // "text Ravi I'm going to Chennai": the "to" is part of the message.
    const inBody = !/^(?:send|drop|write|shoot)\b/i.test(text) && named && CLAUSE.test(named.body.split(' ')[0]);
    if (!inBody) {
      const got = done(m[2], m[1]);
      if (got) return got;
      if (BACK.test(m[2]) || NOT_A_PERSON.test(cleanRecipient(m[2]))) return null;
    }
  }
  // "tell Ravi I will reach in ten minutes", "text Ravi ok", "send Ravi good morning"
  const loose = text.match(new RegExp(`^(${verb})\\s+(.+)$`, 'i'));
  if (!loose) return null;
  const rest = loose[2].trim();
  const quick = /^(?:text|message|msg|whats\s?app|telegram|sms|ping|notify)$/i.test(loose[1]);
  if (/^(?:tell|inform|update|notify|send)$/i.test(loose[1]) || quick) {
    // "tell the story of …", "send the report": not someone's name.
    const strict = !quick && !/^[A-Z]/.test(rest);
    const parts = splitNameBody(rest, strict);
    if (parts && /^(?:send|write)$/i.test(loose[1]) && !/^(?:hi|hello|hey|happy|good|ok|okay|yes|no|thanks|thank|sorry|congrat\w*|i|i'm|i’m|we|love|miss)\b/i.test(parts.body)) return null;
    if (parts) {
      const to = parts.body.replace(/^not\s+to\s+/i, 'to not ').match(/^to\s+(.+)$/i);
      if (/^(?:tell|inform|notify)$/i.test(loose[1])) {
        if (/^about\b/i.test(parts.body)) return null;
        if (to) return done(parts.name, to[1].replace(/^not\s+to\s+|^not\s+/i, "don't ").replace(/\b(when|once|if|after|before)\s+(?:he|she|they)\s+(\w+)/gi, (_a, w: string, v: string) => `${w} you ${baseVerb(v)?.did === false ? baseVerb(v)?.verb : FOR_YOU[v.toLowerCase()] ?? v}`), true);
      }
      const got = done(parts.name, parts.body.replace(/^that\s+/i, ''));
      const clear = /^[A-Z]/.test(parts.name) || CLAUSE.test(parts.body.split(/\s+/)[0].replace(/[,.!?]+$/, ''));
      return got && !clear ? { ...got, unsure: true } : got;
    }
    // "whatsapp Amma", "text Ravi Kumar"
    if (quick && rest.split(/\s+/).length <= 2 && !CLAUSE.test(rest.split(/\s+/)[0])) return done(rest.replace(/[?.!]+$/, ''), '');
  }
  return null;
}

export function digitsOf(s: string): string {
  return s.replace(/\D/g, '');
}

export function looksLikePhoneNumber(s: string): boolean {
  return /^[+\d\s().-]{6,}$/.test(s.trim()) && digitsOf(s).length >= 6;
}

/**
 * Did the user write this number themselves (in this chat)? A number they
 * never typed came from the model and must not be used.
 */
export function numberCameFromUser(number: string, userTexts: string[]): boolean {
  const d = digitsOf(number);
  if (d.length < 6) return false;
  const tail = d.slice(-10);
  return userTexts.some(t => digitsOf(t).includes(tail));
}

export interface ContactLike {
  name: string;
  phoneNumber: string;
}

/** Best contact for a name: exact name first, then starts-with, then the first. */
export function pickContact(name: string, matches: ContactLike[]): ContactLike | null {
  const usable = matches.filter(m => m && m.phoneNumber);
  if (usable.length === 0) return null;
  const n = name.trim().toLowerCase();
  return (
    usable.find(m => m.name.trim().toLowerCase() === n) ??
    usable.find(m => m.name.trim().toLowerCase().startsWith(n)) ??
    usable[0]
  );
}

/** Several different people match the name (not one person with two numbers). */
export function isAmbiguous(name: string, matches: ContactLike[]): boolean {
  const n = name.trim().toLowerCase();
  const usable = matches.filter(m => m && m.phoneNumber);
  if (usable.some(m => m.name.trim().toLowerCase() === n)) return false;
  return new Set(usable.map(m => m.name.trim().toLowerCase())).size > 1;
}

/**
 * The same person under the names people save them as: "amma" may be saved
 * as Mom, Mummy or Maa. Words of 3+ letters only (short ones match too much).
 */
const RELATION_GROUPS: string[][] = [
  ['amma', 'mom', 'mummy', 'mumma', 'mommy', 'mother', 'maa', 'ammi', 'aai', 'mamma', 'mum'],
  ['appa', 'dad', 'daddy', 'papa', 'pappa', 'father', 'nanna', 'abba', 'baba', 'pitaji'],
  ['akka', 'didi', 'sister', 'chechi', 'sis'],
  ['anna', 'bhaiya', 'bhai', 'brother', 'chetta', 'annan', 'bro'],
  ['paati', 'ammamma', 'nani', 'dadi', 'grandma', 'ajji', 'ammachi', 'granny'],
  ['thatha', 'nana', 'dada', 'grandpa', 'ajja', 'appachan', 'grandad'],
  ['wife', 'wifey', 'mrs'],
  ['husband', 'hubby'],
];

export function relationAliases(name: string): string[] {
  const n = name.trim().toLowerCase();
  const group = RELATION_GROUPS.find(g => g.includes(n));
  return group ? group.filter(w => w !== n && w.length >= 3) : [];
}

function words(s: string): string[] {
  return s
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

export interface RankedContact extends ContactLike {
  /** 0 exact · 1 a whole word · 2 starts with · 3 family word · 4 contains. */
  score: number;
}

/** Best first, one entry per person and number; weak family-word hits dropped. */
export function rankContacts(
  name: string,
  matches: ContactLike[],
  aliases: string[] = [],
): RankedContact[] {
  const n = name.trim().toLowerCase();
  const seen = new Set<string>();
  const out: RankedContact[] = [];
  for (const m of matches) {
    if (!m?.phoneNumber) continue;
    const key = `${m.name.trim().toLowerCase()}|${digitsOf(m.phoneNumber).slice(-10)}`;
    if (seen.has(key)) continue;
    const full = m.name.trim().toLowerCase();
    const ws = words(m.name);
    let score: number;
    if (full === n) score = 0;
    else if (ws.includes(n)) score = 1;
    else if (full.startsWith(n)) score = 2;
    else if (ws.some(w => aliases.includes(w))) score = 3;
    else if (full.includes(n)) score = 4;
    else continue; // only came from a family-word search, and not as a word
    seen.add(key);
    out.push({ ...m, score });
  }
  return out.sort((a, b) => a.score - b.score || a.name.localeCompare(b.name));
}

/**
 * Spelling-free form of a name, so Yugendher, Yugender and Yugandher meet:
 * no h after a consonant, one of each doubled letter, ee→i, oo→u, w→v, and
 * a/e in the middle treated alike.
 */
export function nameKey(word: string): string {
  return word
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z]/g, '')
    .replace(/([bcdgjkpstz])h/g, '$1')
    .replace(/ee|ea|ie/g, 'i')
    .replace(/oo|ou/g, 'u')
    .replace(/w/g, 'v')
    .replace(/(.)\1+/g, '$1')
    .replace(/(?<=.)[ae](?=.)/g, 'a');
}

function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return dp[a.length][b.length];
}

/**
 * Contacts whose name sounds like the one asked for (score 5), for when the
 * exact spelling found nothing. Every word asked for must match a word.
 */
export function fuzzyContacts(name: string, all: ContactLike[]): RankedContact[] {
  const want = name.split(/\s+/).map(nameKey).filter(k => k.length >= 3);
  if (want.length === 0) return [];
  const out: RankedContact[] = [];
  const seen = new Set<string>();
  for (const c of all) {
    if (!c?.phoneNumber) continue;
    const have = words(c.name).map(nameKey).filter(Boolean);
    const ok = want.every(w =>
      have.some(h => h === w || (w.length >= 5 && h.length >= 4 && editDistance(w, h) <= 1) || (w.length >= 4 && h.startsWith(w))),
    );
    if (!ok) continue;
    const key = `${c.name.toLowerCase()}|${digitsOf(c.phoneNumber).slice(-10)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...c, score: 5 });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name)).slice(0, 6);
}

const NOT_A_READ_PERSON =
  /^(?:sms|texts?|text\s+messages?|messages?|inbox|notifications?|my\s+phone|phone|here|today|yesterday|this\s+\w+|now|last\s+\w+|whats\s?app|telegram|gmail|instagram|friends?|family|work|office|unknown(?:\s+numbers?)?|any\s*one|some\s*one|nobody|the\s+(?:news|doctor\s+say|weather|report|screen|page|article|bible|law).*)$/i;

/** "What did Amma say?", "any message from Ravi", "has Priya replied?" → whose messages. */
export function parseReadRequest(prompt: string): { from: string } | null {
  const text = request(prompt)
    .replace(/^(?:(?:hey|ok|okay|hi)\s+dex[\s,:.-]+|dex[,:;-]\s+)/i, '')
    .replace(/[?.!]+$/, '')
    .replace(/\s+(?:on|in|via)\s+(?:whats\s?app|telegram|sms|texts?)$/i, '')
    .replace(/\s+(?:today|just\s+now|now|yet|so\s+far|lately|recently)$/i, '')
    .trim();
  // "Anything important from Mom lately?" wants a judgement, not a list: the model's.
  if (/\bimportant\b/i.test(text)) return null;
  const adj = '(?:(?:new|the|my|all|any|recent|latest|last|previous|old|past|earlier|unread|whats\\s?app|telegram)\\s+|\\d+\\s+)*';
  const noun = '(?:messages?|msgs?|texts?|text\\s+messages?|sms|chats?|repl(?:y|ies))';
  const patterns = [
    /^what\s+(?:did|has|have|was|is)\s+(.+?)\s+(?:say|saying|said|sent|send|message|messaged|text|texted|texting|write|written|wrote|reply|replied|want|tell(?:ing)?)(?:\s+(?:me|to\s+me|about))?$/i,
    new RegExp(`^(?:any|show(?:\\s+me)?|read(?:\\s+me)?(?:\\s+out)?|check(?:\\s+for)?|get(?:\\s+me)?|find|list|see|open|(?:is|are)\\s+there(?:\\s+any)?|do\\s+i\\s+have(?:\\s+any)?|did\\s+i\\s+get(?:\\s+any)?|have\\s+i\\s+got(?:\\s+any)?|what(?:'s|\\s+is|\\s+are)|tell\\s+me)\\s+(?:a\\s+)?${adj}(?:${noun}|news|updates?|latest)\\s+from\\s+(.+)$`, 'i'),
    new RegExp(`^${adj}${noun}\\s+from\\s+(.+)$`, 'i'),
    new RegExp(`^(?:read(?:\\s+me)?(?:\\s+out)?|show(?:\\s+me)?|check|get|open|what(?:'s|\\s+is|\\s+are)|tell\\s+me)\\s+(.+?)['’]s\\s+${adj}${noun}$`, 'i'),
    /^(?:did|has)\s+(.+?)\s+(?:message|messaged|text|texted|reply|replied|write|written|respond|responded|answer|answered|say\s+anything|said\s+anything|send\s+(?:me\s+)?(?:anything|a\s+message)|sent\s+(?:me\s+)?(?:anything|a\s+message))(?:\s+(?:to\s+)?(?:me|back|anything))*$/i,
    /^(?:check|see|tell\s+me)\s+(?:if|whether)\s+(.+?)\s+(?:has\s+|have\s+)?(?:messaged|texted|replied|responded|answered|sent\s+(?:me\s+)?(?:anything|a\s+message))(?:\s+(?:to\s+)?(?:me|back))*$/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (!m) continue;
    const from = stripHonorifics(m[1].replace(/^(?:my|our)\s+/i, '').trim());
    if (!from || NOT_A_PERSON.test(from) || NOT_A_READ_PERSON.test(from) || BACK.test(from) || /^(?:he|she|they|i|we|you)$/i.test(from) || from.split(/\s+/).length > 4) {
      return null;
    }
    return { from };
  }
  return null;
}

export interface InboxOrSmsRequest {
  mode: 'sms' | 'inbox';
  limit: number;
  query?: string;
  /** Only this app's: "read my WhatsApp messages". */
  app?: 'WhatsApp' | 'Telegram' | 'Gmail' | 'Instagram';
}

const NOTICE_APPS: Record<string, NonNullable<InboxOrSmsRequest['app']>> = {
  whatsapp: 'WhatsApp', telegram: 'Telegram', gmail: 'Gmail', email: 'Gmail', emails: 'Gmail', mail: 'Gmail', mails: 'Gmail', instagram: 'Instagram', insta: 'Instagram',
};

/**
 * Direct intent parser for reading recent/previous SMS, unread messages, or notifications
 * ("read my previous messages", "show old sms", "summarize my unread messages", "catch me up").
 */
export function parseInboxOrSmsIntent(prompt: string): InboxOrSmsRequest | null {
  const cleanPrompt = prompt
    .trim()
    .replace(/^(?:(?:hey|ok|okay|hi)\s+dex[\s,:.-]+|dex[,:;-]\s+)/i, '')
    .replace(/^(?:can|could|would|will)\s+(?:you|u)\s+(?:please\s+|pls\s+)?/i, '')
    .replace(/^(?:please|pls)\s+/i, '')
    .replace(/[?.!]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleanPrompt) return null;

  // "Any new WhatsApp messages?", "what are my notifications", "did anyone message me"
  const asks =
    '(?:read(?:\\s+me|\\s+out|\\s+aloud)?|show(?:\\s+me)?|check(?:\\s+for)?|get(?:\\s+me)?|see|view|open|list|tell\\s+me|summari[sz]e|any|what(?:\'s|\\s+are|\\s+is)|do\\s+i\\s+have(?:\\s+any)?|did\\s+i\\s+get(?:\\s+any)?|have\\s+i\\s+got(?:\\s+any)?|are\\s+there(?:\\s+any)?|is\\s+there(?:\\s+any)?|got\\s+any)';
  const which = '(?:(?:my|the|all|any|a|new|unread|recent|latest|last|today\'?s|pending|missed|\\d{1,2})\\s+)*';
  const app = cleanPrompt.match(
    new RegExp(`^${asks}\\s+${which}(whats\\s?app|telegram|gmail|instagram|insta|e-?mails?|mails?)(?:\\s+(?:messages?|msgs?|chats?|notifications?|texts?|mails?|inbox))?(?:\\s+(?:today|now))?$`, 'i'),
  );
  if (app && !/^(?:open|view|get|show(?:\s+me)?)\s+(?:my\s+|the\s+)?(?:whats\s?app|telegram|gmail|instagram|insta)$/i.test(cleanPrompt)) {
    return { mode: 'inbox', limit: 10, app: NOTICE_APPS[app[1].toLowerCase().replace(/[\s-]/g, '')] ?? 'WhatsApp' };
  }
  if (
    new RegExp(`^${asks}\\s+${which}(?:notifications?|alerts|messages?|msgs?|inbox)(?:\\s+(?:today|now|for\\s+me|i\\s+(?:got|have|missed)))?$`, 'i').test(cleanPrompt) &&
    !/\b(?:previous|old|past|earlier)\b/i.test(cleanPrompt)
  ) {
    if (/^what(?:'s|\s+is)\s+an?\b/i.test(cleanPrompt)) return null;
    const n = Number(cleanPrompt.match(/\b(\d{1,2})\b/)?.[1] ?? 10);
    return { mode: 'inbox', limit: Math.max(1, Math.min(30, n)) };
  }
  if (/^(?:who\s+(?:has\s+)?(?:messaged|texted)(?:\s+me)?|(?:did|has)\s+(?:any\s?one|some\s?one|any\s?body)\s+(?:message|messaged|text|texted|write|written)(?:\s+(?:to\s+)?me)?|what(?:'s|\s+is)\s+new|any\s+updates|what\s+(?:messages|notifications)\s+(?:did|do|have)\s+i\s+(?:get|have|got|miss)|what\s+have\s+i\s+missed|catch\s+me\s+up(?:\s+on\s+(?:my\s+)?(?:messages|notifications))?)(?:\s+today)?$/i.test(cleanPrompt)) {
    return { mode: 'inbox', limit: 10 };
  }

  if (
    /^(?:what\s+(?:is|are|was|were)|how\s+(?:do|does|did|to)|explain|define|why)\b/i.test(cleanPrompt) ||
    /\bscreen\b/i.test(cleanPrompt) ||
    /^(?:send|reply|answer|respond|whatsapp|telegram)\b/i.test(cleanPrompt) ||
    /^(?:text|message|msg)\s+(?!messages?\b)(?!from\b)\S+/i.test(cleanPrompt) ||
    /\b(?:otp|verification\s+code|expense|expenses|spend|spent|spending|remind|reminders?|alarm|alarms?|timer|timers?)\b/i.test(cleanPrompt)
  ) {
    return null;
  }

  const countMatch = cleanPrompt.match(/\b(?:last|recent|previous|past|top|latest)\s+(\d{1,2})\b/i);
  const parsedCount = countMatch ? Number(countMatch[1]) : 10;
  const limit = Math.max(1, Math.min(30, Number.isFinite(parsedCount) && parsedCount > 0 ? parsedCount : 10));

  // Search SMS/messages by topic/keyword: "search sms about airtel", "check previous messages for flight"
  const searchMatch = cleanPrompt.match(
    /^(?:search|find|check|read(?:\s+me)?|show(?:\s+me)?|get)\s+(?:my\s+|the\s+|all\s+)?(?:(?:previous|old|past|earlier|recent|latest)\s+)*(?:sms|texts?|text\s+messages?|messages?)\s+(?:about|for|containing|with|regarding)\s+(.+)$/i,
  );
  if (searchMatch) {
    const query = clean(searchMatch[1]);
    if (query) {
      return { mode: 'sms', limit: Math.max(limit, 15), query };
    }
  }

  const explicitSms =
    /^(?:read(?:\s+me|\s+out)?|show(?:\s+me)?|check|get|summari[sz]e|list|open|view|any|what(?:'s|\s+are|\s+were))\s+(?:the\s+|my\s+|all\s+|any\s+)?(?:(?:recent|latest|last|previous|old|past|earlier|unread|new|\d{1,2})\s+)*(?:sms|text\s+messages?|texts)\b/i.test(
      cleanPrompt,
    ) ||
    /^(?:read(?:\s+me|\s+out)?|show(?:\s+me)?|check|get|summari[sz]e|list|any)\s+(?:the\s+|my\s+|all\s+)?(?:previous|old|past|earlier)\s+(?:sms|messages?|texts?)\b/i.test(
      cleanPrompt,
    ) ||
    /^(?:(?:my|the|all|recent|latest|last|previous|old|past|earlier)\s+)+(?:sms|texts?)$/i.test(cleanPrompt) ||
    /^(?:(?:my|all)\s+)?(?:previous|old|past|earlier)\s+messages?$/i.test(cleanPrompt) ||
    /^sms$/i.test(cleanPrompt);

  if (explicitSms) {
    return { mode: 'sms', limit };
  }

  const inboxMatch =
    /^(?:catch\s+me\s+up|what\s+did\s+i\s+miss)$/i.test(cleanPrompt) ||
    /\b(?:unread\s+(?:messages?|texts?|notifications?|inbox|alerts?)|summari[sz]e\s+(?:my\s+)?(?:unread|recent|latest|new)?\s*(?:messages?|notifications?|inbox))\b/i.test(
      cleanPrompt,
    ) ||
    /^(?:read(?:\s+me)?|show(?:\s+me)?|check|get|list|any)\s+(?:the\s+|my\s+|all\s+|any\s+)?(?:(?:recent|latest|last|new|unread|\d{1,2})\s+)*(?:messages?|notifications?|inbox|alerts?)$/i.test(
      cleanPrompt,
    );

  if (inboxMatch) {
    return { mode: 'inbox', limit };
  }

  return null;
}

export interface ReplyRequest {
  /** Null: whoever was last read or written to. */
  to: string | null;
  /** Empty: asked to reply without saying what. */
  body: string;
}

/** "Reply to Amma: I'll call in 10 minutes", "reply okay to Ravi", "reply yes" (to whoever we just read). */
export function parseReplyRequest(prompt: string): ReplyRequest | null {
  const text = request(prompt)
    .replace(/^(?:send\s+a\s+reply|write\s+back|text\s+back|message\s+back|respond|answer(?=\s+(?:to|back|with|saying)\b|\s*:))/i, 'reply')
    .trim();
  if (!/^reply\b/i.test(text)) return null;
  const rest = text.replace(/^reply(?:\s+back)?\b[\s,]*/i, '').trim();
  const person = (raw: string): string | null => {
    const n = cleanRecipient(raw);
    return usableName(n) && !BACK.test(n) ? n : null;
  };
  if (!rest) return { to: null, body: '' };
  const said = rest.match(/^(?::|saying\b|with\b|that\b)\s*(.+)$/i);
  if (said) return clean(said[1]) ? { to: null, body: clean(said[1]) } : null;
  const back = rest.match(/^to\s+(?:him|her|them|it|this|that|the\s+(?:last|latest)(?:\s+one)?)(?:\s+(?:message|msg|text|one|chat))?\b\s*(?::|,|saying\b|with\b|that\b)?\s*(.*)$/i);
  if (back) return { to: null, body: clean(back[1]) };
  const named = rest.match(/^(?:to\s+)?(.+?)\s*(?::|\s+saying\s+|\s+that\s+|\s+with\s+)\s*(.+)$/i);
  if (named) {
    const to = person(named[1]);
    if (to && clean(named[2])) return { to, body: clean(named[2]) };
  }
  if (/^to\s+/i.test(rest)) {
    const parts = splitNameBody(rest.replace(/^to\s+/i, ''));
    if (parts && person(parts.name)) return { to: person(parts.name), body: clean(parts.body) };
    const only = person(rest.replace(/^to\s+/i, ''));
    return only ? { to: only, body: '' } : null;
  }
  // "reply okay to Ravi"; "reply I'm going to Chennai" is all message.
  const end = rest.match(/^(.+?)\s+to\s+(\S+(?:\s\S+)?)$/i);
  if (end && person(end[2]) && !/\b(?:going|go|came|come|coming|want|need|have|has|went|get|back|used|able|went|reached)$/i.test(end[1])) {
    return { to: person(end[2]), body: clean(end[1]) };
  }
  // "reply Ravi I'm late"
  const parts = /^[A-Z]/.test(rest) && !CLAUSE.test(rest.split(/\s+/)[0]) ? splitNameBody(rest, true) : null;
  if (parts && person(parts.name)) return { to: person(parts.name), body: clean(parts.body) };
  return { to: null, body: clean(rest) };
}

/** Is this notification from that person? Names, spellings and family words all count. */
export function noticeFrom(name: string, title: string): boolean {
  const who = title.replace(/\s*\(\d+ (?:new )?messages?\)$/i, '').trim().toLowerCase();
  const n = name.trim().toLowerCase();
  if (!who || !n) return false;
  if (who === n || who.includes(n)) return true;
  const titleWords = words(who);
  const keys = titleWords.map(nameKey);
  const wanted = [n, ...relationAliases(n)];
  return wanted.some(w => titleWords.includes(w) || keys.includes(nameKey(w)));
}
