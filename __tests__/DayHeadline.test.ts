import { dayTime, leftOver, planLines, wakeFor } from '../src/day/dayPlan';
import { dayHeadline, eveningHeadline, plainText, speakingSeconds, spokenDay, type DayFacts } from '../src/day/headline';
import { midnight } from '../src/day/spending';
import type { WaitingPerson } from '../src/day/waiting';
import { takesPlace } from '../src/plans/TodoStore';

const NOW = new Date(2026, 11, 22, 7, 40).getTime();
const TODAY = midnight(NOW);
const at = (h: number, m = 0) => TODAY + h * 3600000 + m * 60000;
const person = (name: string, says = 'Call me'): WaitingPerson => ({ id: name, name, says, at: NOW - 7200000, app: 'WhatsApp', count: 1 });
const event = (title: string, when: number) => ({ id: title, kind: 'event' as const, title, at: when, timeLabel: 'x', sub: '30 min' });
const bill = (days = 0) => ({ id: 'b', name: 'Power bill', amount: 1240, dueDay: midnight(NOW, days), ends: false });
const plans = (...events: Array<ReturnType<typeof event>>) => planLines({ agenda: events, todos: [], bills: [] }, TODAY, NOW);
const facts = (f: Partial<DayFacts> = {}): DayFacts => ({ now: NOW, waiting: [], bills: [], plans: [], ...f });
const say = (f: Partial<DayFacts>) => plainText(dayHeadline(facts(f)));

describe('the sentence Today opens with', () => {
  test('all three', () => {
    const pieces = dayHeadline(facts({ waiting: ['Amma', 'Ravi', 'Priya'].map(n => person(n)), bills: [bill()], plans: plans(event('Call with Priya', at(11)), event('Gym', at(18))) }));
    expect(plainText(pieces)).toBe('Morning. Three people are waiting, the power bill is due today and your first call is at 11.');
    expect(pieces.filter(p => p.to).map(p => [p.text, p.to])).toEqual([['Three people', 'people'], ['power bill', 'money'], ['at 11', 'plans']]);
  });
  test.each<[Partial<DayFacts>, string]>([
    [{}, 'Morning. No one is waiting and nothing is planned.'],
    [{ firstDay: true, plans: plans(event('Call with Priya', at(11))) }, 'Morning. No one is waiting yet and your first call is at 11.'],
    [{ waiting: [person('Amma Home')] }, 'Morning. Amma is waiting.'],
    [{ waiting: [person('Amma'), person('Ravi Kumar')], bills: [bill(1)] }, 'Morning. Amma and Ravi are waiting and the power bill is due tomorrow.'],
    [{ plans: plans(event('Gym', at(18))) }, 'Morning. No one is waiting and gym is at 6 pm.'],
    [{ plans: plans(event('Dentist', at(15, 30))) }, 'Morning. No one is waiting and dentist is at 3:30.'],
    [{ now: at(9, 57), plans: plans(event('Call the bank', at(10, 30) + 12 * 3600000)) }, 'Morning. No one is waiting and your first call is at 10:30 pm.'],
    [{ now: at(15), plans: plans(event('Standup', at(10)), event('Team meeting', at(16, 30))) }, 'Afternoon. No one is waiting and your next meeting is at 4:30.'],
    [{ now: at(20), bills: [bill()] }, 'Evening. No one is waiting and the power bill is due tonight.'],
  ])('%#', (f, text) => {
    expect(say(f)).toBe(text);
  });
  test('things to do without a time are counted', () => {
    const todos = ['Buy milk', 'Book tickets'].map((text, i) => ({ id: `t${i}`, text, day: TODAY, createdAt: NOW }));
    expect(say({ plans: planLines({ agenda: [], todos, bills: [] }, TODAY, NOW) })).toBe('Morning. No one is waiting and two things are left to do.');
  });
});

test('the evening one', () => {
  const lines = ['a', 'b', 'c', 'd'].map((id, i) => ({ id, kind: 'todo' as const, time: 'Any time', what: id, from: '', at: i, timed: false, done: i < 3 }));
  expect(plainText(eveningHeadline(facts({ now: at(21), plans: lines })))).toBe('Good work. No one is waiting and you finished three of four.');
  expect(plainText(eveningHeadline(facts({ now: at(21), waiting: [person('Amma')], plans: lines.map(l => ({ ...l, done: true })) })))).toBe('Evening. Amma is still waiting and you finished all four things.');
  expect(plainText(eveningHeadline(facts({ now: at(21), plans: [{ ...lines[0], done: false }] })))).toBe('Evening. No one is waiting and one thing is left over.');
  expect(plainText(eveningHeadline(facts({ now: at(21), plans: lines.map(l => ({ ...l, done: false })) })))).toBe('Evening. No one is waiting and four things are left over.');
});

