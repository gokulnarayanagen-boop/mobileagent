/** The page where payments wait for a yes or no, tapped through as a person would. */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { ExpenseExclusions } from '../src/agent/ExpenseExclusions';
import { DayStore, type Day } from '../src/day/DayStore';
import { PaymentChoices, sortPayments } from '../src/day/payments';
import type { SmsMessageInfo } from '../src/native/DeviceAgent';
import { CheckScreen } from '../src/ui/day/CheckScreen';
import { MoneyScreen } from '../src/ui/day/MoneyScreen';
import { spendDays } from '../src/day/spending';

const mockKept: Record<string, string> = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true, default: { getItem: async (k: string) => mockKept[k] ?? null, setItem: async (k: string, v: string) => void (mockKept[k] = v) },
}));
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null }));
jest.mock('lucide-react-native', () => new Proxy({}, { get: (_t, p) => (p === '__esModule' ? true : () => null) }));

const NOW = new Date().setHours(12, 0, 0, 0);
const sms = (id: string, body: string, mins: number): SmsMessageInfo => ({ id, address: 'VM-HDFCBK', contactName: '', body, timestamp: NOW - mins * 60000, isInbox: true });
const MESSAGES = [
  sms('a', 'Rs.900.00 debited from A/c XX1234 to LOTUS IMPEX on 23-12-26.', 1),
  sms('b', 'USD 15.00 spent on Card XX4321 at NETFLIX on 23-12-26.', 2),
  sms('c', 'Rs.450.00 debited from A/c XX1234 to VPA swiggy@ybl. UPI Ref 100200300400.', 3),
];
const dayOf = async (): Promise<Day> => {
  const said = await PaymentChoices.load();
  const out = await ExpenseExclusions.load();
  const s = sortPayments(MESSAGES, said, out);
  const spent = [...s.counted, ...s.rejected];
  return { ...DayStore.get(), now: NOW, access: { sms: true, chats: true, calendar: true, money: true }, check: s.toCheck, askAll: said.askAll > 0, week: spendDays(spent, out, 7, NOW), month: spendDays(spent, out, 1, NOW) };
};

const labels = (r: TestRenderer.ReactTestRenderer) => r.root.findAll(x => typeof x.type === 'string' && !!x.props.accessibilityLabel).map(x => x.props.accessibilityLabel as string);
const words = (r: TestRenderer.ReactTestRenderer) => JSON.stringify(r.toJSON());
const tap = async (r: TestRenderer.ReactTestRenderer, label: string | RegExp) => {
  const hit = r.root.findAll(x => typeof x.props.onPress === 'function' && (typeof label === 'string' ? x.props.accessibilityLabel === label || x.props.label === label : label.test(x.props.accessibilityLabel ?? x.props.label ?? '')))[0];
  if (!hit) throw new Error(`Nothing to tap: ${label}. There is: ${labels(r).join(' | ')}`);
  await act(async () => {
    hit.props.onPress();
  });
};

let render: TestRenderer.ReactTestRenderer;
const show = async (Screen: typeof CheckScreen | typeof MoneyScreen) => {
  const Any = Screen as unknown as React.FC<Record<string, unknown>>;
  const el = async () => <Any data={await dayOf()} top={0} bottom={0} onClose={() => undefined} onPage={() => undefined} />;
  const first = await el();
  await act(async () => {
    render = TestRenderer.create(first);
  });
  return async () => {
    const next = await el();
    await act(async () => render.update(next));
  };
};

beforeEach(async () => {
  Object.keys(mockKept).forEach(k => delete mockKept[k]);
  PaymentChoices.reset();
  ExpenseExclusions.reset();
  jest.spyOn(DayStore, 'refresh').mockResolvedValue(undefined);
});
afterEach(async () => {
  await act(async () => render.unmount());
});

test('one at a time: count it with its kind, leave the next one out, undo that', async () => {
  const again = await show(CheckScreen);
  expect(words(render)).toContain('₹900 to Lotus Impex');
  expect(words(render)).toContain('Later, 1 more');
  await tap(render, 'More kinds');
  await tap(render, 'Housing & Rent');
  await tap(render, 'Count it');
  await again();
  expect(words(render)).toContain('Counted: ₹900 to Lotus Impex, Housing & Rent. Dex will remember.');
  expect((await PaymentChoices.load()).shops).toEqual({ 'lotus impex': 'Housing & Rent' });

  // Dollars: nothing to count until the rupees are written.
  expect(words(render)).toContain('USD 15 to Netflix');
  const count = () => render.root.findAll(x => x.props.text === 'Count it')[0];
  expect(count().props.disabled).toBe(true);
  await tap(render, 'Leave it out');
  await again();
  expect(words(render)).toContain('Nothing to check');
  expect([...(await ExpenseExclusions.load())]).toEqual(['b']);
  await tap(render, /^Undo/);
  await again();
  expect(words(render)).toContain('USD 15 to Netflix');
  await act(async () => render.root.findAll(x => x.props.accessibilityLabel === 'Amount in rupees')[0].props.onChangeText('1,290'));
  expect(count().props.disabled).toBe(false);
  await tap(render, 'Count it');
  await again();
  expect((await dayOf()).check).toEqual([]);
  expect((await dayOf()).week[6].total).toBe(900 + 1290 + 450);
});

test('"Later" puts it behind the others', async () => {
  await show(CheckScreen);
  expect(words(render)).toContain('₹900 to Lotus Impex');
  await tap(render, /^Later/);
  expect(words(render)).toContain('USD 15 to Netflix');
  await tap(render, /^Later/);
  expect(words(render)).toContain('₹900 to Lotus Impex');
});

test('Money says how many wait, and a payment opens to change its kind or leave it out', async () => {
  const again = await show(MoneyScreen);
  expect(labels(render)).toContain('2 payments to check. They count once you say yes. Open');
  await tap(render, /^Today/);
  await tap(render, /^Swiggy/);
  expect(words(render)).toContain('Dex remembers what you pick for');
  await tap(render, 'Groceries');
  await again();
  expect(labels(render).some(l => /^Swiggy.*, Groceries, ₹450$/.test(l))).toBe(true);
  await tap(render, /^Leave Swiggy.* out$/);
  await again();
  expect(words(render)).toContain('left out');
  expect((await dayOf()).week[6].total).toBe(0);
  await tap(render, /left out\. Show$/);
  await tap(render, /^Count Swiggy/);
  await again();
  expect((await dayOf()).week[6].total).toBe(450);
});
