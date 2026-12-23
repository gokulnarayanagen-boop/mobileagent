/** The day as it is put together from the phone: messages, chats, payments, bills and fakes. */
import type { CapturedNotificationInfo, SmsMessageInfo } from '../src/native/DeviceAgent';

const mockPhone = {
  sms: [] as SmsMessageInfo[],
  notices: [] as CapturedNotificationInfo[],
  perms: { smsRead: true, notificationListener: true },
  bank: true,
  scam: { on: true, quiet: [] as string[], trusted: [] as string[] },
  since: 0,
  widgets: [] as Array<Record<string, unknown>>,
  hidden: [] as string[],
  taps: [] as Array<Record<string, unknown>>,
  askedFrom: [] as number[],
  rings: [] as Array<{ id: string; title: string }>,
};

jest.mock('@react-native-async-storage/async-storage', () => {
  const store: Record<string, string> = {};
  return { __esModule: true, default: { getItem: async (k: string) => store[k] ?? null, setItem: async (k: string, v: string) => void (store[k] = v), removeItem: async (k: string) => void delete store[k] } };
});
jest.mock('../src/native/DeviceAgent', () => ({
  DeviceAgent: {
    getPermissionStatus: async () => mockPhone.perms,
    readingSince: async () => mockPhone.since,
    readSms: async () => mockPhone.sms,
    readSmsSince: async (from: number) => {
      mockPhone.askedFrom.push(from);
      return mockPhone.sms.filter(m => m.isInbox);
    },
    getRecentNotifications: async () => mockPhone.notices,
  },
}));
jest.mock('../src/native/DayNative', () => ({
  DayNative: {
    available: true,
    memory: async () => ({ bank: mockPhone.bank }),
    scam: async () => mockPhone.scam,
    waiting: async () => mockPhone.notices,
    widgetTaps: async () => mockPhone.taps.splice(0),
    saveWidget: async (d: Record<string, unknown>) => void mockPhone.widgets.push(d),
    changeMemory: async (c: { hidden?: string[] }) => void (mockPhone.hidden = c.hidden ?? mockPhone.hidden),
    markScam: async (from: string, as: 'quiet' | 'trusted', on: boolean) => {
      const key = require('../src/day/DayStore').senderKey(from);
      mockPhone.scam[as] = on ? [...mockPhone.scam[as], key] : mockPhone.scam[as].filter((x: string) => x !== key);
    },
  },
}));
jest.mock('../src/plans/PlansStore', () => ({
  buildAgenda: async () => ({ items: [], calendarConnected: false }),
  PlansStore: {
    all: () => mockPhone.rings,
    refresh: async () => mockPhone.rings,
    remove: async (rid: string) => void (mockPhone.rings = mockPhone.rings.filter(r => r.id !== rid)),
    putBack: async (r: { id: string; title: string }) => void mockPhone.rings.push(r),
  },
}));

import { DayStore, findScams, senderKey } from '../src/day/DayStore';

const NOW = new Date(2026, 11, 22, 11, 10).getTime();
let id = 0;
const sms = (address: string, body: string, minsAgo = 5, more: Partial<SmsMessageInfo> = {}): SmsMessageInfo => ({ id: String(++id), address, contactName: '', body, timestamp: NOW - minsAgo * 60000, isInbox: true, ...more } as SmsMessageInfo);
const chat = (title: string, text: string, minsAgo = 5, more: Partial<CapturedNotificationInfo> = {}): CapturedNotificationInfo => ({ key: `k${++id}`, packageName: 'com.whatsapp', appName: 'WhatsApp', title, text, timestamp: NOW - minsAgo * 60000, canReply: true, ...more });
const FAKE = 'Dear customer your electricity connection will be disconnected tonight at 9.30 pm because your previous month bill was not updated. Please immediately contact our officer 9812345678';

beforeAll(() => {
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
});
afterAll(() => {
  jest.useRealTimers();
});
beforeEach(() => {
  Object.assign(mockPhone, { sms: [], notices: [], perms: { smsRead: true, notificationListener: true }, bank: true, scam: { on: true, quiet: [], trusted: [] }, since: NOW - 3600000, askedFrom: [] });
});

test('one look at the phone fills the whole day', async () => {
  mockPhone.notices = [chat('Amma', 'Call me once', 30), chat('Offers', 'Join now', 20, { isGroup: true })];
  mockPhone.sms = [
    sms('HDFCBK', 'Rs.450.00 debited from a/c **4521 on 22-12-26 to VPA swiggy@icici (UPI Ref No 635712345678). Not you? Call 18002586161 -HDFC Bank'),
    sms('TSSPDCL', 'Your electricity bill of Rs 1840 for USC 112345678 is due on 26-12-2026. Pay at tgsouthernpower.org'),
    sms('+919812345678', FAKE),
  ];
  await DayStore.refresh();
  const d = DayStore.get();
  expect(d.ready).toBe(true);
  expect(d.firstDay).toBe(true);
  expect(d.waiting.map(p => p.name)).toEqual(['Amma']);
  expect(d.week[6].total).toBe(450);
  expect(d.weekBefore).toBeNull();
  expect(d.bills.map(b => [b.name, b.amount])).toEqual([['Power bill', 1840]]);
  expect(d.scams.map(s => [s.from, s.hit.pretends])).toEqual([['+919812345678', 'the power company']]);
  expect(mockPhone.widgets[mockPhone.widgets.length - 1]).toMatchObject({ money: { spent: '₹450', any: true }, plans: [], show: { names: true, money: true } });
});

