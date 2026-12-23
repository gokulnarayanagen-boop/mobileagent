/** The other device's screen on this one: where the picture sits, what a finger on it means, and what to say when it can't be shown. */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Where a finger was, and when. */
export interface Spot {
  x: number;
  y: number;
  t: number;
}

/** The biggest a picture can be shown in this space, in the middle. */
export function fitIn(space: { w: number; h: number }, picture: { w: number; h: number }): Box {
  if (!space.w || !space.h || !picture.w || !picture.h) return { x: 0, y: 0, w: 0, h: 0 };
  const by = Math.min(space.w / picture.w, space.h / picture.h);
  const w = picture.w * by;
  const h = picture.h * by;
  return { x: (space.w - w) / 2, y: (space.h - h) / 2, w, h };
}

const STILL = 10;
const HOLD_MS = 450;
const MOST_SPOTS = 24;
const part = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 10000) / 10000;

/** A finger's way over the picture, as a tap, a long press or a drag there. Null when it began beside the picture. */
export function touchOf(track: Spot[], box: Box): { points: number[]; ms: number } | null {
  const first = track[0];
  if (!first || !box.w || !box.h) return null;
  if (first.x < box.x || first.y < box.y || first.x > box.x + box.w || first.y > box.y + box.h) return null;
  const at = (s: Spot) => [part((s.x - box.x) / box.w), part((s.y - box.y) / box.h)];
  const last = track[track.length - 1];
  const ms = Math.max(0, last.t - first.t);
  const far = Math.max(...track.map(s => Math.hypot(s.x - first.x, s.y - first.y)));
  if (far < STILL) return { points: at(first), ms: ms >= HOLD_MS ? Math.min(Math.max(ms, 700), 2000) : 60 };
  const step = Math.max(1, Math.ceil((track.length - 1) / (MOST_SPOTS - 1)));
  const kept = track.filter((_s, i) => i % step === 0 && i < track.length - 1);
  return { points: [...kept, last].flatMap(at), ms: Math.min(Math.max(ms, 80), 3000) };
}

const CANT_REACH = /connect|timed? ?out|refused|unreachable|reset|closed|broken pipe|no route|did not answer/i;
export const isOffline = (message: string): boolean => CANT_REACH.test(message);

/** Why the other device said no, and what to do about it. */
export function whyNot(status: number, error: string | undefined, name: string): string {
  switch (error) {
    case 'not_allowed':
      return `${name} doesn’t allow this yet. On it, open Dex › Devices and turn on “Let your phone control this device”.`;
    case 'no_access':
      return `To see and touch its screen, on ${name} open Dex › Devices and turn on “Show and touch this screen”.`;
    case 'no_files':
      return `Dex can’t look at files on ${name} yet. On it, ask Dex to find a file once, and allow it there.`;
    case 'too_old':
      return `The Android on ${name} is too old for this. It needs Android 11 to show its screen, and Android 10 to take in files.`;
    case 'stopped':
      return `It was stopped on ${name}.`;
    case 'asleep':
      return `The screen of ${name} is off.`;
    case 'no_room':
      return `There isn’t enough free space on ${name}.`;
    case 'too_big':
      return 'That file is over 2 GB, which is too big to send this way.';
    case 'empty':
      return 'That file is empty, so there is nothing to send.';
    case 'broke_off':
      return 'The connection broke off before the whole file was over. Try again, closer to the Wi-Fi.';
    case 'gone':
      return `That file isn’t on ${name} any more.`;
    case 'removed':
      return `${name} doesn’t know this device any more. Pair them again in Devices.`;
  }
  if (status === 401) return `${name} doesn’t know this device any more. Pair them again in Devices.`;
  // The answer of a Dex that doesn't have this yet.
  if (status === 404) return `Dex on ${name} is an older version without this. Update it there first.`;
  if (status === 0) return `Can’t reach ${name}. Open Dex on it and keep both on the same Wi-Fi or hotspot.`;
  return `That didn’t work on ${name}. Try again.`;
}
