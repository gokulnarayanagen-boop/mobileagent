import { parseToolCalls } from '../src/tools/ToolRegistry';
import { checkToolArgs, fitResult } from '../src/tools/ToolArgs';
import { mayBeCall } from '../src/tools/ToolCalls';

const calls = (t: string) => parseToolCalls(t).calls;

describe('actions a small model writes slightly wrong', () => {
  test('two calls run together, as seen on the phone', () => {
    const got = parseToolCalls(
      '{"name":"open_app","arguments":{"query":"Netflix"}}}>{"name":"perform_ui_action","arguments":{"action":"click","elementIndex":1,"text":"Gokul"}}',
    );
    expect(got.calls.map(c => c.name)).toEqual(['open_app', 'perform_ui_action']);
    expect(got.cleanText).toBe('');
  });
  test.each([
    ['parameters for arguments', '<tool_call>{"name":"open_app","parameters":{"query":"YouTube"}}</tool_call>'],
    ['no closing tag', '<tool_call>{"name":"open_app","arguments":{"query":"YouTube"}}'],
    ['a missing brace', '<tool_call>{"name":"open_app","arguments":{"query":"YouTube"}</tool_call>'],
    ['one brace too many', '<tool_call>{"name":"open_app","arguments":{"query":"YouTube"}}}</tool_call>'],
    ['single quotes', "<tool_call>{'name':'open_app','arguments':{'query':'YouTube'}}</tool_call>"],
    ['a trailing comma', '<tool_call>{"name":"open_app","arguments":{"query":"YouTube",},}</tool_call>'],
    ['bare keys', '<tool_call>{name:"open_app",arguments:{query:"YouTube"}}</tool_call>'],
    ['another name for it', '<tool_call>{"name":"launch_app","arguments":{"query":"YouTube"}}</tool_call>'],
    ['a spelling slip', '<tool_call>{"name":"open_apps","arguments":{"query":"YouTube"}}</tool_call>'],
    ['arguments beside the name', '<tool_call>{"name":"open_app","query":"YouTube"}</tool_call>'],
    ['the name as the key', '<tool_call>{"open_app":{"query":"YouTube"}}</tool_call>'],
    ['arguments in quotes', '<tool_call>{"name":"open_app","arguments":"{\\"query\\":\\"YouTube\\"}"}</tool_call>'],
    ['a list', '<tool_call>[{"name":"open_app","arguments":{"query":"YouTube"}}]</tool_call>'],
    ['a function', '{"type":"function","function":{"name":"open_app","arguments":{"query":"YouTube"}}}'],
    ['python style', 'open_app(query="YouTube")'],
  ])('%s', (_what, text) => {
    expect(calls(text)).toEqual([{ name: 'open_app', arguments: { query: 'YouTube' } }]);
  });
  test('the same call twice runs once', () => {
    const one = '<tool_call>{"name":"set_flashlight","arguments":{"enabled":true}}</tool_call>';
    expect(calls(one + one)).toHaveLength(1);
    expect(parseToolCalls(one, [{ name: 'set_flashlight', arguments: { enabled: true } }]).calls).toHaveLength(1);
  });
  test('an action Dex does not have, and one that cannot be read, are reported', () => {
    expect(parseToolCalls('<tool_call>{"name":"book_flight","arguments":{"to":"Goa"}}</tool_call>')).toMatchObject({ calls: [], unknown: ['book_flight'], cleanText: '' });
    expect(parseToolCalls('<tool_call>{"name": open the</tool_call>')).toMatchObject({ calls: [], broken: true, cleanText: '' });
  });
});

