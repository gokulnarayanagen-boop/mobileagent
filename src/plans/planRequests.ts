/**
 * What a sentence asks of the plans: a new reminder, the list, today's agenda,
 * a calendar event. Whole requests only, because "my day was awful" and "best
 * plans for Jio" are not questions about the calendar.
 */
import { REMINDER_INTENT } from './timeParser';

export type PlanRequest =
  | { kind: 'reminder' }
  | { kind: 'list_reminders' }
  /** `title` empty: not said which one. */
  | { kind: 'cancel_reminder'; title: string; all?: boolean }
  | { kind: 'add_event' }
  | { kind: 'cancel_event' }
  | { kind: 'agenda' };

const LEARNING = /^(?:how\s+(?:to|do\s+(?:i|you|we)|does\s+(?!my\b)|can|should)|what\s+is\s+an?\b|why|explain|write|draft|define|suggest|recommend|which\s+is|tell\s+me\s+(?:how|why|about))\b/i;
const WHEN =
  '(?:today|tonight|tomorrow|this\\s+(?:morning|afternoon|evening|week|weekend|month)|next\\s+(?:week|month)?|(?:on\\s+)?(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)|(?:the\\s+)?day\\s+after\\s+tomorrow|now|later|the\\s+weekend|(?:on\\s+)?(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th)?(?:\\s+\\w+)?)';
const PLAN_THINGS = '(?:calendar|agenda|schedule|itinerary|plans?|meetings?|appointments?|events?|day|programme|program)';

