import { parseAddExpense } from '../src/agent/OtpAndExpenses';
import { itemKey, itemKind, single } from '../src/day/items';
import { itemWords, looseWords } from '../src/day/itemWords';
import { kindToSave } from '../src/day/ownKinds';
import { readTyped } from '../src/day/typed';

const kind = (s: string) => itemKind(s)?.kind ?? null;

test.each([
  ['Food', 'noodles; veg noodles; Hakka Noodles; maggi; 2 plates idli; cup of tea; tea with Ravi; egg curry; chicken biryani; vada pav; ice creams; water bottle; milk shake; birthday cake for amma; swiggy'],
  ['Groceries', 'milk; eggs; 1kg rice; rice bag; tomatoes; sabzi; kandi pappu; doodh; tea powder; water can; plums; dishwasher tablets; detergent'],
  ['Transport', 'petrol for bike; auto to office; metro card; bike service; buses; school bus; car cleaning; train to Chennai'],
  ['Shopping', 'shoes; kids dress; rice cooker; roti maker; bean bag; phone cover; charger; coffee mug; gift for mom; water bottle steel'],
  ['Bills', 'current bill; phone recharge; gas cylinder; emi; google storage'],
  ['Health', 'medicine for mom; tablets; blood test; gym fees; doctor'],
  ['Entertainment', 'movie tickets; netflix; steam wallet; birthday party'],
  ['Housing & Rent', 'rent; maid salary; plumber; kiraya; society charges; fan repair; ac servicing; door lock repair'],
  ['Education', 'school fees; xerox; pens; notebook; exam fee; hall ticket'],
  ['Travel & Stays', 'flight to goa; hotel room; hotel in Ooty; airport lounge'],
  ['Insurance', 'car insurance; lic'],
  ['Personal Care', 'haircut; shampoo; soap; tooth paste; ironing clothes'],
  ['Bank Fees & Charges', 'atm charges; locker charges'],
  ['Other', 'cigarettes; donation; dog food; courier; traffic challan'],
])('%s', (want, things) => {
  for (const t of things.split('; ')) expect([t, kind(t)]).toEqual([t, want]);
});

test('spelling mistakes, but not names or other real words', () => {
  for (const [t, want] of [['noodels', 'Food'], ['choclate', 'Food'], ['vegitables', 'Groceries'], ['sandwhich', 'Food'], ['petrole', 'Transport']]) expect([t, kind(t)]).toEqual([t, want]);
  for (const t of 'Ravi; Kiran; Priya; Sweety; Chandra; Mani; Jeevan; report; message; launch; stent; asdf; blorp'.split('; ')) {
    const hit = itemKind(t);
    expect([t, hit && hit.word !== single(t) ? hit.word : null]).toEqual([t, null]);
  }
});

test('a vague word is only a hint', () => {
  expect(itemKind('bag')).toMatchObject({ kind: 'Shopping', sure: true });
  expect(itemKind('theory test slot')).toMatchObject({ kind: 'Health', sure: false });
  expect(itemKind('sunburn passes')?.sure).toBe(false);
});

