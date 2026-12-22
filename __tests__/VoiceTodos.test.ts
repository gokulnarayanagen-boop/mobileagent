import {
  groundedIn,
  parseModelTodos,
  parseTodoRequest,
  splitIntoTodos,
  todosFromNote,
} from '../src/plans/voiceTodos';

const NOW = new Date(2026, 11, 12, 9, 0); // Saturday, 9 AM
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();
const texts = (s: string) => splitIntoTodos(s, NOW).map(t => t.text);

describe('splitting a spoken note', () => {
  test('tasks, shopping lists and times', () => {
    const list = splitIntoTodos(
      'Need to call the bank, buy milk, eggs and bread, send the report to Ravi by 3, and gym in the evening.',
      NOW,
    );
    expect(list.map(t => t.text)).toEqual([
      'Call the bank',
      'Buy milk, eggs and bread',
      'Send the report to Ravi',
      'Gym',
    ]);
    expect(list.map(t => t.dueAt)).toEqual([undefined, undefined, at(12, 15), at(12, 19)]);
  });

  test('rambling with fillers and small talk', () => {
    expect(
      texts(
        "Okay so, um, today is going to be a busy day. I need to finish the slides and then I have to pick up the laundry. Oh and don't forget to pay the electricity bill. That's it.",
      ),
    ).toEqual(['Finish the slides', 'Pick up the laundry', 'Pay the electricity bill']);
  });

  test('"and" joins things but splits tasks', () => {
    expect(texts('call mom and buy milk')).toEqual(['Call mom', 'Buy milk']);
    expect(texts('buy milk and eggs')).toEqual(['Buy milk and eggs']);
    expect(texts('call the bank, buy milk, gym at 6')).toEqual(['Call the bank', 'Buy milk', 'Gym']);
    expect(texts('buy milk, eggs and bread tomorrow')).toEqual(['Buy milk, eggs and bread']);
    expect(texts('call Amma, Ravi and Kiran')).toEqual(['Call Amma, Ravi and Kiran']);
  });

  test('other days', () => {
    const list = splitIntoTodos('Tomorrow I need to renew the insurance. Submit the form on Monday.', NOW);
    expect(list).toEqual([
      { text: 'Renew the insurance', day: at(13, 0) },
      { text: 'Submit the form', day: at(14, 0) },
    ]);
  });

  test('"by 3" said in the evening is never 3 at night', () => {
    const [t] = splitIntoTodos('send the report by 3', new Date(2026, 11, 12, 18, 0));
    expect(new Date(t.dueAt!).getHours()).toBe(15);
  });

  test('said on the Tomorrow tab: for tomorrow, unless a day is named', () => {
    const tomorrow = at(13, 0);
    expect(splitIntoTodos('Buy milk, gym at 6, call mom today, submit the form on Monday', NOW, tomorrow)).toEqual([
      { text: 'Buy milk', day: tomorrow },
      { text: 'Gym', day: tomorrow, dueAt: at(13, 18) },
      { text: 'Call mom', day: at(12, 0) },
      { text: 'Submit the form', day: at(14, 0) },
    ]);
  });

  test('short noun phrases stay, talk goes, other scripts stay', () => {
    expect(texts('Dentist at 4 pm. Groceries. Yesterday was really tiring for everyone at home.')).toEqual([
      'Dentist',
      'Groceries',
    ]);
    expect(texts('పాలు కొనాలి, అమ్మకు ఫోన్ చేయాలి')).toHaveLength(2);
    expect(texts('')).toEqual([]);
    expect(texts("I don't need to call the bank")).toEqual([]);
  });

  test('the same task said twice is one', () => {
    expect(texts('Call the bank. Buy milk. And call the bank.')).toEqual(['Call the bank', 'Buy milk']);
  });
});

