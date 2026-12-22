/** Small rules inside the day screens: where things open, what gets sent, what is safe to spend. */
import type { MemoryItem } from '../src/native/DayNative';
import type { ScamHit } from '../src/day/scam';
import { noteText } from '../src/day/note';
import { afterBuying, firstLimit, limitStep, safeSpend } from '../src/day/safeSpend';
import { spendDays } from '../src/day/spending';
import type { ParsedTransaction } from '../src/agent/OtpAndExpenses';
import { underKeyboard } from '../src/ui/components/KeyboardPad';
import { backToToday, isEvening, placeFor } from '../src/ui/day/DayShell';
import { moonPath } from '../src/ui/day/DiaryScreen';
import { spanText } from '../src/ui/day/FocusScreen';
import { planIn } from '../src/ui/day/MemoryScreen';
import { peopleHeadline } from '../src/ui/day/PeopleScreen';
import { plansHeadline } from '../src/ui/day/PlansScreen';
import { familyText } from '../src/ui/day/ScamScreen';
import { has } from '../src/ui/day/StartScreen';
import type { NativePermissionStatus } from '../src/native/DeviceAgent';

jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null }));
jest.mock('lucide-react-native', () => new Proxy({}, { get: (_t, p) => (p === '__esModule' ? true : () => null) }));

const at = (day: number, h = 0, m = 0) => new Date(2026, 11, day, h, m).getTime();
const NOW = at(22, 11, 10);

describe('where a notification opens the app', () => {
  test.each([
    ['people', 'people', []],
    ['scam', 'people', ['scam']],
    ['notme', 'money', ['notme']],
    ['spend', 'money', ['spend']],
    ['rules', 'plans', ['rules']],
    ['diary', 'today', ['diary']],
  ])('%s', (name, tab, pages) => {
    expect(placeFor(name)).toEqual({ tab, pages });
  });
  test('anything else is not a place', () => {
    expect(placeFor('models')).toBeNull();
    expect(placeFor('')).toBeNull();
    expect(placeFor(undefined)).toBeNull();
  });
});

test('after half an hour away the day comes first, unless a notification said where to go', () => {
  const left = at(22, 9, 0);
  const visited = at(22, 8, 50);
  expect(backToToday(left, visited, at(22, 9, 20))).toBe(false);
  expect(backToToday(left, visited, at(22, 9, 31))).toBe(true);
  // "Amma is waiting" was tapped: People was set a moment before the app came to the front.
  expect(backToToday(left, at(22, 9, 45), at(22, 9, 45) + 80)).toBe(false);
  expect(backToToday(0, 0, at(22, 9, 45))).toBe(false);
});

test('the first page calls the morning note on only when it is', () => {
  const may = { smsRead: true, notificationListener: false, postNotifications: true } as NativePermissionStatus;
  // Alerts were allowed long before, for something else.
  expect(has(may, 'note', false)).toBe(false);
  expect(has(may, 'note', true)).toBe(true);
  expect(has({ ...may, postNotifications: false }, 'note', true)).toBe(false);
  expect([has(may, 'sms', false), has(may, 'chats', false), has(may, 'shots', false), has(null, 'sms', false)]).toEqual([true, false, false, false]);
});

test('Today turns to night at eight, and back at four', () => {
  expect([19, 20, 23, 0, 3, 4, 12].map(h => isEvening(at(22, h)))).toEqual([false, true, true, true, true, false, false]);
});

describe('safe to spend', () => {
  const spent = (day: number, amount: number): ParsedTransaction => ({ id: `${day}-${amount}`, kind: 'debit', amount, currency: '₹', merchant: 'Shop', category: 'Other', timestamp: at(day, 9) } as ParsedTransaction);
  const month = (...t: ParsedTransaction[]) => spendDays(t, new Set(), 22, NOW);
  const bill = { id: 'b', name: 'Power bill', amount: 1000, dueDay: at(26), ends: false };

  test('a month Dex saw in full uses the whole limit', () => {
    const s = safeSpend(30000, month(spent(5, 9000)), [bill], NOW, at(1) - 1);
    expect([s.share, s.shareDays, s.left, s.daysLeft, s.today]).toEqual([30000, 31, 20000, 10, 2000]);
  });
  test('installed on the 22nd: only ten days of the limit count', () => {
    const s = safeSpend(31000, month(spent(22, 500)), [], NOW, at(22, 9));
    expect([s.share, s.shareDays, s.left, s.today, s.after]).toEqual([10000, 10, 9500, 500, 1000]);
  });
  test('spent more than today had: nothing is left today, and the other days get less', () => {
    const s = safeSpend(31000, month(spent(22, 2800)), [], NOW, at(22, 9));
    expect([s.today, s.after]).toEqual([0, 800]);
    expect(afterBuying(s, 900)).toEqual({ perDay: 700, over: 0 });
    expect(afterBuying(s, 8000)).toEqual({ perDay: 0, over: 800 });
  });
  test('without a limit there is nothing to say', () => {
    expect(safeSpend(0, month(), [], NOW).today).toBe(0);
  });
  test('a first limit is a plain number until there are days to go by', () => {
    expect(firstLimit(month(spent(22, 1749)), [], NOW, at(22, 9))).toBe(20000);
    expect(firstLimit(month(spent(3, 22000)), [], NOW, 0)).toBe(31000);
    expect([limitStep(5000), limitStep(20000)]).toEqual([500, 1000]);
  });
});

