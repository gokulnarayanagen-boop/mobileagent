/** Distances and places in the chat: the words, the map, what is sent and what never is. */
import { createAgentOrchestrator, type AgentContext } from '../src/agent/AgentOrchestrator';
import { ActivityLog } from '../src/activity/ActivityLog';
import { PlacesStore } from '../src/day/places';
import { NetSecrets } from '../src/native/NetSecrets';
import { PlacesNative } from '../src/native/Places';
import { forgetMaps } from '../src/web/distance';
import type { MapView } from '../src/web/route';

const feature = (name: string, key: string, value: string, lng: number, lat: number, more: object = {}) => ({ properties: { name, osm_key: key, osm_value: value, county: 'Sitanagar mandal', state: 'Telangana', country: 'India', countrycode: 'IN', osm_type: 'W', osm_id: 7, ...more }, geometry: { coordinates: [lng, lat] } });
const MAP: Record<string, unknown[]> = {
  'sitapuram basti': [feature('Sitapuram Basti', 'highway', 'residential', 78.469, 17.3968, { locality: 'Ramapur', district: 'Ward 12 Ramapur' })],
  ramapur: [feature('Ramapur', 'place', 'suburb', 78.4568, 17.3982, { district: 'Ward 12 Ramapur' }), feature('Ramapur', 'railway', 'station', 78.473, 17.3965), feature('Ramapur', 'place', 'village', 74.61, 26.33, { state: 'Rajasthan', county: 'Ajmer Tehsil' })],
  hyderabad: [feature('Hyderabad', 'place', 'city', 78.4741, 17.3606, { county: undefined }), feature('Hyderabad', 'place', 'city', 68.37, 25.39, { countrycode: 'PK', country: 'Pakistan', state: 'Sindh' })],
  karachi: [feature('Karachi', 'place', 'city', 67.0, 24.86, { countrycode: 'PK', country: 'Pakistan', state: 'Sindh', county: undefined })],
  ravi: [feature('Ravi', 'place', 'village', 78.2, 17.3)],
};
const ADDRESS = [{ osm_type: 'way', osm_id: 7, name: 'Sitapuram Basti', address: { suburb: 'Ramapur', city_district: 'Zone', city: 'Hyderabad', county: 'Sitanagar mandal', state: 'Telangana', postcode: '500001', state_district: 'Medak', country: 'India', country_code: 'in' } }];
const way = (distance: number, duration: number) => ({ code: 'Ok', routes: [{ distance, duration, legs: [{ steps: [
  { name: 'Sitapuram Basti', distance: 14, duration: 7, geometry: '_p~iF~ps|U_ulLnnqC_mqNvxq`@', maneuver: { type: 'depart', location: [78.469, 17.3968] } },
  { name: 'Old Highway', distance: distance - 14, duration: 100, geometry: '', maneuver: { type: 'turn', modifier: 'left', location: [78.4688, 17.3966] } },
  { name: '', distance: 0, duration: 0, geometry: '', maneuver: { type: 'arrive', location: [78.4568, 17.3982] } },
] }] }] });

const realFetch = globalThis.fetch;
beforeEach(() => {
  forgetMaps();
  PlacesStore.reset();
  // It saves a little later, when the test is over.
  jest.spyOn(ActivityLog, 'record').mockImplementation(() => undefined as never);
  jest.spyOn(NetSecrets, 'getCountry').mockResolvedValue('IN');
  jest.spyOn(PlacesNative, 'list').mockResolvedValue('[]');
  jest.spyOn(PlacesNative, 'save').mockResolvedValue(null);
  jest.spyOn(PlacesNative, 'status').mockResolvedValue({ here: false, always: false, on: true });
  jest.spyOn(PlacesNative, 'here').mockRejectedValue(new Error('no'));
});
afterEach(() => {
  globalThis.fetch = realFetch;
  jest.restoreAllMocks();
});