test('a meeting that took place is not left over, and one still to come is not either', () => {
  const todo = (id: string, text: string, h?: number) => ({ id, text, day: TODAY, createdAt: TODAY, ...(h ? { dueAt: at(h) } : null) });
  const reminder = (title: string, h: number) => ({ id: title, kind: 'reminder' as const, title, at: at(h), timeLabel: 'x', sub: 'Reminder' });
  const now = at(21);
  const lines = planLines({
    agenda: [event('Call with Priya', at(11)), { ...event('Diwali', TODAY), timeLabel: 'All day' }, reminder('Call the bank', 17), reminder('Dentist appointment', 16), reminder('Take medicine', 22)],
    todos: [todo('t1', 'Meeting with Ravi', 9), todo('t2', 'Buy milk')],
    bills: [bill()],
  }, TODAY, now);
  expect(leftOver(lines, now).map(l => l.what)).toEqual(['Call the bank', 'Buy milk']);
  expect(plainText(eveningHeadline(facts({ now, bills: [bill()], plans: lines })))).toBe('Good work. No one is waiting, the power bill is due tonight and you finished three of five.');
  expect(spokenDay(facts({ now, plans: lines }), true)).toMatch(/Left over: Call the bank, Buy milk\. Still tonight: Take medicine at 10 pm\./);
});

test('what Dex does by itself is marked', () => {
  const job = { id: 'j', kind: 'reminder' as const, title: 'Tell me the weather', at: at(18), timeLabel: 'x', sub: 'Reminder', job: true };
  expect(planLines({ agenda: [job], todos: [], bills: [] }, TODAY, NOW)[0]).toMatchObject({ job: true, from: 'Dex does this' });
});

test.each([
  ['Meeting with Priya', true], ['Team meeting', true], ["Doctor's appointment", true], ['Lunch with Ravi', true], ['Flight to Chennai', true],
  ['Buy milk', false], ['Book flight', false], ['Cancel appointment', false], ['Call the bank', false], ['Prepare for the interview', false], ['Order lunch', false],
])('"%s" takes place at its time: %s', (text, want) => expect(takesPlace(text)).toBe(want));

describe('the day as lines', () => {
  test('in order, untimed last, a to-do with a reminder once', () => {
    const todos = [
      { id: 't1', text: 'Buy milk', day: TODAY, createdAt: TODAY - 3 * 3600000, fromVoice: true },
      { id: 't2', text: 'Book train tickets', day: TODAY - 86400000, createdAt: TODAY - 90000000 },
      { id: 't3', text: 'Gym', day: TODAY, createdAt: NOW, dueAt: at(18), reminderId: 'r1' },
    ];
    const reminder = { id: 'r1', kind: 'reminder' as const, title: 'Gym', at: at(18), timeLabel: '6:00 PM', sub: 'Reminder' };
    const got = planLines({ agenda: [reminder, event('Call with Priya', at(11))], todos, bills: [bill()] }, TODAY, NOW);
    expect(got.map(l => [l.time, l.what, l.from])).toEqual([
      ['11 am', 'Call with Priya', 'Calendar, 30 min'],
      ['6 pm', 'Gym', 'You added this'],
      ['Tonight', 'Power bill, ₹1,240', 'Found in your SMS'],
      ['Any time', 'Book train tickets', 'Left from yesterday'],
      ['Any time', 'Buy milk', 'You said this last night'],
    ]);
  });
});

test('said out loud', () => {
  const text = spokenDay(facts({ waiting: [person('Amma', 'Reached office? Call me once')], plans: plans(event('Call with Priya', at(11))), spentYesterday: 640, weather: { temp: 25.6, desc: 'clear' } }));
  expect(text).toBe('Good morning. Amma is waiting and your first call is at 11. It is 26 degrees, clear. Amma, on WhatsApp, 2 hours ago: Reached office? Call me once. Your day: Call with Priya at 11 am. Yesterday you spent ₹640.');
  expect(speakingSeconds(text)).toBe(15);
});

test('the wake-up offer: two hours before the first thing, never in the middle of the night', () => {
  const wake = (h: number, m = 0) => {
    const at = wakeFor(new Date(2026, 11, 24, h, m).getTime());
    return at === null ? null : dayTime(at);
  };
  expect([6, 7, 8, 9, 10, 11].map(h => wake(h))).toEqual(['5:30 am', '5:30 am', '6 am', '7 am', '8 am', '8 am']);
  expect(wake(9, 30)).toBe('7:30 am');
  expect([wake(5), wake(12), wake(18)]).toEqual([null, null, null]);
});
