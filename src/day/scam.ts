/**
 * Messages that look fake. The patterns are in assets/scam.json, shared with
 * ScamCheck.kt, which gives the warning when Dex is closed. Change both
 * together: their tests share the same examples.
 */
import rules from '../../android/app/src/main/assets/scam.json';

export type ScamReason = 'arrest' | 'secret' | 'app' | 'newnumber' | 'rush' | 'link' | 'hidden' | 'prize' | 'job' | 'sender' | 'callback';

export interface ScamHit {
  /** "your bank", "a courier"; empty when it does not say. */
  pretends: string;
  reasons: ScamReason[];
  /** The address that does not fit. */
  link: string;
}

const re = (s: string) => new RegExp(s, 'i');
const SIGNALS = Object.fromEntries(Object.entries(rules.signals).map(([k, v]) => [k, re(v)])) as Record<keyof typeof rules.signals, RegExp>;
const CLAIMS = rules.claims.map(([who, pattern]) => [who, re(pattern)] as const);
const MIMIC = re(rules.mimic);
const LINK = /(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,12})(?=[/:?\s.,)]|$)(?:\/\S*)?/gi;
const FILE = /\.(?:pdf|jpe?g|png|docx?|xlsx?|txt|mp[34]|zip)$/i;
const isUnder = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

/** Web addresses in a text: "bank-kyc.example", "https://bit.ly/x". */
export function hosts(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(LINK)) {
    if (!m[0].includes('//')) {
      // A file name, an email address, or "ready.Call me" without a space.
      if (FILE.test(m[1]) || /[a-z0-9._%+-]@$/i.test(text.slice(0, m.index)) || /^[a-z]+\.[A-Z]/.test(m[1])) continue;
    }
    out.push(m[1].toLowerCase());
  }
  return out;
}

/** "AX-HDFCBK": a company's own sender name, not a phone number. */
export const isCompany = (from: string): boolean => /^[A-Z]{2}-?[A-Z0-9]{3,9}(?:-[A-Z])?$/.test(from.trim());
const isNumber = (from: string): boolean => !/\p{L}/u.test(from) && from.replace(/\D/g, '').length >= 10;

/** `known`: in the contacts. Null when nothing is wrong with it. */
export function checkScam(from: string, known: boolean, text: string): ScamHit | null {
  const has = (name: keyof typeof SIGNALS) => SIGNALS[name].test(text);
  const rush = has('rush');
  const secret = has('secret') && !has('secretNot');
  const prize = has('prize');
  const app = has('app');
  const job = has('job');
  const arrest = has('arrest');
  const callback = has('callback');
  const money = has('money');
  const newNumber = has('newnumber') && money;
  const links = hosts(text);
  const bad = links.find(h => !rules.official.some(d => isUnder(h, d)));
  const hidden = !!bad && rules.short.some(d => isUnder(bad, d));
  const odd = !!bad && (hidden || rules.oddEndings.includes(bad.slice(bad.lastIndexOf('.') + 1)) || MIMIC.test(bad));
  const pretends = CLAIMS.find(([, pattern]) => pattern.test(text))?.[0] ?? '';
  const claim = !!pretends;
  const on = (yes: boolean, points: number) => (yes ? points : 0);

  const points = known
    ? // Even a friend's number can be in someone else's hands.
      on(secret || app, 3)
    : isCompany(from)
      ? on(odd && (secret || prize || rush), 3)
      : on(secret, 3) + on(app, 3) + on(arrest, 3) + on(newNumber, 3) +
        on(claim && rush, 2) + on(claim && !!bad, 3) + on(claim && callback && rush, 1) +
        on(odd, 2) + on(rush && !!bad, 1) +
        on(prize, 2) + on(prize && (!!bad || callback || money), 1) +
        on(job, 2) + on(job && (links.length > 0 || callback || /\b(?:whatsapp|telegram)\b/i.test(text)), 1);
  if (points < 3) return null;
  const reasons: ScamReason[] = [];
  if (arrest) reasons.push('arrest');
  if (secret) reasons.push('secret');
  if (app) reasons.push('app');
  if (newNumber) reasons.push('newnumber');
  if (rush) reasons.push('rush');
  if (bad) reasons.push(hidden ? 'hidden' : 'link');
  if (prize) reasons.push('prize');
  if (job) reasons.push('job');
  if (claim && !known && isNumber(from)) reasons.push('sender');
  if (callback && claim) reasons.push('callback');
  return { pretends, reasons: reasons.slice(0, 3), link: bad ?? '' };
}