function dex(opts: { net?: 'off' | 'busy'; roads?: 'off' | 'none'; web?: boolean; contacts?: string[]; askFirst?: boolean; memories?: string[] } = {}) {
  const urls: string[] = [];
  globalThis.fetch = jest.fn(async (url: string) => {
    urls.push(decodeURIComponent(url));
    if (opts.net === 'off') throw new TypeError('Network request failed');
    let status = 200;
    let body: unknown = {};
    if (url.includes('photon')) {
      if (opts.net === 'busy') status = 503;
      body = { features: MAP[decodeURIComponent(url.match(/q=([^&]+)/)![1]).toLowerCase()] ?? [] };
    } else if (url.includes('nominatim') && url.includes('/lookup')) body = ADDRESS;
    else if (url.includes('nominatim')) body = opts.net === 'busy' && /q=sitapuram/i.test(url) ? [{ ...ADDRESS[0], category: 'highway', type: 'residential', lat: '17.3972', lon: '78.4627' }] : opts.net === 'busy' && /q=ramapur/i.test(url) ? [{ osm_type: 'node', osm_id: 1, name: 'Ramapur', category: 'place', type: 'suburb', addresstype: 'suburb', lat: '17.3982', lon: '78.4568', address: { city: 'Hyderabad', state: 'Telangana', country_code: 'in' } }] : [];
    else if (url.includes('/driving/')) {
      if (opts.roads === 'off') status = 500;
      body = opts.roads === 'none' ? { code: 'NoRoute' } : way(2927, 253);
    } else if (url.includes('/foot/')) {
      if (opts.roads) status = 500;
      body = way(1428, 1144);
    }
    return { status, text: async () => (url.includes('news.google') ? '<rss></rss>' : JSON.stringify(body)) };
  }) as unknown as typeof fetch;
  const generate = jest.fn(async (_m: any[]) => ({ text: '(AI)', content: '(AI)', nativeToolCalls: [] }));
  const llm: any = { loadModel: jest.fn(), unloadModel: jest.fn(), isLoaded: () => true, getLoadedModelPath: () => '/qwen2.5-3b.gguf', generate, stop: jest.fn() };
  const device: any = new Proxy({}, { get: (_t, name: string) => async (q: string) => (name === 'searchContacts' ? (opts.contacts ?? []).filter(c => c.toLowerCase().includes(q.toLowerCase())).map(n => ({ name: n, phoneNumber: '1' })) : ['listInstalledApps', 'getRecentNotifications'].includes(name) ? [] : undefined) });
  const engine = createAgentOrchestrator({ llm, device });
  const ctx = {
    preferences: { displayName: 'Asha', customInstructions: '', responseStyle: 'concise', memoryEnabled: false, memories: (opts.memories ?? []).map((text, i) => ({ id: `${i}`, text })), activeRoutineId: null, routines: [], webSearch: { enabled: opts.web ?? true, provider: 'basic' } },
    runtimeConfig: { contextLength: 4096, threads: 4, temperature: 0.3, gpuOffload: false },
    toolPolicies: opts.askFirst ? [{ name: 'web_search', requireApproval: true }] : [],
  } as unknown as AgentContext;
  const run = async (go: (cbs: any) => Promise<void>) => {
    const r = { reply: '', cards: [] as any[], chips: [] as string[] };
    await go({ onTextDelta: (t: string) => { r.reply = t; }, onSources: () => {}, onFollowUps: (c: string[]) => { r.chips = c; }, onA2UIMessages: (m: any[]) => { r.cards.push(...m.filter(x => x.updateComponents).map(x => x.updateComponents.components)); }, onToolTraceUpsert: () => {}, onComplete: () => {} });
    const node = (id: string) => r.cards.flat().find((c: any) => c.id === id);
    return { ...r, node, map: node('map')?.view as MapView | undefined };
  };
  return {
    urls, generate,
    say: (text: string) => run(cbs => engine.runAgentTurn(text, [], ctx, { cancelled: false }, cbs)),
    tap: (name: string, context: object) => run(cbs => engine.handleAgentA2UIAction({ action: { surfaceId: 's', sourceComponentId: 'x', name, context, timestamp: '' } } as any, ctx, { cancelled: false }, cbs)),
  };
}

