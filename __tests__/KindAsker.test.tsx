/** What the list does not know, the AI on the phone works out, without ever getting in the way of chat. */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { ExpenseExclusions, ManualExpenses } from '../src/agent/ExpenseExclusions';
import { KindAsker, needSure } from '../src/day/askKind';
import { DayStore } from '../src/day/DayStore';
import { ownKind, withKinds } from '../src/day/ownKinds';
import { PaymentChoices } from '../src/day/payments';
import { spendDays } from '../src/day/spending';
import { llamaEngine } from '../src/llm/LlamaEngine';
import type { RuntimeConfig } from '../src/types/ui';
import { MoneyScreen } from '../src/ui/day/MoneyScreen';

const mockKept: Record<string, string> = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true, default: { getItem: async (k: string) => mockKept[k] ?? null, setItem: async (k: string, v: string) => void (mockKept[k] = v) },
}));
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null }));
jest.mock('lucide-react-native', () => new Proxy({}, { get: (_t, p) => (p === '__esModule' ? true : () => null) }));

/** A model that takes 20 ms, and like the real one refuses two answers at once. */
interface Asked { messages: Array<{ role: string; content: string }>; grammar?: string }
const mockAsked: Asked[] = [];
let mockAnswer: (thing: string) => { text: string; sure: number } = () => ({ text: 'Food', sure: 0.95 });
let mockMs = 20;
jest.mock('llama.rn', () => ({
  initLlama: async () => {
    let busy = false;
    let stop: (() => void) | null = null;
    return {
      completion: async (p: Asked) => {
        if (busy) throw new Error('Context is busy');
        busy = true;
        mockAsked.push(p);
        const cut = await new Promise<boolean>(done => {
          const t = setTimeout(() => done(false), mockMs);
          stop = () => {
            clearTimeout(t);
            done(true);
          };
        });
        busy = false;
        stop = null;
        if (!p.grammar) return { text: cut ? '' : 'Hello', content: cut ? '' : 'Hello' };
        const a = mockAnswer(p.messages[p.messages.length - 1].content);
        const text = cut ? a.text.slice(0, 2) : a.text;
        return { text, content: text, completion_probabilities: [{ content: 'X', probs: [{ tok_str: 'X', prob: a.sure }] }] };
      },
      stopCompletion: async () => stop?.(),
      release: async () => undefined,
    };
  },
}), { virtual: true });

const CONFIG: RuntimeConfig = { contextLength: 4096, threads: 4, temperature: 0.7, gpuOffload: false } as RuntimeConfig;
const load = (file = 'qwen2.5-3b-instruct-q4_k_m.gguf') => llamaEngine.loadModel(`/models/${file}`, CONFIG);
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const things = () => mockAsked.filter(a => a.grammar).map(a => a.messages[a.messages.length - 1].content);

beforeEach(async () => {
  Object.keys(mockKept).forEach(k => delete mockKept[k]);
  mockAsked.length = 0;
  mockAnswer = () => ({ text: 'Food', sure: 0.95 });
  mockMs = 20;
  [PaymentChoices, ManualExpenses, ExpenseExclusions, KindAsker].forEach(s => s.reset());
  await llamaEngine.unloadModel();
});
afterAll(() => KindAsker.reset());

test('the engine answers a small question with one of the choices', async () => {
  expect(await llamaEngine.aside!([{ role: 'user', content: 'x' }], ['Food', 'Other'])).toBeNull(); // no model
  await load();
  expect(await llamaEngine.aside!([{ role: 'user', content: 'x' }], ['Food', 'Other'])).toEqual({ text: 'Food', sure: 0.95 });
  expect(mockAsked[0].grammar).toBe('root ::= "Food" | "Other"');
});

test('chat never waits for a small question, and never fails because of one', async () => {
  await load();
  mockMs = 400;
  const aside = llamaEngine.aside!([{ role: 'user', content: 'x' }], ['Food', 'Other']);
  await wait(10);
  mockMs = 20;
  const started = Date.now();
  const reply = await llamaEngine.generate([{ role: 'user', content: 'hi' }], CONFIG);
  expect(reply.content).toBe('Hello');
  expect(Date.now() - started).toBeLessThan(300);
  expect(await aside).toBeNull();
  // And while chat is answering, nothing is asked.
  const chat = llamaEngine.generate([{ role: 'user', content: 'hi' }], CONFIG);
  expect(await llamaEngine.aside!([{ role: 'user', content: 'x' }], ['Food', 'Other'])).toBeNull();
  expect((await chat).content).toBe('Hello');
});

