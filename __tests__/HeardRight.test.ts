import { soundDistance, soundsLike } from '../src/agent/SoundAlike';
import { hearRight, listenHint, wasGuessed } from '../src/voice/HeardRight';
import { isHintEcho } from '../src/voice/VoiceService';

const people = ['Amma', 'Yugendher Reddy', 'Priyanka Sharma', 'Harsha Vardhan', 'Sai Kiran', 'Praveen', 'Ravi Kumar', 'Rajiv', 'Anil', 'Sunil', 'Karan', 'Lakshmi', 'Doctor Rao'];
const apps = ['WhatsApp', 'YouTube', 'Instagram', 'Zerodha Kite', 'Swiggy: Food Delivery', 'Zomato', 'PhonePe', 'Netflix', 'Notes', 'Settings', 'Camera', 'Google Maps', 'Spotify'];
const known = { apps, people };
const heard = (...guesses: string[]) => hearRight(guesses, known);

describe('how alike names sound', () => {
  test.each([
    ['you Jendher', 'Yugendher'], ['Swidi', 'Swiggy'], ['Zerodha Kit', 'Zerodha Kite'], ['Priyankar', 'Priyanka'], ['Harshya', 'Harsha'], ['Sri Kiran', 'Sai Kiran'], ['Prabeen', 'Praveen'], ['Somato', 'Zomato'],
  ])('%s is nearly %s', (a, b) => {
    expect(soundDistance(a, b)).toBeLessThan(0.18);
  });
  test.each([['Ramesh', 'Suresh'], ['Ravi', 'Rajiv'], ['Netflix', 'Notes'], ['Amazon', 'Paytm'], ['Naveen', 'Praveen'], ['the doctor', 'Harsha']])('%s is not %s', (a, b) => {
    expect(soundDistance(a, b)).toBeGreaterThan(0.24);
  });
  test('two names about as close: neither', () => {
    expect(soundsLike('Kunil', ['Anil', 'Sunil', 'Kunal'], n => n, 0.3, 0.2)).toBeNull();
  });
});

describe('misheard requests are put right', () => {
  test.each([
    ['Go, you Jendher.', /^call yugendher/i],
    ['Cool Praveen.', /^call praveen$/i],
    ['Call you, Jendher.', /^call yugendher/i],
    ['Cybertimer for 10 minutes.', /^set a timer for 10 minutes$/i],
    ['Save a timer for ten minutes', /^set a timer for ten minutes$/i],
    ['Wait me up at 5.45', /^wake me up at 5\.45$/i],
    ['Wait for me at 5:45', /^wake me up at 5:45$/i],
    ['Open Zerodha Kit.', /^open zerodha kite$/i],
    ['Open Swidi', /^open swiggy$/i],
    ['Open Somato', /^open zomato$/i],
    ['Message Priyankar I will be late', /^message priyanka i will be late$/i],
    ['Tell Harshya I am on the way', /^tell harsha i am on the way$/i],
    ['Call Chai Kiran', /^call sai kiran$/i],
    ['What is the waiter today?', /^what is the weather today/i],
    ['Read my 100 messages', /^read my unread messages$/i],
    ['Read my unreacted messages.', /^read my unread messages$/i],
    ["Summary's this page", /^summari[sz]e this page$/i],
    ["People's screenshot", /^take a screenshot$/i],
    ["Who's the music", /^pause the music$/i],
    ['At milk to my list', /^add milk to my list$/i],
    ['Turn on hard split', /^turn on hotspot$/i],
    ['Turn on the touch', /^turn on the torch$/i],
    ['Turn off wifey', /^turn off wi-fi$/i],
    ["Don't do not disturb", /^turn on do not disturb$/i],
    ['For the music', /^pause the music$/i],
    ['Set a time of 45 seconds', /^set a timer for 45 seconds$/i],
    ['Except an alarm for 6.30 tomorrow morning', /^set an alarm for 6\.30 tomorrow morning$/i],
    ["Don't know on hotspot", /^turn on hotspot$/i],
    ["Don't drop Wi-Fi", /^turn off wi-fi$/i],
    ["Don't buff Wi-Fi.", /^turn off wi-fi$/i],
    ['Telhar Shah, I am on the way.', /^tell harsha i am on the way$/i],
    ['Delhar Shah I am on the way', /^tell harsha i am on the way$/i],
    ['Call Lakshvi.', /^call lakshmi$/i],
    ['Green Amma.', /^ring amma$/i],
    ['Win Praveen', /^ring praveen$/i],
    ['Help Priyanka to bring the charger', /^tell priyanka to bring the charger$/i],
    ['Hotsapp, Praveen, happy birthday.', /^whatsapp praveen happy birthday$/i],
    ['With me at quarter past six.', /^wake me up at quarter past six$/i],
    ['Set an alarm for 7v in.', /^set an alarm for 7 pm/i],
    ['Open phone, P.', /^open phonepe$/i],
    ['Really praying tomorrow.', /^will it rain tomorrow$/i],
    ['Add rise and oil to my list.', /^add rice and oil to my list/i],
    ['Add Higgs and Brett to my shopping list.', /^add eggs and bread to my shopping list/i],
    ['Send high to Praveen on WhatsApp.', /^send hi to praveen on whatsapp/i],
    ['Dot is my battery percentage', /^what is my battery percentage$/i],
  ])('%s', (said, right) => {
    expect(heard(said)).toMatch(right);
  });

  test('a later guess that names someone here wins', () => {
    expect(heard('call prove in', 'call Praveen')).toMatch(/^call praveen$/i);
    expect(heard('open maps', 'open Netflix')).toBe('open maps');
  });
});

