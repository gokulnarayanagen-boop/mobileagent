/** Distances and places: reading the question, picking the right place, and the way drawn on the map. */
import { fit, forgetMaps, mapsLink, type MapAsk, parseMapAsk, parsePhoton, pickOne, pickPair, sayKm, sayTime, straightKm, surelyPlace } from '../src/web/distance';
import { decodeLine, lookAt, moved, parseWay, pointAt, spotOn, thinLine, tilesFor } from '../src/web/route';

beforeEach(forgetMaps);

const far = (from: string, to: string, more: object = {}): MapAsk => ({ kind: 'distance', from, to, sure: true, ...more }) as MapAsk;
const at = (place: string, map = true): MapAsk => ({ kind: 'where', place, map });

test.each<[string, MapAsk]>([
  ['distance between sitapuram basti to ramapur', far('sitapuram basti', 'ramapur')],
  ['Distance between Hyderabad and Vizag?', far('Hyderabad', 'Vizag')],
  ['what is the distance from ramapur to ameerpet by road', far('ramapur', 'ameerpet')],
  ['tell me the distance between ramapur, ameerpet', far('ramapur', 'ameerpet')],
  ['can you please check distance between ramapur and rangapally', far('ramapur', 'rangapally')],
  ['sitapuram basti to ramapur distance', far('sitapuram basti', 'ramapur')],
  ['ramapur to ameerpet how far is it', far('ramapur', 'ameerpet')],
  ['ramapur to ameerpet how many kms', far('ramapur', 'ameerpet')],
  ['ramapur to ameerpet travel time', far('ramapur', 'ameerpet', { time: true })],
  ['how far is ramapur from rangapally', far('rangapally', 'ramapur')],
  ['How far is it from Ramapur to Rangapally?', far('Ramapur', 'Rangapally')],
  ['how many km from hyderabad to vizag', far('hyderabad', 'vizag')],
  ['how much distance is there between ramapur and mgbs', far('ramapur', 'mgbs')],
  ['distance of ramapur from hyderabad', far('hyderabad', 'ramapur')],
  ['how long does it take from ramapur to ameerpet by car', far('ramapur', 'ameerpet', { time: true, sure: false })],
  ['how much time to reach ameerpet from ramapur', far('ramapur', 'ameerpet', { time: true, sure: false })],
  ['walking distance from sitapuram basti to ramapur', far('sitapuram basti', 'ramapur', { walk: true })],
  ['how far is ramapur from here', far('', 'ramapur')],
  ['how far am I from Ramapur', far('', 'Ramapur')],
  ['how far is ramapur', far('', 'ramapur', { sure: false })],
  ['distance to ramapur', far('', 'ramapur', { sure: false })],
  ['how far is my office from home', far('home', 'my office')],
  ['directions from ramapur to ameerpet', far('ramapur', 'ameerpet', { sure: false })],
  ['show me the route from ramapur to ameerpet', far('ramapur', 'ameerpet', { sure: false })],
  ['how to go to ameerpet from ramapur', far('ramapur', 'ameerpet', { sure: false })],
  ['is ramapur near rangapally', far('rangapally', 'ramapur', { sure: false })],
  ['where is sitapuram basti', at('sitapuram basti', false)],
  ['location of sitapuram basti', at('sitapuram basti')],
  ['show me the location of ramapur', at('ramapur')],
  ['sitapuram basti locartion', at('sitapuram basti')],
  ['show ramapur on the map', at('ramapur')],
  ['find sitapuram basti on google maps', at('sitapuram basti')],
  ['ramapur is in which district', at('ramapur', false)],
  ['which district is ramapur in', at('ramapur', false)],
  ['pin code of ramapur', at('ramapur')],
  ['ramapur pincode', at('ramapur')],
  ['can i select a pin point', { kind: 'pick' }],
  ['drop a pin', { kind: 'pick' }],
  ['let me pick a place on the map', { kind: 'pick' }],
  ['how to select a point on map', { kind: 'pick' }],
  ['set a pin on google maps', { kind: 'pick' }],
  ['where am i', { kind: 'me' }],
  ['what is my location', { kind: 'me' }],
  ['show my current location', { kind: 'me' }],
])('about places: %s', (q, ask) => expect(parseMapAsk(q)).toEqual(ask));

test.each([
  'distance between earth and sun', 'how far is the moon', 'how far is the moon from earth', 'distance between two points', 'how long does it take to reach the moon', 'how long does it take to go to sleep', 'time between 5pm and 7pm',
  'how long from now to diwali', 'how many days from monday to friday', 'where is my phone', 'where is my resume', 'where is the remote', 'where is the heart', 'send my location', 'share my live location', 'open map', 'open maps', 'phone location',
  'meeting location', 'how far did you get', 'how to get money from parents', 'what is the capital of France', 'add milk to my list', 'ramapur', 'navigate to ramapur', 'distance formula', "where is Ravi's house", 'hello', 'remind me to go to the bank',
])('not about places: %s', q => expect(parseMapAsk(q)).toBeNull());

