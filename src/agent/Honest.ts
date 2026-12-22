/**
 * Keeps replies true. A small model says "I've turned on the Wi-Fi" without
 * doing it, or words a price with the wrong number; both are caught here.
 */

const DONE_VERB =
  '(?:set(?:\\s+up)?|sent|turned|switched|opened|called|added|created|scheduled|deleted|removed|cancell?ed|played|started|stopped|saved|copied|texted|messaged|replied|booked|enabled|disabled|activated|increased|decreased|raised|lowered|reduced|muted|unmuted|paused|resumed|marked|updated|launched|connected|navigated|placed|cleared|dismissed)';
const CLAIMS = [
  new RegExp(`\\bi(?:['’]ve|\\s+have|\\s+just)?\\s+(?:(?:just|now|already|successfully|also)\\s+)*${DONE_VERB}\\b`, 'i'),
  new RegExp(`\\b(?:has|have)\\s+(?:now\\s+|just\\s+|already\\s+)?been\\s+(?:successfully\\s+)?${DONE_VERB}\\b`, 'i'),
  new RegExp(`^(?:(?:ok|okay|sure|done|great|alright|all\\s+set|got\\s+it)[\\s,.!:-]+)*(?:successfully\\s+)?${DONE_VERB}\\s+(?:the|your|a|an|to|up|on|off|\\d)\\b`, 'i'),
  /\b(?:is|are)\s+(?:now\s+)?(?:turned\s+|switched\s+)?(?:on|off|set|enabled|disabled|open|muted|playing|paused)(?:\s+now)?[.!]?$/i,
  /\b(?:reminder|alarm|timer|event|message|call|brightness|volume)\s+(?:is\s+|has\s+been\s+|was\s+)?(?:now\s+)?(?:set|sent|created|added|scheduled|placed|started)\b/i,
  /^(?:(?:ok|okay|sure)[\s,.!]+)?(?:done|all\s+set)[.!]?$/i,
  /\bi(?:['’]m|\s+am)\s+(?:now\s+)?(?:opening|calling|sending|setting|turning|switching|playing|starting|dialing|texting|launching)\b/i,
  /^(?:(?:ok|okay|sure)[\s,.!]+)?(?:opening|calling|sending|setting|turning|switching|playing|starting|dialing|texting|launching)\s+\w/i,
];

/** Says something was done on the phone. */
export const claimsDone = (reply: string): boolean => CLAIMS.some(re => re.test(reply.trim()));

const DO_IT =
  /^(?:turn|switch|set|open|launch|start|stop|call|dial|ring|text|message|send|reply|whatsapp|telegram|play|pause|resume|skip|mute|unmute|increase|decrease|raise|lower|reduce|enable|disable|activate|put|add|create|schedule|book|cancel|delete|remove|clear|dismiss|remind|wake|navigate|take\s+me|copy|save|lock|scroll|click|tap|press|type|make\s+(?:a\s+)?(?:call|reminder|event)|change|adjust|connect|disconnect)\b/i;

/** Asks for something to be done on the phone, not for an answer or a piece of writing. */
export const wantsAction = (request: string): boolean => {
  const p = request.trim();
  if (/^(?:set|add|create|make|start|change|send|play|open|put)\b.*\b(?:poem|story|essay|paragraph|sentence|recipe|code|function|list\s+of|table|letter|speech|joke|quiz|game)\b/i.test(p)) return false;
  return DO_IT.test(p);
};

const numbers = (t: string): string[] =>
  (t.replace(/(\d),(?=\d)/g, '$1').match(/\d+(?:\.\d+)?/g) ?? []).map(n => String(Number(n)));

/**
 * Every number in the reply was in the facts (or rounds one that was). Small
 * counts such as "2 messages" are let through.
 */
export function keepsToFacts(reply: string, facts: string): boolean {
  const known = numbers(facts);
  return numbers(reply).every(n => {
    const v = Number(n);
    if (Number.isInteger(v) && v <= 10) return true;
    return known.some(k => k === n || Math.round(Number(k)) === v || Number(k).toFixed(1) === v.toFixed(1));
  });
}
