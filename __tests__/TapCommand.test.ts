import { findOnScreen, isRiskyTap, parseTapCommand } from '../src/agent/TapCommand';

test('understands tap and scroll requests', () => {
  expect(parseTapCommand('click the asha profile')).toEqual({ kind: 'tap', target: 'asha profile', app: undefined });
  expect(parseTapCommand('Can you tap on Search in YouTube?')).toEqual({ kind: 'tap', target: 'Search', app: 'YouTube' });
  expect(parseTapCommand('select the Kids profile in netflix app')).toEqual({ kind: 'tap', target: 'Kids profile', app: 'netflix' });
  expect(parseTapCommand('scroll down in Netflix')).toEqual({ kind: 'scroll', direction: 'down', app: 'Netflix' });
});

test('leaves ordinary sentences alone', () => {
  for (const p of ['choose a name for my cat', 'select a good phone', 'press release for my app', 'tap water quality', 'what does click mean', 'press conference today']) {
    expect(parseTapCommand(p)).toBeNull();
  }
});

const items = ['Asha', 'Kids', 'Add Profile', 'Amma', 'Search'].map((label, i) => ({ index: i + 1, label }));
test('finds what was named, even slightly misheard', () => {
  const hit = (t: string) => {
    const f = findOnScreen(t, items);
    return f && 'item' in f ? f.item.label : f;
  };
  expect(hit('asha profile')).toBe('Asha');
  expect(hit('ashaa profile')).toBe('Asha');
  expect(hit('add profile')).toBe('Add Profile');
  expect(hit('settings')).toBeNull();
  expect(findOnScreen('play', [{ index: 1, label: 'Play now' }, { index: 2, label: 'Play trailer' }])).toEqual({
    choices: ['Play now', 'Play trailer'],
  });
});

test('never taps what spends, sends, deletes or allows', () => {
  for (const l of ['Pay ₹499', 'Buy now', 'Send', 'Delete', 'Allow', 'Place order', '₹199', 'Uninstall', 'Log out']) {
    expect(isRiskyTap(l)).toBe(true);
  }
  for (const l of ['Asha', 'Search', 'Play', 'Home', 'Next']) expect(isRiskyTap(l)).toBe(false);
});
