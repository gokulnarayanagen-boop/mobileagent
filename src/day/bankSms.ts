/**
 * One bank SMS, read: money that went out, money that came in, or neither.
 * Follows the Spencheck app step by step, so both apps read a message the
 * same way (__tests__/BankSms.test.ts holds them to the same answers).
 */
import * as rule from './bankRules';

export interface BankPayment {
  /** The bank says plainly that the money is gone. False: it only looks like it. */
  sure: boolean;
  /** 0 when the message names none. */
  amount: number;
  /** Not in rupees: "USD", or "mixed". */
  foreign?: string;
  /** More than one amount in the message, so the right one is a guess. */
  several: boolean;
  /** As the bank writes it; empty when it does not say. */
  shop: string;
  /** Worded as a transfer: the name may be a person's. */
  person: boolean;
  last4?: string;
  upi: boolean;
  /** The message names one account, card or UPI payment. */
  traced: boolean;
  /** From a sender that belongs to a bank. */
  bank: boolean;
  /** Cash, card bills, loans, own accounts: only the user knows what for. */
  unclear: boolean;
  /** The same payment told twice, by the bank and by UPI, has the same one. */
  same?: string;
}

export interface BankCredit {
  amount: number;
  from: string;
}

const globals = new WeakMap<RegExp, RegExp>();
/** The same rule, for finding every place it fits. */
function every(re: RegExp): RegExp {
  let g = globals.get(re);
  if (!g) {
    g = new RegExp(re.source, `${re.flags}g`);
    globals.set(re, g);
  }
  g.lastIndex = 0;
  return g;
}
const all = (re: RegExp, text: string): RegExpMatchArray[] => [...text.matchAll(every(re))];
const cut = (re: RegExp, text: string): string => text.replace(every(re), ' ');

// Letters that Unicode had before the styled alphabets, so they are missing there.
const ODD: Record<number, string> = {
  0x210e: 'h', 0x212c: 'B', 0x2130: 'E', 0x2131: 'F', 0x210b: 'H', 0x2110: 'I', 0x2112: 'L', 0x2133: 'M', 0x211b: 'R', 0x212f: 'e', 0x210a: 'g', 0x2134: 'o',
  0x2102: 'C', 0x210d: 'H', 0x2115: 'N', 0x2119: 'P', 0x211a: 'Q', 0x211d: 'R', 0x2124: 'Z', 0x212d: 'C', 0x210c: 'H', 0x2111: 'I', 0x211c: 'R', 0x2128: 'Z',
};

/** Some banks write "𝗱𝗲𝗯𝗶𝘁𝗲𝗱" with styled letters, or the digits of Hindi and Telugu: back to plain ones. */
export function plainLetters(text: string): string {
  if (!/[\u0966-\u096f\u0c66-\u0c6f\u2100-\u214f\ud835]/.test(text)) return text;
  let out = '';
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (c >= 0x0966 && c <= 0x096f) out += String(c - 0x0966);
    else if (c >= 0x0c66 && c <= 0x0c6f) out += String(c - 0x0c66);
    else if (ODD[c]) out += ODD[c];
    else if (c >= 0x1d7ce && c <= 0x1d7ff) out += String((c - 0x1d7ce) % 10);
    else if (c >= 0x1d400 && c < 0x1d7ce) {
      const i = (c - 0x1d400) % 52;
      out += String.fromCharCode((i < 26 ? 0x41 : 0x61) + (i % 26));
    } else out += ch;
  }
  return out;
}

/** The message without its "get ₹100 back on your next purchase" lines. */
function withoutOffers(body: string): string {
  if (!rule.nextSpend.test(body) || !rule.reward.test(body)) return body;
  let out = '';
  let start = 0;
  for (const end of all(rule.clauseEnd, body)) {
    const line = body.slice(start, end.index);
    start = end.index! + end[0].length;
    const next = rule.nextSpend.exec(line);
    if (next && rule.reward.test(line)) {
      const verb = rule.rewardVerb.exec(line);
      const from = verb && verb.index < next.index ? verb.index : next.index;
      const before = line.slice(0, from);
      const offer = line.slice(from);
      if (![rule.state, rule.debitRegional, rule.notDebitRegional, rule.unfinished].some(re => re.test(offer))) {
        if ([rule.debit, rule.debitRegional, rule.moved, rule.state].some(re => re.test(before))) out += before + end[0];
        continue;
      }
    }
    out += line + end[0];
  }
  return out.trimStart();
}

/** Without the numbers that are never the amount: helplines, balances, card and reference numbers. */
const forAmount = (text: string): string => [rule.support, rule.balance, rule.maskedDigits, rule.referenceDigits].reduce((t, re) => cut(re, t), text);

