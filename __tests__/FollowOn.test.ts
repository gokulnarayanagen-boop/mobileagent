import { answersList, isFollowOn, startsHere } from '../src/agent/FollowOn';

test('knows what carries on on the tablet', () => {
  for (const p of ['Click asha profile', 'scroll down', 'Scroll some more', 'go back', 'go home', 'pause', 'increase volume', 'which app is open', 'type naruto']) {
    expect(isFollowOn(p)).toBe(true);
  }
  for (const p of ['Open Netflix', 'lock the screen', 'take a screenshot', 'what is the weather', 'remind me to call Asha', 'open example.com', 'call Asha', 'send a message to Asha']) {
    expect(isFollowOn(p)).toBe(false);
  }
});

test('knows when the user moves on to this device', () => {
  for (const p of ['Open Netflix', 'search for lofi in youtube', 'launch camera']) expect(startsHere(p)).toBe(true);
  for (const p of ['Click asha profile', 'what time is it', 'show more']) expect(startsHere(p)).toBe(false);
});

test('knows an answer to a list', () => {
  for (const p of ['play 2', 'the third one', 'show more']) expect(answersList(p)).toBe(true);
  expect(answersList('scroll down')).toBe(false);
});