test('what a name fits', () => {
  expect(fit('sitapuram basti', 'Sitapuram Basti', 'Ramapur Telangana')).toBe(0);
  expect(fit('sitapuram basthi', 'Sitapuram Basti', '')).toBe(0.3);
  expect(fit('hi tech city', 'Hitech City', '')).toBe(0);
  expect(fit('ramapur metro station', 'Ramapur', 'Telangana')).toBeGreaterThan(0);
  expect(fit('ramapur hyderabad', 'Ramapur', 'Hyderabad Telangana')).toBeLessThan(0.2);
  expect(fit('rangapally', 'Ramapur', 'Rangapally')).toBeNull();
  expect(fit('sector 62', 'Sector 63', '')).toBeNull();
  expect(fit('ravi', 'Rani', '')).toBeNull();
  expect(fit('rangapally', 'Window Blinds in Rangapally', '')).toBeGreaterThanOrEqual(1);
});

test('a place, though a contact may be saved with it', () => {
  for (const p of ['Ramapur', 'sitapuram basti', 'Srinivas Nagar', 'Hyderabad', 'vizag', 'Rangapally', 'MGBS metro']) expect(surelyPlace(p)).toBe(true);
  for (const p of ['Ravi', 'Kiran Kumar', "Ravi's house", 'ravi house', 'Asha']) expect(surelyPlace(p)).toBe(false);
});

test('photon: what comes back', () => {
  expect(parsePhoton(null)).toEqual([]);
  expect(parsePhoton({ features: [{ properties: { name: 'X', countrycode: 'in', osm_type: 'W', osm_id: 5 }, geometry: { coordinates: [78.1, 17.2] } }] })[0]).toMatchObject({ name: 'X', country: 'IN', lat: 17.2, lng: 78.1, id: 'W5' });
});

test('of all places with a name, the two that belong together', () => {
  const s = (name: string, lat: number, lng: number, off = 0) => ({ name, area: '', what: 'area', lat, lng, country: 'IN', named: 0, off, big: false, known: true, small: false });
  const pair = pickPair([s('Hitech City (Coimbatore)', 10.946, 76.895, 0.8), s('Hitech City', 17.3697, 78.4852, 1.15)], [s('Ramapur', 17.398, 78.457), s('Ramapur (Rajasthan)', 26.33, 74.61, 0.3)]);
  expect(pair?.map(p => p.name)).toEqual(['Hitech City', 'Ramapur']);
  // The area, though its station is a little nearer.
  expect(pickPair([s('Sitapuram Basti', 17.3968, 78.469)], [s('Ramapur', 17.3982, 78.4568), s('Ramapur station', 17.3965, 78.473, 1.15)])?.[1].name).toBe('Ramapur');
  expect(pickPair([], [s('x', 1, 1)])).toBeNull();
  // The Taj Mahal, not a hotel called after it that is nearer.
  const hotel = { ...s('Taj Mahal Palace', 18.92, 72.83, 1.1), named: 0.5 };
  expect(pickOne([s('Taj Mahal', 27.17, 78.04, 0.6), hotel], [{ lat: 17.3, lng: 78.4 }])?.name).toBe('Taj Mahal');
  expect(pickPair([hotel, s('Taj Mahal', 27.17, 78.04, 0.6)], [s('Mumbai', 19.07, 72.88)])?.[0].name).toBe('Taj Mahal');
  expect(straightKm({ lat: 17.385, lng: 78.4867 }, { lat: 17.6868, lng: 83.2185 })).toBeCloseTo(503, -1);
});

test('how far and how long, in words', () => {
  expect([0.03, 0.42, 0.97, 2.927, 9.96, 573.4, 1234.5].map(sayKm)).toEqual(['50 m', '400 m', '1 km', '2.9 km', '10 km', '573 km', '1,235 km']);
  expect([0.2, 4.2, 56, 57.2, 60, 83, 441, 700].map(sayTime)).toEqual(['1 minute', '4 minutes', '56 minutes', '1 hour', '1 hour', '1 hour 25 minutes', '7 hours 20 minutes', '11 hours 30 minutes']);
  expect(mapsLink('Ramapur, Telangana', 'Sitapuram Basti', 'foot')).toBe('https://www.google.com/maps/dir/?api=1&origin=Sitapuram%20Basti&destination=Ramapur%2C%20Telangana&travelmode=walking&dir_action=navigate');
  expect(mapsLink('Ramapur', null)).not.toContain('origin');
  expect(mapsLink('Ramapur')).toBe('https://www.google.com/maps/search/?api=1&query=Ramapur');
});

