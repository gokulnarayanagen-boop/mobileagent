import { cleanDraft, draftReplies, freeAt, noteFor } from '../src/day/drafts';
import type { PlanLine } from '../src/day/dayPlan';

const NOW = new Date(2026, 11, 22, 11, 10).getTime();
const line = (what: string, h: number, from = 'Calendar, 30 min'): PlanLine => ({ id: what, kind: 'event', time: '', what, from, at: new Date(2026, 11, 22, h).getTime(), timed: true, done: false });
const plans = [line('Call with Priya', 11), line('Dentist', 16)];

test.each([
  ['Reached office? Call me once when you are free.', 'I will call you at 11:30.'],
  ['Can you send the report by 3?', 'Yes, you will have it by 3.'],
  ['Are we still on for 11?', 'Yes, see you at 11.'],
  ['Where are you?', 'Reached.'],
  ['Good morning 😊', 'Good morning!'],
  ['Happy birthday bro!!', 'Thank you so much!'],
  ['Thanks a lot', 'You’re welcome!'],
  ['Hi', 'Hi! How are you?'],
  ['Missed voice call', 'Sorry, I missed your call. Calling you back soon.'],
  ['Is the shop open today?', 'Yes.'],
  ['The parcel came', 'Okay.'],
  ['ఎక్కడ ఉన్నావ్?', '👍'],
])('%s', (says, first) => {
  const got = draftReplies(says, plans, NOW);
  expect(got[0]).toBe(first);
  expect(new Set(got).size).toBe(3);
});

test('free now, or after the plan going on', () => {
  expect(freeAt(plans, NOW)).toBe('11:30');
  expect(freeAt(plans, NOW + 3600000)).toBe('now');
});

test('what the plans say about it', () => {
  expect(noteFor('Are we still on for 11?', plans, NOW)).toBe('Call with Priya is in your plans at 11:00');
  expect(noteFor('Call me', plans, NOW)).toBe('You are free at 11:30');
  expect(noteFor('The parcel came', plans, NOW)).toBeNull();
});

test('a reply from the model is cleaned, or not used', () => {
  expect(cleanDraft('"Sure, I will be there by 6!"')).toBe('Sure, I will be there by 6!');
  expect(cleanDraft('Reply: On my way.\n\nLet me know if you need changes.')).toBe('On my way.');
  expect(cleanDraft("I can't assist with that.")).toBeNull();
  expect(cleanDraft('{"name":"send_sms"}')).toBeNull();
});
