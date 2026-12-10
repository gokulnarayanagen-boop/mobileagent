/**
 * Live prices: stock indices (Sensex, Nifty…), company shares, currencies.
 * From Yahoo Finance's public chart feed: no key, no account; only the
 * symbol (e.g. ^BSESN) or the company name is sent.
 */
import { getJson } from './WebSearch';

export interface Quote {
  symbol: string;
  name: string;
  price: number;
  previousClose: number;
  change: number;
  changePct: number;
  currency: string;
  /** When the price is from (ms). */
  time: number;
  dayHigh?: number;
  dayLow?: number;
  /** The market is open right now. */
  live: boolean;
}

const NAMED: Array<[RegExp, string, string]> = [
  [/\bbank\s*nifty\b|\bnifty\s*bank\b/i, '^NSEBANK', 'Nifty Bank'],
  [/\bnifty\s*it\b/i, '^CNXIT', 'Nifty IT'],
  [/\bnifty\s*(?:midcap|mid\s*cap)\b/i, 'NIFTY_MIDCAP_100.NS', 'Nifty Midcap 100'],
  [/\bnifty(?:\s*50)?\b/i, '^NSEI', 'Nifty 50'],
  [/\bsensex\b|\bbse\s*(?:index|30)?\b/i, '^BSESN', 'Sensex'],
  [/\bdow(?:\s*jones)?\b/i, '^DJI', 'Dow Jones'],
  [/\bnasdaq\b/i, '^IXIC', 'Nasdaq'],
  [/\bs\s*&\s*p\s*500\b|\bsp\s*500\b/i, '^GSPC', 'S&P 500'],
  [/\bnikkei\b/i, '^N225', 'Nikkei 225'],
  [/\bftse\b/i, '^FTSE', 'FTSE 100'],
  [/\b(?:dollar|usd)\b.*\b(?:rupee|inr|rate)\b|\b(?:rupee|inr)\b.*\b(?:dollar|usd)\b|\bdollar rate\b/i, 'INR=X', 'US dollar in rupees'],
  [/\b(?:euro|eur)\b.*\b(?:rupee|inr|rate)\b/i, 'EURINR=X', 'Euro in rupees'],
  [/\b(?:pound|gbp)\b.*\b(?:rupee|inr|rate)\b/i, 'GBPINR=X', 'Pound in rupees'],
  [/\b(?:dirham|aed)\b.*\b(?:rupee|inr|rate)\b/i, 'AEDINR=X', 'UAE dirham in rupees'],
  [/\bbitcoin\b|\bbtc\b/i, 'BTC-INR', 'Bitcoin in rupees'],
  [/\bcrude(?:\s*oil)?\b|\bbrent\b/i, 'BZ=F', 'Brent crude (USD a barrel)'],
];

export type QuoteRequest = { symbol: string; name: string } | { company: string };

