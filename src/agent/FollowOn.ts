import { asksMore, parseAppSearch, parsePick } from './AppSearch';
import { parseScreenControl } from './ScreenControl';
import { parseScreenQuestion, parseTapCommand } from './TapCommand';

const OPENS_RE =
  /^(?:(?:hey|ok)\s+dex[,\s]+)?(?:(?:can|could)\s+you\s+)?(?:please\s+)?(?:open|launch|start)\s+\S/i;

/**
 * After "open Netflix on my tablet", these carry on there without naming it:
 * "click the Asha profile", "scroll down", "go back", "pause", "volume up".
 */
export function isFollowOn(prompt: string): boolean {
  // "Open Netflix and click …" names an app, so it starts afresh.
  if (OPENS_RE.test(prompt.trim())) return /recent\s+apps/i.test(prompt);
  if (asksMore(prompt) || parseScreenQuestion(prompt, true) || parseTapCommand(prompt)) return true;
  const c = parseScreenControl(prompt);
  if (!c) return false;
  if (c.kind === 'press') return c.action === 'back' || c.action === 'home' || c.action === 'recents';
  return c.kind !== 'open_site';
}

/** "Play 2" or "show more", answering a list of results. */
export const answersList = (prompt: string): boolean => parsePick(prompt) !== null || asksMore(prompt);

/** "Open Netflix" with no device named: the user has moved on to this one. */
export const startsHere = (prompt: string): boolean =>
  !isFollowOn(prompt) &&
  (parseAppSearch(prompt) !== null ||
    OPENS_RE.test(prompt.trim()));