test('sharing "turn off the" is not enough to be the torch', () => {
  expect(heard('Turn off the loop, please.')).not.toMatch(/torch/i);
  expect(heard('Turn off the lights in the hall')).toBe('Turn off the lights in the hall');
});

describe('lists keep what was really said', () => {
  test.each(['Add gym to my list', 'Add rent and milk to my list', 'Add shoes to my shopping list', 'Add call mom to my list', 'Add tomatoes and onions to my shopping list', 'Add passport to the list'])('%s', said => {
    expect(heard(said)).toBe(said);
  });
});

describe('what was heard well is left alone', () => {
  test.each([
    'Call Amma.', 'Open YouTube.', 'Open maps', 'Open insta', 'Call Sri Kiran', 'Open Kindle on my tablet', 'Set a timer for 5 minutes', 'What is the weather today?', 'Turn on the torch.', 'Message Praveen I will be there by 6', 'Remind me to call the bank on Monday',
    'Why is the sky blue?', 'That is a good idea, thank you.', 'What is the best phone under 20000?', 'Tell me a joke about cats', 'Who won the match yesterday?', 'Translate good morning to Hindi',
    'How do I make lemon rice?', 'Write a leave letter to my manager', 'My touch screen is not working', 'What is the difference between a church and a temple?', 'I waited for you at the station',
    'Can you explain compound interest?', 'Whether to buy or rent a house', 'He was a very good boss', 'Give me three names for a baby girl', 'I think the waiter was rude to us',
    'What should I cook for dinner tonight?', 'Is it safe to eat eggs every day?', 'Summarise the story of Ramayana', 'Both of them are coming', 'What does the word serendipity mean?', 'Go to sleep early and drink water',
    'Help Ravi with his homework', 'Bring me some ideas for dinner', 'Thanks Praveen', 'Good morning Dex', 'Green tea is good for health', "Don't worry about it", 'Tell her story in two lines', 'Taller than Mount Everest, is there anything', 'Colour is what makes this room', 'Till Harsha comes, what can I cook?', 'How high is Everest?', 'Say hello to everyone in French', "Don't sleep late", "Don't go on the road at night", 'What is the time complexity of quicksort?', 'What is the crime rate in India?', 'Set a good example for the kids', 'The alarm at the bank rang for an hour',
    'How many people live in India?', 'Which is better, iPhone or Android?', 'Tell me about the history of Hyderabad', 'What are the symptoms of dengue?', 'I am feeling sad today',
  ])('%s', said => {
    expect(heard(said)).toBe(said);
  });

  test('nothing is lost or paid for on a guess', () => {
    for (const said of ['Clean my expenses', 'Clear or my reminders', 'Elite all alarms', 'Pray Ravi 500 rupees']) {
      expect(heard(said)).not.toMatch(/\b(?:clear|delete|cancel|pay)\b(?!.*\bor\b)/i);
    }
  });

  test('someone who is not in the contacts is never swapped for another person', () => {
    expect(heard('Call Bhuvana')).toBe('Call Bhuvana');
    expect(heard('Message Kishore I am late')).toBe('Message Kishore I am late');
    // Without contacts there is nothing to compare with.
    expect(hearRight(['Go, you Jendher.'], { apps, people: [] })).toBe('Go, you Jendher.');
  });
});

test('a person worked out from a sound is remembered as a guess', () => {
  expect(wasGuessed('Yugendher')).toBe(true);
  expect(wasGuessed('Yugendher', Date.now() + 10 * 60000)).toBe(false);
  expect(wasGuessed('Rajiv')).toBe(false);
});

describe('what the recogniser is told to listen for', () => {
  const hint = listenHint({ apps, people });
  test('names and words, never numbers or whole requests', () => {
    expect(hint).toContain('Yugendher Reddy');
    expect(hint).toContain('Swiggy');
    expect(hint).not.toContain('Food Delivery');
    expect(hint).toContain('hotspot');
    expect(hint).not.toMatch(/\d/);
    expect(hint).not.toMatch(/\bset a timer\b|\bcall Amma\b/i);
    expect(listenHint({ apps, people: ['Ravi 9876543210', '+91 98765 43210', 'X'] })).not.toMatch(/98765/);
  });
  test('room goes to names that are hard to hear, not to Camera and Clock', () => {
    const h = listenHint({ apps: ['Camera', 'Clock', 'Google Maps', 'Blinkit', 'Zepto'], people: [] });
    expect(h).toMatch(/^Blinkit, Zepto\./);
  });
  test('stays within what the model can look back on', () => {
    const many = Array.from({ length: 900 }, (_, i) => `Person${String.fromCharCode(65 + (i % 26))} Longname`);
    expect(listenHint({ apps: many, people: many }).length).toBeLessThan(720);
  });
  test('the hint coming back as the answer is noticed', () => {
    expect(isHintEcho('Reminder, wake me up, hotspot, torch.', hint)).toBe(true);
    expect(isHintEcho('Pause the music.', hint)).toBe(false);
    expect(isHintEcho('Add milk, eggs, bread to my list', hint)).toBe(false);
  });
});