describe('with a model', () => {
  const note =
    'So I was thinking I should call the bank about the card and um maybe also the slides need finishing before 5 pm you know';

  test('only what was said counts', () => {
    expect(groundedIn('Call the bank about the card', note)).toBe(true);
    expect(groundedIn('Book a flight to Delhi', note)).toBe(false);
    expect(groundedIn('Finish slides by 6 pm', note)).toBe(false);
    expect(parseModelTodos('- Call the bank\n- Book a hotel', note, NOW)).toBeNull();
  });

  const llm = (reply: () => Promise<string>) => ({
    isLoaded: () => true,
    generate: jest.fn(reply),
    stop: jest.fn(async () => {}),
  });

  test('a faithful list is used', async () => {
    const list = await todosFromNote(note, llm(async () => '- Call the bank about the card\n- Slides before 5 pm'), {
      now: NOW,
    });
    expect(list.map(t => t.text)).toEqual(['Call the bank about the card', expect.stringMatching(/^Slides/)]);
    expect(list[1].dueAt).toBe(at(12, 17));
  });

  test('invented, failed or slow: back to the rules', async () => {
    const ruled = splitIntoTodos(note, NOW);
    expect(await todosFromNote(note, llm(async () => '- Plan a trip to Goa'), { now: NOW })).toEqual(ruled);
    const broken = llm(async () => {
      throw new Error('busy');
    });
    expect(await todosFromNote(note, broken, { now: NOW })).toEqual(ruled);
    const slow = llm(() => new Promise(() => {}));
    expect(await todosFromNote(note, slow, { now: NOW, timeoutMs: 10 })).toEqual(ruled);
    expect(slow.stop).toHaveBeenCalled();
  });

  test('a short note never waits for the model', async () => {
    const m = llm(async () => '');
    await todosFromNote('call mom and buy milk', m, { now: NOW });
    expect(m.generate).not.toHaveBeenCalled();
  });
});

describe('asking in chat', () => {
  test.each([
    ['show my to-do list', { kind: 'show', tomorrow: false }],
    ["what's on my todo list", { kind: 'show', tomorrow: false }],
    ['my to do list for tomorrow', { kind: 'show', tomorrow: true }],
    ['add buy milk to my to-do list', { kind: 'add', note: 'buy milk' }],
    ['make a to-do list: call the bank, buy milk', { kind: 'add', note: 'call the bank, buy milk' }],
    ['Turn this into a to-do list: call the bank', { kind: 'add', note: 'call the bank' }],
    ['Make a to-do list, call the bank, buy milk.', { kind: 'add', note: 'call the bank, buy milk' }],
    ['make a to do list for tomorrow buy milk', { kind: 'add', note: 'buy milk', tomorrow: true }],
    ['Add to my to-do list buy milk', { kind: 'add', note: 'buy milk' }],
    ['mark buy milk as done', { kind: 'done', title: 'buy milk' }],
  ])('%s', (prompt, want) => {
    expect(parseTodoRequest(prompt)).toEqual(want);
  });

  test.each(['what to do in Goa', 'remind me to call mom at 7', 'mark all messages as read', 'write a todo app in React', 'make a to-do list app in React'])(
    'leaves alone: %s',
    prompt => {
      expect(parseTodoRequest(prompt)).toBeNull();
    },
  );
});

describe('one list, whatever it is called', () => {
  test.each([
    ['add milk to my list', 'milk'],
    ['add eggs and bread to my shopping list', 'buy eggs and bread'],
    ['put rice on the grocery list', 'buy rice'],
    ['add call the bank to my list', 'call the bank'],
    ['add buy milk to my shopping list', 'buy milk'],
  ])('%s', (said, note) => {
    expect(parseTodoRequest(said)).toEqual({ kind: 'add', note });
  });
  test("what's on it", () => {
    expect(parseTodoRequest("what's on my shopping list")).toEqual({ kind: 'show', tomorrow: false });
    expect(parseTodoRequest('show my list')).toEqual({ kind: 'show', tomorrow: false });
  });
  test('other lists are not this one', () => {
    for (const t of ['add this song to my playlist', 'add it to my reading list', 'make a list of fruits', 'turn this into a list', 'add that to the list', 'show the list of countries']) {
      expect(parseTodoRequest(t)).toBeNull();
    }
  });
});