test('answered people leave, and come back when it did not go or they write again', async () => {
  mockPhone.notices = [chat('Ravi', 'Lunch?', 10)];
  await DayStore.refresh();
  const [ravi] = DayStore.get().waiting;
  await DayStore.answered(ravi);
  await DayStore.refresh();
  expect(DayStore.get().waiting).toHaveLength(0);
  // The alert is still there, so the widget is told too.
  expect(mockPhone.widgets[mockPhone.widgets.length - 1]).toMatchObject({ gone: [{ name: 'Ravi', at: ravi.at }] });
  await DayStore.notAnswered(ravi);
  expect(DayStore.get().waiting.map(p => p.name)).toEqual(['Ravi']);
  await DayStore.answered(ravi);
  mockPhone.notices = [chat('Ravi', 'Hello?', -1)];
  await DayStore.refresh();
  expect(DayStore.get().waiting.map(p => p.says)).toEqual(['Hello?']);
});

test('someone hidden is not listed, on the widget or in the memory', async () => {
  mockPhone.notices = [chat('Broker', 'New flat', 10)];
  await DayStore.hide('Broker');
  expect(DayStore.get().waiting).toHaveLength(0);
  expect(mockPhone.hidden).toEqual(['Broker']);
  await DayStore.unhide('Broker');
  expect(DayStore.get().waiting).toHaveLength(1);
});

test('a paid bill leaves Coming up and stays ticked on its day', async () => {
  mockPhone.sms = [sms('TSSPDCL', 'Your electricity bill of Rs 990 for USC 112345678 is due on 22-12-2026.')];
  await DayStore.refresh();
  const bill = DayStore.get().bills[0];
  expect(DayStore.get().plans.map(p => [p.what, p.done])).toEqual([['Power bill, ₹990', false]]);
  mockPhone.rings = [{ id: 'r1', title: 'Pay the power bill, ₹990' }, { id: 'r2', title: 'Buy milk' }];
  await DayStore.tick(`bill_${bill.id}`, true);
  // Paid: its reminder is not needed any more.
  expect(mockPhone.rings.map(r => r.id)).toEqual(['r2']);
  expect(DayStore.get().bills).toHaveLength(0);
  await DayStore.refresh();
  expect(DayStore.get().plans.map(p => p.done)).toEqual([true]);
  await DayStore.tick(`bill_${bill.id}`, false);
  expect(mockPhone.rings.map(r => r.id)).toEqual(['r2', 'r1']);
  expect(DayStore.get().bills).toHaveLength(1);
});

test('a bill paid on the widget while Dex was closed', async () => {
  DayStore.reset();
  mockPhone.sms = [sms('TSSPDCL', 'Your electricity bill of Rs 770 for USC 112345678 is due on 22-12-2026.')];
  await DayStore.refresh();
  const bill = DayStore.get().bills[0];
  DayStore.reset();
  mockPhone.rings = [{ id: 'r1', title: 'Pay the power bill, ₹770' }];
  mockPhone.taps = [{ id: 'tap_1', act: 'done', kind: 'bill', key: `bill_${bill.id}` }];
  await DayStore.refresh();
  expect(DayStore.get().bills).toHaveLength(0);
  expect(DayStore.get().plans.map(p => p.done)).toEqual([true]);
  expect(mockPhone.rings).toEqual([]);
  expect(mockPhone.widgets[mockPhone.widgets.length - 1]).toMatchObject({ taken: ['tap_1'], plans: [] });
});

test('what is off is not read', async () => {
  mockPhone.sms = [sms('HDFCBK', 'Rs.450.00 debited from a/c **4521 to VPA swiggy@icici')];
  mockPhone.bank = false;
  await DayStore.refresh();
  expect(mockPhone.askedFrom).toEqual([]);
  expect(DayStore.get().week[6].total).toBe(0);
  // Money says why it is empty.
  expect(DayStore.get().access).toMatchObject({ sms: true, money: false });
  mockPhone.perms = { smsRead: false, notificationListener: false };
  mockPhone.notices = [chat('Amma', 'Hi')];
  await DayStore.refresh();
  expect(DayStore.get().waiting).toHaveLength(0);
  expect(DayStore.get().access).toEqual({ sms: false, chats: false, calendar: false, money: false });
});

describe('fakes', () => {
  test('hidden or trusted senders are not shown again, however the number is written', async () => {
    mockPhone.sms = [sms('+91 98123 45678', FAKE)];
    await DayStore.refresh();
    const [s] = DayStore.get().scams;
    await DayStore.settleScam(s, 'quiet', true);
    expect(DayStore.get().scams).toHaveLength(0);
    mockPhone.sms = [sms('9812345678', FAKE, 1)];
    await DayStore.refresh();
    expect(DayStore.get().scams).toHaveLength(0);
    await DayStore.settleScam(s, 'quiet', false);
    expect(DayStore.get().scams).toHaveLength(1);
  });
  test('only the last week, only what came in, and nothing when it is off', async () => {
    expect(findScams([sms('+919812345678', FAKE, 8 * 1440)], [], [], [], NOW)).toHaveLength(0);
    expect(findScams([sms('+919812345678', FAKE, 5, { isInbox: false })], [], [], [], NOW)).toHaveLength(0);
    expect(findScams([sms('+919812345678', FAKE)], [], [], [], NOW)).toHaveLength(1);
    mockPhone.sms = [sms('+919812345678', FAKE)];
    mockPhone.scam.on = false;
    await DayStore.refresh();
    expect(DayStore.get().scams).toHaveLength(0);
  });
  test('the same sender has one key', () => {
    expect(new Set(['+91 98123 45678', '9812345678', '098123-45678'].map(senderKey)).size).toBe(1);
    expect(senderKey('José')).toBe(senderKey('jose'));
  });
});
