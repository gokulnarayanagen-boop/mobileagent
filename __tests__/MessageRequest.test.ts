import {
  fuzzyContacts,
  nameKey,
  parseCallRequest,
  parseInboxOrSmsIntent,
  parseReadRequest,
  stripHonorifics,
  rankContacts,
  relationAliases,
  isAmbiguous,
  numberCameFromUser,
  parseMessageRequest,
  pickContact,
} from '../src/agent/MessageRequest';

describe('parseMessageRequest', () => {
  test.each([
    ['Can u send hi message to amma on WhatsApp', 'amma', 'hi', 'WhatsApp'],
    ['send a message to Amma on WhatsApp saying I will be late', 'Amma', 'I will be late', 'WhatsApp'],
    ['send a WhatsApp message to Ravi saying good night', 'Ravi', 'good night', 'WhatsApp'],
    ['whatsapp amma saying reached home', 'amma', 'reached home', 'WhatsApp'],
    ['message Dad that I am coming', 'Dad', 'I am coming', null],
    ['text Priya: running late', 'Priya', 'running late', null],
    ["send 'good morning' to my mom via sms", 'mom', 'good morning', 'SMS'],
    ['Please send hi to Anu', 'Anu', 'hi', null],
    ['send a message saying hello to Kiran', 'Kiran', 'hello', null],
    ['send a message to amma on whatsapp', 'amma', '', 'WhatsApp'],
    ['whatsapp amma', 'amma', '', 'WhatsApp'],
    ['could you please text +91 98765 43210 saying ok?', '+91 98765 43210', 'ok', null],
  ])('%s', (prompt, recipient, body, channel) => {
    expect(parseMessageRequest(prompt)).toEqual({ recipient, body, channel });
  });

  test.each([
    'what can you do',
    'send me a reminder tomorrow',
    'send money to amma',
    'send an email to my boss',
    'tell me a joke',
    'message',
    'open whatsapp',
  ])('not a message request: %s', prompt => {
    expect(parseMessageRequest(prompt)).toBeNull();
  });
});

describe('phone numbers', () => {
  test('a number the model made up is not used', () => {
    expect(numberCameFromUser('+15550100', ['Can u send hi message to amma on WhatsApp'])).toBe(false);
  });

  test('a number the user typed is fine, in any format', () => {
    expect(numberCameFromUser('+919876543210', ['text 98765 43210 saying ok'])).toBe(true);
  });

  test('best contact match', () => {
    const list = [
      { name: 'Amma Office', phoneNumber: '+91 11111 11111' },
      { name: 'Amma', phoneNumber: '+91 22222 22222' },
    ];
    expect(pickContact('amma', list)?.phoneNumber).toBe('+91 22222 22222');
    expect(isAmbiguous('amma', list)).toBe(false);
    expect(isAmbiguous('ravi', [
      { name: 'Ravi Kumar', phoneNumber: '1' },
      { name: 'Ravi Shankar', phoneNumber: '2' },
    ])).toBe(true);
    expect(pickContact('x', [])).toBeNull();
  });
});

describe('finding people by name', () => {
  test('family words', () => {
    expect(relationAliases('Amma')).toEqual(expect.arrayContaining(['mom', 'mummy', 'mother', 'maa']));
    expect(relationAliases('appa')).toContain('dad');
    expect(relationAliases('Ravi')).toEqual([]);
  });

  test('exact name first, then whole word, starts with, family word', () => {
    const ranked = rankContacts(
      'amma',
      [
        { name: 'Mom ❤️', phoneNumber: '+91 33333 33333' },
        { name: 'Ammachi', phoneNumber: '+91 44444 44444' },
        { name: 'Amma Office', phoneNumber: '+91 11111 11111' },
        { name: 'Amma', phoneNumber: '+91 22222 22222' },
        { name: 'Amma', phoneNumber: '+91 22222 22222' },
        { name: 'Ramesh', phoneNumber: '+91 55555 55555' },
      ],
      relationAliases('amma'),
    );
    expect(ranked.map(r => [r.name, r.score])).toEqual([
      ['Amma', 0],
      ['Amma Office', 1],
      ['Ammachi', 2],
      ['Mom ❤️', 3],
    ]);
  });

  test('saved only as Mummy: found through the family word', () => {
    const ranked = rankContacts('amma', [{ name: 'Mummy', phoneNumber: '+91 66666 66666' }], relationAliases('amma'));
    expect(ranked[0]).toMatchObject({ name: 'Mummy', score: 3 });
  });
});