test('after a small question the chat is read again, once', async () => {
  await load();
  const chat = [{ role: 'system' as const, content: 'You are Dex' }];
  await llamaEngine.warmUp!(chat);
  await llamaEngine.backToChat!();
  expect(mockAsked).toHaveLength(1); // nothing pushed it out
  await llamaEngine.aside!([{ role: 'user', content: 'x' }], ['Food']);
  await llamaEngine.backToChat!();
  await llamaEngine.backToChat!();
  expect(mockAsked.map(a => a.messages[0].content)).toEqual(['You are Dex', 'x', 'You are Dex']);
});

test('asked while the model still reads its instructions: it waits for that', async () => {
  await load();
  const ready = llamaEngine.warmUp!([{ role: 'system', content: 'You are Dex' }]);
  expect(await KindAsker.now('blorp', 1000)).toBe('Food');
  await ready;
});

test('what the AI says is kept, and not asked again', async () => {
  await load();
  expect(await KindAsker.now('Blorp', 1000)).toBe('Food');
  expect((await PaymentChoices.load()).ai).toEqual({ blorp: 'Food' });
  KindAsker.look(['blorp', '2 blorps']);
  await wait(60);
  expect(things()).toEqual(['blorp']);
});

test('added while the chat is read again: it gets its turn', async () => {
  await load();
  await llamaEngine.warmUp!([{ role: 'system', content: 'You are Dex' }]);
  mockMs = 60;
  expect(await KindAsker.now('blorp', 1000)).toBe('Food'); // and now the chat is being read
  expect(await KindAsker.now('zig', 1000)).toBe('Food');
  expect(KindAsker.finding()).toEqual([]);
});

test('several in a row on the Money page: the chat is read again once, when it is quiet', async () => {
  await load();
  await llamaEngine.warmUp!([{ role: 'system', content: 'You are Dex' }]);
  jest.useFakeTimers();
  KindAsker.look(['blorp', 'zig']);
  await jest.advanceTimersByTimeAsync(5000);
  KindAsker.look(['zag']);
  await jest.advanceTimersByTimeAsync(19000);
  expect(mockAsked.filter(a => !a.grammar)).toHaveLength(1);
  await jest.advanceTimersByTimeAsync(5000);
  jest.useRealTimers();
  expect(things()).toEqual(['blorp', 'zig', 'zag']);
  expect(mockAsked.filter(a => !a.grammar)).toHaveLength(2);
});

test('not sure, or Other: it stays Other, and is asked once per model', async () => {
  await load();
  mockAnswer = t => (t === 'zig' ? { text: 'Food', sure: 0.3 } : { text: 'Other', sure: 1 });
  expect(await KindAsker.now('zig', 1000)).toBeNull();
  expect(await KindAsker.now('zag', 1000)).toBeNull();
  KindAsker.look(['zig', 'zag']);
  await wait(60);
  expect(things()).toEqual(['zig', 'zag']);
  expect((await PaymentChoices.load()).ai).toEqual({});
});

test('models that are wrong too often are not asked', async () => {
  expect(needSure('/m/google_gemma-3-1b-it-Q4_K_M.gguf')).toBeNull();
  expect(needSure('/m/qwen2.5-0.5b-instruct-q4_k_m.gguf')).toBeNull();
  expect(needSure('/m/qwen2.5-3b-instruct-q4_k_m.gguf')).toBe(0.6);
  await load('qwen2.5-0.5b-instruct-q4_k_m.gguf');
  expect(await KindAsker.now('blorp', 300)).toBeNull();
  expect(mockAsked).toHaveLength(0);
});

test('cut off by chat: tried again the next time', async () => {
  await load();
  mockMs = 300;
  KindAsker.look(['blorp']);
  await wait(10);
  expect(KindAsker.finding()).toEqual(['blorp']);
  mockMs = 20;
  let told = 0;
  const off = KindAsker.onChange(() => {
    told += 1;
    // What the open page does: it reads the day again, and asks again.
    KindAsker.look(['blorp']);
  });
  await llamaEngine.generate([{ role: 'user', content: 'hi' }], CONFIG);
  await wait(200);
  expect(KindAsker.finding()).toEqual([]);
  expect(told).toBe(1); // not round and round while chat has the model
  expect(things()).toEqual(['blorp']);
  off();
  expect(await KindAsker.now('blorp', 1000)).toBe('Food');
});

