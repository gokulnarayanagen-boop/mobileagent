/** The map in an answer and the big one, tapped through as a person would. */
import React from 'react';
import { Linking, View } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { DeviceAgent } from '../src/native/DeviceAgent';
import { MapPicture } from '../src/ui/components/MapPicture';
import { MapScreen } from '../src/ui/components/MapScreen';
import { openMaps } from '../src/ui/components/mapParts';
import { RouteMap } from '../src/ui/components/RouteMap';
import { ActivityLog } from '../src/activity/ActivityLog';
import { NetSecrets } from '../src/native/NetSecrets';
import { mapsLink } from '../src/web/distance';
import type { MapView, Way } from '../src/web/route';

jest.mock('react-native-svg', () => {
  const None = () => null;
  return { __esModule: true, default: ({ children }: { children: React.ReactNode }) => children, Circle: None, Path: None, Polyline: None };
});
jest.mock('lucide-react-native', () => new Proxy({}, { get: (_t, p) => (p === '__esModule' ? true : () => null) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 30, bottom: 20, left: 0, right: 0 }) }));

const from = { name: 'Sitapuram Basti', area: 'Ramapur, Telangana', lat: 17.3968, lng: 78.469 };
const to = { name: 'Ramapur', area: 'Telangana', lat: 17.3982, lng: 78.4568 };
const way = (how: Way['how'], km: number, minutes: number): Way => ({
  how, km, minutes, line: [from.lat, from.lng, 17.3975, 78.462, to.lat, to.lng],
  turns: [{ text: `Start ${how}`, icon: 'start', km: 0.7, lat: from.lat, lng: from.lng }, { text: 'You reach Ramapur', icon: 'end', km: 0, lat: to.lat, lng: to.lng }],
});
const VIEW: MapView = { from, to, ways: [way('car', 2.9, 4), way('foot', 1.4, 19)], link: mapsLink('Ramapur, Telangana', 'Sitapuram Basti, Ramapur, Telangana') };

let r: TestRenderer.ReactTestRenderer;
const words = () => JSON.stringify(r.toJSON());
const find = (label: RegExp) => r.root.findAll(x => typeof x.props?.onPress === 'function' && label.test(x.props.accessibilityLabel ?? x.props.label ?? ''))[0];
const tap = async (label: RegExp) => {
  const hit = find(label);
  if (!hit) throw new Error(`Nothing to tap: ${label}`);
  await act(async () => hit.props.onPress());
};
const draw = async (el: React.ReactElement) => {
  await act(async () => {
    r = TestRenderer.create(el);
  });
};
const lines = () => r.root.findAll(x => typeof x.props?.points === 'string' && x.props.strokeWidth === 6);

let opened: string[];
beforeEach(() => {
  opened = [];
  jest.spyOn(DeviceAgent, 'openUrlInApp').mockImplementation(async (url, app) => {
    opened.push(`${app} ${url}`);
    return true;
  });
});
afterEach(async () => {
  await act(async () => r?.unmount());
  jest.restoreAllMocks();
});

test('the card: both ways, both places, and Start for the one chosen', async () => {
  await draw(<RouteMap view={VIEW} />);
  await act(async () => r.root.findAll(x => typeof x.props?.onLayout === 'function')[0].props.onLayout({ nativeEvent: { layout: { width: 320, height: 200 } } }));
  expect(lines()).toHaveLength(1);
  expect(words()).toMatch(/OpenStreetMap/);
  for (const t of ['4 min', '2.9 km', '19 min', '1.4 km', 'Sitapuram Basti', 'Ramapur']) expect(words()).toContain(t);
  await tap(/^Start in Google Maps$/);
  await tap(/^On foot/);
  await tap(/^Start in Google Maps$/);
  expect(opened[0]).toMatch(/^com\.google\.android\.apps\.maps .*travelmode=driving&dir_action=navigate$/);
  expect(opened[1]).toMatch(/travelmode=walking/);
});

