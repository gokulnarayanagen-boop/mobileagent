import type { CapturedNotificationInfo, SmsMessageInfo } from '../src/native/DeviceAgent';
import { dueLabel, findBills } from '../src/day/bills';
import { midnight, rupees, shopName, spendDays, spendTypes, totalOf } from '../src/day/spending';
import { howLong, waitingPeople } from '../src/day/waiting';
import { NO_CHOICES, sortPayments } from '../src/day/payments';

const NOW = new Date(2026, 11, 22, 9, 0).getTime();
const MIN = 60000;
const note = (title: string, text: string, extra: Partial<CapturedNotificationInfo> = {}): CapturedNotificationInfo => ({
  key: `k:${title}`, packageName: 'com.whatsapp', appName: 'WhatsApp', title, text, timestamp: NOW - 30 * MIN, canReply: true, ...extra,
});
let id = 0;
const sms = (address: string, body: string, extra: Partial<SmsMessageInfo> = {}): SmsMessageInfo => ({
  id: `s${(id += 1)}`, address, contactName: '', body, timestamp: NOW - 40 * MIN, isInbox: true, ...extra,
});

describe('who is waiting', () => {
  test('people from every app, the longest wait first', () => {
    const got = waitingPeople(
      [note('Priya', 'Are we still on for 11?', { packageName: 'org.telegram.messenger', timestamp: NOW - 15 * MIN }), note('Amma (2 messages)', 'Reached office?\nCall me once', { timestamp: NOW - 120 * MIN })],
      [sms('+919800000002', 'Can you send the report by 3?', { contactName: 'Ravi' })],
      { now: NOW },
    );
    expect(got.map(p => [p.name, p.app, p.says, p.count])).toEqual([
      ['Amma', 'WhatsApp', 'Call me once', 2],
      ['Ravi', 'SMS', 'Can you send the report by 3?', 1],
      ['Priya', 'Telegram', 'Are we still on for 11?', 1],
    ]);
  });
  test.each([
    ['a group', note('Family: Ravi', 'Dinner at 8')], ['a group by its text', note('Office team', 'Ravi: please check')], ['a summary', note('WhatsApp', '5 messages from 3 chats')],
    ['typing', note('Amma', 'Amma is typing…')], ['a web session', note('WhatsApp Web', 'WhatsApp Web is currently active')], ['a shop app', note('Swiggy', 'Your order is on the way', { packageName: 'in.swiggy.android' })],
    ['last week', note('Ravi', 'hello', { timestamp: NOW - 6 * 86400000 })],
  ])('not %s', (_what, n) => {
    expect(waitingPeople([n], [], { now: NOW })).toEqual([]);
  });
  test.each([
    ['a bank', sms('VM-HDFCBK', 'Rs.500 debited from a/c')], ['an OTP', sms('+919812345678', '482913 is your OTP')], ['a delivery', sms('+919812345678', 'Your order is out for delivery. Track: https://x.in')], ['a short code', sms('57575', 'Hi there')],
  ])('not %s by SMS', (_what, m) => {
    expect(waitingPeople([], [m], { now: NOW })).toEqual([]);
  });
  test('answered from the phone or from Dex: no longer waiting', () => {
    const asked = sms('+919800000002', 'Report?', { contactName: 'Ravi' });
    expect(waitingPeople([], [asked, sms('+919800000002', 'Sending now', { contactName: 'Ravi', isInbox: false, timestamp: NOW - 10 * MIN })], { now: NOW })).toEqual([]);
    const [amma] = waitingPeople([note('Amma', 'Call me')], [], { now: NOW });
    expect(waitingPeople([note('Amma', 'Call me')], [], { now: NOW, handled: { [amma.id]: NOW } })).toEqual([]);
    // A newer message brings them back.
    expect(waitingPeople([note('Amma', 'Hello?', { timestamp: NOW + MIN })], [], { now: NOW + 2 * MIN, handled: { [amma.id]: NOW } })).toHaveLength(1);
  });
  test('the same person in two apps waits once; a missed call counts; hidden people do not', () => {
    const got = waitingPeople([note('Ravi', 'Seen it?', { timestamp: NOW - 5 * MIN }), note('Missed voice call', 'Amma')], [sms('+919800000002', 'Report?', { contactName: 'Ravi' })], { now: NOW });
    expect(got.map(p => [p.name, p.app, p.says])).toEqual([['Amma', 'WhatsApp', 'Missed voice call'], ['Ravi', 'WhatsApp', 'Seen it?']]);
    expect(waitingPeople([note('Ravi', 'Seen it?')], [], { now: NOW, hidden: ['ravi'] })).toEqual([]);
  });
  test('how long', () => {
    expect(howLong(NOW - 40 * MIN, NOW)).toBe('40 min');
    expect(howLong(NOW - 120 * MIN, NOW, true)).toBe('2 hours ago');
    expect(howLong(NOW - 14 * 60 * MIN, NOW)).toBe('Yesterday');
    expect(howLong(NOW - 3 * 86400000, NOW, true)).toBe('3 days ago');
  });
});

