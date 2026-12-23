/** Reminders by place, in the chat. */
import type { A2UIComponentNode, A2UIMessage } from '../a2ui/types';
import type { RouteKit } from '../agent/routeKit';
import { PlacesNative } from '../native/Places';
import { placeWhen, PlacesStore, thePlace, tomorrowStart, type PlaceAsk, type PlaceReminder } from './places';

const theirs = (name: string) => (/^(?:home|office|gym|college|school|hostel|pg|shop|store|farm|village|clinic|library|temple)$/.test(name) ? (name === 'home' ? 'your home' : `your ${name}`) : name);

/** What is still missing before it can ring; null when nothing is. */
export type Missing = 'place' | 'always' | 'off' | null;

export async function missingFor(r: Pick<PlaceReminder, 'lat'>, why: string | null = null): Promise<Missing> {
  const now = await PlacesNative.status().catch(() => ({ here: false, always: false, on: true }));
  if (!now.always) return 'always';
  // The phone said it can't watch places: the same switch.
  if (!now.on || why) return 'off';
  return r.lat === undefined ? 'place' : null;
}

export const sayMissing = (missing: Missing, place: string): string => {
  switch (missing) {
    case 'always':
      return `To notice it, Dex has to know your location, also while it is closed. Dex uses it on this phone only and sends it nowhere. Tap **Allow location** and choose **Allow all the time**.${place && !PlacesStore.find(place) ? ` Then say “this is my ${place}” when you are there, so I know where it is.` : ''}`;
    case 'off':
      return 'Location is not fully on in this phone, so it can’t ring yet. Tap **Turn on location**.';
    case 'place':
      return `I don’t know where ${theirs(place)} is yet. When you are there, open Dex and say “this is my ${place}”. The reminder works from then on.`;
    default:
      return '';
  }
};

export function buildPlaceSurface(surfaceId: string, list: PlaceReminder[], missing: Missing): A2UIMessage[] {
  const shown = list.slice(0, 10);
  const nodes: A2UIComponentNode[] = [
    { id: 'root', component: 'Card', children: [...shown.flatMap((_, i) => (i ? [`div_${i}`, `p_${i}`] : [`p_${i}`])), ...(missing === 'always' || missing === 'off' ? ['allow'] : []), 'open_btn'] },
    { id: 'allow', component: 'Button', label: missing === 'off' ? 'Turn on location' : 'Allow location', variant: 'primary', action: { name: 'place_allow', payload: { ids: shown.map(r => r.id) } } },
    { id: 'open_btn', component: 'Button', label: 'Open places', variant: 'secondary', action: { name: 'open_page', payload: { page: 'places' } } },
  ];
  shown.forEach((r, i) => {
    if (i) nodes.push({ id: `div_${i}`, component: 'Divider' });
    const when = placeWhen(r);
    const waits = r.lat === undefined && r.place ? `. Waiting for “this is my ${r.place}”` : '';
    nodes.push({ id: `p_${i}`, component: 'ListItem', icon: 'PLACE', title: r.title, subtitle: `${when[0].toUpperCase()}${when.slice(1)}${waits}`, subtitleTone: waits ? 'warning' : 'muted' });
  });
  return [
    { createSurface: { surfaceId, rootId: 'root' } },
    { updateDataModel: { surfaceId, path: '/', value: {} } },
    { updateComponents: { surfaceId, rootId: 'root', components: nodes } },
  ];
}

/** "Allow location" or "Turn on location" on the card: asks Android, watches the places, and tells what is left to do. */
export async function allowPlaces(ids: string[], surfaceId: string): Promise<{ card: A2UIMessage[]; still: string }> {
  const may = await PlacesNative.allow(true).catch(() => null);
  if (may?.always && !may.on) await PlacesNative.turnOn().catch(() => false);
  const why = await PlacesNative.watch().catch(() => null);
  await PlacesStore.load();
  const list = PlacesStore.open().filter(r => ids.includes(r.id));
  const missing = list.length ? await missingFor(list[0], why) : null;
  const still = missing === 'always' ? 'Choose “Allow all the time” for location, or reminders by place can’t ring while Dex is closed.' : missing === 'off' ? 'Location is still not fully on, so reminders by place can’t ring.' : '';
  return { card: buildPlaceSurface(surfaceId, list, missing), still };
}

