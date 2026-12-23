/** The way between two places: its line on the map, its turns in words, and the maths to draw it. */

export type TurnIcon = 'start' | 'straight' | 'left' | 'right' | 'slight_left' | 'slight_right' | 'uturn' | 'roundabout' | 'end';

export interface Turn {
  text: string;
  icon: TurnIcon;
  /** How far to go after it. */
  km: number;
  lat: number;
  lng: number;
}

export interface Way {
  how: 'car' | 'foot';
  km: number;
  minutes: number;
  /** lat, lng, lat, lng, … */
  line: number[];
  turns: Turn[];
}

export interface MapPoint {
  name: string;
  area: string;
  lat: number;
  lng: number;
  /** Put there with a finger: Google Maps gets the point itself, not its name. */
  pin?: true;
}

/** What the map in the chat and the big map show: one place, or the way to it. */
export interface MapView {
  to: MapPoint;
  from?: MapPoint;
  ways: Way[];
  /** Opens the same in Google Maps, ready to go. */
  link: string;
}

/** Google's short writing for a line of points, as the road service sends it. */
export function decodeLine(text: string): number[] {
  const out: number[] = [];
  let i = 0;
  let lat = 0;
  let lng = 0;
  const next = () => {
    let shift = 0;
    let value = 0;
    let b = 32;
    while (b >= 32 && i < text.length) {
      b = text.charCodeAt(i) - 63;
      i += 1;
      value |= (b & 31) << shift;
      shift += 5;
    }
    return value & 1 ? ~(value >> 1) : value >> 1;
  };
  while (i < text.length) {
    lat += next();
    lng += next();
    out.push(lat / 1e5, lng / 1e5);
  }
  return out;
}

/** The same line with fewer points: only what can't be seen is left out. */
export function thinLine(line: number[], most = 300): number[] {
  const n = line.length / 2;
  if (n <= 2) return line;
  const squeeze = Math.cos((line[0] * Math.PI) / 180);
  const x = (i: number) => line[i * 2 + 1] * squeeze;
  const y = (i: number) => line[i * 2];
  // How much each point matters: its distance from the line drawn without it.
  const weight = new Array<number>(n).fill(0);
  weight[0] = weight[n - 1] = Infinity;
  const todo: Array<[number, number, number]> = [[0, n - 1, Infinity]];
  while (todo.length) {
    const [a, b, above] = todo.pop()!;
    if (b - a < 2) continue;
    const [dx, dy] = [x(b) - x(a), y(b) - y(a)];
    const len = dx * dx + dy * dy;
    let far = -1;
    let at = a + 1;
    for (let i = a + 1; i < b; i += 1) {
      const t = len ? Math.min(1, Math.max(0, ((x(i) - x(a)) * dx + (y(i) - y(a)) * dy) / len)) : 0;
      const d = Math.hypot(x(i) - x(a) - t * dx, y(i) - y(a) - t * dy);
      if (d > far) {
        far = d;
        at = i;
      }
    }
    weight[at] = Math.min(far, above);
    todo.push([a, at, weight[at]], [at, b, weight[at]]);
  }
  const least = n > most ? [...weight].sort((a, b) => b - a)[most - 1] : 0;
  const keep = Math.max(least, 0.00001);
  const out: number[] = [];
  for (let i = 0; i < n; i += 1) if (weight[i] >= keep) out.push(line[i * 2], line[i * 2 + 1]);
  return out;
}

type Json = Record<string, any>;
const nth = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;

function sideOf(modifier: string): TurnIcon {
  if (/uturn/.test(modifier)) return 'uturn';
  if (/^slight/.test(modifier)) return /left/.test(modifier) ? 'slight_left' : 'slight_right';
  return /left/.test(modifier) ? 'left' : /right/.test(modifier) ? 'right' : 'straight';
}