describe('spending per day', () => {
  const day = (d: number, h = 12) => midnight(NOW, -d) + h * 3600000;
  const { counted: list } = sortPayments([
    sms('VM-HDFCBK', 'Rs.340 debited from a/c XX1212 to Swiggy on 21-12-26', { timestamp: day(1) }),
    sms('VM-HDFCBK', 'Rs.300.00 spent on card XX4545 at Metro on 21-12-26', { timestamp: day(1, 18) }),
    sms('VM-HDFCBK', 'Rs.2,540 debited from a/c XX1212 to Amazon', { timestamp: day(3) }),
    sms('VM-HDFCBK', 'Rs.50,000 credited to your a/c', { timestamp: day(2) }),
    sms('VM-HDFCBK', 'Rs.99 debited to Netflix', { timestamp: day(9) }),
  ], { ...NO_CHOICES, shops: { amazon: 'Shopping' } });
  test('seven days, today last; money in and older days left out', () => {
    const days = spendDays(list, new Set(), 7, NOW);
    expect(days.map(d => d.total)).toEqual([0, 0, 0, 2540, 0, 640, 0]);
    expect(totalOf(days)).toBe(3180);
    expect(spendTypes(days)[0]).toEqual({ name: 'Shopping', total: 2540 });
  });
  test('a payment left out is kept aside', () => {
    const days = spendDays(list, new Set([list.find(t => t.amount === 340)!.id]), 7, NOW);
    expect(days[5].total).toBe(300);
    expect(days[5].left).toHaveLength(1);
  });
  test('rupees', () => {
    expect([640, 3180, 72.5, 123456, 12345678, 1240.75, 0].map(rupees)).toEqual(['₹640', '₹3,180', '₹72.50', '₹1,23,456', '₹1,23,45,678', '₹1,241', '₹0']);
  });
});

describe('bills found in messages', () => {
  const bill = (body: string, extra: Partial<SmsMessageInfo> = {}) => findBills([sms('VM-TGSPDC', body, extra)], NOW).map(b => [b.name, b.amount, dueLabel(b, NOW)]);
  test.each([
    ['Your electricity bill of Rs.1,240 is due on 22-12-2026. Pay now to avoid disconnection.', 'Power bill', 1240, 'Due today'],
    ['TGSPDCL: Bill amount Rs 860.00 for USC 1234. Due date: 23/12/26', 'Power bill', 860, 'Due tomorrow'],
    ['HDFC Bank Credit Card XX1234 statement: Total due Rs 12,400, Min due Rs 620. Due date 5 Jan', 'Credit card bill', 12400, 'Due Tuesday 5 January'],
    ['Your Airtel plan of Rs 299 expires on 27 Dec. Recharge now.', 'Phone recharge', 299, 'Ends Sunday 27 December'],
    ['Your LIC premium of Rs. 5,000 is payable by 28-12-2026', 'Insurance', 5000, 'Due Monday 28 December'],
    ['EMI of Rs.8,500 for your loan will be debited on 25-12-2026', 'Loan payment', 8500, 'Due Friday 25 December'],
    ['ACT Fibernet: your internet bill of Rs 1180 is due tomorrow', 'Internet bill', 1180, 'Due tomorrow'],
  ])('%s', (body, name, amount, label) => {
    expect(bill(body)).toEqual([[name, amount, label]]);
  });
  test.each(['Get a pre-approved loan of Rs 5,00,000. Offer valid till 31 Dec', 'Your OTP is 482913, valid for 10 minutes', 'Rs.500 debited from a/c XX12 on 21-12-26', 'Your order will arrive on 24 Dec', 'Electricity bill of Rs 900 was due on 10-12-2026'])('not a bill to pay: %s', body => {
    expect(bill(body)).toEqual([]);
  });
  test('paid: gone', () => {
    const due = sms('TGSPDC', 'Electricity bill of Rs 1240 due on 24-12-2026', { timestamp: NOW - 5 * 3600000 });
    const paid = sms('TGSPDC', 'Payment of Rs 1240 received for your electricity bill. Thank you.', { timestamp: NOW - 3600000 });
    expect(findBills([due], NOW)).toHaveLength(1);
    expect(findBills([paid, due], NOW)).toEqual([]);
  });
});

describe('shop names from bank messages', () => {
  test.each([
    ['AMAZON', 'Amazon'],
    ['swiggy', 'Swiggy'],
    ['BIG BAZAAR', 'Big Bazaar'],
    ['KFC', 'KFC'],
    ['LIC OF INDIA', 'LIC Of India'],
    ["McDonald's", "McDonald's"],
    ['Third Wave', 'Third Wave'],
    ['zomato order', 'Zomato Order'],
    ['swiggy@ybl', 'Swiggy'],
    ['priya.sharma@okaxis', 'Priya Sharma'],
    ['9800000002@ybl', '9800000002@ybl'],
    ['', 'Payment'],
  ])('%s is shown as %s', (from, to) => {
    expect(shopName(from)).toBe(to);
  });
});