export async function answerPlace(ask: PlaceAsk, kit: RouteKit, now = Date.now()): Promise<boolean> {
  await PlacesStore.load();
  switch (ask.kind) {
    case 'remind': {
      let at: { lat: number; lng: number } | undefined;
      if (!ask.place) {
        // "When I leave": from here, so where here is has to be known now.
        const may = await PlacesNative.allow(true).catch(() => null);
        at = may?.here ? await PlacesNative.here().catch(() => undefined) : undefined;
        if (kit.cancelled()) return true;
        if (!at) {
          kit.say('I couldn’t tell where you are now. Turn on location and allow it for Dex, or name the place: “remind me to take the umbrella when I leave office”.');
          return true;
        }
      }
      const { item, why } = await PlacesStore.add({ title: ask.title, place: ask.place, on: ask.on, every: ask.every, ...(ask.tomorrow ? { from: tomorrowStart(now) } : null), at });
      const missing = await missingFor(item, why);
      const when = `${placeWhen(item)}${ask.tomorrow ? ' tomorrow' : ''}`;
      kit.say(
        missing
          ? `✓ Noted: ${item.title}, ${when}. ${sayMissing(missing, item.place)}`
          : `✓ I’ll remind you ${when}: ${item.title}.${ask.before ? ' I can only notice it as you leave, not before.' : ' It can come a few minutes late.'}`,
      );
      kit.card(id => buildPlaceSurface(id, [item], missing));
      return true;
    }
    case 'here': {
      const may = await PlacesNative.allow(true).catch(() => null);
      if (kit.cancelled()) return true;
      if (!may?.here) {
        kit.say('Dex may not see your location, so I can’t save this place. Allow location for Dex in the phone’s settings and say it again.');
        return true;
      }
      const at = await PlacesNative.here().catch(() => null);
      if (kit.cancelled()) return true;
      if (!at) {
        kit.say(may.on ? 'The phone couldn’t tell where it is. Try again near a window or outside.' : 'Location is not fully on in this phone. Turn it on in the phone’s settings and say it again.');
        return true;
      }
      if (at.accuracy > 300) {
        kit.say(`The phone only knows roughly where you are (within ${Math.round(at.accuracy / 100) * 100} m). Turn on precise location for Dex, or try again outside.`);
        return true;
      }
      const { waiting, why } = await PlacesStore.savePlace(ask.name, at);
      const missing = waiting ? await missingFor(at, why) : may.always ? null : 'always';
      const one = waiting === 1;
      const works = missing ? '' : ` and ${one ? 'works' : 'work'} now`;
      kit.say(
        `✓ Saved: this is ${theirs(ask.name)}. ${waiting ? `${one ? 'One reminder was' : `${waiting} reminders were`} waiting for it${works}.` : `You can say “remind me to buy milk when I leave ${thePlace(ask.name)}”.`}${missing === 'always' ? ' To ring while Dex is closed, location has to be on **Allow all the time**.' : missing ? ` ${sayMissing(missing, ask.name)}` : ''}`,
      );
      const mine = PlacesStore.open().filter(r => r.place.toLowerCase() === ask.name.toLowerCase());
      if (mine.length) kit.card(id => buildPlaceSurface(id, mine, missing));
      return true;
    }
    case 'list': {
      const open = PlacesStore.open();
      const names = PlacesStore.places().map(p => p.name);
      if (!open.length && !names.length) {
        kit.say('No places yet. At home, say “this is my home”. Then “remind me to call Amma when I reach home” works.');
        return true;
      }
      kit.say(`${names.length ? `I know ${names.length === 1 ? 'one place' : `${names.length} places`}: ${names.join(', ')}.` : 'I don’t know any place yet.'} ${open.length ? `${open.length === 1 ? 'One reminder waits' : `${open.length} reminders wait`}.` : 'No reminder is waiting.'}`);
      if (open.length) {
        const missing = await missingFor(open[0]);
        kit.card(id => buildPlaceSurface(id, open, missing));
      }
      return true;
    }
    case 'forget': {
      const hit = PlacesStore.find(ask.name);
      if (!hit) return false;
      await PlacesStore.forgetPlace(hit.name);
      kit.say(`Done. I no longer know where ${theirs(hit.name)} is.`);
      return true;
    }
  }
}