test('the question that went wrong: by road, on foot, and the way on a map', async () => {
  const d = dex();
  const r = await d.say('distance between sitapuram basti to ramapur');
  expect(r.reply).toBe('**Sitapuram Basti to Ramapur is about 2.9 km by road**, around 4 minutes by car with no traffic. In city traffic it can take two or three times as long; tap **Start** to see it live. On foot it’s 1.4 km, about 19 minutes.');
  expect(r.map?.ways.map(w => w.how)).toEqual(['car', 'foot']);
  expect(r.map?.ways[0].turns.map(t => t.text)).toEqual(['Start on Sitapuram Basti', 'Turn left onto Old Highway', 'You reach Ramapur']);
  expect(r.map?.from).toMatchObject({ name: 'Sitapuram Basti', area: 'Ramapur, Sitanagar, Telangana' });
  // The one in Telangana, and the area, not its station or the village in Rajasthan.
  expect(r.map?.to).toMatchObject({ lat: 17.3982, lng: 78.4568 });
  expect(decodeURIComponent(r.map!.link)).toContain('origin=Sitapuram Basti, Ramapur, Sitanagar, Telangana&destination=Ramapur, Sitanagar, Telangana');
  expect(d.urls.some(u => u.includes('wikipedia'))).toBe(false);
  expect((ActivityLog.record as jest.Mock).mock.calls.map(c => c[0].detail).join()).toMatch(/sitapuram basti.*ramapur.*Sitapuram Basti to Ramapur/);
  expect(d.generate).not.toHaveBeenCalled();
  // Asked again, nothing but the roads is asked for.
  d.urls.length = 0;
  await d.say('how long does it take from sitapuram basti to ramapur');
  expect(d.urls.some(u => u.includes('photon'))).toBe(false);
});

test('time and walking come first when they were asked for', async () => {
  const d = dex();
  expect((await d.say('how long does it take from sitapuram basti to ramapur')).reply).toMatch(/^\*\*Sitapuram Basti to Ramapur is 2\.9 km, about 4 minutes by car\*\* with no traffic\. In city traffic/);
  const walk = await d.say('walking distance from sitapuram basti to ramapur');
  expect(walk.reply).toMatch(/^\*\*Sitapuram Basti to Ramapur is about 1\.4 km on foot\*\*, around 19 minutes\. By car it’s 2\.9 km\.$/);
  expect(walk.map?.ways[0].how).toBe('foot');
  expect(walk.map?.link).toContain('travelmode=walking');
});

test('where it is, with the pin on the map', async () => {
  const d = dex();
  for (const q of ['where is sitapuram basti', 'location of sitapuram basti', 'sitapuram basti locartion', 'show sitapuram basti on map']) {
    const r = await d.say(q);
    expect(r.reply).toBe('**Sitapuram Basti** is a street in Ramapur, Hyderabad, Telangana 500001.');
    expect(r.map).toMatchObject({ to: { name: 'Sitapuram Basti' }, ways: [] });
  }
  expect((await d.say('sitapuram basti is in which district')).reply).toMatch(/500001\. Its district is \*\*Medak\*\*\.$/);
});

test('a street is found on the map also with a SIM from elsewhere; a famous place is left to Wikipedia', async () => {
  (NetSecrets.getCountry as jest.Mock).mockResolvedValue('US');
  const d = dex();
  expect((await d.say('where is sitapuram basti')).reply).toMatch(/^\*\*Sitapuram Basti\*\* is a street in Ramapur, Hyderabad, Telangana, India/);
  await d.say('where is karachi');
  expect(d.urls.some(u => u.includes('wikipedia'))).toBe(true);
});

