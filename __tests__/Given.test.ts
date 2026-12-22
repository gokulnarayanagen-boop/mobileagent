import { attachmentContext } from '../src/attachments/Attachments';
import { aboutText, asAttachment, asksOfLink, givenBefore, givenWith, keepsIt, listsIt, named, remindsOfIt, sendsIt, stillAbout, takeGiven, titleOf, withText } from '../src/attachments/Given';
import { buildScreenPrompt } from '../src/assist/screenPrompt';
import type { ChatMessage } from '../src/types/ui';

const NOTE = 'The society meeting is on Sunday 27 December at 11 am in the club house. Please bring the maintenance receipt.';

describe('a question and its text', () => {
  it('are told apart again, whatever is in the text', () => {
    const odd = `Line one\n\nHere is the text:\n"""\nsay """hi"""\nlast`;
    expect(takeGiven(withText('  what is this ', odd))).toEqual({ ask: 'what is this', text: odd, name: 'Shared text' });
    const page = takeGiven(buildScreenPrompt('Summarize the key points', { appName: 'Chrome', packageName: 'com.android.chrome', text: NOTE }));
    expect(page).toEqual({ ask: 'Summarize the key points', text: NOTE, name: 'On the screen in Chrome' });
    expect(takeGiven('what should I bring')).toBeNull();
  });

  it('reads the same from a chip, but a real file is a file', () => {
    const a = asAttachment({ name: 'Shared text', text: NOTE });
    expect(givenWith('what should I bring', [a])).toEqual({ ask: 'what should I bring', text: NOTE, name: 'Shared text' });
    expect(givenWith('x', [{ ...a, path: '/data/n.txt' }])).toBeNull();
    expect(givenWith('x', [a, a])).toBeNull();
    expect(attachmentContext([a])).toBe(`Shared text:\n"""\n${NOTE}\n"""`);
  });
});

describe('aboutText', () => {
  it.each([
    'what should I bring', 'when is the meeting', 'what is the date', 'who sent this', 'summarize this', 'translate this to Telugu', 'is this a scam', 'how much do I have to pay',
    'what’s the time of the meeting', 'what is on my screen', 'the first one',
  ])('shared: "%s" is about it', q => expect(aboutText(q, NOTE, true)).toBe(true));

  it.each(['set a timer for 5 minutes', 'turn on the torch', 'open youtube', 'call Amma', 'add 500 for dinner', 'thanks', 'what is 20% of 500', 'what’s my plan for tomorrow'])(
    '"%s" is a request of its own, on a page or shared',
    q => {
      expect(aboutText(q, NOTE)).toBe(false);
      expect(aboutText(q, NOTE, true)).toBe(false);
    },
  );

  it.each(['when is the meeting', 'when is the society meeting', 'summarize the key points', 'what does this mean', 'what is the price', 'how much is it', 'summarize my screen', 'who wrote this'])(
    'over a page: "%s" is about the page',
    q => expect(aboutText(q, NOTE)).toBe(true),
  );

  it.each(['what time is it', 'what is the date', 'will it rain today', 'what is the weather in Chennai', 'who messaged me', 'how much did I spend this month', 'latest news', 'gold rate today'])(
    'over a page: "%s" is not',
    q => expect(aboutText(q, `${NOTE} Chennai`)).toBe(false),
  );

  it('counts how much of the question is in the text', () => {
    expect(named('when is the society meeting', NOTE)).toBe(1);
    expect(named('what is the weather in Chennai', 'Chennai trains')).toBe(0.5);
    expect(named('what time is it', NOTE)).toBeNull();
    expect(named('are the receipts needed', NOTE)).toBe(0.5);
  });
});

describe('right after a text', () => {
  const said = (text: string, more: Partial<ChatMessage> = {}): ChatMessage => ({ id: text, role: 'user', text, timestamp: 0, ...more });
  const reply: ChatMessage = { id: 'r', role: 'assistant', text: 'The maintenance receipt.', timestamp: 0 };

  it('"when is the meeting" is still about it, "what’s my plan" is not', () => {
    const before = givenBefore([said('what should I bring', { attachments: [asAttachment({ name: 'Shared text', text: NOTE })] }), reply]);
    expect(before).toBe(NOTE);
    expect(stillAbout('when is the meeting?', before)).toBe(true);
    expect(stillAbout('what’s my plan for Sunday', before)).toBe(false);
    expect(stillAbout('set a timer for the meeting', before)).toBe(false);
    expect(stillAbout('when is the match', before)).toBe(false);
    expect(givenBefore([said(withText('summarize this', NOTE)), reply])).toBe(NOTE);
  });

  it('is forgotten two questions later', () => {
    expect(givenBefore([said(withText('summarize this', NOTE)), reply, said('hi'), reply, said('thanks'), reply])).toBe('');
  });
});

describe('"this" is the text', () => {
  it('sends it', () => {
    expect(sendsIt('send this to Amma')).toEqual({ recipient: 'Amma', channel: null });
    expect(sendsIt('can you forward this message to Ravi Kumar on WhatsApp')).toEqual({ recipient: 'Ravi Kumar', channel: 'WhatsApp' });
    expect(sendsIt('Send this')).toEqual({ recipient: '', channel: null });
    expect(sendsIt('send this to someone')).toEqual({ recipient: '', channel: null });
    expect(sendsIt('send a reply')).toBeNull();
    expect(sendsIt('send hi to Amma')).toBeNull();
  });

  it('lists it, keeps it', () => {
    expect(listsIt('add this to my to-do list')).toBe(true);
    expect(listsIt('add this to my calendar')).toBe(false);
    expect(keepsIt('remember this')).toBe(true);
    expect(keepsIt('save this for later')).toBe(true);
    expect(keepsIt('remember that the meeting is on Sunday')).toBe(false);
  });

  it('reminds of it', () => {
    expect(remindsOfIt('remind me about this tomorrow at 9')).toBe('');
    expect(remindsOfIt('remind me to pay this on friday')).toBe('Pay');
    expect(remindsOfIt('remind me to look at it tonight')).toBe('Look at');
    expect(remindsOfIt('remind me to call Amma')).toBeNull();
  });

  it('gets a short title', () => {
    expect(titleOf(NOTE)).toBe('The society meeting is on Sunday 27 December at 11 am in the club house');
    expect(titleOf(NOTE, 30)).toBe('The society meeting is on…');
    expect(titleOf('\n\n Milk\nEggs')).toBe('Milk');
  });
});

describe('asksOfLink', () => {
  const url = 'https://example.com/a?b=1';
  it('finds the link and the question', () => {
    expect(asksOfLink(`Summarize this: ${url}`)).toEqual({ url, ask: 'Summarize this' });
    expect(asksOfLink(`when is the meeting ${url}.`)).toEqual({ url, ask: 'when is the meeting' });
    expect(asksOfLink(url)).toEqual({ url, ask: '' });
  });
  it.each([`open ${url}`, `send ${url} to Amma`, `remind me to read ${url} tonight`, `copy ${url}`, 'when is the meeting'])('leaves "%s" alone', q => expect(asksOfLink(q)).toBeNull());
});
