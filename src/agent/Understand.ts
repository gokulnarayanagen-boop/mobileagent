/**
 * Which kind of request a sentence is, by the same readers that answer it.
 * Used to split "turn off Wi-Fi and set a timer for 5 minutes" in two, and to
 * tell whether what the microphone heard makes sense as it is.
 */
import { parseTaskRequest } from '../plans/ScheduledTasks';
import { parseExpiry } from '../day/expiries';
import { parsePlace } from '../day/places';
import { parseMapAsk } from '../web/distance';
import { parseLoan } from '../day/loans';
import { parsePlanRequest } from '../plans/planRequests';
import { parseTodoRequest } from '../plans/voiceTodos';
import { parseMemoryIntent } from '../memory/MemoryBank';
import { asksMore, parseAppSearch, parsePick } from './AppSearch';
import { parseDeviceCommand } from './DeviceControl';
import { answerInstantGreeting, convertUnitsQuestion, evaluateMathQuestion, parseQuickActionIntent, parseTimeQuestion } from './LocalAnswers';
import { parseCallRequest, parseCannotSend, parseInboxOrSmsIntent, parseMessageRequest, parseReadRequest, parseReplyRequest } from './MessageRequest';
import { parseAddExpense, parseClearExpenses, parseExpenseIntent, parseOtpIntent } from './OtpAndExpenses';
import { parseScreenControl } from './ScreenControl';
import { parseTapCommand } from './TapCommand';

export type Understood =
  | 'memory' | 'time' | 'sum' | 'greeting' | 'todo' | 'task' | 'plan' | 'screen' | 'list' | 'search' | 'tap' | 'read' | 'reply'
  | 'map' | 'message' | 'call' | 'cannot_send' | 'otp' | 'expense' | 'device' | 'inbox' | 'timer' | 'alarm' | 'open' | 'phone';

/** Null when no reader knows it: a question for the model, or misheard. */
export function understands(p: string): Understood | null {
  if (!p.trim()) return null;
  const loan = parseLoan(p);
  if (loan && !(loan.kind === 'back' && !loan.sure)) return 'expense';
  if (parsePlace(p) || parseExpiry(p)) return 'plan';
  if (parseMemoryIntent(p)) return 'memory';
  if (parseTimeQuestion(p)) return 'time';
  if (evaluateMathQuestion(p) ?? convertUnitsQuestion(p)) return 'sum';
  if (answerInstantGreeting(p)) return 'greeting';
  if (parseTodoRequest(p)) return 'todo';
  if (parseTaskRequest(p)) return 'task';
  if (parsePlanRequest(p)) return 'plan';
  if (parseScreenControl(p)) return 'screen';
  if (asksMore(p) || parsePick(p)) return 'list';
  if (parseAppSearch(p)) return 'search';
  if (parseTapCommand(p)) return 'tap';
  if (parseReadRequest(p)) return 'read';
  if (parseReplyRequest(p)) return 'reply';
  if (parseCannotSend(p)) return 'cannot_send';
  const msg = parseMessageRequest(p);
  if (msg && !msg.unsure) return 'message';
  if (parseCallRequest(p)) return 'call';
  if (parseOtpIntent(p)) return 'otp';
  if (parseClearExpenses(p) || parseAddExpense(p) || parseExpenseIntent(p)) return 'expense';
  if (parseDeviceCommand(p)) return 'device';
  if (parseInboxOrSmsIntent(p)) return 'inbox';
  const quick = parseQuickActionIntent(p);
  if (!quick) {
    const map = parseMapAsk(p);
    return map && (map.kind !== 'distance' || map.sure) && (map.kind !== 'where' || map.map) ? 'map' : null;
  }
  if (quick.kind === 'open_app') return 'open';
  if (quick.kind === 'set_timer' || quick.kind === 'ask_timer') return 'timer';
  if (quick.kind === 'set_alarm' || quick.kind === 'ask_alarm') return 'alarm';
  return 'phone';
}

/** Done in a moment, with nothing to check first: these can lead a pair. */
const FIRST: ReadonlySet<Understood> = new Set(['device', 'timer', 'alarm', 'screen', 'open', 'expense', 'time']);
const NEXT: ReadonlySet<Understood> = new Set([...FIRST, 'call', 'message', 'plan', 'todo', 'phone', 'inbox', 'otp', 'search']);

/**
 * "Turn off Wi-Fi and set a timer for 5 minutes" → both, in order. Only when
 * each half is a request on its own; "play rock and roll" stays whole.
 */
export function splitRequests(p: string): string[] {
  const m = p.match(/^(.{4,}?)(?:\s*,)?\s+(?:and\s+then|and\s+also|and|then|also)\s+(.{4,})$/i);
  if (!m) return [p];
  // The words can hold several "and"s: try each place.
  const re = /(?:\s*,)?\s+(?:and\s+then|and\s+also|and|then|also)\s+/gi;
  for (let at = re.exec(p); at; at = re.exec(p)) {
    let first = p.slice(0, at.index).trim();
    let next = p.slice(at.index + at[0].length).trim();
    // "Turn on Wi-Fi and Bluetooth", "turn off the torch and hotspot"
    const verb = first.match(/^((?:turn|switch)\s+(?:on|off)|enable|disable|open|set)\s/i)?.[1];
    if (verb && !understands(next) && next.split(/\s+/).length <= 3 && !/^open|^set/i.test(verb)) next = `${verb} ${next}`;
    const a = understands(first);
    const b = a && FIRST.has(a) ? understands(next) : null;
    // "Open YouTube and play songs" is one thing to do.
    if (a === 'open' && (b === 'search' || b === 'tap' || b === 'screen' || (b === 'device' && /^(?:play|search|find)\b/i.test(next)))) return [p];
    if (a && b && NEXT.has(b)) return [first, ...splitRequests(next)];
    first = '';
  }
  return [p];
}
