/** The morning and evening note: the day in one sentence, put on the phone at the times picked in You. */
import { DayNative } from '../native/DayNative';
import { dateName } from './bills';
import { DayStore } from './DayStore';
import { dayHeadline, eveningHeadline, plainText, spokenDay, type DayFacts } from './headline';
import type { NoteKind } from './noteKind';
import { midnight } from './spending';

export function noteText(f: DayFacts, kind: NoteKind): { title: string; text: string; spoken: string } {
  const evening = kind === 'evening';
  const line = plainText(evening ? eveningHeadline(f) : dayHeadline(f));
  return {
    title: evening ? 'Your evening' : dateName(midnight(f.now)),
    // "Morning. Three people…": the title and the clock already say that.
    text: line.replace(/^(?:Morning|Afternoon|Evening)\. /, ''),
    spoken: spokenDay(f, evening),
  };
}

/** Looks at the day and puts the note up, or says it out loud. Works with the app closed. */
export async function sendNote(kind: NoteKind | 'speak'): Promise<void> {
  await DayStore.refresh();
  const f = { ...DayStore.facts(), now: Date.now() };
  if (kind === 'speak') {
    await DayNative.speakDay(spokenDay(f, new Date(f.now).getHours() >= 18));
    return;
  }
  const n = noteText(f, kind);
  await DayNative.postDayNote(n.title, n.text, n.spoken);
}
