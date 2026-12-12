import { chooseHeard, matchAppName } from '../src/agent/AppNames';

const apps = ['Brave', 'YouTube', 'YouTube Music', 'WhatsApp', 'Instagram', 'Samsung Notes', 'Phone', 'Photos', 'Maps', 'Camera', 'Telegram', 'Gmail'].map(
  label => ({ label, packageName: `com.x.${label}` }),
);
const open = (q: string) => {
  const m = matchAppName(q, apps);
  return m && 'app' in m ? m.app.label : m;
};

test('finds the app behind a misheard name', () => {
  expect(open('brae')).toBe('Brave');
  expect(open('breve')).toBe('Brave');
  expect(open('brief')).toBe('Brave');
  expect(open('you tube')).toBe('YouTube');
  expect(open("what's app")).toBe('WhatsApp');
  expect(open('brave app')).toBe('Brave');
  expect(open('instagran')).toBe('Instagram');
  expect(open('telegraam')).toBe('Telegram');
});

test('does not open something unrelated', () => {
  for (const q of ['bank', 'netflix', 'spotify', 'map', 'book', 'calculator']) {
    expect(open(q)).toBeNull();
  }
});

test('asks when two apps fit equally well', () => {
  const two = ['Brave', 'Grave'].map(label => ({ label, packageName: label }));
  expect(matchAppName('rave', two)).toEqual({ choices: ['Brave', 'Grave'] });
});

test('uses another guess only when it names a real app', () => {
  const names = apps.map(a => a.label);
  expect(chooseHeard(['open brae', 'open Brave'], names)).toBe('open Brave');
  expect(chooseHeard(['open brae on my tablet', 'open brave on my tablet'], names)).toBe(
    'open brave on my tablet',
  );
  expect(chooseHeard(['open maps', 'open Brave'], names)).toBe('open maps');
  expect(chooseHeard(['call mom', 'open Brave'], names)).toBe('call mom');
});
