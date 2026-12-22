/** The daily tasks that post the morning and evening note, and the one that says the day out loud. */
export type NoteKind = 'morning' | 'evening';

/** The prompt of the daily task that posts each one. */
export const NOTE_PROMPT: Record<NoteKind | 'speak', string> = { morning: 'morning brief', evening: 'evening wrap', speak: 'speak my day' };

/** Which note a scheduled task's prompt asks for; null for ordinary tasks. */
export function noteKind(prompt: string | undefined): NoteKind | 'speak' | null {
  const p = prompt?.trim().toLowerCase();
  return (Object.keys(NOTE_PROMPT) as Array<keyof typeof NOTE_PROMPT>).find(k => NOTE_PROMPT[k] === p) ?? null;
}
