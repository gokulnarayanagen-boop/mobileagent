import { clockMinutes, parseRule, ruleIdeas, ruleLast, RuleStore, sayClock } from '../src/day/rules';
import type { Rule } from '../src/native/DayNative';

const said = (text: string) => {
  const r = parseRule(text);
  return r.rule ? `When ${r.rule.whenSays}, ${r.rule.say}` : r.problem;
};

describe('a sentence becomes a rule', () => {
  test.each([
    ['When Amma messages and I do not look for 10 minutes, ring loudly', 'When Amma messages and I do not look for 10 minutes, ring loudly'],
    ["if amma texts me and i don't reply in half an hour then ring", 'When Amma messages and I do not look for 30 minutes, ring loudly'],
    ["If I don't answer Priya in 20 mins, tell me", 'When Priya messages and I do not look for 20 minutes, tell me'],
    ['when I charge after 11 PM, turn on Do Not Disturb', 'When I charge after 11 pm, turn on Do Not Disturb'],
    ['when i plug in the charger after 11 turn on dnd', 'When I charge after 11 pm, turn on Do Not Disturb'],
    ['When a payment is over ₹2,000, ask if it was me', 'When a payment is over ₹2,000, ask if it was me'],
    ['if I spend more than 2k ask me if it was me', 'When a payment is over ₹2,000, ask if it was me'],
    ['When my alarm rings, read me the morning brief', 'When I stop my alarm, read me my day'],
    ['when i wake up tell me my plans', 'When I stop my alarm, read me my day'],
    ['When I plug in headphones, play lofi', 'When I plug in headphones, play lofi'],
    ['play my gym songs when I connect my earbuds', 'When I plug in headphones, play gym songs'],
    ['When it is 10 PM, turn on silent', 'When it is 10 pm, turn on silent'],
    ['turn on silent at 10 pm', 'When it is 10 pm, turn on silent'],
    ['Every night at 11 put my phone on silent', 'When it is 11 pm, turn on silent'],
    ['at 7 am on weekdays turn off silent', 'When it is 7 am on weekdays, turn the ringer on'],
    ['every Sunday at 9:30 am, tell me to call Amma', 'When it is 9:30 am on Sunday, tell me “Call Amma”'],
    ['when the battery is below 20%, tell me to charge', 'When the battery is below 20%, tell me “Charge”'],
    ['if battery is low then say charge me', 'When the battery is below 15%, say “Charge me”'],
    ['when a message says urgent, ring loudly', 'When a message says “urgent”, ring loudly'],
    ['when I get a message from Ravi, read it out', 'When Ravi messages, read it out'],
    ['When Ravi messages me read it out loud', 'When Ravi messages, read it out'],
    ['when boss says meeting, ring', 'When Boss says “meeting”, ring loudly'],
    ['when I connect my earphones set the volume to 40%', 'When I plug in headphones, set the volume to 40%'],
    ['when I start charging, open the clock app', 'When I charge my phone, open Clock'],
    ['When it is midnight, turn on dnd', 'When it is midnight, turn on Do Not Disturb'],
  ])('%s', (text, want) => {
    expect(said(text)).toBe(want);
  });
  test.each([
    ['when Amma messages, reply that I am busy', 'never'],
    ['if Ravi texts send him ₹500', 'never'],
    ['when it is 9 pm call Amma', 'never'],
    ['buy milk', 'form'],
    ['when it rains, tell me', 'when'],
    ['when Amma messages, dance', 'then'],
    ['when I charge, ask if it was me', 'then'],
  ])('refused: %s', (text, want) => {
    expect(said(text)).toBe(want);
  });
  test('clock times', () => {
    expect(['10 pm', '7:30 am', '12 am', '12 pm', '10 at night', '6 in the evening', 'noon', '22:15', '25'].map(clockMinutes)).toEqual([1320, 450, 0, 720, 1320, 1080, 720, 1335, null]);
    expect(['22:00', '07:30', '00:00', '12:00', '00:30'].map(sayClock)).toEqual(['10 pm', '7:30 am', 'midnight', 'noon', '12:30 am']);
  });
});

describe('the list', () => {
  const now = new Date(2026, 11, 22, 9, 0).getTime();
  const rule = (id: string): Rule => ({ id, on: true, ...parseRule('when it is 10 PM, turn on silent').rule! });
  test('says when it last helped', () => {
    expect(ruleLast(rule('r1'), undefined, now)).toBe('Not needed yet');
    expect(ruleLast(rule(`r${now - 5000}`), undefined, now)).toBe('Just added');
    expect(ruleLast({ ...rule('r1'), on: false }, { at: now, count: 1 }, now)).toBe('Off');
    expect(ruleLast(rule('r1'), { at: new Date(2026, 11, 21, 23, 20).getTime(), count: 1 }, now)).toBe('Last night, 11:20');
    expect(ruleLast(rule('r1'), { at: new Date(2026, 11, 20, 9, 5).getTime(), count: 3 }, now)).toBe('On Sunday, 9:05 am, 3 times in all');
  });
  test('ideas leave out what is there already', () => {
    expect(ruleIdeas([], 'Amma')[0].whenSays).toBe('Amma messages and I do not look for 10 minutes');
    const have = [{ id: 'r1', on: true, ...ruleIdeas([])[0] }];
    expect(ruleIdeas(have).some(d => d.when.type === 'charging')).toBe(false);
  });
  test('adding the same one twice turns it on again', async () => {
    RuleStore.reset();
    const d = parseRule('when it is 10 PM, turn on silent').rule!;
    await RuleStore.add(d);
    await RuleStore.turn(RuleStore.get().rules[0].id, false);
    await RuleStore.add(d);
    expect(RuleStore.get().rules.map(r => r.on)).toEqual([true]);
  });
});
