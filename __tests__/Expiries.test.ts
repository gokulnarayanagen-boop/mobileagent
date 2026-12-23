import { asksExpiryOf, daysBefore, expiryLine, expiryTyped, ExpiryStore, parseExpiry, readExpiryOn, ringsFor, type ExpiryAsk } from '../src/day/expiries';
import { PlansStore } from '../src/plans/PlansStore';

const NOW = new Date(2026, 11, 23, 14, 0).getTime();
const on = (y: number, m: number, d: number) => new Date(y, m - 1, d).getTime();
const add = (name: string, day: number | null, more = {}): ExpiryAsk => ({ kind: 'add', name, day, ...more });

test.each<[string, ExpiryAsk]>([
  ['my licence expires on 12 March 2027', add('Driving licence', on(2027, 3, 12))],
  ['My driving license is valid till 12/03/2030', add('Driving licence', on(2030, 3, 12))],
  ['remember that my passport expires in March 2028', add('Passport', on(2028, 3, 31), { month: true })],
  ['passport expiry 5 Jan 2029', add('Passport', on(2029, 1, 5))],
  ['add car insurance expiry 10 Feb 2027', add('Car insurance', on(2027, 2, 10))],
  ['car insurance ends on 10 feb', add('Car insurance', on(2027, 2, 10))],
  ['the bike insurance is till 10 feb 2027', add('Bike insurance', on(2027, 2, 10))],
  ['fridge warranty is for 2 years', add('Fridge warranty', on(2028, 12, 23))],
  ['the warranty of my fridge ends in 18 months', add('Fridge warranty', on(2028, 6, 23))],
  ['I bought a phone today with 1 year warranty', add('Phone warranty', on(2027, 12, 23))],
  ['bought a mixer, 2 years warranty', add('Mixer warranty', on(2028, 12, 23))],
  ["Amma's passport expires on 1 June 2027", add("Amma's passport", on(2027, 6, 1))],
  ['the milk expires on friday', add('Milk', on(2026, 12, 25))],
  ['PUC is valid till 20-06-2027', add('PUC certificate', on(2027, 6, 20))],
  ['remind me before my passport expires on 5 Jan 2029', add('Passport', on(2029, 1, 5))],
  ['I renewed my licence till 2036-03-12', add('Driving licence', on(2036, 3, 12), { renewed: true })],
  ['I renewed my car insurance', add('Car insurance', null, { renewed: true })],
  ['my passport is expiring', add('Passport', null)],
  ['when does my licence expire?', { kind: 'when', name: 'Driving licence' }],
  ['when is my car insurance due for renewal', { kind: 'when', name: 'Car insurance' }],
  ['what is my passport expiry date', { kind: 'when', name: 'Passport' }],
  ["what's the expiry date of my passport", { kind: 'when', name: 'Passport' }],
  ['is my passport still valid?', { kind: 'when', name: 'Passport' }],
  ['is my fridge still under warranty', { kind: 'when', name: 'Fridge warranty' }],
  ['what expires soon?', { kind: 'list' }],
  ['what is expiring this month', { kind: 'list' }],
  ['which documents are expiring soon', { kind: 'list' }],
  ['show my expiry dates', { kind: 'list' }],
  ['remove the passport expiry', { kind: 'remove', name: 'Passport' }],
  ['scan my licence', { kind: 'scan', name: 'Driving licence' }],
  ['scan the expiry date', { kind: 'scan', name: '' }],
])('%s', (text, want) => {
  expect(parseExpiry(text, NOW)).toEqual(want);
});

test.each([
  'the match ends on friday', 'my OTP expires in 5 minutes', 'the offer ends tomorrow', 'when does the movie end', 'when does the meeting end', 'my exam ends on friday', 'my passport is in the drawer', 'my passport expired last year',
  'apply for a passport on friday', 'renew my passport', 'remind me to renew my licence on friday', 'what is a passport', 'how to renew a driving licence', 'find my passport pdf', 'show my passport photo', 'send my licence to Ravi',
  'when is my flight', 'scan the QR code', 'my leave ends on friday', 'call the insurance company tomorrow', 'pay the insurance on friday', 'is my phone charging', 'what is the validity of my plan', 'show my warranty card pdf',
])('something else: %s', text => {
  expect(parseExpiry(text, NOW)).toBeNull();
});

test('the box on the page', () => {
  expect(expiryTyped('licence 12 March 2027', NOW)).toEqual({ name: 'Driving licence', day: on(2027, 3, 12) });
  expect(expiryTyped('car insurance 10/02/27', NOW)).toEqual({ name: 'Car insurance', day: on(2027, 2, 10) });
  expect(expiryTyped('gym in 3 months', NOW)).toEqual({ name: 'Gym', day: on(2027, 3, 23) });
  expect(expiryTyped('licence', NOW)).toBeNull();
  expect(expiryTyped('12 March 2027', NOW)).toBeNull();
});

