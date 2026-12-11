import type { ScreenSnapshot } from '../native/NativeBridges';

const MAX_SCREEN_TEXT_CHARS = 6000;

/**
 * Rewrites screen-reading phrases in the user's question so `LocalAnswers`
 * does not intercept the built prompt and re-read Dex's own overlay instead
 * of answering from the captured snapshot.
 */
function neutralizeScreenReadTrigger(question: string): string {
  return question.replace(
    /\b(read|summarize|summarise|scan|capture|describe|what(?:'s|\s+is)\s+on)\s+(?:my\s+|the\s+)?(?:current\s+)?screen\b/gi,
    '$1 this view',
  );
}

/**
 * Attaches the captured screen text (up to 6,000 chars) to the user's question.
 * Returns the trimmed question unchanged when no screen text was captured.
 */
export function buildScreenPrompt(
  question: string,
  snap: Pick<ScreenSnapshot, 'appName' | 'packageName' | 'text'> | null | undefined,
): string {
  const cleanQuestion = question.trim();
  const body = snap?.text?.trim() ?? '';
  if (!body) return cleanQuestion;

  const safeQuestion = neutralizeScreenReadTrigger(cleanQuestion);
  const appName = snap?.appName?.trim() || snap?.packageName?.trim() || 'the app';
  const clipped = body.slice(0, MAX_SCREEN_TEXT_CHARS);
  return `${safeQuestion}\n\nHere is what is on the user's screen in ${appName}:\n"""\n${clipped}\n"""`;
}
