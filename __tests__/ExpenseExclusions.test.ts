jest.mock('@react-native-async-storage/async-storage', () => {
  const store: Record<string, string> = {};
  return {
    getItem: jest.fn(async (k: string) => store[k] ?? null),
    setItem: jest.fn(async (k: string, v: string) => {
      store[k] = v;
    }),
  };
});
import { ExpenseExclusions } from '../src/agent/ExpenseExclusions';
import { buildExpenseSummarySurface } from '../src/agent/RealSurfaceBuilder';

test('"Not mine" is remembered, and "Show again" brings it back', async () => {
  await ExpenseExclusions.exclude('sms_1');
  await ExpenseExclusions.exclude('sms_2');
  ExpenseExclusions.reset(); // as after a restart
  expect([...(await ExpenseExclusions.load())]).toEqual(['sms_1', 'sms_2']);
  await ExpenseExclusions.includeAll(['sms_1']);
  ExpenseExclusions.reset();
  expect([...(await ExpenseExclusions.load())]).toEqual(['sms_2']);
});

test('the card offers "Not mine" on each transaction and "Show again" for hidden ones', () => {
  const tx = (id: string, merchant: string, amount: number) => ({
    id, kind: 'debit' as const, amount, currency: '₹', merchant, category: 'Transfers' as const, timestamp: 1,
  });
  const msgs = buildExpenseSummarySurface('s1', {
    period: 'month', periodLabel: 'This month', currency: '₹', totalSpent: 412, totalCredited: 0,
    debitCount: 1, creditCount: 0, byCategory: [], recent: [tx('a', 'Swiggy', 412)], hidden: [tx('b', 'Ravi', 1500)],
  });
  const json = JSON.stringify(msgs);
  expect(json).toContain('"actionLabel":"Not mine"');
  expect(json).toContain('"name":"expense_exclude"');
  expect(json).toContain('1 marked not mine');
  expect(json).toContain('"name":"expense_restore"');
});

describe('adding an expense by hand', () => {
  const { parseAddExpense, summarizeExpenses } = require('../src/agent/OtpAndExpenses');
  const { ManualExpenses } = require('../src/agent/ExpenseExclusions');

  test.each([
    ['add 30rs expense', { amount: 30, note: 'Cash', category: 'Other' }],
    ['Add ₹30 for tea', { amount: 30, note: 'Tea', category: 'Food & Dining' }],
    ['spent 200 on petrol', { amount: 200, note: 'Petrol', category: 'Transport & Fuel' }],
    ['I paid 50 rupees for parking', { amount: 50, note: 'Parking', category: 'Transport & Fuel' }],
    ['add 1,200 for groceries', { amount: 1200, note: 'Groceries', category: 'Shopping & Groceries' }],
  ])('%s', (p, want) => {
    expect(parseAddExpense(p)).toEqual(want);
  });

  test.each(['how much did I spend', 'add milk to my list', 'show my expenses'])('not an expense: %s', p => {
    expect(parseAddExpense(p)).toBeNull();
  });

  test('saved, counted in the month, and "Not mine" removes it', async () => {
    const now = new Date(2026, 11, 10, 12, 0).getTime();
    const tx = await ManualExpenses.add({ amount: 30, note: 'Tea', category: 'Food & Dining' }, now);
    ManualExpenses.reset();
    const list = await ManualExpenses.list();
    expect(list.map((t: { id: string }) => t.id)).toContain(tx.id);
    const s1 = summarizeExpenses([], 'month', new Date(now), new Set(), list);
    expect(s1.totalSpent).toBe(30);
    expect(s1.recent[0].merchant).toBe('Tea');
    const s2 = summarizeExpenses([], 'month', new Date(now), new Set([tx.id]), list);
    expect(s2.totalSpent).toBe(0);
  });
});

describe('clearing hand-added expenses', () => {
  const { parseClearExpenses } = require('../src/agent/OtpAndExpenses');
  const { ManualExpenses } = require('../src/agent/ExpenseExclusions');

  test.each([
    ['Can you clear all those expenses', { period: 'all' }],
    ['delete the expenses I added today', { period: 'today' }],
    ['clear my expenses this month', { period: 'month' }],
    ['remove expenses', { period: 'all' }],
  ])('%s', (p, want) => expect(parseClearExpenses(p)).toEqual(want));

  test.each(['how much did I spend', 'clear the chat', 'add 30 for tea'])('not a clear: %s', p => {
    expect(parseClearExpenses(p)).toBeNull();
  });

  test('clears only from the given time on', async () => {
    ManualExpenses.reset();
    await ManualExpenses.clear(0);
    const day = 86400000;
    const now = new Date(2026, 11, 10, 12).getTime();
    await ManualExpenses.add({ amount: 10, note: 'Old', category: 'Other' }, now - 3 * day);
    await ManualExpenses.add({ amount: 20, note: 'New', category: 'Other' }, now);
    const removed = await ManualExpenses.clear(now - day);
    expect(removed.map((t: { merchant: string }) => t.merchant)).toEqual(['New']);
    expect((await ManualExpenses.list()).map((t: { merchant: string }) => t.merchant)).toEqual(['Old']);
  });
});
