import { splitRequests, understands } from '../src/agent/Understand';
import { claimsDone, keepsToFacts, wantsAction } from '../src/agent/Honest';

describe('two requests in one sentence', () => {
  test.each([
    ['turn off wifi and turn on hotspot', ['turn off wifi', 'turn on hotspot']],
    ['turn on Wi-Fi and Bluetooth', ['turn on Wi-Fi', 'turn on Bluetooth']],
    ['set an alarm for 6 am and turn on do not disturb', ['set an alarm for 6 am', 'turn on do not disturb']],
    ['turn off the torch, then set a timer for 5 minutes', ['turn off the torch', 'set a timer for 5 minutes']],
    ['turn on bluetooth and call Ravi', ['turn on bluetooth', 'call Ravi']],
    ['set volume to 50 and brightness to 80 percent', ['set volume to 50', 'brightness to 80 percent']],
  ])('%s', (said, parts) => expect(splitRequests(said)).toEqual(parts));
  test.each([
    'play rock and roll',
    "tell Ravi I'm late and call me when you reach",
    'text Amma I am home and turn off the light',
    'open Netflix and click the Asha profile',
    'open YouTube and play lofi songs',
    'remind me to buy milk and call the bank',
    'set a timer for 1 hour and 30 minutes',
    'add milk and eggs to my to-do list',
    'what is the difference between Wi-Fi and hotspot',
    'explain how the moon and the sun move',
    'play songs by Vishal and Shekhar',
  ])('stays whole: %s', said => expect(splitRequests(said)).toEqual([said]));
});

test('what kind of request it is', () => {
  expect(understands('call Ravi')).toBe('call');
  expect(understands('set a timer for ten minutes')).toBe('timer');
  expect(understands('turn off the hotspot')).toBe('device');
  expect(understands('open YouTube')).toBe('open');
  expect(understands('cybertimer for ten minutes')).toBeNull();
  expect(understands('why is the sky blue')).toBeNull();
});

describe('true replies', () => {
  test.each([
    "I've turned on the Wi-Fi for you.", 'Your alarm has been set for 6 AM.', 'Done!', 'Sure, opening YouTube now.', 'Okay, I have sent the message to Ravi.',
    'The flashlight is now on.', 'Reminder set for 5 PM.', "I'm calling Amma now.", 'Set a timer for 10 minutes.',
  ])('claims it was done: %s', t => expect(claimsDone(t)).toBe(true));
  test.each([
    'You can set an alarm in the Clock app.', 'The sky is blue because of scattering.', 'I can turn on the Wi-Fi if you like.', "I couldn't open that app.",
    'Which app should I open?', 'He opened the door and left.', 'Meditation has been practised for centuries.',
  ])('does not: %s', t => expect(claimsDone(t)).toBe(false));
  test('asks for something to be done', () => {
    expect(wantsAction('turn on the wifi')).toBe(true);
    expect(wantsAction('did you send it')).toBe(false);
    expect(wantsAction('create a poem about rain')).toBe(false);
    expect(wantsAction('what is wifi')).toBe(false);
  });
  test('numbers must come from the facts', () => {
    const facts = 'Sensex 81,250.35, down 320.10 (0.39%). Today 24–29°C.';
    expect(keepsToFacts('The Sensex is at 81,250.35, down 0.39%.', facts)).toBe(true);
    expect(keepsToFacts('The Sensex is around 81,250 today.', facts)).toBe(true);
    expect(keepsToFacts('The Sensex is at 82,150.35.', facts)).toBe(false);
    expect(keepsToFacts('You have 2 new messages.', 'Amma: dinner')).toBe(true);
  });
});
