/** What counts by itself, what waits for a yes or no, and what is remembered. */
import { readFileSync } from 'fs';
import { join } from 'path';
import bank from '../android/app/src/main/assets/bank.json';
import type { SmsMessageInfo } from '../src/native/DeviceAgent';
import * as rules from '../src/day/bankRules';
import { readCredit } from '../src/day/bankSms';
import { PaymentChoices, sortPayments, type Choices } from '../src/day/payments';
import { categoryNamed, shopKey, sureCategory } from '../src/day/shops';
import { spendDays, spendTypes } from '../src/day/spending';

jest.mock('@react-native-async-storage/async-storage', () => {
  const store: Record<string, string> = {};
  return { __esModule: true, default: { getItem: async (k: string) => store[k] ?? null, setItem: async (k: string, v: string) => void (store[k] = v) } };
});

const NOW = new Date(2026, 11, 23, 12, 0).getTime();
let n = 0;
const sms = (body: string, from = 'VM-HDFCBK-S', more: Partial<SmsMessageInfo> = {}): SmsMessageInfo => ({ id: `m${++n}`, address: from, contactName: '', body, timestamp: NOW - n * 60000, isInbox: true, ...more });
const none: Choices = { yes: {}, shops: {}, askAll: 0, items: {}, ai: {} };
const why = (body: string, from?: string, said = none) => {
  const s = sortPayments([sms(body, from)], said);
  return s.toCheck[0]?.why ?? (s.counted.length ? 'counted' : 'ignored');
};

describe('what counts by itself', () => {
  test.each([
    ['Rs.450.00 debited from A/c XX1234 on 23-12-26 to VPA swiggy@ybl. UPI Ref 100200300400.', 'counted'],
    ['INR 299.00 spent on Card XX4321 at AIRTEL POSTPAID on 23-12-26. Avl Lmt: INR 48,000.00', 'counted'],
    ['Rs.900.00 debited from A/c XX1234 to LOTUS IMPEX on 23-12-26.', 'new'],
    ['Rs.900.00 debited from A/c XX1234 to AMAZON on 23-12-26.', 'new'],
    ['Rs.2000 withdrawn from A/c XX1234 at SAMPLE ATM on 23-12-26.', 'purpose'],
    ['USD 15.00 spent on Card XX4321 at NETFLIX on 23-12-26.', 'foreign'],
    ['Rs.500.00 debited from A/c XX1234 on 23-12-26.', 'name'],
    ['Rs.450 debited at Swiggy', 'account'],
  ])('%s → %s', (body, want) => expect(why(body)).toBe(want));

  test('the same words from a sender Dex does not know are asked about', () => {
    expect(why('Rs.450.00 debited from A/c XX1234 to SWIGGY on 23-12-26.', 'AD-NEWCO')).toBe('sender');
  });
  test('a person who writes about money is not a bank', () => {
    const body = 'Rs.450.00 debited from A/c XX1234 to SWIGGY on 23-12-26.';
    expect(why(body, '+919800000002')).toBe('ignored');
    const s = sortPayments([sms(body, 'VM-HDFCBK', { contactName: 'Ravi' })], none);
    expect([...s.counted, ...s.toCheck]).toEqual([]);
  });
  test.each([
    'Get ₹100 cashback on your next purchase at ZOMATO with Credit Card XX4632.',
    'Your order of Rs.499 has been shipped. Thank you for shopping.',
    'You are eligible for a personal loan of Rs.500000. Apply now.',
    'You spent Rs.12,000 at AMAZON this month. See your summary.',
    'Rs.199 will be deducted for SPOTIFY premium on 20-Oct-26.',
    'Pre-approved credit card! Spend Rs.5000 and get a voucher.',
    'Your payment of Rs.300 to SWIGGY failed.',
    '482913 is your OTP for a txn of Rs.2,000 at AMAZON.',
  ])('never a payment: %s', body => {
    for (const from of ['AD-SHOPNG', 'VM-HDFCBK', 'AD-NEWBANK']) expect(why(body, from)).toBe('ignored');
  });
  test('one payment told by the bank and by UPI is one payment', () => {
    const told = [sms('Rs.450.00 debited from A/c XX1234 to VPA swiggy@ybl. UPI Ref 100200300400.'), sms('Rs.450.00 paid to SWIGGY via UPI from A/c XX1234. UPI Ref 100200300400.', 'AD-SBIUPI')];
    const s = sortPayments(told, none);
    expect(s.counted.length + s.toCheck.length).toBe(1);
  });
  test('money in is counted apart, and only from a bank', () => {
    const body = 'Your A/c XX1122 credited with INR 400.00 from PRIYA via UPI. Ref No 100200300444.';
    expect(sortPayments([sms(body)], none).counted[0]).toMatchObject({ kind: 'credit', amount: 400, merchant: 'PRIYA' });
    expect(sortPayments([sms(body, '+919900000001')], none).counted).toEqual([]);
  });
});

describe('credits, as Spencheck reads them', () => {
  const rows: Array<[string, string, string]> = [
    ['VM-ICICIB-S', 'Refund of Rs 245 processed from MYNTRA on 17-Nov. Ref No 100200300445.', '245'],
    ['SBIINB', 'Your account XX5678 credited with ₹45,000 as salary from EXAMPLE LTD. Ref No 100200300446.', '45000'],
    ['VM-HDFCCC-S', 'Transaction Reversed! On HDFC Bank CREDIT Card xx5555 Amt: Rs.862.16 By AMAZON on 2026-08-21.', '862.16'],
    ['AX-HDFCBK-P', 'Your account XX1234 credited with Rs.50 from DEALS.', ''],
    ['AD-ICICIB-T', 'Your refund of INR 500 will be credited to your account in 3 days.', ''],
    ['AD-SBIINB-T', 'Beneficiary account XX7788 credited INR 400.', ''],
    ['VM-SBICRD-T', 'Your payment of Rs.1,644.55 has been credited to your SBI Credit Card ending with 5667. Your available limit is Rs.48,355.45.', ''],
  ];
  test.each(rows)('%s: %s', (from, body, amount) => expect(String(readCredit(body, from)?.amount ?? '')).toBe(amount));
});

