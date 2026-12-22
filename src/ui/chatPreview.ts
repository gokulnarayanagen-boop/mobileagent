import { dropToolNames, dropWrittenCalls } from '../tools/ToolRegistry';
import type { ChatMessage } from '../types/ui';

/** A message as one plain line: no Markdown, and none of the code a model may have written. */
export function plainLine(text: string): string {
  return dropToolNames(dropWrittenCalls(text.replace(/<tool_call>[\s\S]*?(?:<\/tool_call>|$)/gi, ' ')))
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#>|]+/g, '')
    .replace(/^[\s{}[\](),:;-]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A saved reply without the code older versions let through. */
export function readableReply(text: string): string {
  if (!/<tool_call>|\{\s*"name"\s*:/.test(text)) return text;
  const clean = dropWrittenCalls(text.replace(/<tool_call>[\s\S]*?(?:<\/tool_call>|$)/gi, '')).trim();
  return /[\p{L}\p{N}]/u.test(clean) ? clean : '*This reply came out as code, so it is hidden.*';
}

/** The last thing said in a chat, for its row in the list. */
export function chatPreview(messages: Array<Pick<ChatMessage, 'text'>>): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const text = plainLine(messages[i].text || '');
    if (text) return text.length > 80 ? `${text.slice(0, 79).trimEnd()}…` : text;
  }
  return 'Cards and actions';
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const isSameDay = (a: number, b: number): boolean => new Date(a).toDateString() === new Date(b).toDateString();

/** "Just now", "3 h ago", "Yesterday", "Mon", "9 Dec". */
export function whenLabel(ts: number, now = Date.now()): string {
  const mins = Math.floor(Math.max(0, now - ts) / 60000);
  if (mins < 2) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((day(now) - day(ts)) / 86400000);
  if (days <= 0) return `${Math.floor(mins / 60)} h ago`;
  if (days === 1) return 'Yesterday';
  const d = new Date(ts);
  if (days < 7) return DAYS[d.getDay()];
  const year = d.getFullYear() === new Date(now).getFullYear() ? '' : ` ${d.getFullYear()}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year}`;
}

/** A chat left for this long is over: the app opens on a new one. */
const CHAT_OVER_MS = 30 * 60000;

/** The chat to open the app on: an empty one, or the last one when it was only just left. */
export function chatToOpen<T extends { id: string; updatedAt: number; messages: unknown[]; temporary?: boolean }>(sessions: T[], now = Date.now()): T | null {
  const latest = sessions.filter(s => s.messages.length > 0 && !s.temporary).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (latest && now - latest.updatedAt < CHAT_OVER_MS) return latest;
  return sessions.find(s => s.messages.length === 0 && !s.temporary) ?? null;
}