test('nothing is listed under two kinds', () => {
  const seen = new Map<string, string>();
  const twice: string[] = [];
  for (const lists of [itemWords, looseWords]) {
    for (const [k, list] of Object.entries(lists)) {
      for (const phrase of list!.split(',')) {
        const key = (phrase.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map(single).join(' ');
        if (key && seen.has(key) && seen.get(key) !== k) twice.push(`${key}: ${seen.get(key)}, ${k}`);
        else if (key) seen.set(key, k);
      }
    }
  }
  expect(twice).toEqual([]);
  expect(seen.size).toBeGreaterThan(3000);
});

test('what a thing is remembered by', () => {
  expect(['2 packets of Noodles', 'noodles', 'a noodle'].map(itemKey)).toEqual(['noodle', 'noodle', 'noodle']);
  expect(itemKey('Gift for mom')).toBe('gift mom');
  expect(itemKey('Cash')).toBe('');
  expect(itemKey('నూడుల్స్')).toBe('నూడుల్స్');
});

const typed = (s: string) => readTyped(s).items.map(t => `${t.amount} ${t.note}`);
test.each([
  ['noodles 50', ['50 noodles']],
  ['50 noodles', ['50 noodles']],
  ['50 for noodles', ['50 noodles']],
  ['Noodles - 50', ['50 Noodles']],
  ['noodles 50rs', ['50 noodles']],
  ['noodles ₹50', ['50 noodles']],
  ['₹50 noodles', ['50 noodles']],
  ['noodles for 50/-', ['50 noodles']],
  ['add noodles 50', ['50 noodles']],
  ['spent 50 rupees on noodles today', ['50 noodles']],
  ['bought a shirt for 1,200', ['1200 shirt']],
  ['noodles fifty', ['50 noodles']],
  ['shoes 1.5k', ['1500 shoes']],
  ['2 coffee 80', ['80 2 coffee']],
  ['1 kg rice 60', ['60 1 kg rice']],
  ['rice 60 1kg', ['60 rice 1kg']],
  ['50 for dolo 650', ['50 dolo 650']],
  ['dolo 650 30', ['30 dolo 650']],
  ['7up 40', ['40 7up']],
  ['tea and samosa 30', ['30 tea and samosa']],
  ['noodles 50, coke 40', ['50 noodles', '40 coke']],
  ['noodles 50 and coke 40', ['50 noodles', '40 coke']],
  ['tea 20\nauto to home 60', ['20 tea', '60 auto to home']],
  ['500 to Ravi', ['500 Ravi']],
  ['petrol 200 gpay', ['200 petrol']],
  ['50 rs', ['50 ']],
  ['noodles', []],
  ['50', []],
  ['3 samosas', []],
  ['1 kg rice', []],
  ['', []],
])('typed: %s', (text, want) => {
  expect(typed(text)).toEqual(want);
});

test('yesterday, and money given to somebody', () => {
  expect(readTyped('noodles 50 yesterday')).toEqual({ yesterday: true, items: [{ amount: 50, note: 'noodles', toSomeone: false }] });
  const saved = (s: string) => readTyped(s).items.map(t => kindToSave(t.note, t.toSomeone))[0];
  expect(saved('500 to Ravi')).toBe('Friends & Family');
  expect(saved('gave Ravi 500')).toBe('Friends & Family');
  expect(saved('gave 200 to plumber')).toBe('Housing & Rent');
  expect(saved('blorp 50')).toBe('Other');
});

test.each([
  ['add 50 for noodles', 50, 'Noodles', 'Food'],
  ['add noodles 50', 50, 'Noodles', 'Food'],
  ['add 50 noodles', 50, 'Noodles', 'Food'],
  ['bought noodles for 50', 50, 'Noodles', 'Food'],
  ['took an auto for 60 rupees', 60, 'Auto', 'Transport'],
  ['paid 500 to Ravi', 500, 'Ravi', 'Friends & Family'],
  ['add 40 rs for shampoo', 40, 'Shampoo', 'Personal Care'],
  ['add 60 for blorp', 60, 'Blorp', 'Other'],
  ['add tea 10', 10, 'Tea', 'Food'],
  ['add lunch 120', 120, 'Lunch', 'Food'],
])('in chat: %s', (said, amount, note, category) => {
  expect(parseAddExpense(said)).toEqual({ amount, note, category });
});

test.each(['add 12 eggs', 'add 2 more chairs', 'add eggs 12', 'add 5 books to my list', 'add 20 snacks to my list', 'add 3 tomatoes', 'add milk', 'add meeting 10', 'had dinner for 2', 'add 2 shirts', 'take note 50', 'add lunch 12', 'add movie 10', 'took medicine for 10'])('not spending: %s', said => {
  expect(parseAddExpense(said)).toBeNull();
});
