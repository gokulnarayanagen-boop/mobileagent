import {
  answerInstantGreeting,
  convertUnitsQuestion,
  describeTime,
  describeTimeElsewhere,
  evaluateMathQuestion,
  parseQuickActionIntent,
  parseTimeQuestion,
} from '../src/agent/LocalAnswers';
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

describe('speech errors in plain words', () => {
  const { speechErrorText } = require('../src/voice/VoiceService');
  test('a busy mic is a retry, not "download Whisper"', () => {
    expect(speechErrorText(8)).toContain('try again');
    expect(speechErrorText(5)).not.toContain('Whisper');
    expect(speechErrorText(7)).toContain('didn’t hear anything');
    expect(speechErrorText(13)).toContain('Download Whisper');
  });
});

describe('offline calculator and unit converter', () => {
  test('evaluates arithmetic, percentages, GST/tips, and bill splits safely', () => {
    expect(evaluateMathQuestion('what is 18% of 2450')).toBe(
      '**441** (18% of 2,450)',
    );
    expect(evaluateMathQuestion('2450 + 18% gst')).toContain('**2,891**');
    expect(evaluateMathQuestion('split 3480 between 4 people')).toBe(
      '**870** each (3,480 ÷ 4)',
    );
    expect(evaluateMathQuestion('calculate (145 * 12) / 5')).toBe('**348**');
    expect(evaluateMathQuestion('sqrt(144) + 8')).toBe('**20**');
    // Guardrails: dates, phone numbers, and sentences are ignored
    expect(evaluateMathQuestion('2026-12-10')).toBeNull();
    expect(evaluateMathQuestion('+91 98765 43210')).toBeNull();
    expect(evaluateMathQuestion('remind me in 15 minutes')).toBeNull();
  });

  test('converts length, temperature, weight, volume, speed, and area', () => {
    expect(convertUnitsQuestion('100 km in miles')).toBe(
      '100 km = **62.1371 miles**',
    );
    expect(convertUnitsQuestion('convert 98.6 fahrenheit to celsius')).toBe(
      '98.6°F = **37°C**',
    );
    expect(convertUnitsQuestion('150 lbs to kg')).toBe(
      '150 lb = **68.0389 kg**',
    );
    expect(convertUnitsQuestion('how many feet in 2 meters')).toBe(
      '2 m = **6.5617 ft**',
    );
    expect(convertUnitsQuestion('100 km to kg')).toBeNull();
  });
});

describe('instant greetings and quick action intents', () => {
  test('answers short greetings and identity prompts without swallowing confirmative replies', () => {
    expect(answerInstantGreeting('hi', 'Sam')).toBe('Hey, Sam! How can I help?');
    expect(answerInstantGreeting('Hello Dex!')).toContain('Hey');
    expect(answerInstantGreeting('good morning', 'Sam')).toContain('Good morning, Sam');
    expect(answerInstantGreeting('thanks!')).toContain('welcome');
    expect(answerInstantGreeting('who are you?')).toContain('Dex');
    expect(answerInstantGreeting('what can you do')).toContain('messages');

    expect(answerInstantGreeting('yes')).toBeNull();
    expect(answerInstantGreeting('no')).toBeNull();
    expect(answerInstantGreeting('ok')).toBeNull();
    expect(answerInstantGreeting('hi check my messages')).toBeNull();
    expect(answerInstantGreeting('thanks for checking my email about rent')).toBeNull();
  });

  test('detects quick phone action intents and rejects informational/settings queries', () => {
    expect(parseQuickActionIntent('open WhatsApp')).toEqual({ kind: 'open_app', query: 'WhatsApp' });
    expect(parseQuickActionIntent('launch YouTube app')).toEqual({ kind: 'open_app', query: 'YouTube' });
    expect(parseQuickActionIntent('Check battery and device controls')).toEqual({ kind: 'device_status' });
    expect(parseQuickActionIntent("what's my battery")).toEqual({ kind: 'device_status' });
    expect(parseQuickActionIntent('Summarize what is on my screen')).toEqual({ kind: 'read_screen' });
    expect(parseQuickActionIntent('Set a 15 minute timer')).toEqual({
      kind: 'set_timer',
      durationLabel: '15m',
      seconds: 900,
    });
    expect(parseQuickActionIntent('15-min timer')).toEqual({
      kind: 'set_timer',
      durationLabel: '15m',
      seconds: 900,
    });
    expect(parseQuickActionIntent('Set alarm for 7:30 am')).toEqual({
      kind: 'set_alarm',
      hour: 7,
      minute: 30,
      label: 'Dex',
    });
    expect(parseQuickActionIntent('read my clipboard')).toEqual({ kind: 'read_clipboard' });

    expect(parseQuickActionIntent('open a bank account')).toBeNull();
    expect(parseQuickActionIntent('open hotspot settings')).toBeNull();
    expect(parseQuickActionIntent('how to save battery')).toBeNull();
    expect(parseQuickActionIntent('battery saver on')).toBeNull();
    expect(parseQuickActionIntent('what time is my meeting')).toBeNull();
  });
});
