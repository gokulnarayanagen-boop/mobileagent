import { clockLabel, clockTimes, digits, parseClock, parseDuration, percents } from '../src/agent/Numbers';

describe('spoken numbers', () => {
  test.each([
    ['set the volume to forty percent', 'set the volume to 40 percent'],
    ['what is twenty five percent of three thousand six hundred', 'what is 25 percent of 3600'],
    ['add two hundred rupees for petrol', 'add 200 rupees for petrol'],
    ['add two hundred and fifty rupees', 'add 250 rupees'],
    ['one lakh fifty thousand', '150000'],
    ['1.5 lakh', '150000'],
    ['a hundred rupees', '100 rupees'],
    ['call nine eight seven six five four three two one zero', 'call 9 8 7 6 5 4 3 2 1 0'],
    ['one minute', '1 minute'],
    // Words, not counts.
    ['play the second one', 'play the second one'],
    ['the first one', 'the first one'],
    ['someone called', 'someone called'],
    ['often attend', 'often attend'],
  ])('%s', (said, want) => expect(digits(said)).toBe(want));

  test('percentages, with the volume mishearing', () => {
    expect(percents('set the volume to forty per cent')).toBe('set the volume to 40%');
    expect(percents('Set the volume 240%')).toBe('Set the volume to 40%');
    expect(percents('what is 240% of 50')).toBe('what is 240% of 50');
  });
});

describe('lengths of time', () => {
  test.each([
    ['ten minutes', 600, '10m'],
    ['set a timer for ten minutes', 600, '10m'],
    ['15-min timer', 900, '15m'],
    ['half an hour', 1800, '30m'],
    ['a half hour timer', 1800, '30m'],
    ['an hour and a half', 5400, '1h 30m'],
    ['one and a half hours', 5400, '1h 30m'],
    ['1 hour 30 minutes', 5400, '1h 30m'],
    ['one hour thirty', 5400, '1h 30m'],
    ['two hours', 7200, '2h'],
    ['a minute', 60, '1m'],
    ['ninety seconds', 90, '1m 30s'],
    ['quarter of an hour', 900, '15m'],
    ['1.5 hours', 5400, '1h 30m'],
    ['a couple of minutes', 120, '2m'],
    ['twenty five mins', 1500, '25m'],
  ])('%s', (said, seconds, label) => {
    expect(parseDuration(said)).toMatchObject({ seconds, label });
  });

  test.each(['set a timer', 'at 5', 'five', 'the minute hand', 'set an alarm for 6:30 am'])('no length in: %s', said =>
    expect(parseDuration(said)).toBeNull(),
  );
});

describe('clock times', () => {
  test.each([
    ['set an alarm for six thirty in the morning', 6, 30, 'am'],
    ['set an alarm for 6.30 AM', 6, 30, 'am'],
    ['set an alarm for 6 30', 6, 30, null],
    ['set alarm for 7:30 am', 7, 30, 'am'],
    ['wake me up at five forty five', 5, 45, null],
    ['alarm 630 am', 6, 30, 'am'],
    ['at 1130', 11, 30, null],
    ['set an alarm for 5:30 in the evening', 5, 30, 'pm'],
    ['alarm for half past six', 6, 30, null],
    ['alarm at quarter to seven', 6, 45, null],
    ['alarm at quarter past five', 5, 15, null],
    ['wake me at ten to six', 5, 50, null],
    ["seven o'clock", 7, 0, null],
    ['7 o clock in the evening', 7, 0, 'pm'],
    ['at 7 p.m.', 7, 0, 'pm'],
    ['at 9 at night', 9, 0, 'pm'],
    ['at 12 at night', 12, 0, 'am'],
    ['tomorrow morning 6', 6, 0, 'am'],
    ['at noon', 12, 0, 'pm'],
    ['at midnight', 12, 0, 'am'],
    ['at 19:30', 19, 30, null],
    ['six oh five', 6, 5, null],
    ['on Friday at eleven thirty', 11, 30, null],
    ['wake me up at 6', 6, 0, null],
  ])('%s', (said, hour, minute, half) => {
    expect(parseClock(said)).toEqual({ hour, minute, half });
  });

  test.each(['set an alarm', 'in 20 minutes', 'for 10 minutes', 'volume to 40%', 'buy 6 eggs', 'my room number is 304'])(
    'no clock time in: %s',
    said => expect(parseClock(said)).toBeNull(),
  );

  test('leaves the rest of the sentence as it was said', () => {
    expect(clockTimes('call the two plumbers at five')).toBe('call the two plumbers at 5');
    expect(clockTimes('remind me to check one thing at six thirty')).toBe('remind me to check one thing at 6:30');
    expect(clockLabel(18, 30)).toBe('6:30 PM');
    expect(clockLabel(0, 5)).toBe('12:05 AM');
  });
});