/** "sensex value", "nifty today", "reliance share price", "dollar rate". */
export function parseQuoteRequest(prompt: string): QuoteRequest | null {
  const p = prompt.trim();
  // Gold and silver in India are quoted per gram in the news, not here.
  if (/\b(gold|silver)\b/i.test(p)) return null;
  for (const [re, symbol, name] of NAMED) {
    if (re.test(p)) return { symbol, name };
  }
  const company = p.match(
    /^(?:what(?:'s| is)\s+(?:the\s+)?)?(?:current\s+|today'?s\s+|live\s+)?(.+?)\s+(?:share|stock)(?:\s+(?:price|value|rate|today|now|live))*\s*\??$/i,
  ) ?? p.match(/^(?:what(?:'s| is)\s+(?:the\s+)?)?(?:share|stock)\s+price\s+of\s+(.+?)\s*\??$/i);
  const name = company?.[1]?.replace(/^(?:the|of)\s+/i, '').trim();
  // "how to buy stock", "best share to invest": questions, not a company.
  if (!name || /\b(how|why|when|buy|sell|invest|should|best|top|market|which|good|meaning|what|in)\b/i.test(name)) {
    return null;
  }
  return name.length > 1 && name.split(/\s+/).length <= 5 ? { company: name } : null;
}

export function parseChart(json: unknown, fallbackName: string, now = Date.now()): Quote | null {
  const j = json as {
    chart?: {
      result?: Array<{
        meta?: {
          symbol?: string;
          shortName?: string;
          longName?: string;
          currency?: string;
          regularMarketPrice?: number;
          previousClose?: number;
          chartPreviousClose?: number;
          regularMarketTime?: number;
          regularMarketDayHigh?: number;
          regularMarketDayLow?: number;
          currentTradingPeriod?: { regular?: { start?: number; end?: number } };
        };
      }>;
    };
  };
  const m = j.chart?.result?.[0]?.meta;
  if (!m || typeof m.regularMarketPrice !== 'number') return null;
  const prev = m.previousClose ?? m.chartPreviousClose ?? m.regularMarketPrice;
  const change = m.regularMarketPrice - prev;
  const period = m.currentTradingPeriod?.regular;
  const nowSec = now / 1000;
  const live = !!period?.start && !!period?.end && nowSec >= period.start && nowSec <= period.end;
  return {
    symbol: m.symbol ?? '',
    name: fallbackName || m.shortName || m.longName || m.symbol || '',
    price: m.regularMarketPrice,
    previousClose: prev,
    change,
    changePct: prev ? (change / prev) * 100 : 0,
    currency: m.currency ?? '',
    time: (m.regularMarketTime ?? nowSec) * 1000,
    dayHigh: m.regularMarketDayHigh,
    dayLow: m.regularMarketDayLow,
    live,
  };
}

/** Indian shares first (NSE, then BSE), then anything that trades. */
export function pickSymbol(json: unknown): { symbol: string; name: string } | null {
  const j = json as { quotes?: Array<{ symbol?: string; shortname?: string; longname?: string; exchange?: string; quoteType?: string }> };
  const list = (j.quotes ?? []).filter(q => q.symbol && (q.quoteType === 'EQUITY' || q.quoteType === 'ETF' || q.quoteType === 'INDEX'));
  const pick =
    list.find(q => q.exchange === 'NSI') ?? list.find(q => q.exchange === 'BSE') ?? list[0];
  return pick?.symbol ? { symbol: pick.symbol, name: pick.longname || pick.shortname || pick.symbol } : null;
}

const BASE = 'https://query1.finance.yahoo.com';

export async function fetchQuote(req: QuoteRequest): Promise<Quote | null> {
  let target: { symbol: string; name: string } | null;
  if ('symbol' in req) {
    target = req;
  } else {
    const found = await getJson(
      `${BASE}/v1/finance/search?q=${encodeURIComponent(req.company)}&quotesCount=6&newsCount=0`,
    );
    target = pickSymbol(found);
  }
  if (!target) return null;
  const json = await getJson(`${BASE}/v8/finance/chart/${encodeURIComponent(target.symbol)}?interval=1m&range=1d`);
  return parseChart(json, target.name);
}

/** 84374.28 → "84,374.28" in Indian grouping for rupees (12,34,567.89). */
export function formatPrice(n: number, currency: string): string {
  const fixed = Math.abs(n).toFixed(2);
  const [int, dec] = fixed.split('.');
  let grouped: string;
  if (currency === 'INR' && int.length > 3) {
    const last3 = int.slice(-3);
    const rest = int.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    grouped = `${rest},${last3}`;
  } else {
    grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  const sign = n < 0 ? '-' : '';
  const symbol = currency === 'INR' ? '₹' : currency === 'USD' ? '$' : '';
  return `${sign}${symbol}${grouped}.${dec}`;
}

function clock(ms: number): string {
  const d = new Date(ms);
  const h = d.getHours();
  return `${h % 12 === 0 ? 12 : h % 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Indices are points, not rupees. */
function isIndex(symbol: string): boolean {
  return symbol.startsWith('^') || /^NIFTY/.test(symbol);
}

export function describeQuote(q: Quote): { headline: string; change: string; when: string; up: boolean } {
  const cur = isIndex(q.symbol) ? '' : q.currency;
  const up = q.change >= 0;
  const arrow = up ? '▲' : '▼';
  const change = `${arrow} ${formatPrice(Math.abs(q.change), cur)} (${up ? '+' : '−'}${Math.abs(q.changePct).toFixed(2)}%) today`;
  const day = new Date(q.time).toDateString() === new Date().toDateString() ? '' : ` on ${new Date(q.time).toDateString().slice(4, 10)}`;
  const when = q.live ? `Live · ${clock(q.time)}` : `Market closed · last at ${clock(q.time)}${day}`;
  return { headline: formatPrice(q.price, cur), change, when, up };
}