describe('calls and names', () => {
  test.each([
    ['call to yugendher sir', 'yugendher'],
    ['Call Yugendher sir', 'Yugendher'],
    ['can you call amma', 'amma'],
    ['please call Dr. Ramesh', 'Ramesh'],
    ['ring Ravi anna now', 'Ravi'],
    ['call Suresh garu', 'Suresh'],
    ['dial +91 98765 43210', '+91 98765 43210'],
  ])('%s', (prompt, recipient) => {
    expect(parseCallRequest(prompt)).toEqual({ recipient });
  });

  test.each(['call me later', 'call back', 'call a taxi', 'what is a phone call'])('not a call: %s', p => {
    expect(parseCallRequest(p)).toBeNull();
  });

  test('polite words come off, a lone family word stays', () => {
    expect(stripHonorifics('Yugendher sir')).toBe('Yugendher');
    expect(stripHonorifics('Mr. Kumar')).toBe('Kumar');
    expect(stripHonorifics('Anna')).toBe('Anna');
  });

  test('spellings meet', () => {
    expect(nameKey('Yugendher')).toBe(nameKey('Yugender'));
    expect(nameKey('Yugendher')).toBe(nameKey('Yugandher'));
    expect(nameKey('Sreenivas')).toBe(nameKey('Srinivas'));
  });

  test('found despite a different spelling, and nobody unrelated', () => {
    const all = [
      { name: 'Yugender Reddy', phoneNumber: '+91 90000 00001' },
      { name: 'Yogesh', phoneNumber: '+91 90000 00002' },
      { name: 'Ravi', phoneNumber: '+91 90000 00003' },
    ];
    expect(fuzzyContacts('yugendher', all).map(c => c.name)).toEqual(['Yugender Reddy']);
  });
});

describe('SMS & previous message intents', () => {
  test('parseReadRequest handles previous/old SMS from a person without matching generic SMS words', () => {
    expect(parseReadRequest('read previous messages from Amma')).toEqual({ from: 'Amma' });
    expect(parseReadRequest('show old sms from HDFC')).toEqual({ from: 'HDFC' });
    expect(parseReadRequest('check recent texts from Ravi')).toEqual({ from: 'Ravi' });
    expect(parseReadRequest('read my previous messages')).toBeNull();
    expect(parseReadRequest('Anything important from Mom lately?')).toBeNull();
  });

  test('parseInboxOrSmsIntent matches SMS, previous messages, search, and inbox summaries cleanly', () => {
    expect(parseInboxOrSmsIntent('read my previous messages')).toEqual({ mode: 'sms', limit: 10 });
    expect(parseInboxOrSmsIntent('show old sms')).toEqual({ mode: 'sms', limit: 10 });
    expect(parseInboxOrSmsIntent('read last 15 sms')).toEqual({ mode: 'sms', limit: 15 });
    expect(parseInboxOrSmsIntent('search sms about airtel')).toEqual({
      mode: 'sms',
      limit: 15,
      query: 'airtel',
    });
    expect(parseInboxOrSmsIntent('summarize my unread messages')).toEqual({ mode: 'inbox', limit: 10 });
    expect(parseInboxOrSmsIntent('catch me up')).toEqual({ mode: 'inbox', limit: 10 });

    expect(parseInboxOrSmsIntent('what is sms?')).toBeNull();
    expect(parseInboxOrSmsIntent('Anything important from Mom lately?')).toBeNull();
    expect(parseInboxOrSmsIntent('send sms to Mom')).toBeNull();
    expect(parseInboxOrSmsIntent('read my screen')).toBeNull();
  });
});
