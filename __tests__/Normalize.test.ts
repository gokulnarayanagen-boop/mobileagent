import { stripWake, tidyRequest } from '../src/agent/Normalize';

describe('one tidy-up for every request', () => {
  test.each([
    ['Hey Dex, open WhatsApp', 'open WhatsApp'],
    ['Hey Decks open whats app', 'open WhatsApp'],
    ['hey tex can you please open you tube for me', 'open YouTube'],
    ['Dex, turn on the flash light', 'turn on the flashlight'],
    ['Dex open YouTube', 'open YouTube'],
    ['ok dex set an alarm for 6', 'set an alarm for 6'],
    ['can you open Swiggy please', 'open Swiggy'],
    ['Could you please just open Swiggy for me now?', 'open Swiggy'],
    ['I want you to open Swiggy', 'open Swiggy'],
    ['um, open Swiggy', 'open Swiggy'],
    ['please turn on the hot spot', 'turn on the hotspot'],
    ['turn on blue tooth right now', 'turn on Bluetooth'],
    ["what's my O.T.P.?", "what's my OTP"],
    ['Open, Swiggy.', 'Open Swiggy.'],
    ['Open YouTube. And search for Telugu songs.', 'Open YouTube and search for Telugu songs.'],
    ['Set a timer. For 10 minutes.', 'Set a timer for 10 minutes.'],
    ['take a screen shot', 'take a screenshot'],
    ['turn on do not disturbed', 'turn on do not disturb'],
    ['i want to call Ravi', 'call Ravi'],
    ['open phone pay', 'open PhonePe'],
    ['set set an alarm for 7', 'set an alarm for 7'],
  ])('%s', (raw, want) => expect(tidyRequest(raw).replace(/[?]$/, '')).toBe(want));

  test.each([
    // The words of a message stay exactly as said.
    ["tell Ravi I'm fine, thanks", "tell Ravi I'm fine, thanks"],
    ['tell Ravi to come now', 'tell Ravi to come now'],
    ['send a message to Amma saying okay. And bring milk please', 'send a message to Amma saying okay. And bring milk please'],
    ['Can you tell Amma that the hot spot is off now', 'tell Amma that the hot spot is off now'],
    ["send hi to Amma on what's app", 'send hi to Amma on WhatsApp'],
    ['Send a WhatsApp message to Sai Kiran saying, "I am on the way."', 'Send a WhatsApp message to Sai Kiran saying "I am on the way."'],
    // Answers and small talk are left alone.
    ['ok', 'ok'],
    ['okay', 'okay'],
    ['yes', 'yes'],
    ['please', 'please'],
    ['thanks', 'thanks'],
    ['now', 'now'],
    ["what's up", "what's up"],
    ['help me', 'help me'],
    // A plan for later is not a call to make now.
    ['I want to call the bank tomorrow', 'I want to call the bank tomorrow'],
    ['which app is open', 'which app is open'],
    ['what app is open', 'what app is open'],
  ])('kept: %s', (raw, want) => expect(tidyRequest(raw)).toBe(want));

  test('the wake word alone is a greeting, and other words are not it', () => {
    expect(stripWake('Hey Dex')).toBe('Hey Dex');
    expect(stripWake('Dex is cool')).toBe('Dex is cool');
    expect(stripWake('Hey, decide for me')).toBe('Hey, decide for me');
  });
});
