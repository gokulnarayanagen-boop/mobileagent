import type { WidgetTap } from '../src/native/DayNative';

const mockTaps: { list: WidgetTap[] } = { list: [] };
jest.mock('lucide-react-native', () => new Proxy({}, { get: (_t, p) => (p === '__esModule' ? true : () => null) }));
jest.mock('../src/native/DayNative', () => ({ DayNative: { widgetTaps: async () => mockTaps.list } }));

import { LoanStore } from '../src/day/loans';
import type { Day } from '../src/day/DayStore';
import type { PlanLine } from '../src/day/dayPlan';
import { SafeSpend } from '../src/day/safeSpend';
import { midnight, spendDays } from '../src/day/spending';
import { waitingPeople } from '../src/day/waiting';
import { takeTaps, widgetDay } from '../src/day/widget';
import { nextDay, PlansStore } from '../src/plans/PlansStore';
import { TodoStore } from '../src/plans/TodoStore';
import { personOf, placeFor } from '../src/ui/day/DayShell';

const NOW = new Date(2026, 11, 23, 17, 20).getTime();
const HOUR = 3600000;
const line = (what: string, more: Partial<PlanLine> = {}): PlanLine => ({ id: what, kind: 'todo', time: '6 pm', what, from: '', at: midnight(NOW) + 18 * HOUR, timed: true, done: false, ...more });
const spent = (amount: number) => [{ id: 'a', amount, merchant: 'Swiggy', timestamp: NOW - HOUR, kind: 'debit', currency: '₹', category: 'food' }] as never[];
const dayOf = (more: Partial<Day>): Day => ({ ready: true, now: NOW, since: midnight(NOW, -60), waiting: [], bills: [], plans: [], tomorrow: [], ahead: [], week: spendDays([], new Set(), 7, NOW), month: spendDays([], new Set(), 23, NOW), ...more } as unknown as Day);
const extra = { hidden: [], gone: [], show: { names: true, money: true } };

beforeAll(() => {
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
});
beforeEach(() => {
  mockTaps.list = [];
  LoanStore.reset();
  SafeSpend.reset();
  TodoStore.reset();
  jest.spyOn(PlansStore, 'add').mockImplementation(async i => ({ item: { id: `ring_${i.title}`, title: i.title, dueAt: i.dueAt, createdAt: NOW, repeat: 'none' }, exact: true }));
  jest.spyOn(PlansStore, 'update').mockResolvedValue(undefined);
  jest.spyOn(PlansStore, 'remove').mockResolvedValue(undefined);
});
afterEach(() => jest.restoreAllMocks());

test('the day goes to the widget, without what is done and without any message', () => {
  const d = widgetDay(dayOf({
    plans: [line('Gym', { reminderId: 'r1' }), line('Old', { done: true }), line('Stand-up', { kind: 'event' }), line('Meeting with Priya')],
    ahead: [line('Dentist', { at: midnight(NOW, 1) + 10 * HOUR })],
    waiting: [{ id: 'SMS:asa', name: 'Asha', says: 'Did you send it?', at: NOW - HOUR, app: 'SMS', count: 1 }, { id: 'WhatsApp:ravi', name: 'Ravi', says: 'Lunch?', at: NOW, app: 'WhatsApp', count: 1 }],
  }), extra);
  expect(d.plans.map(p => [p.what, p.reminderId, p.passes])).toEqual([['Gym', 'r1', undefined], ['Stand-up', undefined, true], ['Meeting with Priya', undefined, true], ['Dentist', undefined, undefined]]);
  expect(d.sms).toEqual([{ name: 'Asha', at: NOW - HOUR }]);
  expect(JSON.stringify(d)).not.toMatch(/send it|Lunch/);
});

test('money: what is left only with a limit', async () => {
  const day = dayOf({ week: spendDays(spent(640), new Set(), 7, NOW), month: spendDays(spent(640), new Set(), 23, NOW) });
  expect(widgetDay(day, extra).money).toEqual({ spent: '₹640', any: true });
  await SafeSpend.set(9640);
  // ₹9,000 left and nine days with today: ₹1,071 a day, ₹640 of it gone.
  expect(widgetDay(day, extra).money).toEqual({ spent: '₹640', any: true, left: '₹431', share: 60 });
});

test('money owed that comes up soon, not all of it', async () => {
  await LoanStore.add({ dir: 'lent', who: 'Ravi', amount: 500, backBy: midnight(NOW, 2) }, NOW);
  await LoanStore.add({ dir: 'lent', who: 'Kiran', amount: 200, backBy: null }, NOW);
  await LoanStore.add({ dir: 'borrowed', who: 'Asha', amount: 100, backBy: midnight(NOW, 20) }, NOW);
  expect(widgetDay(dayOf({}), extra).owed).toEqual([{ who: 'Ravi', dir: 'lent', line: 'Ravi owes you ₹500', sum: '₹500', due: midnight(NOW, 2) }]);
});

