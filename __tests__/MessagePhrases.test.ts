import {
  askDirectly,
  parseCallRequest,
  parseCannotSend,
  parseInboxOrSmsIntent,
  parseMessageRequest,
  parseReadRequest,
  parseReplyRequest,
} from '../src/agent/MessageRequest';
import { tidyRequest } from '../src/agent/Normalize';

const msg = (said: string) => parseMessageRequest(tidyRequest(said));

describe('messages the way people say them', () => {
  test.each([
    ['tell Ravi I will reach in ten minutes', 'Ravi', 'I will reach in ten minutes', null],
    ['Tell amma I will be late today', 'amma', 'I will be late today', null],
    ["let Ravi know I'm running late", 'Ravi', "I'm running late", null],
    ['let Priya know that the meeting moved to 5', 'Priya', 'the meeting moved to 5', null],
    ['inform Suresh sir that I am on leave today', 'Suresh', 'I am on leave today', null],
    ['send Ravi a message saying call me', 'Ravi', 'call me', null],
    ['send amma a WhatsApp saying reached safely', 'amma', 'reached safely', 'WhatsApp'],
    ['text Ravi hi', 'Ravi', 'hi', null],
    ['text Ravi Kumar meeting postponed', 'Ravi Kumar', 'meeting postponed', null],
    ['whatsapp Priya happy birthday', 'Priya', 'happy birthday', 'WhatsApp'],
    ['say hi to Ravi', 'Ravi', 'hi', null],
    ['say happy birthday to Priya on WhatsApp', 'Priya', 'happy birthday', 'WhatsApp'],
    ['send a WhatsApp to Ravi saying ok', 'Ravi', 'ok', 'WhatsApp'],
    ["text Ravi that I'll pay him tomorrow", 'Ravi', "I'll pay him tomorrow", null],
    ["tell Ravi I'm going to Chennai", 'Ravi', "I'm going to Chennai", null],
    ["text mom I'm going to the office", 'mom', "I'm going to the office", null],
    ['wish Priya happy birthday', 'Priya', 'happy birthday', null],
    ['drop a message to Ravi saying call me back', 'Ravi', 'call me back', null],
    ['Hey Dex, can you please send a message to Yugendher sir on whatsapp saying I will come tomorrow', 'Yugendher', 'I will come tomorrow', 'WhatsApp'],
    ['WhatsApp message to Ravi saying good night', 'Ravi', 'good night', 'WhatsApp'],
    ['message to Ravi: on my way', 'Ravi', 'on my way', null],
    ['send good morning to Appa', 'Appa', 'good morning', null],
    ['send a message to Ravi', 'Ravi', '', null],
    ['send Ravi a message', 'Ravi', '', null],
    ["tell my wife I'll be home by eight", 'wife', "I'll be home by eight", null],
    ['text the plumber please come at 5', 'plumber', 'please come at 5', null],
    ['tell Ravi sorry', 'Ravi', 'sorry', null],
    ['tell Ravi about the party I will be late on WhatsApp', null, '', null],
  ])('%s', (said, recipient, body, channel) => {
    const got = msg(said);
    if (recipient === null) expect(got).toBeNull();
    else expect(got).toEqual({ recipient, body, channel });
  });

  test.each([
    ["ask Ravi if he's coming", 'Ravi', 'Are you coming?'],
    ['ask Amma to call me', 'Amma', 'Can you call me?'],
    ['ask Ravi where he is', 'Ravi', 'Where are you?'],
    ['ask Priya when she will reach', 'Priya', 'When will you reach?'],
    ['ask Ravi for the address', 'Ravi', 'Can you send me the address?'],
    ['ask Ravi if he got the file', 'Ravi', 'Did you get the file?'],
    ['ask mom what she wants for dinner', 'mom', 'What do you want for dinner?'],
    ['ask Ravi how much it costs', 'Ravi', 'How much does it cost?'],
    ['ask Ravi are you free tomorrow', 'Ravi', 'Are you free tomorrow?'],
    ['tell Ravi to call me when he reaches', 'Ravi', 'call me when you reach'],
    ['tell Amma not to wait for me', 'Amma', "don't wait for me"],
    ['wish Ravi for his birthday', 'Ravi', 'Happy birthday!'],
  ])('%s is put as they would read it, and shown first', (said, recipient, body) => {
    expect(msg(said)).toEqual({ recipient, body, channel: null, reworded: true });
  });

  test('him, her and them go back to the last person', () => {
    expect(msg("tell him I'm late")).toMatchObject({ refersBack: true, body: "I'm late" });
    expect(msg('text her ok')).toMatchObject({ refersBack: true, body: 'ok' });
    expect(parseCallRequest('call him')).toEqual({ recipient: '', refersBack: true });
  });

  test('a lower-case name with no sentence after it only counts if it is a contact', () => {
    expect(msg('text recognition apps')).toMatchObject({ unsure: true });
    expect(msg('text ravi party postponed')).toMatchObject({ recipient: 'ravi', unsure: true });
    expect(msg('text ravi ok')).not.toHaveProperty('unsure');
  });

  test('apps Dex cannot write in are named', () => {
    expect(msg('send hi to Ravi on Instagram')).toMatchObject({ recipient: 'Ravi', body: 'hi', otherApp: 'Instagram' });
  });

  test.each([
    'tell me a story',
    'tell me about Chennai',
    'tell the story of Ramayana',
    'ask me anything',
    'ask a question about history',
    'let me know when it is done',
    "let's play a game",
    'let it be',
    'send it to Ravi',
    'send the report to my boss by email',
    'write a poem about rain',
    'write an email to my boss',
    'write a letter to the principal',
    'say something in Tamil',
    'share price of Reliance',
    'send me the news',
    'update my phone',
    'message',
    'notify me when Ravi texts',
    'wish list',
    'forward 10 seconds',
  ])('not a message to someone: %s', said => {
    expect(msg(said)).toBeNull();
  });

  test.each([
    ['send 500 rupees to Ravi', 'money'],
    ['send money to amma', 'money'],
    ['pay Ravi 500', 'money'],
    ['send my location to Ravi', 'location'],
    ['send the photo to Ravi', 'file'],
    ['send the OTP to Ravi', 'otp'],
  ])('said plainly that it cannot: %s', (said, what) => {
    expect(msg(said)).toBeNull();
    expect(parseCannotSend(said)?.what).toBe(what);
  });
  test('a message about money is still a message', () => {
    expect(parseCannotSend("text Ravi that I'll pay him tomorrow")).toBeNull();
    expect(parseCannotSend('what is the otp')).toBeNull();
    expect(parseCannotSend('send me the otp')).toBeNull();
  });

  test('questions with other people in them', () => {
    expect(askDirectly('if the meeting is on')).toBe('Is the meeting on?');
    expect(askDirectly('when his exam is')).toBe('When is your exam?');
    expect(askDirectly('if he has reached home')).toBe('Have you reached home?');
    expect(askDirectly("what's for dinner")).toBe("What's for dinner?");
  });
});

