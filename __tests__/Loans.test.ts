import { LoanStore, owed, owedLine, owedWhen, parseLoan, ringAt, whoName, type Loan, type LoanAsk } from '../src/day/loans';
import { addMonths, dayWords, howFar, saidDay } from '../src/day/onDay';
import { PlansStore } from '../src/plans/PlansStore';

/** Wednesday 23 December 2026, 2 in the afternoon. */
const NOW = new Date(2026, 11, 23, 14, 0).getTime();
const on = (y: number, m: number, d: number) => new Date(y, m - 1, d).getTime();

describe('a day said in words', () => {
  test.each<[string, number]>([
    ['on Friday', on(2026, 12, 25)],
    ['next friday', on(2026, 12, 25)],
    ['by tomorrow', on(2026, 12, 24)],
    ['day after tomorrow', on(2026, 12, 25)],
    ['in two weeks', on(2027, 1, 6)],
    ['next month', on(2027, 1, 23)],
    ['by month end', on(2026, 12, 31)],
    ['on the 5th', on(2027, 1, 5)],
    ['5th of next month', on(2027, 1, 5)],
    ['12 March 2027', on(2027, 3, 12)],
    ['12th march', on(2027, 3, 12)],
    ['March 12, 2028', on(2028, 3, 12)],
    ['12/03/2027', on(2027, 3, 12)],
    ['12-03-27', on(2027, 3, 12)],
    ['2027-03-12', on(2027, 3, 12)],
    ['12-Mar-2027', on(2027, 3, 12)],
    ['March 2027', on(2027, 3, 31)],
    ['03/2027', on(2027, 3, 31)],
    ['2 years from today', on(2028, 12, 23)],
    ['in 6 months', on(2027, 6, 23)],
    ['one and a half years', on(2028, 6, 23)],
  ])('%s', (text, day) => {
    expect(new Date(saidDay(text, NOW)?.day ?? 0).toDateString()).toBe(new Date(day).toDateString());
  });
  test('no day, or one that is not there', () => {
    expect(saidDay('for lunch', NOW)).toBeNull();
    expect(saidDay('31 February 2027', NOW)).toBeNull();
    expect(saidDay('2 years ago', NOW)).toBeNull();
  });
  test('month ends', () => {
    expect(new Date(addMonths(on(2027, 1, 31), 1)).getDate()).toBe(28);
    expect(new Date(addMonths(on(2026, 12, 31), 2)).getMonth()).toBe(1);
  });
  test('said back', () => {
    expect(dayWords(on(2026, 12, 25), NOW)).toBe('Friday 25 December');
    expect(dayWords(on(2027, 3, 12), NOW)).toBe('12 March 2027');
    expect([1, 12, 30, 150, 900].map(d => howFar(on(2026, 12, 23 + d), NOW))).toEqual(['tomorrow', 'in 12 days', 'in 4 weeks', 'in 5 months', 'in 2 years']);
  });
});

const add = (dir: 'lent' | 'borrowed', who: string | null, amount: number | null, backBy: number | null = null, more = {}): LoanAsk => ({ kind: 'add', dir, who, amount, backBy, ...more });

describe('money lent', () => {
  test.each<[string, LoanAsk]>([
    ['I gave Ravi 500, he will return it', add('lent', 'Ravi', 500)],
    ['I gave Ravi 500, back on Friday', add('lent', 'Ravi', 500, on(2026, 12, 25))],
    ['I gave Ravi 500 for lunch, he will return it', add('lent', 'Ravi', 500)],
    ['i gave ravi 500 he will return it on friday', add('lent', 'Ravi', 500, on(2026, 12, 25))],
    ['I gave 500 to Ravi, he will give it back tomorrow', add('lent', 'Ravi', 500, on(2026, 12, 24))],
    ['I gave my friend Ravi ₹1,500 and she said she will pay back next month', add('lent', 'Ravi', 1500, on(2027, 1, 23))],
    ['lent 500 to Ravi', add('lent', 'Ravi', 500)],
    ['I lent Ravi Kumar 2k', add('lent', 'Ravi Kumar', 2000)],
    ['I have lent my brother five hundred rupees', add('lent', 'Your brother', 500)],
    ['Ravi owes me 500', add('lent', 'Ravi', 500)],
    ['remember that Ravi owes me rs 500', add('lent', 'Ravi', 500)],
    ['note: Ravi owes me 500 rupees by friday', add('lent', 'Ravi', 500, on(2026, 12, 25))],
    ['Ravi borrowed 300 from me yesterday', add('lent', 'Ravi', 300, null, { yesterday: true })],
    ['Kiran took 1000 from me', add('lent', 'Kiran', 1000)],
    ['Asha has to give me 250', add('lent', 'Asha', 250)],
    ['gave Kiran 1 lakh as a loan', add('lent', 'Kiran', 100000)],
    ['I sent 2000 to Asha as a loan', add('lent', 'Asha', 2000)],
    ['I lent 500', add('lent', null, 500)],
    ['I gave him 500, he will return it', add('lent', null, 500)],
    ['I lent money to Ravi', add('lent', 'Ravi', null)],
  ])('%s', (text, want) => {
    expect(parseLoan(text, NOW)).toEqual(want);
  });
});