describe('what the model filled in is checked', () => {
  const now = new Date(2026, 11, 9, 10, 0);
  const args = (n: string, a: Record<string, unknown>, said = '') => {
    const r = checkToolArgs(n, a, said, now);
    return 'args' in r ? r.args : r.ask;
  };
  test('nothing is made up: a missing part becomes a question', () => {
    expect(args('set_alarm', {})).toBe('What time should I set the alarm for?');
    expect(args('set_timer', {})).toBe('How long should the timer be?');
    expect(args('set_volume', { stream: 'media' })).toMatch(/^What volume/);
    expect(args('send_sms', { recipient: 'Amma' })).toBe('What should I say to Amma?');
    expect(args('send_sms', { message: 'hi' })).toBe('Who should I send it to?');
    expect(args('make_call', { recipient: 'contact name' })).toBe('Who should I call?');
    expect(args('set_flashlight', {})).toMatch(/on or off/);
    expect(args('save_contact', { name: 'Rahul' })).toBe("What is Rahul's number?");
  });
  test('written its own way, still understood', () => {
    expect(args('set_volume', { percent: '50%' })).toMatchObject({ percent: 50, stream: 'media' });
    expect(args('set_timer', { minutes: 10 })).toMatchObject({ seconds: 600 });
    expect(args('set_timer', { duration: '1 hour 30 minutes' })).toMatchObject({ seconds: 5400 });
    expect(args('set_alarm', { time: '6:30 PM' })).toMatchObject({ hour: 18, minute: 30 });
    expect(args('open_app', { app_name: 'YouTube' })).toMatchObject({ query: 'YouTube' });
    expect(args('set_flashlight', {}, 'switch the torch off')).toMatchObject({ enabled: false });
    expect(args('perform_ui_action', { action: 'tap', label: 'Gokul' })).toMatchObject({ action: 'click', text: 'Gokul' });
  });
  test("the user's own words win over the model's", () => {
    expect(args('set_alarm', { hour: 6, minute: 0 }, 'put an alarm for half past six in the evening')).toMatchObject({ hour: 18, minute: 30 });
    expect(args('set_timer', { seconds: 60 }, 'timer for 20 minutes please')).toMatchObject({ seconds: 1200 });
  });
});

test('long results stay readable', () => {
  const big = Array.from({ length: 40 }, (_, i) => ({ sender: `Person ${i}`, text: 'word '.repeat(200) }));
  const t = fitResult(big, 1400);
  expect(t.length).toBeLessThanOrEqual(1400);
  expect(() => JSON.parse(t)).not.toThrow();
  expect(t).toContain('more');
  expect(fitResult({ a: 1 }, 100)).toBe('{"a":1}');
});

describe('more ways a small model writes a call', () => {
  const calls = (t: string) => parseToolCalls(t).calls;
  test('with a word or a sign in front', () => {
    const on = [{ name: 'set_dnd', arguments: { enabled: true } }];
    expect(calls('call: set_dnd(enabled: true)')).toEqual(on);
    expect(calls('>{"name":"set_dnd","arguments":{"enabled":true}}')).toEqual(on);
    expect(calls('Call {"name":"set_dnd","arguments":{"enabled":true}}')).toEqual(on);
    expect(calls('flashlight, enabled: true')).toEqual([{ name: 'set_flashlight', arguments: { enabled: true } }]);
    expect(parseToolCalls('>{"name":"set_dnd","arguments":{"enabled":true}}').cleanText).toBe('');
  });
  test('something that does not exist is named, not shown', () => {
    expect(parseToolCalls('call: find_nearby_atms()')).toEqual({ cleanText: '', calls: [], unknown: ['find_nearby_atms'] });
  });
  test('ordinary sentences are left alone', () => {
    for (const t of ['Call Amma first, then book the cab.', 'Alarm, clock: both work.', 'Timer: 5 minutes is enough for eggs.', 'Use salt, pepper and lemon.']) {
      expect(parseToolCalls(t)).toEqual({ cleanText: t, calls: [] });
    }
  });
  test('held back only while it may still be a call', () => {
    for (const t of ['', '<tool', '{"na', 'call: set_d', 'set_dnd(', 'Call']) expect(mayBeCall(t)).toBe(true);
    for (const t of ['Call Amma', 'Sure, here', 'The set', '[Dex](https://a.b)']) expect(mayBeCall(t)).toBe(false);
  });
});

test('the word they used wins over what the model picked', () => {
  expect(checkToolArgs('control_media', { action: 'play' }, 'skip this one, I do not like it')).toEqual({ args: { action: 'next' } });
  expect(checkToolArgs('get_calendar_events', {}, 'have I got anything on tomorrow')).toEqual({ args: { range: 'tomorrow' } });
  expect(checkToolArgs('get_expense_summary', { period: 'today' }, 'what did I spend this week')).toEqual({ args: { period: 'week' } });
});