const toNumber = (raw: string | undefined): number | null => {
  const n = raw === undefined ? NaN : Number(raw.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};
const numberIn = (m: RegExpMatchArray): number | null => toNumber(m[1] ?? m[2]);

/** The amount written nearest to "debited": limits, rewards and fees have lines of their own. */
function pickAmount(text: string): number | null {
  const found = all(rule.amount, text);
  if (!found.length) return toNumber(rule.amountAfterDebit.exec(text)?.[1]);
  const verbs = all(rule.debit, text);
  if (!verbs.length) return numberIn(found[0]);
  let best = found[0];
  let nearest = Infinity;
  for (const m of found) {
    const from = m.index!;
    const to = from + m[0].length;
    const gap = Math.min(...verbs.map(v => (from >= v.index! + v[0].length ? from - v.index! - v[0].length : v.index! >= to ? v.index! - to : 0)));
    if (gap < nearest) {
      nearest = gap;
      best = m;
    }
  }
  return numberIn(best);
}

const SIGN: Record<string, string> = { $: 'USD', '£': 'GBP', '€': 'EUR' };
function foreignIn(text: string): string | undefined {
  const kinds = new Set(all(rule.amount, forAmount(text)).map(m => {
    const f = rule.foreign.exec(m[0])?.[0].toUpperCase();
    return f ? (SIGN[f] ?? f) : 'INR';
  }));
  if (kinds.size > 1) return 'mixed';
  const one = [...kinds][0];
  return one === 'INR' ? undefined : one;
}

/** Many adverts in one: a link, a call to act, an offer. A card number next to an amount makes it worth asking. */
function looksLikeAdvert(text: string, hasAmount: boolean): boolean {
  if ([rule.promoLink, rule.promoCall, rule.promoOffer].filter(re => re.test(text)).length < 2) return false;
  return !hasAmount || (!rule.last4.test(text) && !rule.upiReference.test(text));
}

function payeeIn(body: string): { shop: string; person: boolean } {
  const text = body.replace(every(rule.link), m => ' '.repeat(m.length)).replace(every(rule.upiBefore), 'via ');
  for (const { re, person } of rule.payees) {
    const raw = re.exec(text)?.[1]?.trim();
    if (!raw || rule.phoneNumber.test(raw) || rule.notShop.test(raw)) continue;
    const name = raw.replace(every(rule.shopTail), '').replace(every(rule.shopLead), '').trim();
    if (!name) continue;
    const behind = rule.gatewayAndShop.exec(name);
    if (behind) {
      const shop = behind[1].trim();
      return { shop: shop && !rule.phoneNumber.test(shop) ? shop : 'Online purchase', person: false };
    }
    return rule.gatewayOnly.test(name) ? { shop: 'Online purchase', person: false } : { shop: name, person: !!person };
  }
  return { shop: isUpi(body) ? 'UPI payment' : '', person: false };
}

const isUpi = (text: string): boolean => rule.upiReference.test(text) || rule.upiWords.test(text) || rule.upiApp.test(text);

/** "HDFCBK" of "VM-HDFCBK-S", and whether a bank sent it. Adverts end in -P, the government in -G. */
function senderOf(from: string): { name?: string; bank: boolean } {
  const m = rule.senderHeader.exec(from.trim().toUpperCase());
  return m ? { name: m[1], bank: m[2] !== 'P' && m[2] !== 'G' && rule.banks.has(m[1]) } : { bank: false };
}

/** Money that went out, or null when the message is not about that. */
export function readPayment(body: string, from: string, at: number): BankPayment | null {
  const text = withoutOffers(plainLetters(body));
  if (rule.chat.test(text) || rule.notDebitRegional.test(text)) return null;
  const status = cut(rule.ifReversed, text);
  if (rule.unfinished.test(status) || rule.notDone.test(status) || rule.otpCode.test(text)) return null;

  const figures = forAmount(text);
  let amount = pickAmount(figures);
  const debit = rule.debit.exec(text);
  if (rule.offerLead.test(text.slice(0, debit?.index ?? text.length).trim()) || rule.recap.test(text)) return null;

  const sure = (!!debit || rule.debitRegional.test(text)) && !!amount && amount > 0;
  if (!sure) {
    if (rule.notAbout.test(text) || looksLikeAdvert(text, !!amount && amount > 0)) return null;
    // Not in the words Dex knows: asked about when an amount moved and a bank or an account is named.
    amount ??= toNumber(rule.bareAmount.exec(figures)?.[0]);
    if (!amount || amount <= 0 || !rule.moved.test(text)) return null;
    if (!rule.businessSender.test(from.trim()) && !rule.bankName.test(from) && !rule.bankName.test(text) && !rule.last4.test(text)) return null;
  }

  const sender = senderOf(from);
  const last4 = rule.last4.exec(text)?.[1];
  const upi = isUpi(text);
  const reference = rule.reference.exec(text)?.[1]?.toUpperCase();
  const foreign = foreignIn(text);
  const same = reference && (upi || (last4 && sender.name))
    ? `${new Date(at).getFullYear()}|${upi ? 'UPI' : `${sender.name}/${last4}`}|${reference}|${foreign ?? 'INR'}|${amount!.toFixed(2)}`
    : undefined;
  return {
    sure,
    amount: amount!,
    foreign,
    several: new Set(all(rule.amount, figures).map(numberIn)).size > 1,
    ...payeeIn(text),
    last4,
    upi,
    traced: !!last4 || rule.upiReference.test(text) || (upi && !!reference),
    bank: sender.bank,
    unclear: rule.notShopping.test(text) || new Set(all(rule.masked, text).map(m => m[1])).size > 1,
    same,
  };
}

/** Money that came in, from a bank Dex knows; null for everything else. */
export function readCredit(body: string, from: string): BankCredit | null {
  const text = withoutOffers(plainLetters(body));
  if (!senderOf(from).bank) return null;
  // "Not you? …" talks about payments that may never have been.
  const main = text.split(rule.footer)[0];
  if (!rule.cameIn.test(main) || rule.notIn.test(main) || rule.otpCode.test(text) || foreignIn(main)) return null;
  const amounts = new Set(all(rule.amount, forAmount(main)).map(numberIn).filter((n): n is number => n !== null));
  const amount = [...amounts][0];
  if (amounts.size !== 1 || amount <= 0) return null;
  const refund = /\b(?:refund(?:ed)?|reversal|reversed)\b/i.test(main);
  return { amount, from: (rule.creditFrom.exec(main)?.[1] ?? (refund ? rule.refundBy.exec(main)?.[1] : undefined))?.trim() ?? '' };
}
