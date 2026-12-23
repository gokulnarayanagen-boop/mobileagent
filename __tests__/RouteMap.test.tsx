/** The map in an answer and the big one, tapped through as a person would. */
import React from 'react';
import { Linking } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { DeviceAgent } from '../src/native/DeviceAgent';
import { MapScreen } from '../src/ui/components/MapScreen';
import { openMaps } from '../src/ui/components/mapParts';
import { RouteMap } from '../src/ui/components/RouteMap';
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

test('without the Maps app: the browser; and only Google Maps links', async () => {
  (DeviceAgent.openUrlInApp as jest.Mock).mockRejectedValue(new Error('not installed'));
  const web = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  await openMaps('https://www.google.com/maps/search/?api=1&query=Ramapur');
  expect(web).toHaveBeenCalledTimes(1);
  await openMaps('https://example.com/');
  expect(web).toHaveBeenCalledTimes(1);
  await draw(<MapScreen />);
});