/** One step of the road service in plain words; null when there is nothing to do there. */
function turnOf(step: Json, to: string): Omit<Turn, 'km'> | null {
  const m: Json = step.maneuver ?? {};
  const [lng, lat] = m.location ?? [];
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;
  const type = String(m.type ?? '');
  const modifier = String(m.modifier ?? '');
  const side = sideOf(modifier);
  const road = String(step.name || step.ref || '').trim();
  const [on, onto] = road ? [` on ${road}`, ` onto ${road}`] : ['', ''];
  const lr = /left/.test(modifier) ? 'left' : /right/.test(modifier) ? 'right' : '';
  const turn = side === 'uturn' ? `Make a U-turn${on}` : side === 'straight' ? `Go straight${on}` : `${/^slight/.test(modifier) ? 'Bear' : /^sharp/.test(modifier) ? 'Turn sharply' : 'Turn'} ${lr}${onto}`;
  const at = (text: string, icon: TurnIcon = side) => ({ text, icon, lat, lng });
  switch (type) {
    case 'depart':
      return at(road ? `Start on ${road}` : 'Start', 'start');
    case 'arrive':
      return at(`You reach ${to}${lr ? `, on the ${lr}` : ''}`, 'end');
    case 'roundabout':
    case 'rotary':
      return at(m.exit ? `At the roundabout, take the ${nth(Number(m.exit))} exit${onto}` : `Go through the roundabout${onto}`, 'roundabout');
    case 'roundabout turn':
      return at(`At the roundabout, ${turn[0].toLowerCase()}${turn.slice(1)}`, 'roundabout');
    case 'exit roundabout':
    case 'exit rotary':
    case 'notification':
      return null;
    case 'new name':
      return side === 'uturn' ? at(turn) : null;
    case 'continue':
      return side === 'straight' || !lr && side !== 'uturn' ? null : at(turn);
    case 'merge':
      return at(`Join${road ? ` ${road}` : ' the road'}`);
    case 'on ramp':
      return at(`Take the ramp${lr ? ` on the ${lr}` : ''}${onto}`);
    case 'off ramp':
      return at(`Take the exit${lr ? ` on the ${lr}` : ''}${onto}`);
    case 'fork':
      return at(`Keep ${lr || 'straight'}${onto}`);
    case 'end of road':
      return at(`At the end of the road, ${turn[0].toLowerCase()}${turn.slice(1)}`);
    default:
      return at(turn);
  }
}

const MOST_TURNS = 80;

/** Null when there is no way. */
export function parseWay(json: unknown, how: 'car' | 'foot', to: string): Way | null {
  const r: Json | undefined = (json as Json)?.routes?.[0];
  if (typeof r?.distance !== 'number' || typeof r?.duration !== 'number') return null;
  const steps: Json[] = (Array.isArray(r.legs) ? r.legs : []).flatMap((l: Json) => (Array.isArray(l?.steps) ? l.steps : []));
  const turns: Turn[] = [];
  const line: number[] = [];
  for (const step of steps) {
    const part = typeof step.geometry === 'string' ? decodeLine(step.geometry) : [];
    // Each part starts where the last one ended.
    const same = line.length > 1 && part.length > 1 && part[0] === line[line.length - 2] && part[1] === line[line.length - 1];
    for (let i = same ? 2 : 0; i < part.length; i += 1) line.push(part[i]);
    const km = (Number(step.distance) || 0) / 1000;
    const turn = turnOf(step, to);
    if (turn) turns.push({ ...turn, km });
    else if (turns.length) turns[turns.length - 1].km += km;
  }
  return { how, km: r.distance / 1000, minutes: r.duration / 60, line: thinLine(line), turns: turns.length > MOST_TURNS ? [...turns.slice(0, MOST_TURNS - 1), turns[turns.length - 1]] : turns };
}

// ------------------------------------------------------------------ drawing