test('what was tapped there is done here', async () => {
  const [milk, call] = await TodoStore.addAll([{ text: 'Buy milk', day: midnight(NOW) }, { text: 'Call the bank', day: midnight(NOW), dueAt: NOW + HOUR }] as never);
  await LoanStore.add({ dir: 'lent', who: 'Ravi', amount: 500, backBy: midnight(NOW) }, NOW);
  mockTaps.list = [
    { id: '1', act: 'done', kind: 'todo', key: milk.id },
    { id: '2', act: 'later', kind: 'todo', key: call.id, to: NOW + 2 * HOUR },
    { id: '3', act: 'back', kind: 'owed', key: 'lent Ravi', who: 'Ravi', dir: 'lent' },
    { id: '4', act: 'done', kind: 'bill', key: 'bill_power' },
    { id: '5', act: 'done', kind: 'reminder', key: 'rem_1' },
    { id: '6', act: 'done', kind: 'todo', key: 'gone' },
  ];
  const tick = jest.fn(async () => undefined);
  expect(await takeTaps(tick)).toEqual(['1', '2', '3', '4', '5', '6']);
  expect(TodoStore.all().map(t => [t.text, !!t.doneAt, t.dueAt])).toEqual([['Buy milk', true, undefined], ['Call the bank', false, NOW + 2 * HOUR]]);
  expect(LoanStore.open()).toEqual([]);
  expect(tick.mock.calls).toEqual([['bill_power', true]]);
});

test('an alarm moved on the widget is not set a second time', async () => {
  const [bank, pill] = await TodoStore.addAll([{ text: 'Call the bank', day: midnight(NOW), dueAt: NOW + HOUR }, { text: 'Take medicine', day: midnight(NOW), dueAt: NOW + 3 * HOUR, repeat: 'daily' }] as never);
  // Dex was closed: its alarms are known only once they are read. The widget has made one for this evening's medicine.
  const kept = [{ id: bank.reminderId, repeat: 'none' }, { id: pill.reminderId, repeat: 'daily' }, { id: `${pill.reminderId}_later`, repeat: 'none' }] as never[];
  let read = false;
  jest.spyOn(PlansStore, 'refresh').mockImplementation(async () => { read = true; return kept; });
  jest.spyOn(PlansStore, 'find').mockImplementation(id => (read ? kept.find((r: { id: string }) => r.id === id) : undefined));
  const update = jest.spyOn(PlansStore, 'update').mockImplementation(async (id, patch) => ({ ...PlansStore.find(id)!, ...patch }));
  const add = jest.spyOn(PlansStore, 'add').mockClear();
  mockTaps.list = [{ id: '1', act: 'later', kind: 'todo', key: bank.id, to: NOW + 2 * HOUR }, { id: '2', act: 'later', kind: 'todo', key: pill.id, to: NOW + 4 * HOUR }];
  await takeTaps(async () => undefined);
  expect(add).not.toHaveBeenCalled();
  expect(update.mock.calls.map(c => [c[0], c[1].dueAt])).toEqual([[bank.reminderId, NOW + 2 * HOUR], [`${pill.reminderId}_later`, NOW + 4 * HOUR]]);
  expect(TodoStore.all().map(t => t.reminderId)).toEqual([bank.reminderId, `${pill.reminderId}_later`]);
});

test('a reminder that repeats is done for today, not for good', async () => {
  const nine = midnight(NOW) + 9 * HOUR;
  expect(nextDay({ dueAt: nine, repeat: 'daily' }, NOW)).toBe(midnight(NOW, 1) + 9 * HOUR);
  // Rang already, so it is on its next day: it stays there.
  expect(nextDay({ dueAt: midnight(NOW, 1) + 9 * HOUR, repeat: 'daily' }, NOW)).toBe(midnight(NOW, 1) + 9 * HOUR);
  const friday = midnight(NOW, 2) + 9 * HOUR;
  expect(new Date(nextDay({ dueAt: friday, repeat: 'weekdays' }, friday)!).getDay()).toBe(1);
  expect(nextDay({ dueAt: nine, repeat: 'weekly' }, NOW)).toBe(midnight(NOW, 7) + 9 * HOUR);
  expect(nextDay({ dueAt: nine, repeat: 'none' }, NOW)).toBeNull();
});

test('the buttons open the right place', () => {
  expect(placeFor('people:Asha Rao')).toEqual({ tab: 'people', pages: [], person: 'Asha Rao' });
  expect(placeFor('money:bill')).toEqual({ tab: 'money', pages: [], act: { do: 'bill' } });
  expect(placeFor('plans:add')).toEqual({ tab: 'plans', pages: [], act: { do: 'add' } });
  expect([placeFor('plans:bill'), placeFor('you:add'), placeFor('people:')]).toEqual([null, null, null]);
  expect(placeFor('people')).toEqual({ tab: 'people', pages: [] });
  const waiting = [{ id: 'WhatsApp:asa', name: 'Asha', says: '', at: 1, app: 'WhatsApp', count: 1 }];
  expect([personOf(waiting, 'asha'), personOf(waiting, 'WhatsApp:asa'), personOf(waiting, undefined)]).toEqual(['WhatsApp:asa', 'WhatsApp:asa', undefined]);
});

test('two people with names in Telugu are two people', () => {
  const chat = (title: string) => ({ key: title, packageName: 'com.whatsapp', appName: 'WhatsApp', title, text: 'హలో', timestamp: NOW - 1000, canReply: true }) as never;
  expect(waitingPeople([chat('రవి'), chat('అమ్మ')], [], { now: NOW }).map(p => p.name)).toEqual(['రవి', 'అమ్మ']);
  expect(waitingPeople([chat('రవి'), chat('అమ్మ')], [], { now: NOW, hidden: ['రవి'] }).map(p => p.name)).toEqual(['అమ్మ']);
});
