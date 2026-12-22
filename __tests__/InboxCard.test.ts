import { buildExpenseSummarySurface, buildRealInboxSurface } from '../src/agent/RealSurfaceBuilder';
import type { SmsMessageInfo } from '../src/native/DeviceAgent';

const sms = (address: string, body: string, contactName = ''): SmsMessageInfo =>
  ({ id: address, address, contactName, body, timestamp: 1, isInbox: true, isRead: false });

/** Every part of the card, by id. */
const parts = (messages: unknown): Record<string, any> => {
  const all = (messages as any[]).flatMap(m => m.updateComponents?.components ?? []);
  return Object.fromEntries(all.map(c => [c.id, c]));
};

describe('"Who messaged me"', () => {
  test('offers an answer to people, not to banks and short codes', () => {
    const card = parts(buildRealInboxSurface('s', [], [
      sms('+919800000002', 'Call me', 'Ravi Kumar'),
      sms('9812345670', 'Hi, new number'),
      sms('AX-HDFCBK', 'Rs 640 debited'),
      sms('57575', 'Your recharge is done'),
    ]));
    expect([0, 1, 2, 3].map(i => card[`sms_${i}`].actionLabel)).toEqual(['Reply', 'Reply', undefined, undefined]);
    expect(card.sms_2.action).toBeUndefined();
    expect(card.sms_0.action.payload).toMatchObject({ recipient: 'Ravi Kumar', phoneNumber: '+919800000002' });
    expect(card.sub_text.text).toMatch(/reply/);
  });

  test('promises no reply when only companies wrote', () => {
    const card = parts(buildRealInboxSurface('s', [], [sms('VM-AIRTEL', 'Data used up')]));
    expect(card.sub_text.text).not.toMatch(/reply/i);
  });
});

test('shops are written the way people write them', () => {
  const tx = { id: 'a', kind: 'debit' as const, amount: 640, currency: '₹', merchant: 'zepto', category: 'Groceries' as const, timestamp: 1 };
  const card = parts(buildExpenseSummarySurface('s', {
    period: 'today', periodLabel: 'Today', totalSpent: 640, totalCredited: 0, currency: '₹', debitCount: 1, creditCount: 0, byCategory: [], recent: [tx],
  } as any));
  expect(card.tx_0.title).toMatch(/^Zepto · /);
  expect(card.tx_0.action.payload.merchant).toBe('Zepto');
});
