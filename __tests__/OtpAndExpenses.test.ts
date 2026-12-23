import {
  extractLatestOtp,
  parseExpenseIntent,
  parseOtpIntent,
  summarizeExpenses,
} from '../src/agent/OtpAndExpenses';
import { sortPayments } from '../src/day/payments';
import type { SmsMessageInfo } from '../src/native/DeviceAgent';

describe('OtpAndExpenses', () => {
  test('extracts real OTP while ignoring Rs. amounts and masked card/account digits', () => {
    const now = 1_765_000_000_000;
    const hit = extractLatestOtp(
      [
        {
          source: 'sms',
          sender: 'AX-HDFCBK',
          text: 'Rs. 1,499.00 txn on HDFC Bank Card ending 4321 at Swiggy. OTP is 839204. Do not share.',
          timestamp: now - 60_000,
        },
        {
          source: 'notification',
          sender: 'Gmail',
          text: 'Your old verification code was 112233',
          timestamp: now - 600_000,
        },
      ],
      now,
    );
    expect(hit).toEqual({
      code: '839204',
      sender: 'AX-HDFCBK',
      source: 'sms',
      timestamp: now - 60_000,
      ageMinutes: 1,
    });
  });

  test('detects OTP intents without matching informational questions', () => {
    expect(parseOtpIntent("what's my latest otp?")).toEqual({ copy: true });
    expect(parseOtpIntent('copy otp')).toEqual({ copy: true });
    expect(parseOtpIntent('what is an otp')).toBeNull();
  });

  test('parses Indian bank & UPI SMS alerts, categorizes merchants, and skips promos/OTPs/declined', () => {
    const now = new Date(2026, 11, 10, 14, 0).getTime();
    const sms: SmsMessageInfo[] = [
      {
        id: '1',
        address: 'VM-HDFCBK',
        contactName: '',
        body: 'Rs. 450.00 debited from A/c XX8821 on 10-12-26 to VPA swiggy@ybl (UPI Ref 634512349901).',
        timestamp: now - 3600_000,
        isInbox: true,
      },
      {
        id: '2',
        address: 'JD-ICICIB',
        contactName: '',
        body: 'INR 1,250 spent on ICICI Card XX9910 at Shell Petrol on 09-Dec-26.',
        timestamp: now - 86400_000,
        isInbox: true,
      },
      {
        id: '3',
        address: 'AD-SBIUPI',
        contactName: '',
        body: 'Dear user, A/c X1102 credited by Rs.5,000 on 08Dec26 trf from Rahul.',
        timestamp: now - 2 * 86400_000,
        isInbox: true,
      },
      {
        id: '4',
        address: 'VK-BAJAJF',
        contactName: '',
        body: 'Pre-approved loan offer of Rs. 2,00,000! Apply now.',
        timestamp: now - 1000,
        isInbox: true,
      },
      {
        id: '5',
        address: 'AX-HDFCBK',
        contactName: '',
        body: '812345 is your OTP for login to NetBanking. Do not share.',
        timestamp: now - 500,
        isInbox: true,
      },
      {
        id: '6',
        address: 'AX-AXISBK',
        contactName: '',
        body: 'Txn of Rs. 999 at Amazon failed due to wrong PIN.',
        timestamp: now - 200,
        isInbox: true,
      },
    ];

    const txns = sortPayments(sms).counted;
    expect(txns).toHaveLength(3);
    expect(txns[0]).toMatchObject({
      kind: 'debit',
      amount: 450,
      category: 'Food',
    });
    expect(txns[1]).toMatchObject({
      kind: 'debit',
      amount: 1250,
      category: 'Transport',
    });
    expect(txns[2]).toMatchObject({
      kind: 'credit',
      amount: 5000,
    });

    const summary = summarizeExpenses(sms, 'week', new Date(now));
    expect(summary.totalSpent).toBe(1700);
    expect(summary.totalCredited).toBe(5000);
    expect(summary.debitCount).toBe(2);
    expect(summary.creditCount).toBe(1);
    expect(summary.byCategory[0].category).toBe('Transport');

    // "Leave out": the fuel payment is left out of every figure, and listed as hidden.
    const fuel = txns[1];
    const without = summarizeExpenses(sms, 'week', new Date(now), new Set([fuel.id]));
    expect(without.totalSpent).toBe(450);
    expect(without.debitCount).toBe(1);
    expect(without.byCategory.map(c => c.category)).toEqual(['Food']);
    expect(without.recent.some(t => t.id === fuel.id)).toBe(false);
    expect(without.hidden.map(t => t.id)).toEqual([fuel.id]);

    // The bank's own words never leave with a summary.
    expect(JSON.stringify(summary)).not.toContain('XX8821');

    expect(parseExpenseIntent('how much did I spend on rent this month')).toEqual({ period: 'month', category: 'Housing & Rent' });
    expect(parseExpenseIntent('how much did I spend this week?')).toEqual({
      period: 'week',
    });
    expect(parseExpenseIntent('show my expenses today')).toEqual({
      period: 'today',
    });
  });
});
