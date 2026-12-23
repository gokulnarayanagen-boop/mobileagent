/** Distances and places on the map, in the chat. */
import type { A2UIComponentNode, A2UIMessage } from '../a2ui/types';
import type { RouteKit } from '../agent/routeKit';
import { loadJson, saveJson } from '../day/keep';
import { placeName, PlacesStore } from '../day/places';
import { PlacesNative } from '../native/Places';
import {
  findSpots, forMaps, fullArea, homeCountry, isAnyPlace, isOwnPlace, isSomeonesPlace, lastPlace, mapsLink, pickOne, pickPair, remember, sayKm, sayTime, straightKm, surelyPlace, WAIT_MS, waysBetween, within,
  type MapAsk, type Spot,
} from './distance';
import type { MapPoint, MapView, Way } from './route';

export interface MapDeps {
  /** What was asked, to ask it again after a yes. */
  prompt: string;
  /** Web search is on in the settings. */
  online: boolean;
  /** The user wants to be asked before anything is looked up. */
  askFirst: boolean;
  /** Is this in the name of someone in the contacts? */
  person: (place: string) => Promise<boolean>;
  /** Everything that leaves the phone goes in the Activity log. */
  log: (what: string, ok?: boolean, error?: string) => void;
  /** Shows the step in the chat; the result ends it. */
  step?: (what: string) => (ok: boolean, summary: string) => void;
}

// ------------------------------------------------------------------ cards

const surface = (surfaceId: string, components: A2UIComponentNode[]): A2UIMessage[] => [
  { createSurface: { surfaceId, rootId: 'root' } },
  { updateDataModel: { surfaceId, path: '/', value: {} } },
  { updateComponents: { surfaceId, rootId: 'root', components } },
];

const point = (s: Spot, area = s.area): MapPoint => ({ name: s.name, area, lat: s.lat, lng: s.lng });

export const buildMapSurface = (surfaceId: string, view: MapView, allow?: string): A2UIMessage[] =>
  surface(surfaceId, [
    { id: 'root', component: 'Card', children: allow ? ['map', 'allow'] : ['map'] },
    { id: 'map', component: 'RouteMap', view },
    { id: 'allow', component: 'Button', label: 'Allow location', variant: 'secondary', action: { name: 'map_allow', payload: { text: allow ?? '' } } },
  ]);

/** Only the way out: Google Maps, for what Dex can't tell itself. */
const buildLinkSurface = (surfaceId: string, url: string, label = 'Open in Google Maps', allow?: string): A2UIMessage[] =>
  surface(surfaceId, [
    { id: 'root', component: 'Card', children: allow ? ['allow', 'go'] : ['go'] },
    { id: 'allow', component: 'Button', label: 'Allow location', variant: 'primary', action: { name: 'map_allow', payload: { text: allow ?? '' } } },
    { id: 'go', component: 'Button', label, variant: allow ? 'secondary' : 'primary', action: { name: 'open_map', payload: { url } } },
  ]);

const buildAskSurface = (surfaceId: string, names: string[], text: string): A2UIMessage[] =>
  surface(surfaceId, [
    { id: 'root', component: 'Card', children: ['title', 'about', 'row'] },
    { id: 'title', component: 'Text', variant: 'title', text: 'Look this up on the map?' },
    { id: 'about', component: 'Text', variant: 'caption', text: `Only ${names.map(n => `“${n}”`).join(' and ')} ${names.length > 1 ? 'leave' : 'leaves'} your phone, sent to OpenStreetMap with no account.` },
    { id: 'row', component: 'Row', gap: 8, children: ['no', 'yes'] },
    { id: 'no', component: 'Button', label: 'Not now', variant: 'ghost', flex: true, action: { name: 'cancel_web_search', payload: {} } },
    { id: 'yes', component: 'Button', label: 'Look up', variant: 'primary', flex: true, action: { name: 'map_look', payload: { text } } },
  ]);

// ------------------------------------------------------------------ names

/** Names the user said are places, though a contact is called that too. */
const KEY = 'mobileagent.map.places.v1';
const justSaid = new Set<string>();