const AGENDA: RegExp[] = [
  // "what's on tomorrow", "what's on my calendar", "what is planned for today"
  new RegExp(`^(?:what(?:['’]?s|\\s+is|\\s+are|\\s+all\\s+is)?|whats|anything|is\\s+there\\s+anything|tell\\s+me\\s+what(?:['’]?s|\\s+is)?)\\s+(?:on|planned|scheduled|happening|coming\\s+up|there|in)(?:\\s+(?:for|on|in|my\\s+calendar|the\\s+calendar|my\\s+schedule))*(?:\\s+${WHEN})?$`, 'i'),
  // "show my calendar", "what are my plans for tomorrow", "my schedule", "today's agenda"
  new RegExp(`^(?:(?:show|check|open|see|read|tell|give|list|view|get)(?:\\s+me)?|what(?:['’]?s|\\s+is|\\s+are)?|whats|how(?:['’]?s|\\s+is|\\s+does|\\s+do))?\\s*(?:(?:my|our|the|today['’]?s|tomorrow['’]?s|this\\s+week['’]?s|upcoming|next)\\s+)+(?:(?:upcoming|next|full|whole)\\s+)?${PLAN_THINGS}(?:\\s+(?:look(?:ing)?(?:\\s+like)?|like))?(?:\\s+(?:for|on|in))?(?:\\s+${WHEN})?$`, 'i'),
  new RegExp(`^how(?:['’]?s|\\s+is|\\s+does|\\s+do)\\s+(?:my|the)\\s+(?:day|week|schedule|calendar)(?:\\s+look(?:ing)?)?(?:\\s+like)?(?:\\s+${WHEN})?$`, 'i'),
  new RegExp(`^(?:calendar|agenda|schedule|(?:the\\s+)?plans?)(?:\\s+(?:for|on))?(?:\\s+${WHEN})?$`, 'i'),
  // "do I have any meetings tomorrow", "am I free on Friday", "what do I have today"
  new RegExp(`^(?:do|did|will)\\s+i\\s+have\\s+(?:any|an?|some)?\\s*(?:other\\s+)?(?:meetings?|appointments?|events?|plans?|thing\\s+(?:planned|scheduled|on)|anything(?:\\s+(?:planned|scheduled|on))?|reminders?)\\b.{0,30}$`, 'i'),
  new RegExp(`^what\\s+(?:all\\s+)?(?:do|did)\\s+i\\s+have(?:\\s+(?:on|planned|scheduled|coming\\s+up|for))*(?:\\s+${WHEN})?$`, 'i'),
  new RegExp(`^(?:am|are)\\s+(?:i|we)\\s+(?:free|busy|available)\\b(?:\\s+(?:at|on|from|in|this))*(?:\\s+${WHEN})?(?:\\s+.{1,20})?$`, 'i'),
  /^(?:when|what\s+time)(?:['’]?s|\s+is)\s+(?:my|the)\s+(?:next\s+)?(?:meeting|appointment|event)\b.{0,40}$/i,
  /^what(?:['’]?s|\s+is)\s+(?:next|coming\s+up|left)(?:\s+(?:today|for\s+me|on\s+my\s+(?:calendar|schedule)))?$/i,
  /^(?:any|are\s+there(?:\s+any)?)\s+(?:meetings?|appointments?|events?|plans)\b.{0,30}$/i,
];

export function parsePlanRequest(prompt: string): PlanRequest | null {
  const p = prompt.trim().replace(/[?.!]+$/, '').replace(/\s+/g, ' ');
  if (!p || LEARNING.test(p)) return null;
  const named = '(?:event|meeting|appointment|call|class|interview)s?';

  const cancelReminder = p.match(/^(?:please\s+)?(?:cancel|delete|remove|clear|stop|turn\s+off|dismiss)\b(.*?)\breminders?\b(.*)$/i);
  if (cancelReminder) {
    const all = /\b(?:all|every|both)\b/i.test(cancelReminder[1]) || /\breminders\b/i.test(p);
    const title = `${cancelReminder[2]} ${cancelReminder[1]}`
      .replace(/\b(?:my|the|that|this|all|every|both|a|an|to|for|about|of|called|named|i\s+(?:set|have|made))\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { kind: 'cancel_reminder', title, ...(all && !title ? { all: true } : null) };
  }
  if (new RegExp(`^(?:cancel|delete|remove)\\b.*\\b(?:event|meeting|appointment)s?\\b`, 'i').test(p)) return { kind: 'cancel_event' };

  if (
    /^(?:(?:show|list|see|read|check|open|get|give|tell)(?:\s+me)?\s+)?(?:(?:all|my|the|any|upcoming|pending|today['’]?s|tomorrow['’]?s)\s+)*reminders(?:\s+(?:for\s+)?(?:today|tomorrow|this\s+week))?$/i.test(p) ||
    /^(?:what|which)(?:\s+are)?\s+(?:all\s+)?(?:my\s+|the\s+)?reminders\b.{0,30}$/i.test(p) ||
    /^(?:do\s+i\s+have|are\s+there)\s+(?:any\s+)?reminders\b.{0,20}$/i.test(p)
  ) {
    return { kind: 'list_reminders' };
  }
  if (REMINDER_INTENT.test(p) && !/^(?:did|do|does|have|has|what|when|which|who|show|list)\b/i.test(p)) return { kind: 'reminder' };

  if (
    new RegExp(`^(?:add|create|put|schedule|book|make|set(?:\\s+up)?|fix|block)\\b.*\\b(?:${named}|calendar)\\b`, 'i').test(p) &&
    !/\b(?:reminder|alarm|timer|to-?do|task|list|excel|sheet|poster|invitation|phone)\b/i.test(p) &&
    !/^(?:make|set(?:\s+up)?|put)\s+(?:a|an)\s+(?:(?:voice|video|phone|whats\s?app)\s+)?call\b/i.test(p)
  ) {
    return { kind: 'add_event' };
  }
  return AGENDA.some(re => re.test(p)) ? { kind: 'agenda' } : null;
}

const NOISE = new Set('a an the my to for of at on in and with about that this me i is it am pm today tomorrow please'.split(' '));
const keys = (t: string) =>
  t
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(w => w && !NOISE.has(w))
    .map(w => (w.length > 4 ? w.replace(/(?:ing|ed|es|s)$/, '') : w).slice(0, 5));

/** The one meant by "the reminder about calling mom": "Call mom". Null when none or several fit as well. */
export function bestTitle<T extends { title: string }>(query: string, items: T[]): T | null {
  const want = keys(query);
  if (!want.length) return null;
  const scored = items
    .map(item => {
      const have = keys(item.title);
      const hits = want.filter(w => have.some(h => h === w || (w.length >= 4 && h.startsWith(w.slice(0, 4))))).length;
      return { item, score: hits / want.length + hits / (10 * Math.max(1, have.length)) };
    })
    .filter(s => s.score >= 0.5)
    .sort((a, b) => b.score - a.score);
  if (!scored.length || (scored[1] && scored[0].score - scored[1].score < 0.01)) return null;
  return scored[0].item;
}