test('the big map: opened from the card, with the turns; a turn is shown on the map; Back closes it', async () => {
  await draw(<><RouteMap view={VIEW} /><MapScreen /></>);
  expect(words()).not.toContain('Start car');
  await tap(/^Show the turns/);
  expect(words()).toContain('Start car');
  expect(words()).toContain('Go 700 m');
  const before = lines()[0].props.points;
  await tap(/^You reach Ramapur/);
  expect(lines()[0].props.points).not.toBe(before);
  await tap(/^Show the whole way$/);
  expect(lines()[0].props.points).toBe(before);
  await tap(/^Come nearer$/);
  expect(lines()[0].props.points).not.toBe(before);
  // On foot in the big map: its own turns.
  await act(async () => r.root.findAll(x => typeof x.props?.onPress === 'function' && /^On foot/.test(x.props.accessibilityLabel ?? '')).slice(-1)[0].props.onPress());
  expect(words()).toContain('Start foot');
  await act(async () => r.root.findAll(x => typeof x.props?.onRequestClose === 'function')[0].props.onRequestClose());
  expect(words()).not.toContain('Start foot');
});

test('one place: no turns; to Google Maps, or the way there', async () => {
  await draw(<RouteMap view={{ to, ways: [], link: mapsLink('Ramapur, Telangana') }} />);
  expect(find(/turns/)).toBeUndefined();
  await tap(/^Open in Google Maps$/);
  await tap(/^Take me there$/);
  expect(opened[0]).toContain('/maps/search/');
  expect(opened[1]).toMatch(/\/maps\/dir\/\?api=1&destination=Ramapur/);
});

