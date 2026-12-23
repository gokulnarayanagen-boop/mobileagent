import { addBill, amountTyped, answerBills, billAction, buildBillSurface, sayBills, scanBill, seenAlready } from '../src/day/billChat';
import { ExpenseExclusions, ManualExpenses } from '../src/agent/ExpenseExclusions';
import type { RouteKit } from '../src/agent/routeKit';
import { readReceipt } from '../src/day/receipt';

const NOW = new Date(2026, 11, 23, 14, 0).getTime();
const on = (d: number) => new Date(2026, 11, d).getTime();
const TEXT = 'UDUPI CAFE\nTAX INVOICE\nDate 22/12/2026\nMasala Dosa 180.00\nGrand Total 263.00';
const photo = (text: string, name = 'a.jpg'): any => ({ id: name, kind: 'image', name, path: `/x/${name}`, text });

function kit() {
  const out = { text: '', cards: [] as any[], chips: [] as string[] };
  const k: RouteKit = { say: t => (out.text = t), chips: c => (out.chips = c), card: b => out.cards.push(b(`s${out.cards.length}`)), ask: () => {}, cancelled: () => false };
  const node = (id: string, i = 0) => out.cards[i].find((m: any) => m.updateComponents).updateComponents.components.find((c: any) => c.id === id);
  const model = (i = 0) => out.cards[i].find((m: any) => m.updateDataModel).updateDataModel.value;
  return { k, out, node, model };
}

beforeEach(() => ManualExpenses.reset());

test('asked to add it: what was read, to check first', async () => {
  const { k, out, node, model } = kit();
  expect(await answerBills([photo('')], true, async () => TEXT, k, NOW)).toBe(true);
  expect(out.text).toBe('**₹263** at Udupi Cafe. Check it, then tap **Add** to count it.');
  expect(model()).toEqual({ bill: { amount: '263', shop: 'Udupi Cafe', kind: 'Food' } });
  expect(node('day').text).toBe('Dated yesterday.');
  expect(await ManualExpenses.list()).toEqual([]);
  const { day } = node('yes').action.payload;
  const done = (await billAction('bill_add', { amount: '₹ 1,263.50', shop: 'Udupi Cafe', kind: 'Food', day }, 's0', NOW)) as any[];
  expect((await ManualExpenses.list())[0]).toMatchObject({ amount: 1263.5, merchant: 'Udupi Cafe', category: 'Food' });
  expect(new Date((await ManualExpenses.list())[0].timestamp).getDate()).toBe(22);
  const row = done[2].updateComponents.components[1];
  expect([row.title, row.subtitle]).toEqual(['₹1,264 · Udupi Cafe', 'Added: Food, yesterday']);
  const out2 = jest.spyOn(ExpenseExclusions, 'exclude').mockResolvedValue(undefined as never);
  await billAction('bill_undo', row.action.payload, 's0', NOW);
  expect(out2).toHaveBeenCalledWith((await ManualExpenses.list())[0].id);
});

test('without a word: only a clear bill, and other photos go on as before', async () => {
  const a = kit();
  expect(await answerBills([photo(TEXT)], false, async () => TEXT, a.k, NOW)).toBe(true);
  expect(a.out.text).toMatch(/^This looks like a bill\. \*\*₹263\*\*/);
  expect(a.out.chips).toEqual(['What does it say?']);
  const b = kit();
  expect(await answerBills([photo('Happy birthday Asha')], false, async () => '', b.k, NOW)).toBe(false);
  expect(b.out.text).toBe('');
});

test('several at once, one without an amount, and no amount written', async () => {
  const { k, out } = kit();
  await answerBills([photo(TEXT), photo(TEXT, 'b.jpg')], true, async () => TEXT, k, NOW);
  expect([out.text, out.cards.length]).toEqual(['I read 2 bills. Check each amount, then tap **Add**.', 2]);
  expect(sayBills([readReceipt('scribble', NOW)])).toMatch(/^I couldn’t read an amount/);
  expect(await billAction('bill_add', { amount: '', shop: 'x' }, 's', NOW)).toBe('Write how much it was, in numbers.');
  expect(['262', 'rs 262/-', '1,240.50', 'two hundred', 'abc', ''].map(amountTyped)).toEqual([262, 262, 1240.5, 200, null, null]);
});

test('paid by UPI, so the bank told about it too', () => {
  const t: any = { id: 'sms1', kind: 'debit', amount: 263, currency: '₹', merchant: 'UDUPI CAFE', category: 'Food', timestamp: on(22) + 5000 };
  const data: any = { week: [{ day: on(22), total: 263, items: [t], left: [] }], month: [], check: [] };
  expect(seenAlready(263, on(22), data)).toBe(t);
  expect(seenAlready(263, on(19), data)).toBeNull();
  expect(seenAlready(300, on(22), data)).toBeNull();
  expect(seenAlready(263, on(22), { week: [], month: [], check: [t] } as any)).toBe(t);
});

test('the camera: a bill, no photo, and no camera', async () => {
  const a = kit();
  await scanBill(async () => TEXT, a.k, NOW);
  expect(a.out.cards).toHaveLength(1);
  const b = kit();
  await scanBill(async () => null, b.k, NOW);
  expect(b.out.text).toBe('Okay, no photo taken.');
  const c = kit();
  await scanBill(async () => Promise.reject(new Error('x')), c.k, NOW);
  expect(c.out.text).toMatch(/couldn’t open the camera/);
});

test('an unknown kind is worked out from the name, and today is today', async () => {
  const tx = await addBill({ amount: 5, shop: '', kind: 'Other', day: on(23) }, NOW);
  expect([tx.merchant, tx.timestamp]).toEqual(['Bill', NOW]);
  expect(buildBillSurface('s', { amount: 5, shop: '', day: null, category: 'Other', sure: true }, NOW)).toHaveLength(3);
});
