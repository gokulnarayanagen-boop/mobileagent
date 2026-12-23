/**
 * Asks the AI model on the phone what a thing is, when the list of everyday
 * things does not know it. Only the model that is loaded, never the cloud, and
 * chat always goes first.
 */
import { AppState } from 'react-native';
import { llamaEngine, type LlamaMessage } from '../llm/LlamaEngine';
import { itemKey } from './items';
import { PaymentChoices } from './payments';
import { CATEGORIES, type ExpenseCategory } from './shops';

const ABOUT = `You sort what someone in India spent money on. The item can be a brand or be in English, Hindi, Telugu or Tamil, with spelling mistakes. First think what the item is, then answer with its kind from this list and nothing else. If you do not know what it is, answer Other.

Food: ready to eat or drink, sweets, snacks, restaurants
Groceries: raw food to cook, vegetables, fruits, kitchen and cleaning supplies
Transport: petrol, auto, bus, cab, train, vehicle repair, parking
Shopping: clothes, gadgets, things for the house, toys, gifts
Bills: phone, internet, electricity, gas, app subscriptions
Friends & Family: a person's name or a relative
Health: medicine, doctor, tests, hospital, gym
Entertainment: movies, games, streaming, events, outings
Housing & Rent: rent, maid, home repairs, society
Education: school, courses, exams, books, stationery
Travel & Stays: flights, hotels, trips
Insurance: insurance policies
Personal Care: hair, skin, make-up, toiletries
Bank Fees & Charges: bank and card charges
Other: anything else`;

const SHOWN: Array<[string, ExpenseCategory]> = [
  ['egg bhurji', 'Food'], ['ridge gourd', 'Groceries'], ['gave ramesh', 'Friends & Family'], ['chain lubricant', 'Transport'], ['hathi toy', 'Shopping'], ['cough syrup', 'Health'],
  ['qwerty', 'Other'], ['window repair', 'Housing & Rent'], ['typing class', 'Education'], ['strawberry', 'Groceries'], ['laser tag', 'Entertainment'], ['sony headset', 'Shopping'],
  ['munnar', 'Travel & Stays'], ['hair bleach', 'Personal Care'], ['vada pav', 'Food'], ['tata power', 'Bills'], ['ultrasound', 'Health'], ['anil', 'Friends & Family'],
  ['hdfc ergo', 'Insurance'], ['floor cleaner', 'Groceries'], ['debit card fee', 'Bank Fees & Charges'], ['temple donation', 'Other'], ['chatgpt plus', 'Bills'], ['kurti', 'Shopping'],
  ['doodh', 'Groceries'], ['dolo', 'Health'], ['maid', 'Housing & Rent'], ['colgate', 'Personal Care'], ['hotstar', 'Entertainment'], ['akka', 'Friends & Family'],
];

export const kindQuestion = (thing: string): LlamaMessage[] => [
  { role: 'system', content: ABOUT },
  ...SHOWN.flatMap(([item, kind]): LlamaMessage[] => [{ role: 'user', content: item }, { role: 'assistant', content: kind }]),
  { role: 'user', content: thing.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 60) },
];

/**
 * How sure each model has to be, 0 to 1, from a trial on 122 things the list did
 * not know (December 2026): of what passes, at least 85 in 100 are right. The
 * others in Dex's list (Qwen 1.5B, Gemma 4B) do well with 0.8 too.
 * Null: wrong too often, even when it is sure (270m and smaller were not tried).
 */
const TRUST: Array<[RegExp, number | null]> = [
  [/qwen2\.5-3b|llama-3\.2-3b/i, 0.6],
  [/llama-3\.2-1b/i, 0.5],
  [/qwen3-1\.7b/i, 0.99],
  [/gemma-3-1b|0\.5b|0\.6b|270m|360m|smollm/i, null],
];