/** The first of these that may be a person: asked about before it is sent. */
async function maybePerson(names: string[], deps: MapDeps): Promise<string | null> {
  const fine = await loadJson<string[]>(KEY, []);
  for (const name of names) {
    if (!surelyPlace(name) && !justSaid.has(name.toLowerCase()) && !fine.includes(name.toLowerCase()) && (await deps.person(name).catch(() => false))) return name;
  }
  return null;
}
function askIfPlace(name: string, kit: RouteKit, go: (kit: RouteKit) => Promise<unknown>): void {
  kit.ask(`“${name}” is also in a name in your contacts, so I haven’t looked it up. Is it a place?`, ['Yes, it’s a place', 'No'], a =>
    /^(?:y|yes|yeah|yep|haan?|sure|ok|place|it['’]?s\s+a\s+place|correct|right)\b/i.test(a.trim())
      ? async next => {
          justSaid.add(name.toLowerCase());
          const fine = await loadJson<string[]>(KEY, []);
          await saveJson(KEY, [...fine.filter(n => n !== name.toLowerCase()), name.toLowerCase()].slice(-100));
          await go(next);
        }
      : null,
  );
}

type Own = { lat: number; lng: number; name: string } | 'here' | 'unknown';
/** A place of their own: known on this phone or not at all. Null for a name on the map. */
function ownPlace(place: string): Own | null {
  if (!place) return 'here';
  const saved = PlacesStore.find(placeName(place)) ?? PlacesStore.find(place);
  if (saved) return saved;
  return isOwnPlace(place) || isSomeonesPlace(place) ? 'unknown' : null;
}

const your = (name: string) => (/^(?:home|office|gym|college|school|hostel|pg|shop|store|farm|village|clinic|library|temple)$/.test(name) ? `your ${name}` : name);
const said = (e: unknown) => {
  const why = e instanceof Error ? e.message : String(e);
  return /resolve host|no address|failed to connect|unreachable|network request failed|no connection/i.test(why) ? 'there is no internet right now' : /answered \d/.test(why) ? 'the map service is busy' : why[0].toLowerCase() + why.slice(1);
};

// ------------------------------------------------------------------ answers

/** Finds each name, one after the other: the free map service asks for that. Null when it failed, and then it is said. */
async function lookUp(names: string[], kit: RouteKit, deps: MapDeps, sure: boolean, link: string): Promise<Spot[][] | 'gone' | null> {
  const home = await homeCountry();
  const done = deps.step?.(names.join(' → '));
  const out: Spot[][] = [];
  for (const name of names) {
    try {
      out.push(await within(findSpots(name, home), WAIT_MS));
      deps.log(`OpenStreetMap: ${name}`);
    } catch (e) {
      deps.log(`OpenStreetMap: ${name}`, false, said(e));
      done?.(false, said(e));
      if (kit.cancelled()) return 'gone';
      if (!sure) return null;
      kit.say(`I couldn’t look at the map: ${said(e)}. You can try again, or open it in Google Maps.`);
      kit.card(id => buildLinkSurface(id, link));
      return 'gone';
    }
    if (kit.cancelled()) return 'gone';
  }
  const missing = names.filter((_, i) => !out[i].length);
  done?.(!missing.length, missing.length ? `${missing.join(' and ')} not found` : out.map(s => forMaps(s[0])).join(' → '));
  if (!missing.length) return out;
  if (!sure) return null;
  // The other end is known: the map around it, to show this one with a finger.
  const other = pickOne(out.find(s => s.length) ?? []);
  kit.say(
    `I couldn’t find ${missing.map(n => `**${n}**`).join(' and ')} on the map. Check the spelling, or add the city: “${missing[0]}, Hyderabad”. ${other ? `If you know where it is, press and hold there on this map and I’ll find the way. ` : ''}Google Maps may know it.`,
  );
  if (other) remember(other);
  kit.card(id => (other ? buildMapSurface(id, { to: point(other), ways: [], link }) : buildLinkSurface(id, link)));
  return 'gone';
}

export function describeWays(a: string, b: string, straight: number, ways: Way[], ask: { time?: true; walk?: true }, abroad = false): string {
  const car = ways.find(w => w.how === 'car');
  const foot = ways.find(w => w.how === 'foot');
  const between = `${a} to ${b}`;
  const onFoot = foot ? ` On foot it’s ${sayKm(foot.km)}, about ${sayTime(foot.minutes)}.` : '';
  // The road service knows no traffic; in a city that is most of the time.
  const clear = car && (car.km < 60 ? 'with no traffic. In city traffic it can take two or three times as long; tap **Start** to see it live.' : 'with no traffic or stops.');
  if (ask.walk && foot) return `**${between} is about ${sayKm(foot.km)} on foot**, around ${sayTime(foot.minutes)}.${car ? ` By car it’s ${sayKm(car.km)}.` : ''}`;
  // Nobody drives from Hyderabad to Dubai.
  if (car && abroad && straight > 500) return `**${between} is about ${sayKm(straight)} by air**, in a straight line. By road it would be ${sayKm(car.km)}.`;
  if (!car) return `**${between} is about ${sayKm(straight)} in a straight line.**${onFoot || ' I couldn’t find the way by road.'}`;
  if (ask.time) return `**${between} is ${sayKm(car.km)}, about ${sayTime(car.minutes)} by car** ${clear}${onFoot}`;
  return `**${between} is about ${sayKm(car.km)} by road**, around ${sayTime(car.minutes)} by car ${clear}${onFoot}`;
}

async function answerDistance(ask: Extract<MapAsk, { kind: 'distance' }>, kit: RouteKit, deps: MapDeps, ok: boolean): Promise<boolean> {
  const own = [ownPlace(ask.from), ownPlace(ask.to)];
  const names = [ask.from, ask.to];
  const how = ask.walk ? 'foot' : 'car';

  const any = names.find((n, i) => own[i] === null && isAnyPlace(n));
  if (any) {
    const kind = any.replace(/^(?:an?|the)\s+/i, '');
    kit.say(`Which ${kind.replace(/^(?:nearest|closest)\s+/i, '')}? Say its name, like “Ameerpet metro station”. Google Maps can find the nearest one.`);
    const other = names.find((n, i) => n !== any && own[i] === null);
    kit.card(id => buildLinkSurface(id, mapsLink(other ? `${kind} near ${other}` : kind)));
    return true;
  }
  const unknown = names.find((_, i) => own[i] === 'unknown');
  if (unknown) {
    const name = placeName(unknown);
    if (!ask.sure && !isOwnPlace(unknown)) return false;
    kit.say(`I don’t know where ${your(name)} is yet, and I don’t look up homes online. When you are there, say “this is ${/['’]s\s/.test(name) ? '' : 'my '}${name}” and I’ll remember it, only on this phone.`);
    return true;
  }

  const look = names.filter((_, i) => own[i] === null);
  // Google Maps starts from where the phone is; it is never told where home is.
  const link = own[1] === null ? mapsLink(ask.to, own[0] === null ? ask.from : null, how) : mapsLink(ask.from, null, how);
  if (look.length && !deps.online) {
    if (!ask.sure) return false;
    kit.say('Web search is turned off, so I can’t look at the map. Turn it on in **Phone access › Web search**, or open it in Google Maps.');
    kit.card(id => buildLinkSurface(id, link));
    return true;
  }
  if (look.length && !ok) {
    const who = await maybePerson(look, deps);
    if (kit.cancelled()) return true;
    if (who) {
      askIfPlace(who, kit, next => answerDistance(ask, next, { ...deps, step: undefined }, false));
      return true;
    }
    if (deps.askFirst) {
      kit.card(id => buildAskSurface(id, look, deps.prompt));
      kit.say('Is it okay to look this up on the map?');
      return true;
    }
  }

  let spots: Spot[][] = [];
  if (look.length) {
    const got = await lookUp(look, kit, deps, ask.sure, link);
    if (got === 'gone') return true;
    if (!got) return false;
    spots = got;
  }

  // One end is here or a place of their own: worked out on the phone, in a straight line.
  if (look.length < 2) {
    const at = async (o: Own | null): Promise<{ lat: number; lng: number } | null> => (o === 'here' ? PlacesNative.here().catch(() => null) : o && o !== 'unknown' ? o : null);
    const mine = await Promise.all(own.map(at));
    if (kit.cancelled()) return true;
    const known = mine.filter((m): m is { lat: number; lng: number } => !!m);
    const spot = look.length ? pickOne(spots[0], known) : null;
    if (spot) remember(spot);
    const [a, b] = own.map((o, i) => (o === null ? spot : mine[i]));
    const label = (i: number) => (own[i] === null ? spot!.name : own[i] === 'here' ? 'where you are' : your((own[i] as { name: string }).name));
    const view: MapView | null = spot ? { to: point(spot), ways: [], link: mapsLink(forMaps(spot), null, how) } : null;
    if (!a || !b) {
      // Without its location only the place itself can be shown.
      const may = await PlacesNative.status().catch(() => null);
      kit.say(
        `${spot ? `**${spot.name}** is in ${spot.area}. ` : ''}To tell how far it is from you, Dex has to know where you are${may?.here ? ', and the phone couldn’t tell just now. Try near a window or outside' : '. It uses your location on this phone only and sends it nowhere'}. Google Maps can take you there.`,
      );
      if (view) kit.card(id => buildMapSurface(id, view, may?.here ? undefined : deps.prompt));
      else kit.card(id => buildLinkSurface(id, 'https://www.google.com/maps', 'Open Google Maps', may?.here ? undefined : deps.prompt));
      return true;
    }
    const km = straightKm(a, b);
    const where = own[0] === 'here' ? `**${label(1)[0].toUpperCase()}${label(1).slice(1)} is about ${sayKm(km)} away**` : `**From ${label(0)} to ${label(1)} is about ${sayKm(km)}**`;
    kit.say(km < 0.15 ? `You are there already, or very near ${label(own[0] === 'here' ? 1 : 0)}.` : `${where}, in a straight line. The road is longer${spot ? '; tap **Start** for the way in Google Maps' : ''}. I worked this out on the phone, so your location wasn’t sent.`);
    if (view) kit.card(id => buildMapSurface(id, view));
    return true;
  }

  const picked = pickPair(spots[0], spots[1]);
  if (!picked) return false;
  const [a, b] = picked;
  remember(a, b);
  const straight = straightKm(a, b);
  const done = deps.step?.(`the way from ${a.name} to ${b.name}`);
  const ways = await waysBetween(a, b, ask.walk);
  deps.log(`Road route (OSRM): ${a.name} to ${b.name}`, ways.length > 0, ways.length ? undefined : 'no way by road');
  done?.(ways.length > 0, ways.map(w => `${w.how === 'car' ? 'by car' : 'on foot'} ${sayKm(w.km)}`).join(', ') || 'no way by road');
  if (kit.cancelled()) return true;
  if (ask.walk) ways.reverse();
  kit.say(describeWays(a.name, b.name, straight, ways, ask, a.country !== b.country));
  kit.card(id => buildMapSurface(id, { from: point(a), to: point(b), ways, link: mapsLink(forMaps(b), forMaps(a), how) }));
  return true;
}

const an = (what: string) => `${/^[aeiou]/.test(what) ? 'an' : 'a'} ${what}`;

async function answerWhere(ask: Extract<MapAsk, { kind: 'where' }>, kit: RouteKit, deps: MapDeps, ok: boolean): Promise<boolean> {
  // Without a word about maps, all else goes on as before.
  if (!deps.online) {
    if (!ask.map) return false;
    kit.say('Web search is turned off, so I can’t look at the map. Turn it on in **Phone access › Web search**, or open it in Google Maps.');
    kit.card(id => buildLinkSurface(id, mapsLink(ask.place)));
    return true;
  }
  const saved = ownPlace(ask.place);
  if (saved) return false;
  if (!ok) {
    if (await maybePerson([ask.place], deps)) {
      if (!ask.map) return false;
      askIfPlace(ask.place, kit, next => answerWhere(ask, next, { ...deps, step: undefined }, false));
      return true;
    }
    if (kit.cancelled()) return true;
    if (deps.askFirst) {
      if (!ask.map) return false;
      kit.card(id => buildAskSurface(id, [ask.place], deps.prompt));
      kit.say('Is it okay to look this up on the map?');
      return true;
    }
  }
  const home = await homeCountry();
  const got = await lookUp([ask.place], kit, deps, ask.map, mapsLink(ask.place));
  if (got === 'gone') return true;
  if (!got) return false;
  // "Where is Machu Picchu?" says more in Wikipedia; a street or an area here is only on the map.
  const fits = ask.map ? got[0] : got[0].filter(s => s.known && (s.country === home ? s.off < 1.5 : s.small && s.named === 0));
  const spot = pickOne(fits, PlacesStore.places());
  if (!spot) return false;
  remember(spot);
  const { area, district } = await within(fullArea(spot, home), 5000).catch(() => ({ area: spot.area, district: spot.district }));
  deps.log(`OpenStreetMap: address of ${spot.name}`);
  if (kit.cancelled()) return true;
  const at = point(spot, area);
  const close = PlacesStore.places().map(p => ({ name: p.name, km: straightKm(p, spot) })).sort((x, y) => x.km - y.km)[0];
  kit.say(`**${spot.name}** is ${an(spot.what)}${area ? ` in ${area}` : ''}.${district && /\bdistrict\b/i.test(deps.prompt) ? ` Its district is **${district}**.` : ''}${close && close.km < 60 ? ` It’s about ${sayKm(close.km)} from ${your(close.name)} in a straight line.` : ''}`);
  kit.card(id => buildMapSurface(id, { to: at, ways: [], link: mapsLink(forMaps(at)) }));
  return true;
}

async function answerMe(kit: RouteKit, deps: MapDeps): Promise<boolean> {
  const may = await PlacesNative.status().catch(() => null);
  const at = may?.here ? await PlacesNative.here().catch(() => null) : null;
  if (kit.cancelled()) return true;
  const close = at ? PlacesStore.places().map(p => ({ name: p.name, km: straightKm(p, at) })).sort((a, b) => a.km - b.km)[0] : undefined;
  const near = close && close.km < 0.2 ? `You’re at ${close.name === 'home' ? 'home' : your(close.name)}. ` : close && close.km < 100 ? `You’re about ${sayKm(close.km)} from ${your(close.name)}, in a straight line. ` : '';
  kit.say(`${near}Dex sends your location nowhere, so it can’t look up the street. Google Maps shows where you are.`);
  kit.card(id => buildLinkSurface(id, 'https://www.google.com/maps/@?api=1&map_action=map', 'Open Google Maps', may && !may.here && PlacesStore.places().length ? deps.prompt : undefined));
  return true;
}

/** "Drop a pin": on the map of an area they name. */
function answerPick(kit: RouteKit): boolean {
  const last = lastPlace();
  kit.ask('Which area should the map show? Then press and hold on the map where you want the pin, and I’ll find the way to it.', last ? [last] : [], a => {
    const area = a.trim().replace(/[.!?\s]+$/, '').replace(/^(?:show|open|in|near|around)\s+/i, '').replace(/\s+(?:on|in)\s+(?:the\s+)?map$/i, '');
    return area.length > 1 && area.split(/\s+/).length <= 6 ? `show ${area} on the map` : null;
  });
  return true;
}

/** False when it is better answered another way. `ok`: the user already said yes to looking it up. */
export async function answerMap(ask: MapAsk, kit: RouteKit, deps: MapDeps, ok = false): Promise<boolean> {
  await PlacesStore.load();
  if (ask.kind === 'me') return answerMe(kit, deps);
  if (ask.kind === 'pick') return answerPick(kit);
  return ask.kind === 'where' ? answerWhere(ask, kit, deps, ok) : answerDistance(ask, kit, deps, ok);
}
