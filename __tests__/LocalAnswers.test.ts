import { describeTime, describeTimeElsewhere, parseTimeQuestion } from '../src/agent/LocalAnswers';
import { needsWebSearch, relevantNews, wantsCurrent } from '../src/web/WebSearch';

describe('time, date and day on the phone', () => {
  test.each([
    ['Tell me currently what time it is', { kind: 'time' }],
    ['what time is it', { kind: 'time' }],
    ["what's the time now?", { kind: 'time' }],
    ['current time', { kind: 'time' }],
    ['time', { kind: 'time' }],
    ['what time is it in London', { kind: 'time', place: 'London' }],
    ['time in New York right now', { kind: 'time', place: 'New York' }],
    ["what's today's date", { kind: 'date' }],
    ['what day is it today', { kind: 'day' }],
  ])('%s', (p, want) => {
    expect(parseTimeQuestion(p)).toEqual(want);
  });

  test.each(['what time is my meeting', 'remind me at 5', 'set a timer for 10 minutes', 'times table of 7'])(
    'not a time question: %s',
    p => expect(parseTimeQuestion(p)).toBeNull(),
  );

  test('answers read naturally', () => {
    const now = new Date(2026, 11, 10, 12, 31);
    expect(describeTime({ kind: 'time' }, now)).toBe("It's **12:31 PM** on Thursday, 10 December 2026.");
    expect(describeTime({ kind: 'date' }, now)).toBe('Today is Thursday, 10 December 2026.');
    expect(describeTime({ kind: 'day' }, now)).toBe("It's Thursday today (10 December).");
  });

  test('another city, from its UTC offset', () => {
    const now = new Date(Date.UTC(2026, 11, 10, 7, 1));
    const text = describeTimeElsewhere('London, United Kingdom', 0, now);
    expect(text).toContain('**London, United Kingdom**');
    expect(text).toMatch(/it's \*\*7:01 AM\*\*/);
  });
});

describe('search only when it should', () => {
  test.each([
    'Tell me currently what time it is',
    'what are you doing right now',
    'tell me a joke about today',
    'explain how a live wire works',
  ])('no search: %s', p => {
    expect(needsWebSearch(p)).toBe(false);
  });

  test.each(['today gold rate', 'latest news', 'iPhone 16 price', 'who won the IPL final', 'weather in Nellore', 'who is the current prime minister of UK'])(
    'search: %s',
    p => expect(needsWebSearch(p) || wantsCurrent(p)).toBe(true),
  );

  test('headlines must be about the question', () => {
    const r = (title: string) => ({ title, url: `https://n/${title}`, snippet: title, site: 'x', news: true });
    const kept = relevantNews('currently what time it is', [r('Alternating current magnetorheometer'), r('Rachel Maddow Show')]);
    expect(kept).toEqual([]);
    expect(relevantNews('today gold rate', [r('Gold rate today: 22K at ₹7,150'), r('Fed rates')]).map(x => x.title)).toEqual([
      'Gold rate today: 22K at ₹7,150',
    ]);
  });
});