test('a city here is meant before one abroad, though that one is nearer', async () => {
  const r = await dex().say('distance between hyderabad and karachi');
  expect(r.map?.from).toMatchObject({ name: 'Hyderabad', lat: 17.3606 });
  expect(r.map?.to.area).toBe('Sindh, Pakistan');
  expect(r.reply).toBe('**Hyderabad to Karachi is about 1,452 km by air**, in a straight line. By road it would be 2.9 km.');
});

test('no way by road, no road service, a busy map service, no internet', async () => {
  expect((await dex({ roads: 'none' }).say('distance between sitapuram basti and ramapur')).reply).toBe('**Sitapuram Basti to Ramapur is about 1.3 km in a straight line.** I couldn’t find the way by road.');
  forgetMaps();
  const off = await dex({ roads: 'off' }).say('distance between sitapuram basti and ramapur');
  expect(off.reply).toMatch(/straight line/);
  expect(off.map?.ways).toEqual([]);
  forgetMaps();
  // The other map service helps out.
  expect((await dex({ net: 'busy' }).say('distance between sitapuram basti and ramapur')).reply).toMatch(/2\.9 km by road/);
  forgetMaps();
  const none = await dex({ net: 'off' }).say('distance between sitapuram basti and ramapur');
  expect(none.reply).toBe('I couldn’t look at the map: there is no internet right now. You can try again, or open it in Google Maps.');
  expect(none.node('go').action).toMatchObject({ name: 'open_map', payload: { url: expect.stringContaining('google.com/maps/dir') } });
});

test('a map service that hangs is not waited for: the other one is asked', async () => {
  const d = dex({ net: 'busy' });
  const other = globalThis.fetch;
  globalThis.fetch = jest.fn((url: string) => (/photon|router\.project-osrm/.test(url) ? new Promise(() => undefined) : other(url))) as unknown as typeof fetch;
  jest.useFakeTimers();
  try {
    let reply = '';
    d.say('distance between sitapuram basti and ramapur').then(r => (reply = r.reply));
    await jest.advanceTimersByTimeAsync(12_500);
    expect(reply).toMatch(/2\.9 km by road/);
  } finally {
    jest.useRealTimers();
  }
});

test('a place that is not on the map is said, not made up', async () => {
  const d = dex();
  const r = await d.say('distance between ramapur and blorptown nagar');
  expect(r.reply).toBe('I couldn’t find **blorptown nagar** on the map. Check the spelling, or add the city: “blorptown nagar, Hyderabad”. If you know where it is, press and hold there on this map and I’ll find the way. Google Maps may know it.');
  // The map around the one that is known, and Start with both names.
  expect(r.map).toMatchObject({ to: { name: 'Ramapur' }, ways: [] });
  expect(decodeURIComponent(r.map!.link)).toContain('origin=ramapur&destination=blorptown nagar');
  expect((await d.say('distance between blorp nagar and plorp nagar')).node('go')).toBeTruthy();
  expect(d.generate).not.toHaveBeenCalled();
});

test('from here: worked out on the phone, and the location is never sent', async () => {
  const d = dex();
  const r = await d.say('how far is ramapur from here');
  expect(r.reply).toMatch(/Dex has to know where you are\. It uses your location on this phone only and sends it nowhere\./);
  expect(r.node('allow').action).toEqual({ name: 'map_allow', payload: { text: 'how far is ramapur from here' } });
  (PlacesNative.status as jest.Mock).mockResolvedValue({ here: true, always: false, on: true });
  (PlacesNative.here as jest.Mock).mockResolvedValue({ lat: 17.3123, lng: 78.5321, accuracy: 20 });
  const after = await d.tap('map_allow', { text: 'how far is ramapur from here' });
  expect(after.reply).toMatch(/^\*\*Ramapur is about 1[0-9] km away\*\*, in a straight line\./);
  expect(after.map).toMatchObject({ to: { name: 'Ramapur' }, ways: [] });
  expect(after.map?.from).toBeUndefined();
  expect(after.map?.link).not.toContain('origin');
  expect(d.urls.join()).not.toMatch(/17\.31|78\.53/);
});

