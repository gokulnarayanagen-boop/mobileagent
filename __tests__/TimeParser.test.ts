import {
  parseDayRange,
  parseReminderRequest,
  presetTime,
  whenLabel,
} from '../src/plans/timeParser';

// Wednesday 9 December 2026, 10:00 local time.
const NOW = new Date(2026, 11, 9, 10, 0, 0, 0);

function at(dayOffset: number, h: number, m = 0): number {
  const d = new Date(NOW);
  d.setDate(d.getDate() + dayOffset);
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

describe('parseReminderRequest', () => {
  test('clock time later today', () => {
    const r = parseReminderRequest('remind me to call mom at 7 pm', NOW);
    expect(r.title.toLowerCase()).toBe('call mom');
    expect(r.dueAt).toBe(at(0, 19));
    expect(r.hadTime).toBe(true);
    expect(r.repeat).toBe('none');
  });

  test('relative minutes', () => {
    const r = parseReminderRequest('remind me in 20 minutes to drink water', NOW);
    expect(r.title.toLowerCase()).toBe('drink water');
    expect(r.dueAt).toBe(NOW.getTime() + 20 * 60000);
  });

  test('tomorrow morning', () => {
    const r = parseReminderRequest('remind me tomorrow morning to pay rent', NOW);
    expect(r.title.toLowerCase()).toBe('pay rent');
    expect(r.dueAt).toBe(at(1, 9));
  });

  test('bare hour picks the next one ahead', () => {
    const r = parseReminderRequest('remind me to take medicine at 8', NOW);
    // 8 AM already passed, so 8 PM today.
    expect(r.dueAt).toBe(at(0, 20));
  });

  test('repeating weekdays', () => {
    const r = parseReminderRequest('remind me to stretch every weekday at 11am', NOW);
    expect(r.repeat).toBe('weekdays');
    expect(r.dueAt).toBe(at(0, 11));
  });

  test('no time given defaults to about an hour from now', () => {
    const r = parseReminderRequest('remind me to check the oven', NOW);
    expect(r.hadTime).toBe(false);
    expect(r.dueAt).toBeGreaterThanOrEqual(NOW.getTime() + 55 * 60000);
    expect(r.dueAt).toBeLessThanOrEqual(NOW.getTime() + 65 * 60000);
  });
});

describe('labels and ranges', () => {
  test('whenLabel for today and tomorrow', () => {
    expect(whenLabel(at(0, 19), NOW)).toBe('Today · 7:00 PM');
    expect(whenLabel(at(1, 9), NOW)).toBe('Tomorrow · 9:00 AM');
  });

  test('presets', () => {
    expect(presetTime('evening', NOW)).toBe(at(0, 19));
    expect(presetTime('tomorrow_morning', NOW)).toBe(at(1, 9));
  });

  test('day range for tomorrow', () => {
    const r = parseDayRange("what's on tomorrow", NOW);
    expect(r.start).toBe(at(1, 0));
    expect(r.days).toBe(1);
  });
});

describe('the ways people say when', () => {
  const day = (month: number, d: number, h: number, m = 0, y = 2026) => new Date(y, month, d, h, m, 0, 0).getTime();
  test.each([
    ['remind me at half past six to call mom', 'Call mom', at(0, 18, 30)],
    ['remind me tomorrow at six thirty am to go for a walk', 'Go for a walk', at(1, 6, 30)],
    ['remind me tomorrow morning 6 to call Ravi', 'Call Ravi', at(1, 6)],
    ['remind me in an hour and a half to check the oven', 'Check the oven', NOW.getTime() + 90 * 60000],
    ['remind me after half an hour to call mom', 'Call mom', NOW.getTime() + 30 * 60000],
    ['remind me in one hour thirty minutes to leave', 'Leave', NOW.getTime() + 90 * 60000],
    ['remind me ten minutes from now to switch off the motor', 'Switch off the motor', NOW.getTime() + 10 * 60000],
    ['remind me tonight at 9 to lock the door', 'Lock the door', at(0, 21)],
    ['remind me at night to take tablets', 'Take tablets', at(0, 21)],
    ['remind me tomorrow night to pack', 'Pack', at(1, 21)],
    ['remind me on 25th December at 6 pm to call Priya', 'Call Priya', day(11, 25, 18)],
    ['remind me on December 25 to call Priya', 'Call Priya', day(11, 25, 9)],
    ['remind me on the 5th at 10 am to pay rent', 'Pay rent', day(0, 5, 10, 0, 2027)],
    ['remind me next week to renew the insurance', 'Renew the insurance', at(7, 9)],
    ['set a reminder for 5 pm to pick up the kids', 'Pick up the kids', at(0, 17)],
    ['remind me to call the two plumbers at 5', 'Call the two plumbers', at(0, 17)],
    ['remind me in 2 days to call the bank', 'Call the bank', at(2, 9)],
    ['remind me to take my evening tablets at 8 pm', 'Take my evening tablets', at(0, 20)],
    ["don't let me forget to call Ravi at 7", 'Call Ravi', at(0, 19)],
  ])('%s', (said, title, dueAt) => {
    const r = parseReminderRequest(said, NOW);
    expect(r.title).toBe(title);
    expect(new Date(r.dueAt).toString()).toBe(new Date(dueAt).toString());
  });

  test('every night and every morning repeat daily', () => {
    expect(parseReminderRequest('remind me every night at 10 to take tablets', NOW)).toMatchObject({ title: 'Take tablets', repeat: 'daily', dueAt: at(0, 22) });
    expect(parseReminderRequest('remind me every morning at 7 to walk', NOW)).toMatchObject({ repeat: 'daily', dueAt: at(1, 7) });
  });

  test('a repeat reminders cannot do is said, not swallowed', () => {
    expect(parseReminderRequest('remind me every hour to drink water', NOW)).toMatchObject({ title: 'Drink water', cantRepeat: 'every hour', repeat: 'none' });
  });

  test('tonight at 12 is after midnight', () => {
    expect(parseReminderRequest('remind me tonight at 12 to call Ravi', NOW).dueAt).toBe(at(1, 0));
  });

  test('ranges for a weekend or a date', () => {
    expect(parseDayRange('this weekend', NOW).start).toBe(at(3, 0));
    expect(parseDayRange("what's on 25th december", NOW).start).toBe(new Date(2026, 11, 25).getTime());
  });
});
