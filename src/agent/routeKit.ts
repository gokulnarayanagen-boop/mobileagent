/** What a small feature needs to answer in the chat, without knowing the whole agent. */
import type { A2UIMessage } from '../a2ui/types';

export interface RouteKit {
  say: (text: string) => void;
  /** Suggested next messages under the reply. */
  chips: (texts: string[]) => void;
  card: (build: (surfaceId: string) => A2UIMessage[]) => void;
  /** Asks, and goes on with the answer: a whole request, something to do, or null when it was no answer. */
  ask: (question: string, chips: string[], next: (answer: string) => string | null | ((kit: RouteKit) => Promise<void>)) => void;
  cancelled: () => boolean;
}
