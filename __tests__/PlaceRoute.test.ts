import type { RouteKit } from '../src/agent/routeKit';
import { allowPlaces, answerPlace } from '../src/day/placeChat';
import { parsePlace, PlacesStore } from '../src/day/places';
import { PlacesNative, type LocationStatus } from '../src/native/Places';

let may: LocationStatus;
let kept = '[]';
let at: any;
const out = { text: '', cards: [] as any[] };
const kit: RouteKit = { say: t => (out.text = t), chips: () => {}, card: b => out.cards.push(b('s')), ask: () => {}, cancelled: () => false };
const say = async (text: string) => {
  out.text = '';
  out.cards = [];
  const ask = parsePlace(text);
  return ask && (await answerPlace(ask, kit)) ? out.text : null;
};
const node = (id: string) => out.cards[0][2].updateComponents.components.find((c: any) => c.id === id);
const saved = () => JSON.parse(kept);

beforeEach(() => {
  PlacesStore.reset();
  kept = '[]';
  may = { here: true, always: true, on: true };
  at = { lat: 12.97, lng: 77.59, accuracy: 20 };
  jest.spyOn(PlacesNative, 'status').mockImplementation(async () => may);
  jest.spyOn(PlacesNative, 'allow').mockImplementation(async () => may);
  jest.spyOn(PlacesNative, 'here').mockImplementation(async () => at ?? Promise.reject(new Error('no')));
  jest.spyOn(PlacesNative, 'list').mockImplementation(async () => kept);
  jest.spyOn(PlacesNative, 'watch').mockResolvedValue(null);
  jest.spyOn(PlacesNative, 'save').mockImplementation(async j => {
    kept = j;
    return null;
  });
});
afterEach(() => jest.restoreAllMocks());

test('a place that is not known yet: kept, and it works once the place is saved', async () => {
  expect(await say('remind me to buy milk when I leave office')).toBe('✓ Noted: Buy milk, when you leave office. I don’t know where your office is yet. When you are there, open Dex and say “this is my office”. The reminder works from then on.');
  expect(saved()[0].lat).toBeUndefined();
  expect(await say('this is my office')).toBe('✓ Saved: this is your office. One reminder was waiting for it and works now.');
  expect(saved()[0]).toMatchObject({ title: 'Buy milk', place: 'office', on: 'leave', lat: 12.97, lng: 77.59 });
  expect(await say('remind me to call Amma when I leave office')).toBe('✓ I’ll remind you when you leave office: Call Amma. It can come a minute or two late.');
  expect(await say('show my places')).toBe('I know one place: office. 2 reminders wait.');
  expect(await say('forget my office location')).toBe('Done. I no longer know where your office is.');
  expect(saved().map((r: any) => r.lat)).toEqual([undefined, undefined]);
});

test('no location access: asked for on the card, never by surprise', async () => {
  may = { here: false, always: false, on: true };
  expect(await say('remind me to call Amma when I reach home')).toMatch(/sends it nowhere\. Tap \*\*Allow location\*\* and choose \*\*Allow all the time\*\*\. Then say “this is my home”/);
  expect(PlacesNative.allow).not.toHaveBeenCalled();
  const { ids } = node('allow').action.payload;
  expect((await allowPlaces(ids, 's')).still).toMatch(/Allow all the time/);
  may = { here: true, always: true, on: true };
  const after = await allowPlaces(ids, 's');
  expect(after.still).toBe('');
  expect((after.card[2] as any).updateComponents.components.find((c: any) => c.id === 'p_0').subtitle).toBe('When you reach home. Waiting for “this is my home”');
});

test('from here, tomorrow, before, and when the phone cannot tell', async () => {
  expect(await say('remind me to take the umbrella when I leave')).toBe('✓ I’ll remind you when you leave this place: Take the umbrella. It can come a minute or two late.');
  expect(saved()[0]).toMatchObject({ place: '', lat: 12.97 });
  await say('this is home');
  expect(await say('remind me to lock the door before I leave home')).toMatch(/only notice it as you leave, not before\.$/);
  expect(await say('remind me to buy fruits when I leave home tomorrow')).toMatch(/when you leave home tomorrow: Buy fruits/);
  expect(saved()[2].from).toBeGreaterThan(Date.now());
  at = null;
  expect(await say('this is my gym')).toBe('The phone couldn’t tell where it is. Try again near a window or outside.');
  at = { lat: 1, lng: 1, accuracy: 1800 };
  expect(await say('this is my gym')).toMatch(/within 1800 m/);
  expect(PlacesStore.find('gym')).toBeUndefined();
});

test('location not fully on: said, and turned on from the card', async () => {
  await say('remind me to take medicine when I reach home');
  may = { here: true, always: true, on: false };
  expect(await say('this is my home')).toBe('✓ Saved: this is your home. One reminder was waiting for it. Location is not fully on in this phone, so it can’t ring yet. Tap **Turn on location**.');
  const allow = node('allow');
  expect(allow.label).toBe('Turn on location');
  const turn = jest.spyOn(PlacesNative, 'turnOn').mockResolvedValue(false);
  expect((await allowPlaces(allow.action.payload.ids, 's')).still).toMatch(/still not fully on/);
  turn.mockImplementation(async () => {
    may = { here: true, always: true, on: true };
    return true;
  });
  expect((await allowPlaces(allow.action.payload.ids, 's')).still).toBe('');
  expect(PlacesNative.watch).toHaveBeenCalledTimes(2);
});

test('the phone says it cannot watch the place', async () => {
  (PlacesNative.save as jest.Mock).mockImplementation(async j => {
    kept = j;
    return '1000: ';
  });
  await say('this is my gym');
  expect(await say('remind me to drink water when I reach the gym')).toMatch(/^✓ Noted: Drink water, when you reach the gym\. Location is not fully on/);
});
