/** The kind of something written in by hand: what the user picked, then the list of everyday things, then the AI on the phone. */
import type { ParsedTransaction } from '../agent/OtpAndExpenses';
import { itemKey, itemKind } from './items';
import type { Choices } from './payments';
import { shopKey, type ExpenseCategory } from './shops';

/** What to save it as; Other when only the AI may know. */
export function kindToSave(note: string, toSomeone = false): ExpenseCategory {
  const hit = itemKind(note);
  if (hit?.sure) return hit.kind;
  return toSomeone && note ? 'Friends & Family' : 'Other';
}

export interface OwnKind {
  kind: ExpenseCategory;
  /** Only a guess, or none: the AI can do better. */
  ask: boolean;
}

export function ownKind(t: Pick<ParsedTransaction, 'merchant' | 'category' | 'picked'>, said: Pick<Choices, 'shops' | 'items' | 'ai'>): OwnKind {
  if (t.picked) return { kind: t.category, ask: false };
  const key = itemKey(t.merchant);
  const chosen = key ? said.items[key] ?? said.shops[shopKey(t.merchant)] : undefined;
  if (chosen) return { kind: chosen, ask: false };
  if (t.category !== 'Other') return { kind: t.category, ask: false };
  const hit = itemKind(t.merchant);
  if (hit?.sure) return { kind: hit.kind, ask: false };
  if (said.ai[key]) return { kind: said.ai[key], ask: false };
  return { kind: hit?.kind ?? 'Other', ask: !!key };
}

/** With their kinds as they are known now: one saved as Other finds its kind as soon as Dex learns it. */
export const withKinds = (own: ParsedTransaction[], said: Choices): ParsedTransaction[] =>
  own.map(t => {
    const { kind } = ownKind(t, said);
    return kind === t.category ? t : { ...t, category: kind };
  });
