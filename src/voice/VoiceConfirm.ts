/**
 * Voice mode: answer a check card ("Call Amma? Tap Call Now") by saying
 * "yes" / "call" / "send", or "no" / "cancel", instead of tapping.
 */
import { resolveValue } from '../a2ui/engine';
import type { A2UISurface, A2UIUserAction } from '../a2ui/types';

const CONFIRM_ACTIONS = new Set([
  'confirm_send_message',
  'confirm_make_call',
  'approve_action',
  'confirm_action',
  'approve_ui_step',
  'confirm_web_search',
]);
const CANCEL_ACTIONS = new Set(['cancel_action', 'deny_action', 'cancel_web_search']);

export type YesNo = 'yes' | 'no' | null;

/** A short spoken yes or no, in English or common Indian words. */
export function parseYesNo(text: string): YesNo {
  const t = text.trim().toLowerCase().replace(/[.!?,]+$/g, '').replace(/\s+/g, ' ');
  if (!t || t.split(' ').length > 5) return null;
  if (
    /^(?:no|nope|nah|cancel|stop|not now|don'?t(?: (?:send|call|search))?|do not|leave it|never ?mind|wait|reject|decline|abort|skip|vaddu|venam|nahi|nahin|na)\b/.test(
      t,
    )
  ) {
    return 'no';
  }
  if (
    /^(?:yes|yeah|yep|yup|ok|okay|sure|confirm|correct|right|go ahead|do it|approve|allow|proceed|(?:please )?(?:send|call|search|approve|do it)(?: (?:it|now|him|her|them))?|dial(?: (?:now|him|her|them|it))?|place the call|haan|han|ha|sari|avunu|aamaa|ji)\b/.test(
      t,
    )
  ) {
    return 'yes';
  }
  return null;
}

function isDone(surface: A2UISurface): boolean {
  const status = String(surface.dataModel?.status ?? '');
  return /✓|sent|calling|cancelled|done|searched|searching|completed/i.test(status);
}

/**
 * The button a spoken yes/no should press on this card, as a ready action,
 * or null when the card has none (or was already answered).
 */
export function voiceCardAction(surface: A2UISurface | undefined, answer: YesNo): A2UIUserAction | null {
  if (!surface || !answer || isDone(surface)) return null;
  const wanted = answer === 'yes' ? CONFIRM_ACTIONS : CANCEL_ACTIONS;
  for (const node of Object.values(surface.components ?? {})) {
    if (node.component !== 'Button') continue;
    const action = node.action as { name?: string; payload?: Record<string, unknown> } | undefined;
    if (!action?.name || !wanted.has(action.name)) continue;
    const context = (resolveValue(action.payload ?? {}, surface.dataModel ?? {}) ?? {}) as Record<string, unknown>;
    return { action: { surfaceId: surface.surfaceId, name: action.name, context, timestamp: Date.now() } };
  }
  return null;
}