describe('money borrowed', () => {
  test.each<[string, LoanAsk]>([
    ['I owe Ravi 200', add('borrowed', 'Ravi', 200)],
    ['I owe 200 to Ravi', add('borrowed', 'Ravi', 200)],
    ['I borrowed 200 from Ravi', add('borrowed', 'Ravi', 200)],
    ['borrowed 2000 from my sister, will return on 1st january', add('borrowed', 'Your sister', 2000, on(2027, 1, 1))],
    ['Ravi lent me 200', add('borrowed', 'Ravi', 200)],
    ['Ravi gave me 200, I have to return it tomorrow', add('borrowed', 'Ravi', 200, on(2026, 12, 24))],
    ['I have to return 300 to Kiran', add('borrowed', 'Kiran', 300)],
    ['I borrowed money from Ravi', add('borrowed', 'Ravi', null)],
  ])('%s', (text, want) => {
    expect(parseLoan(text, NOW)).toEqual(want);
  });
});

describe('given back', () => {
  const back = (dir: 'lent' | 'borrowed', who: string, amount: number | null, sure = true): LoanAsk => ({ kind: 'back', dir, who, amount, sure });
  test.each<[string, LoanAsk]>([
    ['Ravi returned 300', back('lent', 'Ravi', 300)],
    ['Ravi returned my money', back('lent', 'Ravi', null)],
    ['ravi has returned the money', back('lent', 'Ravi', null)],
    ['Ravi returned it', back('lent', 'Ravi', null)],
    ['Ravi paid me back', back('lent', 'Ravi', null)],
    ['Ravi paid back 300', back('lent', 'Ravi', 300)],
    ['Ravi gave me 300 back', back('lent', 'Ravi', 300)],
    ['Ravi gave my money back', back('lent', 'Ravi', null)],
    ['my brother paid me back 500', back('lent', 'Your brother', 500)],
    ['I got my money back from Ravi', back('lent', 'Ravi', null)],
    ['got 500 back from Ravi', back('lent', 'Ravi', 500)],
    ['received 500 from Ravi', back('lent', 'Ravi', 500, false)],
    ['Ravi gave me 500', back('lent', 'Ravi', 500, false)],
    ['Ravi paid me 500', back('lent', 'Ravi', 500, false)],
    ['I paid Ravi back', back('borrowed', 'Ravi', null)],
    ['I returned 200 to Ravi', back('borrowed', 'Ravi', 200)],
    ['I paid Ravi 200 back', back('borrowed', 'Ravi', 200)],
    ['I gave Ravi his money back', back('borrowed', 'Ravi', null)],
    ['I paid Ravi 200', back('borrowed', 'Ravi', 200, false)],
    ['I gave 500 to Ravi', back('borrowed', 'Ravi', 500, false)],
  ])('%s', (text, want) => {
    expect(parseLoan(text, NOW)).toEqual(want);
  });
});

describe('asked about', () => {
  test.each<[string, LoanAsk]>([
    ['who owes me?', { kind: 'list', dir: 'lent', who: null }],
    ['who all owe me money', { kind: 'list', dir: 'lent', who: null }],
    ['show who owes me', { kind: 'list', dir: 'lent', who: null }],
    ['how much do people owe me', { kind: 'list', dir: 'lent', who: null }],
    ['how much does Ravi owe me?', { kind: 'list', dir: 'lent', who: 'Ravi' }],
    ['does ravi owe me anything', { kind: 'list', dir: 'lent', who: 'Ravi' }],
    ['did Ravi return my money?', { kind: 'list', dir: 'lent', who: 'Ravi' }],
    ['has Ravi paid me back', { kind: 'list', dir: 'lent', who: 'Ravi' }],
    ['whom do I owe', { kind: 'list', dir: 'borrowed', who: null }],
    ['how much do I owe', { kind: 'list', dir: 'borrowed', who: null }],
    ['how much do I owe Kiran', { kind: 'list', dir: 'borrowed', who: 'Kiran' }],
    ['show my loans', { kind: 'list', dir: null, who: null }],
    ['remove the loan of Ravi', { kind: 'remove', who: 'Ravi' }],
    ["Ravi doesn't owe me anything", { kind: 'remove', who: 'Ravi' }],
  ])('%s', (text, want) => {
    expect(parseLoan(text, NOW)).toEqual(want);
  });
});

