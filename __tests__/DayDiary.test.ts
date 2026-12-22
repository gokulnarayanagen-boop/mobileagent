import { cleanTitle, firstLine, heardPlans, lastNights, lookBack, moodLine, nightOf, nightsLine } from '../src/day/diary';
import type { MemoryItem } from '../src/native/DayNative';
import { midnight } from '../src/day/spending';

const NOW = new Date(2026, 11, 22, 22, 0).getTime();
const entry = (daysAgo: number, body = 'Fine.', hour = 22): MemoryItem => ({ id: `m${daysAgo}`, kind: 'diary', app: 'Diary', who: 'Diary', body, at: midnight(NOW, -daysAgo) + hour * 3600000, mine: true, extra: '', score: 0 });

test('a page after midnight belongs to the evening before', () => {
  expect(nightOf(new Date(2026, 11, 23, 1, 30).getTime())).toBe(midnight(NOW));
  expect(nightOf(new Date(2026, 11, 23, 9, 0).getTime())).toBe(midnight(NOW, 1));
});

test('seven nights, and how many were kept', () => {
  const kept = [1, 2, 3, 5, 6].map(d => entry(d));
  expect(lastNights(kept, NOW).map(n => `${n.name}${n.done ? '+' : ''}${n.today ? '*' : ''}`)).toEqual(['Wed+', 'Thu+', 'Fri', 'Sat+', 'Sun+', 'Mon+', 'Tue*']);
  expect(nightsLine(kept, NOW)).toBe('Five of the last six nights');
  expect(nightsLine([...kept, entry(0)], NOW)).toBe('Six of the last seven nights');
  expect(nightsLine([], NOW)).toBe('Your first night');
  expect(nightsLine([entry(0)], NOW)).toBe('Your first night is in');
  expect(nightsLine([entry(0), entry(1)], NOW)).toBe('All of the last two nights');
});

test.each([
  ['The call went well and I had fun.', 'A good day.'],
  ['Good day, mostly. The gym was hard, but I went. The call with Priya went well.', 'A good day, mostly.'],
  ['I was tired and it was a bad day.', 'A hard day. It is over now.'],
  ['It was not good. I felt tired.', 'A hard day. It is over now.'],
  ['Went to the bank and came back.', 'One more day, in your words.'],
])('a line for: %s', (text, line) => {
  expect(moodLine(text)).toBe(line);
});

test('the model’s title is used only when it is one', () => {
  expect(cleanTitle('"A good day. You kept your word to Ravi."')).toBe('A good day. You kept your word to Ravi.');
  expect(cleanTitle('Title: You went to the gym anyway')).toBe('You went to the gym anyway.');
  expect(cleanTitle('Sorry, I cannot help with that')).toBeNull();
  expect(cleanTitle('This is a long answer that goes on and on without ever being a proper title at all')).toBeNull();
});

test('plans heard in it', () => {
  const said = 'Good day, mostly. The call with Priya went well, and Ravi got the report before 3. The gym was hard, but I went. I want to ask the dentist about a night guard. And I should call Amma more often. I should be happy. Tomorrow I need to pay the rent at 11 am.';
  const got = heardPlans(said, NOW);
  expect(got.map(t => t.text)).toEqual(['Ask the dentist about a night guard', 'Call Amma', 'Pay the rent']);
  expect(got.map(t => t.day)).toEqual([midnight(NOW, 1), midnight(NOW, 1), midnight(NOW, 1)]);
  expect(new Date(got[2].dueAt!).getHours()).toBe(11);
});

test('looking back a week and a month', () => {
  const list = [entry(0), entry(7, 'Skipped the gym again. Too tired.'), entry(29, 'Nervous about the talk on Monday.'), entry(28), entry(14)];
  expect(lookBack(list, NOW).map(g => [g.name, g.entries.map(e => firstLine(e.body))])).toEqual([['A month ago', ['Nervous about the talk on Monday.', 'Fine.']], ['A week ago', ['Skipped the gym again.']]]);
  expect(lookBack([entry(0)], NOW)).toEqual([]);
});