describe('a pin', () => {
  let asked: string[];
  let roads = true;
  let found: Record<string, unknown>;
  let near: unknown[];
  beforeEach(() => {
    asked = [];
    roads = true;
    found = { name: 'Market Lane', address: { road: 'Market Lane', suburb: 'Ramapur', city: 'Hyderabad', state: 'Telangana', postcode: '500001', country_code: 'in' } };
    near = [];
    jest.spyOn(ActivityLog, 'record').mockImplementation(() => undefined as never);
    jest.spyOn(NetSecrets, 'getCountry').mockResolvedValue('IN');
    jest.spyOn(NetSecrets, 'httpGet').mockImplementation(async url => {
      asked.push(url);
      const body = url.includes('photon') ? { features: near } : url.includes('/reverse') ? { osm_type: 'way', osm_id: 5, ...found } : roads ? { code: 'Ok', routes: [{ distance: 800, duration: 120, legs: [{ steps: [{ name: 'Market Lane', distance: 800, geometry: '_p~iF~ps|U_ulLnnqC_mqNvxq`@', maneuver: { type: 'depart', location: [78.46, 17.39] } }] }] }] } : { code: 'NoRoute' };
      return { status: 200, url, body: JSON.stringify(body) };
    });
  });
  const hold = async (online = true) => {
    await draw(<><RouteMap view={VIEW} /><MapScreen online={online} /></>);
    await act(async () => r.root.findAll(x => typeof x.props?.onLayout === 'function')[0].props.onLayout({ nativeEvent: { layout: { width: 320, height: 200 } } }));
    await act(async () => r.root.findAll(x => typeof x.props?.onLongPress === 'function')[0].props.onLongPress({ nativeEvent: { locationX: 160, locationY: 100 } }));
  };

  test('held on the map: its name, how far, and the way to it, drawn', async () => {
    const log = ActivityLog.record as jest.Mock;
    await hold();
    // Else the finger's place would be told from the corner of a tile.
    for (const pic of r.root.findAllByType(MapPicture)) expect(pic.findAllByType(View)[0].props.pointerEvents).toBe('none');
    for (const t of ['Market Lane', 'Ramapur, Hyderabad, Telangana 500001', 'from Sitapuram Basti', 'in a straight line']) expect(words()).toContain(t);
    // Only the point itself was asked about.
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatch(/nominatim.*\/reverse\?.*lat=17\.39\d+&lon=78\.46\d+$/);
    await tap(/^From Sitapuram Basti to this pin$/);
    expect(words()).toContain('Sitapuram Basti to Market Lane');
    expect(find(/^By car, 2 minutes/)).toBeTruthy();
    expect(log.mock.calls.map(c => c[0].detail).join()).toMatch(/a point you picked.*Sitapuram Basti to Market Lane/);
    // Google Maps gets the point itself: a street is long.
    await act(async () => r.root.findAll(x => typeof x.props?.onPress === 'function' && /^Start in Google Maps$/.test(x.props.label ?? '')).slice(-1)[0].props.onPress());
    expect(decodeURIComponent(opened[0])).toMatch(/origin=Sitapuram Basti, Ramapur, Telangana&destination=17\.\d{6},78\.\d{6}&travelmode=driving/);
  });

  test('a lane without a name: never the ward, but the nearest street that has one', async () => {
    found = { name: '', address: { suburb: 'Ward 12 Ramapur', city_district: 'Greater Hyderabad Municipal Corporation Central Zone', city: 'Hyderabad', state: 'Telangana', postcode: '500001', country_code: 'in' } };
    const street = (name: string, lat: number) => ({ properties: { name, osm_key: 'highway', osm_value: 'tertiary' }, geometry: { coordinates: [(from.lng + to.lng) / 2, lat] } });
    near = [street('Ward 12', (from.lat + to.lat) / 2), street('Station Road', (from.lat + to.lat) / 2 + 0.001)];
    await hold();
    expect(asked.map(u => new URL(u).host)).toEqual(['nominatim.openstreetmap.org', 'photon.komoot.io']);
    expect(words()).toContain('Near Station Road');
    expect(words()).toContain('Hyderabad, Telangana 500001');
    expect(words()).not.toContain('Ward');
    await tap(/^From Sitapuram Basti to this pin$/);
    expect(words()).toContain('Sitapuram Basti to near Station Road');
  });

  test('a road that is only a number says that it is a road', async () => {
    found = { name: 'Number 4A', address: { road: 'Number 4A', city: 'Hyderabad', state: 'Telangana', country_code: 'in' } };
    await hold();
    expect(words()).toContain('"Road Number 4A"');
  });

  test('nothing with a name close by: the city', async () => {
    found = { name: 'Ward 12 Ramapur', address: { suburb: 'Ward 12 Ramapur', city: 'Hyderabad', state: 'Telangana', country_code: 'in' } };
    near = [{ properties: { name: 'Far Road' }, geometry: { coordinates: [VIEW.to.lng, VIEW.to.lat + 0.5] } }];
    await hold();
    expect(words()).toContain('Hyderabad');
    expect(words()).not.toMatch(/Ward|Far Road/);
  });

  test('from the pin; no way there; and Back takes the pin away before it closes the map', async () => {
    await hold();
    roads = false;
    await tap(/^From this pin to Ramapur$/);
    expect(words()).toContain('I couldn’t find the way');
    const back = () => act(async () => r.root.findAll(x => typeof x.props?.onRequestClose === 'function')[0].props.onRequestClose());
    await back();
    expect(words()).not.toContain('this pin');
    expect(words()).toContain('Start car');
    await back();
    expect(words()).not.toContain('Start car');
  });

  test('web search off: nothing is asked, only how far it is', async () => {
    await hold(false);
    expect(asked).toEqual([]);
    expect(words()).toContain('Web search is turned off');
    expect(find(/to this pin$/)).toBeUndefined();
    await tap(/^Take me to this pin/);
    expect(opened[0]).not.toContain('origin');
  });
});

test('without the Maps app: the browser; and only Google Maps links', async () => {
  (DeviceAgent.openUrlInApp as jest.Mock).mockRejectedValue(new Error('not installed'));
  const web = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  await openMaps('https://www.google.com/maps/search/?api=1&query=Ramapur');
  expect(web).toHaveBeenCalledTimes(1);
  await openMaps('https://example.com/');
  expect(web).toHaveBeenCalledTimes(1);
  await draw(<MapScreen />);
});
