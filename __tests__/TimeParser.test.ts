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
