import { findOnScreen, isRiskyTap, listedChoices, parseScreenQuestion, parseTapCommand, tapChoices } from '../src/agent/TapCommand';
import { isFollowOn } from '../src/agent/FollowOn';
import { parseLinkedCommand } from '../src/mesh/LinkedDevices';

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

test('scroll some more means scroll down', () => {
  expect(parseTapCommand('Scroll some more')).toMatchObject({ kind: 'scroll', direction: 'down' });
  expect(parseTapCommand('scroll up')).toMatchObject({ kind: 'scroll', direction: 'up' });
});

test('opens an app and taps in one sentence', () => {
  const want = { kind: 'tap', target: 'asha profile', app: 'netflix' };
  for (const p of ['open netflix and click asha profile', 'Open netflix, click asha profile', 'open netflix and then click on the asha profile', 'open netflix select asha profile', 'open the netflix app and tap asha profile in netflix']) {
    expect(parseTapCommand(p)).toEqual(want);
  }
  expect(parseTapCommand('open netflix')).toBeNull();
  expect(isFollowOn('open netflix and click asha profile')).toBe(false);
  const devices = [{ id: 't', name: 'My Tab', url: 'x', control: true }];
  for (const p of ['Open Netflix in tab and click asha profile', 'open netflix in my tab click asha profile', 'Open Netflix and click asha profile in tab']) {
    const c = parseLinkedCommand(p, devices)?.command;
    expect(c?.kind).toBe('forward_prompt');
    expect(parseTapCommand(c?.kind === 'forward_prompt' ? c.prompt : '')).toMatchObject({ target: 'asha profile', app: expect.stringMatching(/^netflix$/i) });
  }
});

test('asks what can be tapped', () => {
  for (const p of ['What profiles available', 'which profiles are there?', 'what can I click', 'show me the profiles', 'what options are on the screen', 'what are the profiles available', 'can you tell me the profiles available there', "what's on the screen"]) {
    expect(parseScreenQuestion(p)).toEqual({});
  }
  expect(parseScreenQuestion('What user profiles there in Netflix')).toEqual({ app: 'Netflix' });
  // Clear enough only right after using the tablet.
  for (const p of ['what profiles', 'how many profiles', 'which users', 'list the movies', 'who are the users']) {
    expect(parseScreenQuestion(p)).toBeNull();
    expect(parseScreenQuestion(p, true)).toEqual({});
  }
  expect(parseScreenQuestion('what profiles in netflix', true)).toEqual({ app: 'netflix' });
  for (const p of ['what movies should I watch', 'show my profile', 'what is available', 'which phone is best', 'what options do I have for dinner', 'what is the weather', 'show my messages', 'who is the prime minister', 'tell me about new movies', 'is it going to rain', 'what apps are installed']) {
    expect(parseScreenQuestion(p, true)).toBeNull();
  }
  const tab = [{ id: 't', name: 'My Tab', url: 'x', control: true }];
  expect(parseLinkedCommand('what profiles are there in tab', tab)?.command).toEqual({ kind: 'forward_prompt', prompt: 'what profiles are there' });
  const b = (label: string, clickable = true) => ({ label, clickable, editable: false });
  const names = tapChoices([b('Asha'), b('Asha'), b('Kids'), b('Add Profile'), b('Navigate up'), b('Who is watching?', false)]);
  expect(names).toEqual(['Asha', 'Kids', 'Add Profile']);
  expect(listedChoices('You can tap these in **Netflix**:\n\n• Asha\n• Buy plan\n\nSay "click"')).toEqual(['Asha']);
});
