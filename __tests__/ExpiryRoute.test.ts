import type { RouteKit } from '../src/agent/routeKit';
import { ExpiryStore, parseExpiry } from '../src/day/expiries';
import { answerExpiry, answerExpiryPhoto, expiryAction } from '../src/day/expiryChat';
import { PlansStore } from '../src/plans/PlansStore';

const NOW = new Date(2026, 11, 23, 14, 0).getTime();
let out: { text: string; cards: any[]; next: ((a: string) => any) | null };
const kit: RouteKit = {
  say: t => (out.text = t),
  chips: () => {},
  card: b => out.cards.push(b('s')),
  ask: (q, _c, next) => {
    out.text = q;
    out.next = next;
  },
  cancelled: () => false,
};
const say = async (text: string, scan: any = null) => {
  out = { text: '', cards: [], next: null };
  const ask = parseExpiry(text, NOW);
  return ask ? ((await answerExpiry(ask, kit, scan, NOW)) ? out.text : 'passed on') : 'not read';
};
const rows = () => out.cards.flatMap(c => c[2].updateComponents.components).filter((n: any) => n.component === 'ListItem').map((n: any) => `${n.title}: ${n.subtitle}`);
const model = () => out.cards[0][1].updateDataModel.value;

beforeEach(() => {
  ExpiryStore.reset();
  let n = 0;
  jest.spyOn(PlansStore, 'add').mockImplementation(async i => ({ item: { id: `rem_${(n += 1)}`, ...i, createdAt: 0 }, exact: true }) as never);
  jest.spyOn(PlansStore, 'remove').mockResolvedValue(undefined);
});
afterEach(() => jest.restoreAllMocks());

test('told, asked, renewed and removed', async () => {
  expect(await say('my licence expires on 12 March 2027')).toBe('✓ Saved: your driving licence expires on **12 March 2027**. I’ll remind you on 10 February 2027, on 5 March 2027 and on 11 March 2027.');
  expect(await say('fridge warranty is for 2 years')).toMatch(/^✓ Saved: your fridge warranty ends on \*\*23 December 2028\*\*/);
  expect(await say('the milk expires tomorrow')).toMatch(/^✓ Saved: the milk expires tomorrow\. I’ll remind you tomorrow\./);
  expect(await say('when does my licence expire?')).toBe('Your driving licence: **12 March 2027**, in 3 months.');
  expect(await say('what expires soon?')).toBe('Next: milk, tomorrow.');
  expect(rows()).toEqual(['Milk: Tomorrow', 'Driving licence: 12 March 2027, in 3 months', 'Fridge warranty: 23 December 2028, in 2 years']);
  expect(await say('I renewed my licence')).toBe('Until when is your driving licence good now?');
  await out.next!('12 March 2037')(kit);
  expect(out.text).toMatch(/^✓ Changed: your driving licence expires on \*\*12 March 2037\*\*/);
  expect(out.next!('what is the time')).toBeNull();
  expect(await say('remove the licence expiry')).toBe('Removed: driving licence, and its reminders.');
  expect(await say('is my passport still valid')).toMatch(/^I don’t have a date for your passport\. Tell me/);
});

test('from the camera or a photo: checked before it is saved', async () => {
  const card = 'DRIVING LICENCE\nValidity (NT)  13/06/2035';
  expect(await say('scan my licence', async () => card)).toBe('Driving licence expires on **13 June 2035**. Check it, then tap **Save** and I’ll remind you before.');
  expect(model()).toEqual({ x: { name: 'Driving licence', date: '13 June 2035' } });
  expect(ExpiryStore.all()).toEqual([]);
  const done = (await expiryAction('expiry_save', { name: 'my DL', date: '13 June 2035' }, 's', NOW)) as any[];
  expect(done[2].updateComponents.components[1].title).toBe('Driving licence');
  expect(ExpiryStore.all()).toHaveLength(1);
  expect(await expiryAction('expiry_save', { name: '', date: '13 June 2035' }, 's', NOW)).toMatch(/^Write what it is/);
  expect(await expiryAction('expiry_save', { name: 'x', date: 'soon' }, 's', NOW)).toMatch(/^Write the date/);
  expect(await expiryAction('expiry_save', { name: 'x', date: '13 June 2020' }, 's', NOW)).toMatch(/has gone already/);
  expect(await say('scan my passport', async () => null)).toBe('Okay, no photo taken.');
  out = { text: '', cards: [], next: null };
  await answerExpiryPhoto([{ id: '1', kind: 'image', name: 'a', path: '/a', text: '' }], async () => 'Car Package Policy\nPeriod of Insurance From 11/02/2025 To 10/02/2026', kit, NOW);
  expect([out.text, out.cards.length]).toEqual(['Vehicle insurance expired on **10 February 2026**. That day has gone already.', 0]);
});
