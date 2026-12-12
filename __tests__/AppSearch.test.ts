import { findSearchApp, parseAppSearch, searchUrl } from '../src/agent/AppSearch';
import { parseLinkedCommand } from '../src/mesh/LinkedDevices';

test('understands open and search', () => {
  expect(parseAppSearch('open brave and search for cricket scores')).toEqual({ app: 'brave', query: 'cricket scores' });
  expect(parseAppSearch('open and search for cricket scores')).toEqual({ app: '', query: 'cricket scores' });
  expect(parseAppSearch('Can you open YouTube and then search lofi music?')).toEqual({ app: 'YouTube', query: 'lofi music' });
  expect(parseAppSearch('search for lofi on youtube')).toEqual({ app: 'youtube', query: 'lofi' });
});

test('leaves other searches alone', () => {
  for (const p of ['search for restaurants in Chennai', 'open Brave', 'search the web for news', 'find my photos on Monday']) {
    expect(parseAppSearch(p)).toBeNull();
  }
});

test('finds the app and builds a safe address', () => {
  const apps = [{ label: 'Brave', packageName: 'com.brave.browser' }, { label: 'Notes', packageName: 'com.notes' }];
  expect(findSearchApp('brae', apps)?.packageName).toBe('com.brave.browser');
  expect(findSearchApp('browser', apps)).toBeNull();
  expect(findSearchApp('netflix', apps)).toBeUndefined();
  expect(searchUrl('a&b c', 'com.brave.browser')).toBe('https://search.brave.com/search?q=a%26b%20c');
  expect(searchUrl('x', 'com.notes')).toBeNull();
});

test('works on the tablet from the phone', () => {
  const tab = { id: 'abcdef0123456789', name: 'Tab', url: 'http://10.0.0.2:1', control: true };
  expect(parseLinkedCommand('open brave and search for cricket on my tablet', [tab])?.command).toEqual({
    kind: 'forward_prompt',
    prompt: 'open brave and search for cricket',
  });
});
