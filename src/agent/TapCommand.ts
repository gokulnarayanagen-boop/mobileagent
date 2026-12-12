import { matchAppName, type NamedApp } from './AppNames';

/** "Click the Asha profile", "tap Search in YouTube", "scroll down in Netflix". */
export type TapCommand =
  | { kind: 'tap'; target: string; app?: string }
  | { kind: 'scroll'; direction: 'up' | 'down'; app?: string };

const LEAD =
  '^(?:(?:hey|ok)\\s+dex[,\\s]+)?(?:(?:can|could|will|would)\\s+you\\s+)?(?:please\\s+)?(?:now\\s+)?';
const TAP_RE = new RegExp(`${LEAD}(click|tap|press|select|choose)\\s+(?:on\\s+)?(?:the\\s+|that\\s+)?(.+)$`, 'i');
const SCROLL_RE = new RegExp(
  `${LEAD}scroll\\s+(up|down)(?:\\s+(?:in|on)\\s+(?:the\\s+)?(.+?)(?:\\s+app)?)?$`,
  'i',
);
const KIND_WORD = /\s+(?:profile|button|option|icon|tab|tile|link|menu|item|account)$/i;

export function parseTapCommand(raw: string): TapCommand | null {
  const p = raw.trim().replace(/[.!?]+$/, '').replace(/\s+please$/i, '');
  const scroll = p.match(SCROLL_RE);
  if (scroll) {
    return {
      kind: 'scroll',
      direction: scroll[1].toLowerCase() as 'up' | 'down',
      app: scroll[2]?.trim(),
    };
  }
  const m = p.match(TAP_RE);
  if (!m) return null;
  let target = m[2].trim().replace(/^["'“]|["'”]$/g, '');
  let app: string | undefined;
  const inApp = target.match(/^(.+)\s+(?:in|on)\s+(?:the\s+)?(\S+(?:\s+\S+)?)$/i);
  if (inApp) {
    target = inApp[1].trim();
    app = inApp[2].replace(/\s+app$/i, '').trim();
  }
  // "Choose a name for my cat", "press release": not about the screen.
  if (/^(?:select|choose)$/i.test(m[1]) && !KIND_WORD.test(target)) return null;
  if (/^(?:a|an|some|my|me|between|one)\b/i.test(target)) return null;
  if (/^(?:release|conference|coverage|freedom|water|here)\b/i.test(target)) return null;
  if (target.split(/\s+/).length > 6) return null;
  return { kind: 'tap', target, app };
}

/**
 * Buttons that spend money, send, delete or give access. Dex never taps these
 * from a spoken command: a misheard word must not be able to do it.
 */
const RISKY_RE =
  /\b(?:pay|buy|purchase|order|submit|proceed|renew|rent|checkout|subscribe|unsubscribe|transfer|withdraw|donate|bid|send|post|publish|share|delete|remove|erase|clear|reset|format|uninstall|install|confirm|approve|agree|accept|allow|grant|authori[sz]e|log\s*out|sign\s*out|cancel\s+(?:plan|membership|subscription)|block|report|call|dial|₹\s*\d+|\$\s*\d+)\b|[₹$€£]\s*\d/i;

export const isRiskyTap = (label: string): boolean => RISKY_RE.test(label);

const squash = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export interface ScreenItem {
  index: number;
  label: string;
}

/** The item on screen that was named, or the ones it could be. */
export function findOnScreen(
  target: string,
  items: ScreenItem[],
): { item: ScreenItem } | { choices: string[] } | null {
  const short = target.replace(KIND_WORD, '');
  for (const name of [...new Set([target, short])]) {
    const q = squash(name);
    if (!q) continue;
    const labelled = items.map(item => ({ item, text: ` ${squash(item.label)} ` }));
    const tiers = [
      labelled.filter(l => l.text.trim() === q),
      labelled.filter(l => l.text.startsWith(` ${q} `)),
      labelled.filter(l => l.text.includes(` ${q} `)),
    ];
    for (const tier of tiers) {
      const names = [...new Set(tier.map(t => t.item.label))];
      if (names.length === 1) return { item: tier[0].item };
      if (names.length > 1) return { choices: names.slice(0, 3) };
    }
  }
  const close = matchAppName(
    short,
    items.map((i): NamedApp => ({ label: i.label, packageName: String(i.index) })),
  );
  if (!close) return null;
  if ('choices' in close) return close;
  const item = items.find(i => String(i.index) === close.app.packageName);
  return item ? { item } : null;
}