test('one that could be a gift is asked about', () => {
  expect(parseLoan('I gave Ravi 500', NOW)).toEqual({ kind: 'which', who: 'Ravi', amount: 500 });
  expect(parseLoan('I gave Ravi 500 for lunch', NOW)).toEqual({ kind: 'which', who: 'Ravi', amount: 500, what: 'lunch' });
  expect(parseLoan('gave Kiran 2k for the movie tickets yesterday', NOW)).toEqual({ kind: 'which', who: 'Kiran', amount: 2000, what: 'movie tickets' });
});

test.each([
  'spent 200 on petrol', 'I gave 500 for petrol', 'add noodles 50', 'I gave Ravi 2 books', 'I sent Ravi 500 photos', 'I gave Ravi a call',
  'send 500 to Ravi', 'call Ravi', 'what is a loan', 'how do I get a home loan', 'he will return tomorrow', 'I took 500 from the ATM', 'Ravi returned from office',
  'did Ravi return home', 'has Ravi paid the rent', 'did Ravi call me back', 'remind me to return 500 to Ravi', 'I paid 200 for parking', 'the library has 500 books', 'Amazon refunded 300', 'I returned the shoes to Amazon',
  'I paid the bill', 'pay Ravi 500', 'show my expenses', 'Ravi sent me a message', 'who called me', 'I got 500 likes from people', 'what did Ravi give me', 'call me back', 'text Ravi back', 'the shop gave me 20 percent off',
])('not a loan: %s', text => {
  expect(parseLoan(text, NOW)).toBeNull();
});

test('names', () => {
  expect(['my friend ravi', 'my brother', 'him', 'the shop', 'Ravi Kumar', 'my best friend'].map(whoName)).toEqual(['Ravi', 'Your brother', null, null, 'Ravi Kumar', 'Your best friend']);
});

describe('kept', () => {
  beforeEach(() => {
    LoanStore.reset();
    jest.useFakeTimers({ now: NOW });
  });
  afterEach(() => jest.useRealTimers());

  test('paid back in parts, from the oldest on', async () => {
    const plans = jest.spyOn(PlansStore, 'add').mockImplementation(async i => ({ item: { id: `rem_${i.dueAt}`, title: i.title, dueAt: i.dueAt, createdAt: NOW, repeat: 'none' }, exact: true }) as never);
    const gone = jest.spyOn(PlansStore, 'remove').mockResolvedValue(undefined);
    await LoanStore.add({ dir: 'lent', who: 'Ravi', amount: 500, backBy: on(2026, 12, 25) });
    await LoanStore.add({ dir: 'lent', who: 'Ravi', amount: 300, backBy: null });
    await LoanStore.add({ dir: 'borrowed', who: 'Kiran', amount: 200, backBy: null });
    expect(plans.mock.calls.map(c => [c[0].title, new Date(c[0].dueAt).getDate(), new Date(c[0].dueAt).getHours()])).toEqual([
      ['Ask Ravi for ₹500 back', 25, 10], ['Ask Ravi for ₹300 back', 30, 10], ['Give Kiran ₹200 back', 30, 10],
    ]);
    expect(owed(LoanStore.all()).map(o => [owedLine(o), owedWhen(o, NOW)])).toEqual([
      ['Ravi owes you ₹800', 'due back on Friday 25 December'], ['You owe Kiran ₹200', 'since today'],
    ]);
    expect(await LoanStore.back('Ravi', 'lent', 600)).toEqual({ paid: 600, left: 200, extra: 0 });
    // The first is all back, so its reminder goes.
    expect(gone).toHaveBeenCalledTimes(1);
    expect(LoanStore.open('lent').map(l => l.left)).toEqual([200]);
    expect(await LoanStore.back('Ravi', 'lent', 250)).toEqual({ paid: 200, left: 0, extra: 50 });
    expect(LoanStore.open('lent')).toEqual([]);
  });

  test('who a name can mean', async () => {
    const one = (who: string): Loan => ({ id: who, dir: 'lent', who, amount: 1, left: 1, at: NOW, backBy: null });
    await LoanStore.merge([one('Ravi Kumar'), one('Ravi Teja'), one('Asha'), { bad: true }]);
    expect(LoanStore.named('ravi')).toEqual(['Ravi Kumar', 'Ravi Teja']);
    expect(LoanStore.named('Asha Rani')).toEqual(['Asha']);
    expect(LoanStore.named('Kiran')).toEqual([]);
  });

  test('when to ring', () => {
    expect(new Date(ringAt(on(2026, 12, 23), NOW)).getHours()).toBe(19);
    expect(new Date(ringAt(on(2026, 12, 25), NOW)).getHours()).toBe(10);
  });
});