describe('the kind of something written in by hand', () => {
  const said = async () => PaymentChoices.load();
  const t = (merchant: string, category = 'Other', picked?: true) => ({ merchant, category: category as 'Other', ...(picked ? { picked } : null) });

  test('noodles saved as Other before this update is Food now', async () => {
    await ManualExpenses.add({ amount: 50, note: 'Noodles', category: 'Other' });
    expect(withKinds(await ManualExpenses.list(), await said())[0].category).toBe('Food');
  });

  test('choices kept by the version before this one still work', async () => {
    mockKept['mobileagent.day.payments.v1'] = JSON.stringify({ yes: { m1: { at: 1 } }, shops: { dmart: 'Shopping' }, askAll: 5 });
    mockKept['mobileagent.expenses.manual.v1'] = JSON.stringify([{ id: 'manual_1', kind: 'debit', amount: 50, currency: '₹', merchant: 'Noodles', category: 'Other', timestamp: Date.now() }]);
    expect(await said()).toEqual({ yes: { m1: { at: 1 } }, shops: { dmart: 'Shopping' }, askAll: 5, items: {}, ai: {} });
    expect(withKinds(await ManualExpenses.list(), await said())[0].category).toBe('Food');
    // What they picked for a shop counts for the same shop written in by hand.
    expect(ownKind(t('DMart', 'Groceries'), await said()).kind).toBe('Shopping');
  });

  test('the user first, then the list, then the AI', async () => {
    await PaymentChoices.aiSays('blorp', 'Shopping');
    await PaymentChoices.aiSays('noodle', 'Shopping');
    expect(ownKind(t('Blorp'), await said())).toEqual({ kind: 'Shopping', ask: false });
    expect(ownKind(t('Noodles'), await said())).toEqual({ kind: 'Food', ask: false });
    await PaymentChoices.pickItem('Noodles', 'Groceries');
    expect(ownKind(t('2 noodles', 'Food'), await said())).toEqual({ kind: 'Groceries', ask: false });
    // One they set by itself stays as they set it.
    expect(ownKind(t('Noodles', 'Food', true), await said())).toEqual({ kind: 'Food', ask: false });
    // They may well say Other.
    await PaymentChoices.pickItem('Blorp', 'Other');
    expect(ownKind(t('Blorp'), await said())).toEqual({ kind: 'Other', ask: false });
  });

  test('only what is not known is asked, and cash is nothing in particular', async () => {
    expect(ownKind(t('Blorp'), await said())).toEqual({ kind: 'Other', ask: true });
    expect(ownKind(t('Theory test slot'), await said())).toEqual({ kind: 'Health', ask: true });
    expect(ownKind(t('Cash'), await said())).toEqual({ kind: 'Other', ask: false });
    await PaymentChoices.pickItem('Cash', 'Food');
    expect((await said()).items).toEqual({});
  });
});

describe('on the Money page', () => {
  const NOW = Date.now();
  let render: TestRenderer.ReactTestRenderer;
  const Any = MoneyScreen as unknown as React.FC<Record<string, unknown>>;
  const el = async (finding: string[] = []) => {
    const spent = withKinds(await ManualExpenses.list(), await PaymentChoices.load());
    const day = { ...DayStore.get(), now: NOW, firstDay: true, access: { sms: true, chats: true, calendar: true, money: true }, week: spendDays(spent, new Set(), 7, NOW), finding };
    return <Any data={day} top={0} bottom={0} onPage={() => undefined} />;
  };
  const show = async (finding?: string[]) => {
    const next = await el(finding);
    await act(async () => {
      if (render) render.update(next);
      else render = TestRenderer.create(next);
    });
  };
  const all = () => render.root.findAll(x => typeof x.props.onPress === 'function' || typeof x.props.onChangeText === 'function');
  const find = (label: RegExp) => {
    const hit = all().find(x => label.test(x.props.accessibilityLabel ?? x.props.label ?? x.props.text ?? ''));
    if (!hit) throw new Error(`Nothing like ${label}`);
    return hit;
  };
  const tap = (label: RegExp) => act(async () => find(label).props.onPress());
  const type = async (text: string) => {
    await tap(/^Add cash spending$/);
    await act(async () => find(/^What did you spend/).props.onChangeText(text));
    await tap(/^Add$/);
  };
  const words = () => JSON.stringify(render.toJSON());

  test('"noodles 50, auto 60" is two payments with their kinds; a pick is remembered', async () => {
    jest.spyOn(DayStore, 'refresh').mockResolvedValue(undefined);
    await show();
    await type('noodles');
    expect(words()).toContain('like “noodles 50”');
    await act(async () => find(/^What did you spend/).props.onChangeText('noodles 50, auto 60'));
    await tap(/^Add$/);
    await show();
    find(/^Noodles, Food, ₹50$/);
    find(/^Auto, Transport, ₹60$/);

    await tap(/^Noodles, Food/);
    expect(words()).toContain('Dex remembers what you pick for ');
    await tap(/^More kinds$/);
    await tap(/^Groceries$/);
    await type('noodles 70');
    await show();
    find(/^Noodles, Groceries, ₹70$/);

    await type('blorp 90');
    await show(['blorp']);
    find(/^Blorp, Finding the kind…, ₹90$/);
    await PaymentChoices.aiSays('blorp', 'Shopping');
    await show([]);
    find(/^Blorp, Shopping, ₹90$/);
    await act(async () => render.unmount());
  });
});