export function needSure(modelPath: string | null): number | null {
  if (!modelPath) return null;
  const file = modelPath.split('/').pop() ?? '';
  const known = TRUST.find(([re]) => re.test(file));
  return known ? known[1] : 0.8;
}

/** Asked this time the app is open, with which model: a "don't know" is not asked again. */
const tried = new Set<string>();
let queue: string[] = [];
let running = false;
/** Chat had the model: no more questions before this. */
let quietUntil = 0;
const QUIET_MS = 15000;
/** People add a few things in a row: each is quick as long as the chat is not read again in between. */
const REST_MS = 20000;
let rest: ReturnType<typeof setTimeout> | null = null;
/** Asked from the chat, where the next message is likely to come soon. */
let inChat = false;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach(l => l());

const id = (key: string) => `${llamaEngine.getLoadedModelPath()}|${key}`;

/** One thing; undefined when the model has no time for it now. */
async function askOne(thing: string): Promise<ExpenseCategory | null | undefined> {
  const need = needSure(llamaEngine.getLoadedModelPath());
  if (need === null) return null;
  const said = await llamaEngine.aside!(kindQuestion(thing), CATEGORIES);
  if (!said) return undefined;
  return said.text !== 'Other' && said.sure >= need ? (said.text as ExpenseCategory) : null;
}

async function run(): Promise<void> {
  let asked = false;
  if (rest) clearTimeout(rest);
  rest = null;
  while (queue.length && llamaEngine.isLoaded()) {
    const thing = queue[0];
    const key = itemKey(thing);
    const kind = await askOne(thing).catch(() => null);
    if (kind === undefined) {
      quietUntil = Date.now() + QUIET_MS;
      break;
    }
    asked = true;
    tried.add(id(key));
    queue = queue.filter(t => itemKey(t) !== key);
    if (kind) await PaymentChoices.aiSays(key, kind);
    tell();
  }
  // Given up for now: the page stops saying "Finding the kind…".
  if (queue.length) {
    queue = [];
    tell();
  }
  if (!asked) return;
  if (inChat) {
    inChat = false;
    await llamaEngine.backToChat?.();
  } else {
    rest = setTimeout(() => {
      rest = null;
      if (AppState.currentState !== 'background') llamaEngine.backToChat?.().catch(() => undefined);
    }, REST_MS);
  }
}

function start(): void {
  if (running) return;
  running = true;
  run()
    .catch(() => {
      queue = [];
    })
    .finally(() => {
      running = false;
      // Added while the chat was being read again.
      if (queue.length) start();
    });
}

export const KindAsker = {
  /** Looks these up one after the other, when the model has time. */
  look(things: string[], waiting = false): void {
    if (!waiting && Date.now() < quietUntil) return;
    if (!llamaEngine.aside || !llamaEngine.isLoaded() || needSure(llamaEngine.getLoadedModelPath()) === null) return;
    const fresh = things.filter(t => itemKey(t) && !tried.has(id(itemKey(t))) && !queue.some(q => itemKey(q) === itemKey(t)));
    if (!fresh.length) return;
    queue.push(...fresh);
    start();
  },

  /** What it is, for someone who is waiting: null when it is not known in time. */
  async now(thing: string, ms: number): Promise<ExpenseCategory | null> {
    KindAsker.look([thing], true);
    const key = itemKey(thing);
    inChat = queue.some(q => itemKey(q) === key);
    const until = Date.now() + ms;
    while (queue.some(q => itemKey(q) === key) && Date.now() < until) {
      await new Promise(r => setTimeout(r, 50));
    }
    return (await PaymentChoices.load()).ai[key] ?? null;
  },

  /** Being looked up at this moment, by itemKey. */
  finding: (): string[] => queue.map(itemKey),

  onChange(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  /** For tests. */
  reset(): void {
    tried.clear();
    queue = [];
    running = false;
    quietUntil = 0;
    inChat = false;
    if (rest) clearTimeout(rest);
    rest = null;
    listeners.clear();
  },
};