describe('a warning for the family', () => {
  const hit = (h: Partial<ScamHit>): { app: string; hit: ScamHit } => ({ app: 'SMS', hit: { pretends: '', reasons: [], link: '', ...h } });
  test.each<[Partial<ScamHit>, string]>([
    [{ pretends: 'your bank', reasons: ['secret'] }, 'I got a fake SMS that says it is from our bank. Please do not share any OTP or PIN.'],
    [{ pretends: 'the power company', reasons: ['rush', 'callback'] }, 'I got a fake SMS that says it is from the power company. Please do not answer it or pay anything.'],
    [{ reasons: ['link'], link: 'bank-kyc.example' }, 'I got a fake SMS. Please do not tap the link.'],
  ])('%#', (h, text) => {
    expect(familyText(hit(h))).toBe(text);
  });
  test('it never repeats the link itself', () => {
    expect(familyText(hit({ reasons: ['link'], link: 'bank-kyc.example' }))).not.toContain('example');
  });
});

describe('a plan inside a message', () => {
  const said = (body: string, kind: MemoryItem['kind'] = 'chat', when = at(22, 9)): MemoryItem => ({ id: '1', kind, app: 'WhatsApp', who: 'Ravi', body, at: when, mine: false, extra: '', score: 1 });
  test('its day is counted from when it was written', () => {
    const p = planIn([said('Can we do the demo Thursday at 4 pm?')], NOW);
    expect(p && new Date(p.dueAt!).toDateString()).toBe(new Date(2026, 11, 24).toDateString());
    expect(p && new Date(p.dueAt!).getHours()).toBe(16);
    expect(p?.text).toMatch(/demo, with Ravi$/i);
  });
  test('over already, without a time, or not a message: nothing to add', () => {
    expect(planIn([said('Lunch today at 10 am')], NOW)).toBeNull();
    expect(planIn([said('See you soon')], NOW)).toBeNull();
    expect(planIn([said('Meeting tomorrow at 4 pm', 'shot')], NOW)).toBeNull();
  });
});

test('the moon starts as a crescent and ends full', () => {
  expect(moonPath(0)).toContain('A132.0 132 0 0 0 132 0Z');
  expect(moonPath(0.5)).toContain('A0.0 132');
  expect(moonPath(1)).toContain('A132.0 132 0 0 1 132 0Z');
});

test('minutes as people say them', () => {
  expect([0, 45, 60, 72, 135].map(spanText)).toEqual(['0 min', '45 min', '1 h', '1 h 12 min', '2 h 15 min']);
});

test('how much the keyboard covers', () => {
  expect(underKeyboard(800, 500)).toBe(300);
  expect(underKeyboard(480, 500)).toBe(0);
  expect(underKeyboard(800, null)).toBe(0);
});

test('headlines count in words', () => {
  expect([0, 1, 3].map(n => peopleHeadline(n, false))).toEqual(['Nobody is waiting', 'One person is waiting', 'Three people are waiting']);
  expect(peopleHeadline(0, true)).toBe('Everyone has an answer');
  const line = { id: 'a', kind: 'todo' as const, time: 'Any time', what: 'Milk', from: '', at: 0, timed: false, done: false };
  expect(plansHeadline([line], at(22), NOW)).toBe('One thing today');
  expect(plansHeadline([line, line], at(25), NOW)).toBe('Two things on Friday');
  expect(plansHeadline([{ ...line, done: true }], at(22), NOW)).toBe('Nothing left today');
  expect(plansHeadline([], at(23), NOW)).toBe('Nothing tomorrow');
  // Dex's own job and a call that has been are nothing to do.
  expect(plansHeadline([{ ...line, job: true }, { ...line, kind: 'event', timed: true, at: at(22, 9) }], at(22), NOW)).toBe('Nothing left today');
});

test('the morning note leaves out what the title and the clock say', () => {
  const n = noteText({ now: at(22, 7, 30), waiting: [{ id: '1', name: 'Amma', says: 'Call me', at: at(22, 6), app: 'WhatsApp', count: 1 }], bills: [], plans: [] }, 'morning');
  expect(n.title).toBe('Tuesday 22 December');
  expect(n.text).toBe('Amma is waiting.');
  expect(n.spoken).toMatch(/^Good morning\. Amma is waiting\./);
});