/** Where the middle of the map is (0 to 1 across the world) and how near. */
export interface Look {
  x: number;
  y: number;
  zoom: number;
}
export const NEAREST = 18;
export const FARTHEST = 3;
const TILE = 256;

export const across = (lng: number): number => (lng + 180) / 360;
export const down = (lat: number): number => {
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
};
/** How wide the whole world is on the screen at this zoom. */
export const worldSize = (zoom: number): number => TILE * 2 ** zoom;

/** So that all these points can be seen, with room around them. */
export function lookAt(points: Array<{ lat: number; lng: number }>, width: number, height: number, room = 34, nearest = 16): Look {
  const xs = points.map(p => across(p.lng));
  const ys = points.map(p => down(p.lat));
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const fits = (span: number, size: number) => (span > 0 ? Math.log2(Math.max(40, size - room * 2) / (span * TILE)) : nearest);
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, zoom: Math.max(FARTHEST, Math.min(nearest, fits(x1 - x0, width), fits(y1 - y0, height))) };
}

export const spotOn = (look: Look, width: number, height: number, lat: number, lng: number): { left: number; top: number } => {
  const w = worldSize(look.zoom);
  return { left: (across(lng) - look.x) * w + width / 2, top: (down(lat) - look.y) * w + height / 2 };
};

/** What is under this point of the screen. */
export function pointAt(look: Look, width: number, height: number, left: number, top: number): { lat: number; lng: number } {
  const w = worldSize(look.zoom);
  const x = look.x + (left - width / 2) / w;
  const y = Math.min(1, Math.max(0, look.y + (top - height / 2) / w));
  return { lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI, lng: (x - Math.floor(x)) * 360 - 180 };
}

export interface Tile {
  key: string;
  url: string;
  left: number;
  top: number;
  size: number;
}

/** The pictures the map is made of; `rougher` -2 takes fewer and bigger ones. */
export function tilesFor(look: Look, width: number, height: number, rougher = 0): Tile[] {
  const z = Math.min(19, Math.max(1, Math.ceil(look.zoom - 0.25) + rougher));
  const count = 2 ** z;
  const w = worldSize(look.zoom);
  const size = w / count;
  const [left, top] = [look.x * w - width / 2, look.y * w - height / 2];
  const out: Tile[] = [];
  for (let ty = Math.max(0, Math.floor(top / size)); ty <= Math.min(count - 1, Math.floor((top + height) / size)); ty += 1) {
    for (let tx = Math.floor(left / size); tx <= Math.floor((left + width) / size); tx += 1) {
      const col = ((tx % count) + count) % count;
      out.push({ key: `${z}/${tx}/${ty}`, url: `https://tile.openstreetmap.org/${z}/${col}/${ty}.png`, left: tx * size - left, top: ty * size - top, size });
    }
  }
  return out;
}

/** The line as the drawing wants it: "12.3,45.6 …". */
export function lineOn(line: number[], look: Look, width: number, height: number): string {
  const out: string[] = [];
  for (let i = 0; i < line.length; i += 2) {
    const p = spotOn(look, width, height, line[i], line[i + 1]);
    out.push(`${p.left.toFixed(1)},${p.top.toFixed(1)}`);
  }
  return out.join(' ');
}

/** After dragging and pinching: `scale` around the point (px, py) of the screen, moved by (dx, dy). */
export function moved(look: Look, width: number, height: number, dx: number, dy: number, scale = 1, px = width / 2, py = height / 2): Look {
  const zoom = Math.min(NEAREST, Math.max(FARTHEST, look.zoom + Math.log2(scale || 1)));
  const [before, after] = [worldSize(look.zoom), worldSize(zoom)];
  // What was under the fingers stays under them.
  const x = look.x + (px - width / 2) / before - (px + dx - width / 2) / after;
  const y = look.y + (py - height / 2) / before - (py + dy - height / 2) / after;
  return { x: x - Math.floor(x), y: Math.min(1, Math.max(0, y)), zoom };
}