describe('calls the way people say them', () => {
  test.each([
    ['give amma a call', { recipient: 'amma' }],
    ['call up Ravi', { recipient: 'Ravi' }],
    ['make a call to Priya', { recipient: 'Priya' }],
    ['place a call to Ravi', { recipient: 'Ravi' }],
    ['phone Ravi', { recipient: 'Ravi' }],
    ['call Ravi back', { recipient: 'Ravi' }],
    ['call Ravi on speaker', { recipient: 'Ravi', how: 'speaker' }],
    ['call Ravi on WhatsApp', { recipient: 'Ravi', how: 'whatsapp' }],
    ['video call Ravi', { recipient: 'Ravi', how: 'video' }],
    ['call my wife', { recipient: 'wife' }],
    ['I want to call Ravi', { recipient: 'Ravi' }],
    ['call the police', { recipient: 'police', emergency: 'police' }],
    ['call an ambulance', { recipient: 'ambulance', emergency: 'ambulance' }],
  ])('%s', (said, want) => {
    expect(parseCallRequest(tidyRequest(said))).toEqual(want);
  });
  test.each([
    'call me later', 'call it a day', 'call a cab', 'call the bank tomorrow', 'call Ravi when I reach home',
    'phone settings', 'ring my phone', 'call history', 'call me a taxi', 'give me a call', 'call recording',
  ])('not a call now: %s', said => {
    expect(parseCallRequest(tidyRequest(said))).toBeNull();
  });
});