test('home and office: known on the phone, never sent', async () => {
  await PlacesStore.savePlace('home', { lat: 17.3444, lng: 78.4333 });
  const d = dex();
  expect((await d.say('distance from my office to ramapur')).reply).toBe('I don’t know where your office is yet, and I don’t look up homes online. When you are there, say “this is my office” and I’ll remember it, only on this phone.');
  expect(d.urls).toEqual([]);
  await PlacesStore.savePlace('office', { lat: 17.3555, lng: 78.4777 });
  expect((await d.say('how far is my office from home')).reply).toMatch(/^\*\*From your home to your office is about 4\.9 km\*\*/);
  expect(d.urls).toEqual([]);
  expect((await d.say('distance from home to ramapur')).reply).toMatch(/^\*\*From your home to Ramapur is about 6\.\d km\*\*/);
  expect(d.urls.join()).not.toMatch(/home|17\.34|78\.43/);
  expect((await d.say('where is sitapuram basti')).reply).toMatch(/It’s about \d+(\.\d)? km from your (home|office) in a straight line\.$/);
});

test('contacts: a place is looked up though someone is saved with it; a person is asked about first', async () => {
  const d = dex({ contacts: ['Raju Ramapur', 'Ravi Kumar'] });
  expect((await d.say('distance between sitapuram basti and ramapur')).reply).toMatch(/2\.9 km/);
  d.urls.length = 0;
  const ask = await d.say('distance between ramapur and ravi');
  expect(ask.reply).toBe('“ravi” is also in a name in your contacts, so I haven’t looked it up. Is it a place?');
  expect(d.urls).toEqual([]);
  expect((await d.say('no')).reply).toBe('Okay, leaving it.');
  expect(d.urls).toEqual([]);
  await d.say('distance between ramapur and ravi');
  expect((await d.say("Yes, it's a place")).reply).toMatch(/^\*\*Ramapur to Ravi is about/);
  // "Where is Ravi" alone never goes to the map.
  forgetMaps();
  d.urls.length = 0;
  await dex({ contacts: ['Kiran Rao'] }).say('where is kiran');
  expect(d.urls.filter(u => u.includes('photon'))).toEqual([]);
});

test('web search off, and asking first', async () => {
  const off = dex({ web: false });
  expect((await off.say('distance between sitapuram basti and ramapur')).reply).toMatch(/^Web search is turned off/);
  expect(off.urls).toEqual([]);
  const first = dex({ askFirst: true });
  const r = await first.say('distance between sitapuram basti and ramapur');
  expect(first.urls).toEqual([]);
  expect(r.node('about').text).toBe('Only “sitapuram basti” and “ramapur” leave your phone, sent to OpenStreetMap with no account.');
  const { name, payload } = r.node('yes').action;
  expect((await first.tap(name, payload)).reply).toMatch(/2\.9 km by road/);
});

test('kinds of places without a name, and where the user is', async () => {
  const d = dex();
  expect((await d.say('how much time to reach airport from ramapur')).reply).toMatch(/^Which airport\? Say its name/);
  const me = await d.say('where am i');
  expect(me.reply).toBe('Dex sends your location nowhere, so it can’t look up the street. Google Maps shows where you are.');
  expect(d.urls).toEqual([]);
});

test('to pick a point: the map of the area they name, the last one offered', async () => {
  const d = dex();
  expect((await d.say('can i select a pin point')).reply).toBe('Which area should the map show? Then press and hold on the map where you want the pin, and I’ll find the way to it.');
  const r = await d.say('Ramapur');
  expect(r.map).toMatchObject({ to: { name: 'Ramapur' }, ways: [] });
  expect((await d.say('drop a pin on the map')).chips).toEqual(['Ramapur']);
});

test('files, own things and other questions go where they went', async () => {
  const d = dex();
  for (const q of ['where is my resume', 'distance between earth and sun', 'how far is the moon', 'where is the phone', 'location of the meeting']) await d.say(q);
  expect(d.urls.filter(u => /photon|nominatim|osrm/.test(u))).toEqual([]);
});