/** What each reason says, for the person reading it. */
export function reasonText(reason: ScamReason, hit: Pick<ScamHit, 'pretends'>, before = 0): { title: string; why: string } {
  const who = hit.pretends || 'them';
  const own = who === 'your bank' ? 'your bank’s' : hit.pretends ? `${who}’s` : 'theirs';
  switch (reason) {
    case 'rush': return { title: 'It rushes you', why: 'So you act before you think.' };
    case 'link': return { title: hit.pretends ? `The link is not ${own}` : 'The link goes somewhere odd', why: 'The address does not match.' };
    case 'hidden': return { title: 'The link hides where it goes', why: 'Real companies show their own address.' };
    case 'sender': return before
      ? { title: 'The sender is new', why: `${who.charAt(0).toUpperCase()}${who.slice(1)}’s last ${before} messages came from somewhere else.` }
      : { title: 'It came from an ordinary phone number', why: 'Companies write from a name, like AX-HDFCBK.' };
    case 'secret': return { title: 'It asks for a secret code', why: 'Nobody honest needs your OTP or PIN.' };
    case 'prize': return { title: 'You never entered this', why: 'A prize that costs you something is not a prize.' };
    case 'app': return { title: 'It wants you to install something', why: 'That app would let them see and use your phone.' };
    case 'job': return { title: 'Easy money for little work', why: 'They pay a little first, then ask for yours.' };
    case 'arrest': return { title: 'Police do not write like this', why: 'There is no digital arrest. Nobody is coming.' };
    case 'newnumber': return { title: 'Anyone can say it is a new number', why: 'Call the number you already have for them.' };
    case 'callback': return { title: 'It wants you to call them', why: 'Use the number on your card or your bill.' };
  }
}

/** The big sentence on top. */
export function scamHeadline(hit: ScamHit): string {
  if (hit.reasons.includes('secret')) return 'Do not share that code.\nIt is a trick.';
  if (hit.reasons.includes('app')) return 'Do not install that.\nIt is a trick.';
  if (hit.reasons.includes('arrest')) return 'Do not answer that.\nNobody is coming.';
  const first = hit.link ? 'Do not tap that link.' : hit.reasons.includes('newnumber') ? 'Do not send money yet.' : 'Do not answer that.';
  return `${first}\n${hit.pretends ? `It is not ${hit.pretends}.` : 'It looks fake.'}`;
}

/** The parts of the text behind each reason, for marking them. */
export function scamParts(text: string, hit: ScamHit): Array<{ text: string; reason?: number }> {
  const spans: Array<{ from: number; to: number; reason: number }> = [];
  hit.reasons.forEach((r, i) => {
    let from = -1;
    let len = 0;
    if (r === 'link' || r === 'hidden') {
      from = text.toLowerCase().indexOf(hit.link);
      len = hit.link.length;
    } else if (r !== 'sender') {
      const m = text.match(SIGNALS[r]);
      from = m?.index ?? -1;
      len = m?.[0].length ?? 0;
    }
    if (from >= 0 && !spans.some(s => from < s.to && from + len > s.from)) spans.push({ from, to: from + len, reason: i });
  });
  spans.sort((a, b) => a.from - b.from);
  const out: Array<{ text: string; reason?: number }> = [];
  let at = 0;
  for (const s of spans) {
    if (s.from > at) out.push({ text: text.slice(at, s.from) });
    out.push({ text: text.slice(s.from, s.to), reason: s.reason });
    at = s.to;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}