describe('what the user says', () => {
  beforeEach(async () => {
    PaymentChoices.reset();
    await PaymentChoices.askAll(false);
  });
  const first = sms('Rs.900.00 debited from A/c XX1234 to LOTUS IMPEX on 23-12-26.');
  const second = sms('Rs.120.00 debited from A/c XX1234 to LOTUS IMPEX on 23-12-26.');

  test('yes counts it, and the next one to that shop counts by itself; undo takes both back', async () => {
    const t = sortPayments([first], await PaymentChoices.load()).toCheck[0];
    const undo = await PaymentChoices.accept(t, { category: 'Housing & Rent' });
    PaymentChoices.reset(); // as after a restart
    let s = sortPayments([first, second], await PaymentChoices.load());
    expect(s.toCheck).toEqual([]);
    expect(s.counted.map(x => [x.amount, x.category])).toEqual([[900, 'Housing & Rent'], [120, 'Housing & Rent']]);
    await undo();
    s = sortPayments([first, second], await PaymentChoices.load());
    expect(s.counted).toEqual([]);
    expect(s.toCheck).toHaveLength(2);
  });
  test('a yes without a kind counts only that one', async () => {
    await PaymentChoices.accept({ id: first.id, merchant: 'LOTUS IMPEX' });
    const s = sortPayments([first, second], await PaymentChoices.load());
    expect([s.counted.map(x => x.amount), s.toCheck.map(x => x.amount)]).toEqual([[900], [120]]);
  });
  test('a corrected name and amount are used, also for dollars', async () => {
    const m = sms('USD 15.00 spent on Card XX4321 at NETFLIX on 23-12-26.');
    expect(sortPayments([m]).toCheck[0]).toMatchObject({ currency: 'USD', amount: 15 });
    await PaymentChoices.accept({ id: m.id, merchant: 'NETFLIX' }, { amount: 1290, shop: 'Netflix for home' });
    expect(sortPayments([m], await PaymentChoices.load()).counted[0]).toMatchObject({ currency: '₹', amount: 1290, merchant: 'Netflix for home' });
  });
  test('no keeps it out of the totals, but it can be found again', () => {
    const s = sortPayments([first], none, new Set([first.id]));
    expect([s.counted, s.toCheck]).toEqual([[], []]);
    const today = spendDays([...s.counted, ...s.rejected], new Set([first.id]), 1, NOW)[0];
    expect([today.total, today.left.length]).toEqual([0, 1]);
  });
  test('"Ask me about every payment" starts now: what already counted stays', () => {
    const clear = 'Rs.450.00 debited from A/c XX1234 to VPA swiggy@ybl. UPI Ref 100200300400.';
    const before = sms(clear, undefined, { timestamp: NOW - 3600000 });
    const after = sms(clear.replace('450', '320').replace('400.', '401.'), undefined, { timestamp: NOW + 60000 });
    const s = sortPayments([before, after], { ...none, askAll: NOW });
    expect(s.counted.map(t => t.amount)).toEqual([450]);
    expect(s.toCheck.map(t => [t.amount, t.why, t.guess])).toEqual([[320, 'all', 'Food']]);
  });
});

describe('kinds', () => {
  test('sure ones only: Amazon and stores sell everything', () => {
    expect(['SWIGGY', 'AMAZON', 'SRI LAKSHMI STORES', 'PRIYA SHARMA', 'SOLAR WORLD', 'BILL PAYMENT'].map(sureCategory)).toEqual(['Food', null, null, null, null, null]);
  });
  test('a shop is one shop, however it is written', () => {
    expect(new Set(['SWIGGY', 'Swiggy Pvt. Ltd.', 'swiggy '].map(shopKey)).size).toBe(1);
    expect(['UPI payment', 'Online purchase', 'VM-HDFCBK', ''].map(shopKey)).toEqual(['', '', '', '']);
  });
  test('asked for by name', () => {
    expect(['food', 'rent', 'groceries', 'friends and family', 'my wife'].map(categoryNamed)).toEqual(['Food', 'Housing & Rent', 'Groceries', 'Friends & Family', null]);
  });
  test('past four, the small ones are one', () => {
    const t = (category: string, amount: number) => ({ id: category, kind: 'debit', amount, currency: '₹', merchant: 'x', category, timestamp: NOW } as never);
    const days = spendDays([t('Food', 50), t('Bills', 40), t('Health', 30), t('Shopping', 20), t('Other', 10)], new Set(), 1, NOW);
    expect(spendTypes(days)).toEqual([{ name: 'Food', total: 50 }, { name: 'Bills', total: 40 }, { name: 'Health', total: 30 }, { name: 'Everything else', total: 30 }]);
  });
});

test('the alerts on the Android side use the same rules', () => {
  for (const [name, source] of Object.entries(bank)) expect([name, source]).toEqual([name, (rules as unknown as Record<string, RegExp>)[name].source]);
});

test('no real names or numbers in the sample messages: this code can be public', () => {
  const text = readFileSync(join(__dirname, 'fixtures', 'bankSms.tsv'), 'utf8');
  expect(text.replace(/9876543210/g, '')).not.toMatch(/\b[6-9]\d{9}\b/);
});
