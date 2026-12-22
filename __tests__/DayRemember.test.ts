import { answerPrompt, bestHits, checkedAnswer, copyable, hitFrom, marked, plainAnswer, questionsToTry, understand } from '../src/day/remember';
import type { MemoryItem } from '../src/native/DayNative';

const NOW = new Date(2026, 11, 22, 9, 0).getTime();
const at = (d: number, m: number, h = 12, min = 0) => new Date(2026, m - 1, d, h, min).getTime();
let id = 0;
const hit = (who: string, body: string, when: number, extra: Partial<MemoryItem> = {}): MemoryItem => ({ id: `m${(id += 1)}`, kind: 'chat', app: 'WhatsApp', who, body, at: when, mine: false, extra: '', score: 1, ...extra });

test('the words that matter, and when to look', () => {
  expect(understand('What did Ravi say about Friday?', NOW).own).toEqual(['ravi', 'friday']);
  expect(understand('Wi-Fi password at Priya’s place', NOW).own).toEqual(['wifi', 'password', 'priya']);
  expect(understand('When did I pay the electrician?', NOW).words).toEqual(expect.arrayContaining(['pay', 'electrician', 'paid', 'debited']));
  const y = understand('what did Amma send yesterday', NOW);
  expect([y.own, new Date(y.from).getDate(), new Date(y.to).getDate()]).toEqual([['amma'], 21, 22]);
  expect(new Date(understand('How much was my rent last year?', NOW).from).getFullYear()).toBe(2025);
});

test('the hits with most of the words win', () => {
  const list = [hit('Ravi', 'Hello', at(20, 12)), hit('Ravi', 'I am travelling on Friday. Can we do the demo Thursday at 4?', at(17, 12), { app: 'SMS', kind: 'sms' }), hit('Priya', 'Ravi is away Friday, so Thursday works for me.', at(18, 12), { app: 'Telegram' })];
  const got = bestHits(list, understand('What did Ravi say about Friday?', NOW));
  expect(got.map(h => h.who)).toEqual(['Priya', 'Ravi']);
  expect(got.map(hitFrom)).toEqual(['Priya, Telegram', 'Ravi, SMS']);
});

test('words are marked, and long texts cut around them', () => {
  expect(marked('I am travelling on Friday. See you', ['friday'])).toEqual([{ text: 'I am travelling on ', on: false }, { text: 'Friday', on: true }, { text: '. See you', on: false }]);
  const long = `${'word '.repeat(80)}the rent is due`;
  const parts = marked(long, ['rent'], 100);
  expect(parts.some(p => p.on && p.text === 'rent')).toBe(true);
  expect(parts.map(p => p.text).join('').length).toBeLessThan(110);
});

test('passwords and numbers can be copied', () => {
  const shot = hit('Screenshot', 'Priya_Home\nPassword\nsunny-mango-42\nShare', at(6, 12, 19, 14), { kind: 'shot', app: 'Screenshot' });
  expect(copyable('Wi-Fi password at Priya’s place', [shot])).toEqual({ what: 'password', value: 'sunny-mango-42' });
  expect(plainAnswer('Wi-Fi password at Priya’s place', [shot], 0, 0)).toBe('It is sunny-mango-42.');
  expect(hitFrom(shot)).toBe('Screenshot, 7:14 pm');
  expect(copyable('what is the electrician number', [hit('Suresh', 'Call me on 98765 43210', at(3, 11))])).toEqual({ what: 'number', value: '9876543210' });
  expect(copyable('What did Ravi say?', [shot])).toBeNull();
});

test('an answer without a model, and when there is nothing', () => {
  expect(plainAnswer('When did I pay the electrician?', [hit('Your bank', '₹850 paid', at(3, 11))], 0, 0)).toBe('On 3 Nov.');
  expect(plainAnswer('What did Ravi say?', [hit('Ravi', 'See you at 4', at(3, 11))], 0, 0)).toBe('Ravi: “See you at 4”');
  expect(plainAnswer('rent last year', [], at(20, 8), new Date(2025, 0, 1).getTime())).toBe('Dex can not see that far. It only reads messages from 20 August, when you installed it.');
  expect(plainAnswer('unicorn', [], at(20, 8), 0)).toBe('Dex has not seen anything about that.');
});

test('the model may only answer from what was found', () => {
  const hits = [hit('Ravi', 'I am travelling on Friday. Can we do the demo Thursday at 4?', at(17, 12))];
  expect(checkedAnswer('He is away on Friday. He wants the demo on Thursday at 4.', 'What did Ravi say about Friday?', hits, NOW)).toBe('He is away on Friday. He wants the demo on Thursday at 4.');
  expect(checkedAnswer('He wants the demo at 5.', 'What did Ravi say about Friday?', hits, NOW)).toBeNull();
  expect(checkedAnswer('NOT FOUND', 'q', hits, NOW)).toBeNull();
  expect(checkedAnswer('"He is away on Friday."', 'q', hits, NOW)).toBe('He is away on Friday.');
  expect(checkedAnswer('Ravi said "away on Friday".', 'q', hits, NOW)).toBe('Ravi said “away on Friday”.');
  expect(checkedAnswer('Ravi said "away on Friday"', 'q', hits, NOW)).toBe('Ravi said “away on Friday”');
  expect(answerPrompt('q', hits, NOW)[1].content).toContain('1. Thursday 17 December, Ravi, WhatsApp: I am travelling');
});

test('questions to try use people who wrote', () => {
  expect(questionsToTry(['Amma', 'Ravi Kumar'])).toEqual(['What did Amma say?', 'When did I pay last?', 'What did Ravi ask me?']);
  expect(questionsToTry([])).toHaveLength(2);
});