const step = (type: string, modifier: string | undefined, name: string, distance: number, more: object = {}, geometry = '') => ({ name, distance, duration: 1, geometry, maneuver: { type, modifier, location: [78.46, 17.39], ...more } });

test('the turns, in plain words', () => {
  const way = parseWay({ code: 'Ok', routes: [{ distance: 2927, duration: 253, legs: [{ steps: [
    step('depart', undefined, 'Sitapuram Basti', 14), step('turn', 'left', 'Old Highway', 700), step('new name', 'straight', 'Other Road', 300), step('continue', 'uturn', 'Old Highway', 1661),
    step('off ramp', 'left', '', 35), step('roundabout', 'right', 'Ring Road', 90, { exit: 2 }), step('exit roundabout', 'right', 'Ring Road', 10), step('end of road', 'right', '', 17), step('fork', 'slight left', '', 20), step('arrive', 'left', '', 0),
  ] }] }] }, 'car', 'Ramapur');
  expect(way?.turns.map(t => t.text)).toEqual([
    'Start on Sitapuram Basti', 'Turn left onto Old Highway', 'Make a U-turn on Old Highway', 'Take the exit on the left', 'At the roundabout, take the 2nd exit onto Ring Road', 'At the end of the road, turn right', 'Keep left', 'You reach Ramapur, on the left',
  ]);
  // Going straight on into another road is no turn: its length is added.
  expect(way?.turns[1].km).toBeCloseTo(1);
  expect(way?.turns.map(t => t.icon)).toEqual(['start', 'left', 'uturn', 'left', 'roundabout', 'right', 'slight_left', 'end']);
  expect(way?.km).toBeCloseTo(2.927);
  expect(parseWay({ code: 'NoRoute' }, 'car', 'x')).toBeNull();
});

test('the line on the map', () => {
  // Google's own example.
  expect(decodeLine('_p~iF~ps|U_ulLnnqC_mqNvxq`@')).toEqual([38.5, -120.2, 40.7, -120.95, 43.252, -126.453]);
  const wavy = Array.from({ length: 4000 }, (_, i) => (i % 2 ? 78 + i / 1000 : 17 + Math.sin(i / 90) / 50));
  const thin = thinLine(wavy, 300);
  expect(thin.length).toBeLessThanOrEqual(600);
  expect(thin.length).toBeGreaterThan(100);
  expect([...thin.slice(0, 2), ...thin.slice(-2)]).toEqual([...wavy.slice(0, 2), ...wavy.slice(-2)]);
  // Points on a straight line say nothing.
  expect(thinLine([1, 1, 2, 2, 3, 3, 4, 4]).length).toBeLessThan(8);
});

test('the map: all of the way is seen, and moving it keeps what is under the finger', () => {
  const a = { lat: 17.3968, lng: 78.469 };
  const b = { lat: 17.3982, lng: 78.4568 };
  const look = lookAt([a, b], 340, 200, 40);
  for (const p of [a, b]) {
    const s = spotOn(look, 340, 200, p.lat, p.lng);
    expect(s.left).toBeGreaterThanOrEqual(39);
    expect(s.left).toBeLessThanOrEqual(301);
    expect(s.top).toBeGreaterThan(0);
    expect(s.top).toBeLessThan(200);
  }
  const before = spotOn(look, 340, 200, a.lat, a.lng);
  const near = moved(look, 340, 200, 0, 0, 2, before.left, before.top);
  const after = spotOn(near, 340, 200, a.lat, a.lng);
  expect(near.zoom).toBeCloseTo(look.zoom + 1);
  expect(after.left).toBeCloseTo(before.left, 3);
  expect(after.top).toBeCloseTo(before.top, 3);
  const dragged = spotOn(moved(look, 340, 200, 25, -10), 340, 200, a.lat, a.lng);
  expect(dragged.left).toBeCloseTo(before.left + 25, 3);
  expect(dragged.top).toBeCloseTo(before.top - 10, 3);

  // Where the finger is held is where the pin goes.
  const held = pointAt(look, 340, 200, before.left, before.top);
  expect(held.lat).toBeCloseTo(a.lat, 6);
  expect(held.lng).toBeCloseTo(a.lng, 6);

  const tiles = tilesFor(look, 340, 200);
  expect(tiles.length).toBeLessThan(16);
  expect(Math.min(...tiles.map(t => t.left))).toBeLessThanOrEqual(0);
  expect(Math.max(...tiles.map(t => t.left + t.size))).toBeGreaterThanOrEqual(340);
  expect(Math.max(...tiles.map(t => t.top + t.size))).toBeGreaterThanOrEqual(200);
  expect(tiles[0].url).toMatch(/^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/);
  // One place alone is not shown from too near.
  expect(lookAt([a], 340, 170, 40, 14.5).zoom).toBe(14.5);
});
