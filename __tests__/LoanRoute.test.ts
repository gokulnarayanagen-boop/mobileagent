import { createAgentOrchestrator } from '../src/agent/AgentOrchestrator';
import { ManualExpenses } from '../src/agent/ExpenseExclusions';
import { answerTyped, flipLoanRow } from '../src/day/loanChat';
import { LoanStore, parseLoan } from '../src/day/loans';
import { PlansStore } from '../src/plans/PlansStore';

const generate = jest.fn();
const llm: any = { loadModel: jest.fn(), unloadModel: jest.fn(), isLoaded: () => false, getLoadedModelPath: () => null, generate, stop: jest.fn() };
const device: any = new Proxy({}, { get: () => jest.fn(async () => ({})) });

function chat() {
  const agent = createAgentOrchestrator({ llm, device });
  let last = '';
  return async (prompt: string) => {
    let text = '';
    const cards: any[] = [];
    let chips: string[] = [];
    await agent.runAgentTurn(
      prompt,
      last ? [{ id: '1', role: 'assistant', text: last, timestamp: 0 } as any] : [],
      {
        preferences: { displayName: '', customInstructions: '', responseStyle: 'concise', memoryEnabled: false, memories: [], activeRoutineId: null, routines: [] } as any,
        runtimeConfig: { contextLength: 4096, threads: 4, temperature: 0.2, gpuOffload: false },
        toolPolicies: [],
      },
      { cancelled: false },
      {
        onToolTraceUpsert: () => {},
        onTextDelta: (t: string) => {
          text = t;
        },
        onA2UIMessages: (m: any[]) => cards.push(m),
        onFollowUps: (c: string[]) => {
          chips = c;
        },
        onComplete: () => {},
      } as any,
    );
    last = text;
    const rows = cards.flatMap(c => c.flatMap((m: any) => m.updateComponents?.components ?? [])).filter((n: any) => n.component === 'ListItem');
    return { text, rows, chips };
  };
}

beforeEach(() => {
  LoanStore.reset();
  ManualExpenses.reset();
  jest.useFakeTimers({ now: new Date(2026, 11, 23, 14, 0), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
  let n = 0;
  jest.spyOn(PlansStore, 'add').mockImplementation(async i => ({ item: { id: `rem_${(n += 1)}`, ...i, createdAt: 0 }, exact: true }) as never);
  jest.spyOn(PlansStore, 'remove').mockResolvedValue(undefined);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('lent, asked about, and given back, with no model', async () => {
  const say = chat();
  expect((await say('I gave Ravi 500, he will return it on Friday')).text).toBe('✓ Noted: Ravi owes you **₹500**, back by Friday 25 December. I’ll remind you on Friday 25 December. It is not counted as spending.');
  expect((await say('lent 300 to Ravi')).text).toBe('✓ Noted: Ravi owes you **₹300**. That makes ₹800 in all. You didn’t say when it comes back, so I’ll remind you in a week, on Wednesday 30 December. It is not counted as spending.');
  expect((await say('I owe my sister 200')).text).toMatch(/^✓ Noted: you owe your sister \*\*₹200\*\*\./);
  const all = await say('show my loans');
  expect(all.text).toBe('One person owes you **₹800**, and you owe one person **₹200**.');
  expect(all.rows.map(r => [r.title, r.subtitle])).toEqual([['Ravi', 'Owes you ₹800, due back on Friday 25 December'], ['Your sister', 'You owe ₹200, since today']]);
  expect((await say('how much does Ravi owe me?')).text).toBe('Ravi owes you **₹800**, due back on Friday 25 December.');
  expect((await say('Ravi returned 600')).text).toBe('✓ Ravi gave back **₹600**. Ravi still owes you ₹200.');
  expect((await say('Ravi gave me 200')).text).toBe('✓ Ravi gave back **₹200**. Nothing is left.');
  expect((await say('who owes me?')).text).toMatch(/^Nobody, as far as I know/);
  expect(generate).not.toHaveBeenCalled();
  expect(await ManualExpenses.list()).toEqual([]);
});

test('a gift or a loan: Dex asks', async () => {
  const say = chat();
  const q = await say('I gave Ravi 500');
  expect([q.text, q.chips]).toEqual(['Will Ravi give the ₹500 back?', ['Yes, it will come back', 'No, count it as spending']]);
  expect((await say('No, count it as spending')).text).toBe('✓ Added ₹500 for Ravi to your spending.');
  expect((await ManualExpenses.list())[0]).toMatchObject({ amount: 500, merchant: 'Ravi', category: 'Friends & Family' });
  await say('I gave Ravi 300 for lunch');
  expect((await say('No, count it as spending')).text).toBe('✓ Added ₹300 for Ravi, lunch, to your spending.');
  expect((await ManualExpenses.list()).find(e => e.amount === 300)).toMatchObject({ merchant: 'Lunch, Ravi', category: 'Food' });
  await say('I gave Asha 700');
  expect((await say('yes, she will return it tomorrow')).text).toMatch(/^✓ Noted: Asha owes you \*\*₹700\*\*, back tomorrow\. I’ll remind you tomorrow\./);
});

test('what is missing is asked for', async () => {
  const say = chat();
  expect((await say('I lent 500')).text).toBe('Who did you give it to?');
  expect((await say('to my friend Ravi')).text).toMatch(/Ravi owes you \*\*₹500\*\*/);
  expect((await say('I borrowed money from Kiran')).text).toBe('How much do you owe Kiran?');
  expect((await say('2k')).text).toMatch(/you owe Kiran \*\*₹2,000\*\*/);
});

test('two people with that name, and nothing noted', async () => {
  const say = chat();
  await say('Ravi Kumar owes me 100');
  await say('Ravi Teja owes me 200');
  const q = await say('Ravi paid me back');
  expect(q.chips).toEqual(['Ravi Kumar', 'Ravi Teja']);
  expect((await say('Ravi Teja')).text).toBe('✓ Ravi Teja gave back **₹200**. Nothing is left.');
  expect((await say('Asha paid me back')).text).toBe('I don’t have anything noted that Asha owes you.');
  expect((await say('remove the loan of Ravi Kumar')).text).toBe('Removed: Ravi Kumar owes you ₹100.');
});

test('the card and the Money box', async () => {
  const say = chat();
  await say('Ravi owes me 500');
  await say('Ravi returned 100');
  const { rows } = await say('who owes me');
  const { rows: cardRows, index } = rows[0].action.payload;
  const after = await flipLoanRow(cardRows, index);
  expect(LoanStore.open()).toEqual([]);
  await flipLoanRow(after, index);
  // Undo: what was left, not the whole amount.
  expect(LoanStore.open().map(l => l.left)).toEqual([400]);
  expect(await answerTyped(parseLoan('ravi returned 400'))).toBe(true);
  expect(LoanStore.open()).toEqual([]);
  expect(await answerTyped(parseLoan('gave ravi 500'))).toBe(false);
  expect(await answerTyped(parseLoan('noodles 50'))).toBe(false);
});
