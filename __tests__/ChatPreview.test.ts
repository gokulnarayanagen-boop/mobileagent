import { chatPreview, chatToOpen, plainLine, readableReply, whenLabel } from '../src/ui/chatPreview';

const NOW = new Date(2026, 11, 22, 21, 0).getTime();
const HOUR = 3600000;

test('raw code and Markdown never show in the chat list', () => {
  expect(plainLine('{"name":"open_app","arguments":{"query":"Netflix"}}}')).toBe('');
  expect(plainLine('<tool_call>{"name":"open_app"}')).toBe('');
  expect(plainLine('**Battery is 84%**, see [settings](dex://x)')).toBe('Battery is 84%, see settings');
  expect(chatPreview([{ text: 'Open Netflix' }, { text: '{"name":"open_app","arguments":{"query":"Netflix"}}' }])).toBe('Open Netflix');
  expect(chatPreview([{ text: '' }])).toBe('Cards and actions');
  expect(chatPreview([{ text: 'word '.repeat(60) }]).length).toBeLessThanOrEqual(80);
});

test('when it was, in few words', () => {
  expect(whenLabel(NOW - 60000, NOW)).toBe('Just now');
  expect(whenLabel(NOW - 20 * 60000, NOW)).toBe('20 min ago');
  expect(whenLabel(NOW - 3 * HOUR, NOW)).toBe('3 h ago');
  expect(whenLabel(NOW - 22 * HOUR, NOW)).toBe('Yesterday');
  expect(whenLabel(new Date(2026, 11, 18, 9).getTime(), NOW)).toBe('Fri');
  expect(whenLabel(new Date(2026, 11, 9, 9).getTime(), NOW)).toBe('9 Dec');
  expect(whenLabel(new Date(2025, 10, 30, 9).getTime(), NOW)).toBe('30 Nov 2025');
});

test('the app opens on a new chat, unless the last one was only just left', () => {
  const chat = (id: string, ago: number, n: number, temporary = false) => ({ id, updatedAt: NOW - ago, messages: Array(n).fill(0), temporary });
  expect(chatToOpen([chat('old', 5 * HOUR, 4)], NOW)).toBeNull();
  expect(chatToOpen([chat('empty', 9 * HOUR, 0), chat('old', 5 * HOUR, 4)], NOW)?.id).toBe('empty');
  expect(chatToOpen([chat('empty', 9 * HOUR, 0), chat('now', 5 * 60000, 4)], NOW)?.id).toBe('now');
  expect(chatToOpen([chat('secret', 60000, 2, true)], NOW)).toBeNull();
});

test('an old reply that was only code is hidden; ordinary replies are untouched', () => {
  expect(readableReply('{"name":"open_app","arguments":{"query":"Netflix"}}}>{"name":"perform_ui_action","arguments":{"action":"click"}}')).toMatch(/came out as code/);
  expect(readableReply('Opening it now. {"name":"open_app","arguments":{"query":"Netflix"}}')).toBe('Opening it now.');
  const code = 'Use this:\n```json\n{"city": "Paris"}\n```';
  expect(readableReply(code)).toBe(code);
});