describe('read from a photo', () => {
  test.each<[string, string[], string, number | null, boolean]>([
    ['licence', ['INDIAN UNION DRIVING LICENCE', 'DL No. KA01 20150001234', 'Date of Issue  14/06/2015', 'Validity (NT)  13/06/2035', 'DOB: 02/01/1995'], 'Driving licence', on(2035, 6, 13), true],
    ['passport, dates side by side under their names', ['REPUBLIC OF INDIA', 'PASSPORT', 'Date of Birth 02/01/1995', 'Date of Issue  Date of Expiry', '12/03/2017  11/03/2027'], 'Passport', on(2027, 3, 11), true],
    ['insurance', ['Private Car Package Policy', 'Policy No 123456', 'Period of Insurance: From 11/02/2026 00:00 To 10/02/2027 23:59'], 'Vehicle insurance', on(2027, 2, 10), true],
    ['bank card', ['HDFC BANK', 'Debit Card', 'VALID THRU 08/29'], 'Bank card', on(2029, 8, 31), true],
    ['a bill with a warranty', ['Kiran Electronics', 'Date: 20/12/2026', 'LG Fridge  34,000.00', '2 Years Comprehensive Warranty'], 'Warranty', on(2028, 12, 20), true],
    ['medicine', ['Dolo 650', 'Mfg 02/2025', 'EXP 01/2028', 'Batch D1'], 'Medicine', on(2028, 1, 31), true],
    ['nothing', ['Happy birthday'], '', null, false],
  ])('%s', (_n, lines, name, day, sure) => {
    expect(readExpiryOn(lines.join('\n'), NOW)).toEqual({ name, day, sure });
  });
  test('asked with a photo', () => {
    expect(['remind me before this expires', 'save the expiry date', 'when does this expire?', 'is this still valid', 'add this warranty'].map(asksExpiryOf)).toEqual([true, true, true, true, true]);
    expect(['what is this', 'summarize this policy', 'add this to my spending', 'who is this'].map(asksExpiryOf)).toEqual([false, false, false, false]);
  });
});

test('when to ring', () => {
  expect([daysBefore('Passport', 900), daysBefore('Car insurance', 60), daysBefore('Car insurance', 20), daysBefore('Milk', 2), daysBefore('Milk', 1)]).toEqual([[180, 30, 7], [30, 7, 1], [7, 1], [0], [0]]);
  expect(ringsFor('Car insurance', on(2027, 2, 10), NOW).map(r => [new Date(r.dueAt).toDateString(), new Date(r.dueAt).getHours(), r.title])).toEqual([
    ['Mon Jan 11 2027', 10, 'Car insurance expires in 4 weeks, on 10 February'],
    ['Wed Feb 03 2027', 10, 'Car insurance expires in 7 days, on Wednesday 10 February'],
    ['Tue Feb 09 2027', 10, 'Car insurance expires tomorrow'],
  ]);
  expect(ringsFor('Fridge warranty', on(2026, 12, 23), NOW).map(r => r.title)).toEqual(['Fridge warranty ends today']);
  expect(expiryLine({ day: on(2027, 2, 10) }, NOW)).toBe('10 February 2027, in 7 weeks');
  expect(expiryLine({ day: on(2026, 12, 20) }, NOW)).toBe('Ran out 3 days ago, on 20 December');
});

test('kept, changed when renewed, and found by a part of its name', async () => {
  ExpiryStore.reset();
  let n = 0;
  jest.spyOn(PlansStore, 'add').mockImplementation(async i => ({ item: { id: `rem_${(n += 1)}`, ...i, createdAt: 0 }, exact: true }) as never);
  const gone = jest.spyOn(PlansStore, 'remove').mockResolvedValue(undefined);
  await ExpiryStore.save('Car insurance', on(2027, 2, 10), NOW);
  await ExpiryStore.save('Bike insurance', on(2027, 1, 10), NOW);
  expect(ExpiryStore.all().map(x => x.name)).toEqual(['Bike insurance', 'Car insurance']);
  expect(ExpiryStore.named('insurance')).toHaveLength(2);
  expect(ExpiryStore.named('my car insurance').map(x => x.name)).toEqual(['Car insurance']);
  const again = await ExpiryStore.save('car insurance', on(2028, 2, 10), NOW);
  expect(again.before?.day).toBe(on(2027, 2, 10));
  expect(gone).toHaveBeenCalledTimes(3);
  expect(ExpiryStore.all()).toHaveLength(2);
  await ExpiryStore.remove(again.item.id);
  expect(gone).toHaveBeenCalledTimes(6);
  expect(ExpiryStore.named('passport')).toEqual([]);
});
