import { todosForRange, TodoStore, type TodoItem } from '../src/plans/TodoStore';
import { PlansStore } from '../src/plans/PlansStore';
import { buildTodoSurface, todoSub } from '../src/plans/planSurfaces';

const mockStore: Record<string, string> = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (k: string) => mockStore[k] ?? null),
    setItem: jest.fn(async (k: string, v: string) => {
      mockStore[k] = v;
    }),
  },
}));

const DAY = 86400000;
const today = new Date().setHours(0, 0, 0, 0);
const item = (over: Partial<TodoItem>): TodoItem => ({
  id: 'x',
  text: 'X',
  day: today,
  createdAt: today,
  ...over,
});

beforeEach(() => {
  Object.keys(mockStore).forEach(k => delete mockStore[k]);
  TodoStore.reset();
  jest.restoreAllMocks();
});

test('what is left carries over; what was finished earlier does not', () => {
  const list = [
    item({ id: 'old', day: today - DAY }),
    item({ id: 'oldDone', day: today - DAY, doneAt: today - DAY / 2 }),
    item({ id: 'doneToday', day: today - DAY, doneAt: today + 1000 }),
    item({ id: 'now' }),
    item({ id: 'next', day: today + DAY }),
  ];
  const ids = (from: number) => todosForRange(list, from, from + DAY, today + DAY / 2).map(t => t.id);
  expect(ids(today)).toEqual(['old', 'now', 'doneToday']);
  expect(ids(today + DAY)).toEqual(['next']);
  expect(todoSub(list[0])).toBe('Left from yesterday');
});

test('a time also sets a reminder, and both are ticked and removed together', async () => {
  const add = jest
    .spyOn(PlansStore, 'add')
    .mockImplementation(async i => ({ item: { id: 'rem1', title: i.title, dueAt: i.dueAt } as never, exact: true }));
  const setDone = jest.spyOn(PlansStore, 'setDone').mockResolvedValue(undefined);
  const remove = jest.spyOn(PlansStore, 'remove').mockResolvedValue(undefined);
  const dueAt = Date.now() + 3600000;
  const [timed, plain] = await TodoStore.addAll([
    { text: 'Send the report', day: today, dueAt },
    { text: 'Buy milk', day: today },
  ]);
  expect(add).toHaveBeenCalledTimes(1);
  expect(timed.reminderId).toBe('rem1');
  expect(plain.reminderId).toBeUndefined();
  await TodoStore.setDone(timed.id, true);
  expect(setDone).toHaveBeenCalledWith('rem1', true);
  await TodoStore.remove([timed.id]);
  expect(remove).toHaveBeenCalledWith('rem1');
  expect(TodoStore.all().map(t => t.text)).toEqual(['Buy milk']);
});

test('kept after a restart, even if the reminder could not be set', async () => {
  jest.spyOn(PlansStore, 'add').mockRejectedValue(new Error('no alarms'));
  await TodoStore.addAll([{ text: 'Call the bank', day: today, dueAt: Date.now() + 1000000 }]);
  TodoStore.reset();
  await TodoStore.load();
  expect(TodoStore.all().map(t => t.text)).toEqual(['Call the bank']);
  expect(TodoStore.findOpen('the bank call')?.text).toBe('Call the bank');
  expect(TodoStore.findOpen('messages')).toBeUndefined();
});

test('editing to nothing removes it; restoring a backup adds only new ones', async () => {
  const [a] = await TodoStore.addAll([
    { text: 'Buy milk', day: today },
    { text: 'Gym', day: today },
  ]);
  await TodoStore.rename(a.id, '  ');
  expect(TodoStore.all().map(t => t.text)).toEqual(['Gym']);
  await TodoStore.restore([item({ id: 'b1', text: 'gym' }), item({ id: 'b2', text: 'Pay rent', reminderId: 'r' }), null]);
  expect(TodoStore.all().map(t => [t.text, t.reminderId])).toEqual([
    ['Gym', undefined],
    ['Pay rent', undefined],
  ]);
});

test('the chat card has a row for each', () => {
  const json = JSON.stringify(buildTodoSurface('s', 'TODAY', [item({ id: 'a', text: 'Gym' })]));
  expect(json).toContain('Gym');
  expect(json).toContain('1 left');
});
