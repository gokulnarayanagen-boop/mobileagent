import { parseScreenControl } from '../src/agent/ScreenControl';
import { parseLinkedCommand } from '../src/mesh/LinkedDevices';

const tab = { id: 'abcdef0123456789', name: 'Tab A9', url: 'http://10.0.0.2:1', control: true };
const sent = (p: string) => {
  const c = parseLinkedCommand(p, [tab])?.command;
  return c?.kind === 'forward_prompt' ? c.prompt : c?.kind ?? null;
};

test('sends everyday commands to the tablet', () => {
  expect(sent('mute my tablet')).toBe('mute');
  expect(sent('lock my tablet')).toBe('lock the screen');
  expect(sent("what's on my tablet's screen")).toBe('read the screen');
  expect(sent('which app is open on my tab now?')).toBe('which app is open');
  expect(sent('go back on my tablet')).toBe('go back');
  expect(sent('take a screenshot on my tablet')).toBe('take a screenshot');
  expect(sent('read my notifications on my tablet')).toBe('read my notifications');
  expect(sent('remind me to study at 6 pm on my tablet')).toBe('remind me to study at 6 pm');
  expect(sent('search for cricket scores on my tablet')).toBe('open and search for cricket scores');
  expect(sent('search for lofi on youtube on my tablet')).toBe('search for lofi on youtube');
  expect(sent('play arijit singh on my tablet')).toBe('play arijit singh on youtube');
  expect(sent('pause music on my tablet')).toBe('pause music');
});

test('keeps calls and questions on the phone', () => {
  for (const p of ['call mom on my tablet', 'best apps on my tablet', 'read', 'what is a tablet']) {
    expect(sent(p)).toBeNull();
  }
});

test('understands the commands themselves', () => {
  expect(parseScreenControl('go to home screen')).toEqual({ kind: 'press', action: 'home' });
  expect(parseScreenControl('increase the volume')).toEqual({ kind: 'volume_step', up: true });
  expect(parseScreenControl('volume down')).toEqual({ kind: 'volume_step', up: false });
  expect(parseScreenControl('open wikipedia.org')).toEqual({ kind: 'open_site', url: 'https://wikipedia.org' });
  expect(parseScreenControl('type "hello there"')).toEqual({ kind: 'type', text: 'hello there' });
  for (const p of ['type of phones', 'go back to my last question', 'which app is best', 'open Brave', 'lock']) {
    expect(parseScreenControl(p)).toBeNull();
  }
});
