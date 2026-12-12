import { matchAppName, type NamedApp } from './AppNames';

/** "Click the Asha profile", "tap Search in YouTube", "scroll down in Netflix". */
export type TapCommand =
  | { kind: 'tap'; target: string; app?: string }
  | { kind: 'scroll'; direction: 'up' | 'down'; app?: string };

const LEAD =
  '^(?:(?:hey|ok)\\s+dex[,\\s]+)?(?:(?:can|could|will|would)\\s+you\\s+)?(?:please\\s+)?(?:now\\s+)?';
const TAP_RE = new RegExp(`${LEAD}(click|tap|press|select|choose)\\s+(?:on\\s+)?(?:the\\s+|that\\s+)?(.+)$`, 'i');
const SCROLL_RE = new RegExp(
  `${LEAD}scroll\\s+(up|down|(?:(?:some|a\\s+bit|a\\s+little)\\s+)?more)(?:\\s+(?:in|on)\\s+(?:the\\s+)?(.+?)(?:\\s+app)?)?$`,
  'i',
);
/** "Open Netflix and click the Asha profile": one sentence, two steps. */
const OPEN_THEN_RE = new RegExp(
  `${LEAD}(?:open|launch|start)\\s+(?:the\\s+)?(\\S+(?:\\s+\\S+){0,3}?)(?:\\s+app)?\\s*,?\\s+(?:and\\s+)?(?:then\\s+)?(?:click|tap|press|select|choose)\\s+(?:on\\s+)?(.+)$`,
  'i',
);
const KIND_WORD = /\s+(?:profile|button|option|icon|tab|tile|link|menu|item|account)$/i;

export function parseTapCommand(raw: string): TapCommand | null {
  const p = raw.trim().replace(/[.!?]+$/, '').replace(/\s+please$/i, '');
  const scroll = p.match(SCROLL_RE);
  if (scroll) {
    return {
      kind: 'scroll',
      direction: scroll[1].toLowerCase() === 'up' ? 'up' : 'down',
      app: scroll[2]?.trim(),
    };
  }
  const both = p.match(OPEN_THEN_RE);
  if (both) {
    const step = parseTapCommand(`click ${both[2]}`);
    return step?.kind === 'tap' ? { ...step, app: step.app ?? both[1].replace(/[,\s]+$/, '') } : null;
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

const THINGS =
  /\b(?:profiles?|profile\s+names?|users?|accounts?|options?|buttons?|choices|items|links|tabs|menus?|movies|films|shows|series|videos|episodes|seasons|songs|playlists?|results|things|apps?)\b/i;
const ASKS =
  /^(?:(?:what|which|who|whose|how\s+many|are|is|any|show|list|read|tell|see|check|give|get|name|see|say)\b|what's\b|who's\b)/i;
/** On a screen right now, not things in general. */
const HERE =
  /\b(?:available|there|visible|shown|showing|displayed|present|on\s+(?:the\s+|that\s+|this\s+)?(?:screen|page|app)|(?:i|you|we)\s+(?:can\s+)?(?:see|click|tap|choose|select|pick)|(?:can|do)\s+(?:i|you|we)\s+(?:see|click|tap|choose|select|pick))\b/i;
/** Wants advice, a fact or something done: not what is on the screen. */
const NOT_SCREEN =
  /\b(?:should|best|better|recommend\w*|suggest\w*|how\s+(?:to|do|does|can|much)|why|cost|price|plans?|latest|new|upcoming|released?|between|about|for\s+\w+|i\s+have|my|calendar|messages?|contacts?|whatsapp\s+messages|installed|phone)\b/i;
const IN_APP = /\s+(?:in|on|inside|from)\s+(?:the\s+)?((?!(?:the|screen|page|app|it|that|this|there)\b)\S+(?:\s+\S+)?)$/i;

export interface ScreenQuestion {
  /** The app it names: "what profiles are in Netflix". */
  app?: string;
}

/**
 * "What profiles are available?", "what user profiles there in Netflix",
 * "what can I click?": asks what is on the screen. `controlling` is right
 * after using that device, when looser wording is clear enough.
 */
export function parseScreenQuestion(raw: string, controlling = false): ScreenQuestion | null {
  let p = raw
    .trim()
    .replace(/[.!?]+$/, '')
    .replace(/^(?:(?:can|could|will|would)\s+you\s+)?(?:please\s+)?/i, '')
    .replace(/\s+(?:please|now|right\s+now)$/i, '');
  if (p.split(/\s+/).length > 12 || !ASKS.test(p)) return null;
  if (/^what(?:'s|\s+is|\s+are)?\s+(?:there\s+)?on\s+(?:the|that|its)\s+screen$/i.test(p)) return {};
  if (/^what\s+(?:all\s+)?can\s+(?:i|you)\s+(?:click|tap|choose|select|pick|see)(?:\s+(?:there|on))?$/i.test(p)) return {};
  const inApp = p.match(IN_APP)?.[1]?.replace(/\s+app$/i, '');
  if (inApp) p = p.replace(IN_APP, '');
  if (NOT_SCREEN.test(p) || !THINGS.test(p)) return null;
  // Not following on: it has to say it means the screen.
  if (!controlling && !HERE.test(p) && !/^(?:show|list|read)\s+(?:me\s+)?(?:the\s+|all\s+)*(?:user\s+)?(?:profiles|options|buttons|choices)$/i.test(p)) return null;
  return inApp ? { app: inApp } : {};
}

const PLAIN_PARTS = /^(?:navigate up|back|close|more options|action menu|button|imagebutton|imageview|view|viewgroup|textview)$/i;

/** The things on a screen worth naming out loud. */
export function tapChoices(
  items: { label: string; clickable: boolean; editable: boolean }[],
): string[] {
  const names = items
    .filter(i => i.clickable && !i.editable)
    .map(i => i.label.replace(/\s+/g, ' ').trim())
    .filter(l => l.length > 1 && l.length <= 60 && !PLAIN_PARTS.test(l) && !/^edit suggestion\b/i.test(l));
  return [...new Set(names)].slice(0, 10);
}

/** The choices a paired device listed, to offer as buttons. */
export const listedChoices = (reply: string): string[] =>
  /^You can tap these in /.test(reply)
    ? [...reply.matchAll(/^• (.+)$/gm)].map(m => m[1]).filter(l => l.length <= 30 && !isRiskyTap(l))
    : [];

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