describe('replies', () => {
  test.each([
    ['reply ok', null, 'ok'],
    ['reply: ok', null, 'ok'],
    ['reply back I will call you', null, 'I will call you'],
    ['reply to Deepthi okay see you there', 'Deepthi', 'okay see you there'],
    ['reply okay to Ravi', 'Ravi', 'okay'],
    ["reply to Amma: I'll call in 10 minutes", 'Amma', "I'll call in 10 minutes"],
    ["reply to Ravi that I'm busy", 'Ravi', "I'm busy"],
    ['reply to her yes', null, 'yes'],
    ['reply to this message saying thanks', null, 'thanks'],
    ['reply to Ravi', 'Ravi', ''],
    ['reply', null, ''],
    ["reply I'm going to Chennai", null, "I'm going to Chennai"],
  ])('%s', (said, to, body) => {
    expect(parseReplyRequest(tidyRequest(said))).toEqual({ to, body });
  });
  test('answer is a request to Dex, not a reply', () => {
    expect(parseReplyRequest('answer my question')).toBeNull();
  });
});

describe('reading messages', () => {
  test.each([
    ['what did Amma say', 'Amma'],
    ['any message from Ravi', 'Ravi'],
    ['did Ravi reply', 'Ravi'],
    ['has Priya replied', 'Priya'],
    ['is there any message from Ravi', 'Ravi'],
    ["read Ravi's last message", 'Ravi'],
    ['check if Ravi has replied', 'Ravi'],
    ['messages from HDFC', 'HDFC'],
    ['read the last message from Deepthi', 'Deepthi'],
    ['read WhatsApp messages from Ravi', 'Ravi'],
    ['what is Ravi saying', 'Ravi'],
  ])('%s', (said, from) => {
    expect(parseReadRequest(tidyRequest(said))).toEqual({ from });
  });
  test.each(['any messages from today', 'what did I say', 'any news from today', 'did anyone message me', 'what does it say', 'what did the doctor say about sugar'])('not one person: %s', said => {
    expect(parseReadRequest(tidyRequest(said))).toBeNull();
  });

  test.each([
    ['read my messages', { mode: 'inbox', limit: 10 }],
    ['any new messages', { mode: 'inbox', limit: 10 }],
    ['do I have any messages', { mode: 'inbox', limit: 10 }],
    ['what are my notifications', { mode: 'inbox', limit: 10 }],
    ['show my notifications', { mode: 'inbox', limit: 10 }],
    ['did anyone message me', { mode: 'inbox', limit: 10 }],
    ['who messaged me', { mode: 'inbox', limit: 10 }],
    ['read my WhatsApp messages', { mode: 'inbox', limit: 10, app: 'WhatsApp' }],
    ['any new WhatsApp messages', { mode: 'inbox', limit: 10, app: 'WhatsApp' }],
    ['check my email', { mode: 'inbox', limit: 10, app: 'Gmail' }],
    ['read my unread messages', { mode: 'inbox', limit: 10 }],
  ])('%s', (said, want) => {
    expect(parseInboxOrSmsIntent(tidyRequest(said))).toEqual(want);
  });
  test.each(['open WhatsApp', 'what is a notification', 'clear my notifications', 'show WhatsApp'])('not the inbox: %s', said => {
    expect(parseInboxOrSmsIntent(tidyRequest(said))).toBeNull();
  });
});
