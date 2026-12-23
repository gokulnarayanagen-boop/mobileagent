/** A photo of a bill or a payment: how much, where and when. Read on the phone; the user checks it before it counts. */
import { guessCategory, type ExpenseCategory } from './shops';
import { fullDate } from './onDay';
import { itemKind } from './items';
import { midnight } from './spending';

export interface Receipt {
  amount: number | null;
  /** The shop, or who was paid; empty when it isn't clear. */
  shop: string;
  /** Midnight of the day on it; null when none is, or it can't be right. */
  day: number | null;
  category: ExpenseCategory;
  /** It reads like a bill or a payment, not just any photo with a number in it. */
  sure: boolean;
}

interface Figure {
  value: number;
  /** ₹ or Rs in front, or paise: a price rather than a count. */
  price: boolean;
}

/** Numbers that are not money: phones, GST and bill numbers, dates, times, PIN codes, weights. */
const NOT_MONEY =
  /\b(?:ph|phone|mob(?:ile)?|tel|contact|gst(?:in|\s*no)?|fssai|cin|pan|hsn|invoice\s*(?:no|#|number)|inv\s*no|bill\s*(?:no|#|number)|receipt\s*(?:no|#)|order\s*(?:no|id|#)|token|table|kot|txn|transaction\s*id|utr|upi\s*(?:ref|transaction)|ref(?:erence)?\s*(?:no|id)?|rrn|terminal|tid|mid|batch|a\/?c|account|card\s*(?:no|ending)|pin(?:code)?|time|customer\s*(?:no|id|care)|cashier|counter|steward|covers?|pax|vehicle|nozzle)\b/i;

const FIGURE = /(₹|\brs\b\.?|\binr\b)?\s*[-:=]?\s*(?<![\d.,:/-])(\d{1,3}(?:,\d{2,3})+|\d{1,7})(?:([.,])\s?(\d{2}))?(?![\d,]*[\d:/%-])(?!\s?(?:%|kg|gm?s?\b|ml|ltr?s?\b|l\b|pcs?|nos?\b|am\b|pm\b|x\b))/gi;

function figures(line: string): Figure[] {
  const out: Figure[] = [];
  // "1 , 240 . 00" and "2 50.00" as OCR sometimes puts them.
  const text = line.replace(/(\d)\s*([.,])\s+(?=\d{2}\b)/g, '$1$2').replace(/(\d)\s+([.,])(?=\d)/g, '$1$2');
  for (const m of text.matchAll(FIGURE)) {
    const value = Number(m[2].replace(/,/g, '')) + (m[4] ? Number(m[4]) / 100 : 0);
    if (value > 0 && value < 1000000) out.push({ value, price: !!m[1] || !!m[4] });
  }
  return out;
}

/** How surely a line names what was paid in the end. */
function weight(line: string): number {
  if (/\b(?:sub\s*-?\s*total|total\s*(?:qty|quantity|items?|nos?|pcs|savings?|saved|discount|tax|gst|cgst|sgst|mrp)|(?:taxable|tax)\s*(?:value|amount|total)|savings?|you\s+saved|discount|round(?:ed)?\s*off|change|tendered|cash\s+received|balance\s+(?:returned|paid)|points?|opening|previous|avail(?:able)?\.?\s*bal)/i.test(line)) return 0;
  if (/\b(?:grand\s*total|net\s*(?:amount|amt|payable|total|bill)|(?:total\s*)?amount\s*(?:payable|paid|due)|total\s*(?:amount|amt|payable|due|bill|fare|to\s*pay|paid)|bill\s*(?:amount|amt|total|value)|to\s*pay|you\s*paid|paid\s*amount|final\s*(?:amount|total)|invoice\s*(?:total|value|amount)|amount\s*debited)\b/i.test(line)) return 5;
  if (/\bt[o0]ta[l1i]\b/i.test(line)) return 4;
  if (/\b(?:paid|payable|amount|amt)\b/i.test(line)) return 2;
  if (/^\s*(?:cash|upi|card|gpay|phonepe|paytm)\b/i.test(line)) return 1;
  return 0;
}

function amountOf(lines: string[]): { amount: number | null; sure: boolean } {
  let best: { value: number; score: number } | null = null;
  lines.forEach((line, i) => {
    const score = weight(line);
    if (!score) return;
    let found = figures(line.replace(/\bt[o0]ta[l1i]\b\s*\(?\d+\s*(?:items?|qty|nos?|pcs)\)?/i, 'Total '));
    // The amount can stand on the next line, alone.
    if (!found.length && lines[i + 1] && !weight(lines[i + 1]) && /^[^\p{L}]*(?:₹|rs\.?|inr)?[^\p{L}]*$/iu.test(lines[i + 1])) found = figures(lines[i + 1]);
    if (!found.length) return;
    // "Total 3 262.50": the price, which stands last.
    const prices = found.filter(f => f.price);
    const { value } = (prices.length ? prices : found)[(prices.length ? prices : found).length - 1];
    if (!best || score > best.score || (score === best.score && value > best.value)) best = { value, score };
  });
  if (best) return { amount: (best as { value: number }).value, sure: (best as { score: number }).score >= 4 };
  // A payment screen: the one big "₹250".
  const all = lines.filter(l => !NOT_MONEY.test(l) && !fullDate(l) && !/\b(?:savings?|saved|discount|cashback|bal(?:ance)?|won|reward)\b/i.test(l)).flatMap(figures).filter(f => f.price);
  if (!all.length) return { amount: null, sure: false };
  return { amount: Math.max(...all.map(f => f.value)), sure: false };
}

const NOT_A_SHOP =
  /\b(?:tax|invoice|bill|receipt|memo|estimate|quotation|gst(?:in)?|fssai|cin|welcome|thank|visit|phone|ph|mob|mobile|tel|email|www|date|time|table|order|token|duplicate|original|copy|customer|cashier|address|dine\s?in|take\s?away|parcel|kot|particulars?|items?|qty|rate|amount|amt|price|total|road|rd|street|st|nagar|colony|layout|cross|main|floor|near|opp(?:osite)?|beside|behind|dist(?:rict)?|state|pin|india|bangalore|bengaluru|hyderabad|chennai|mumbai|delhi|pune|kolkata|transaction|payment|paid|successful(?:ly)?|completed|success|debited|credited|from|bank|a\/?c|upi|share|done|details|screenshot|home|scan)\b/i;

const nice = (s: string): string => {
  const t = s.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N})]+$/gu, '').replace(/\s+/g, ' ').trim();
  const shout = t === t.toUpperCase();
  const words = shout ? t.toLowerCase().split(' ').map(w => (w.length <= 3 && !/[aeiou]/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(' ') : t;
  return words.slice(0, 40).trim();
};

function shopOf(lines: string[]): string {
  // A payment: "Paid to Sri Balaji Stores", "To: RAVI KUMAR".
  for (let i = 0; i < Math.min(lines.length, 25); i += 1) {
    const m = lines[i].match(/^(?:.*\b(?:paid|sent|payment|transferred|money\s+sent)\s+(?:successfully\s+)?)?to\b\s*[:-]?\s*(.*)$/i);
    if (!m) continue;
    const name = (m[1] || lines[i + 1] || '').replace(/\S+@\S+/g, ' ').replace(/(?:₹|\brs\.?)\s*[\d,.]+.*$/i, ' ').replace(/\+?\d[\d\s-]{7,}/g, ' ').trim();
    if (/\p{L}{3}/u.test(name) && !/^(?:pay|your|the|a|be|bank)\b/i.test(name)) return nice(name);
  }
  const top = lines.slice(0, 8).filter(l => (l.match(/\p{L}/gu) ?? []).length >= 3 && (l.match(/\d/g) ?? []).length <= 3 && !/[@:]|\.com|\.in\b/i.test(l) && l.length <= 45);
  const named = top.filter(l => !NOT_A_SHOP.test(l));
  // A line whose words say what it sells, before the one that only comes first: some bills start with the mall.
  const known = named.slice(0, 4).find(l => guessCategory(l, false));
  // "Kiran Tax Invoice"? "Total Fuels"? Only when nothing better is there.
  const pick = known ?? named[0];
  return pick ? nice(pick) : '';
}

const SIGNS: Array<[RegExp, ExpenseCategory]> = [
  [/\b(?:pharma(?:cy|cies)?|medicals?|medicines?|chemist|druggist|drug\s*lic|hospital|clinic|diagnostics?|lab\s*report|consultation|opd|dr\.)\b/i, 'Health'],
  [/\b(?:petrol|diesel|fuel|nozzle|filling\s+station|petroleum|hpcl|bpcl|iocl|parking|toll|fastag|cab|auto\s+fare|ride|metro)\b/i, 'Transport'],
  [/\b(?:restaurant|cafe|café|dhaba|tiffins?|bakery|bakers|sweets|mess|biryani|dosa|idli|pizza|burger|thali|table\s*no|kot|dine\s?in|juice|hotel\s.*(?:veg|meals)|food\s*court)\b/i, 'Food'],
  [/\b(?:super\s?market|hyper\s?market|kirana|provisions?|grocer(?:y|ies)|vegetables?|dairy|atta|dal|rice)\b/i, 'Groceries'],
  [/\b(?:electricity|kwh|units\s+consumed|broadband|postpaid|water\s+bill|lpg)\b/i, 'Bills'],
  [/\b(?:cinemas?|pvr|inox|multiplex|screen\s*\d|seats?)\b/i, 'Entertainment'],
  [/\b(?:salon|parlou?r|spa|barber|hair)\b/i, 'Personal Care'],
  [/\b(?:garments?|textiles?|fashions?|footwear|mrp|electronics|mobiles?|apparel|sarees?)\b/i, 'Shopping'],
];

/** What a photo of a bill says; the text line by line, names beside their amounts. */
export function readReceipt(text: string, now = Date.now()): Receipt {
  const lines = text.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const { amount, sure } = amountOf(lines);
  const shop = shopOf(lines);
  let day: number | null = null;
  for (const l of lines) {
    // "Valid till", "expiry": of a medicine or an offer, not of the bill.
    if (/\b(?:exp(?:iry|\.)?|valid|mfg|best\s+before|due)\b/i.test(l)) continue;
    const d = fullDate(l);
    if (d && d <= midnight(now) && d > midnight(now, -400)) {
      day = d;
      break;
    }
  }
  const paidTo = /\b(?:paid|sent|transferred)\b.*\bto\b|^to\b/im.test(text);
  const category = guessCategory(shop, false) ?? SIGNS.find(([re]) => re.test(text))?.[1] ?? itemKind(shop)?.kind ?? (paidTo && shop ? guessCategory(shop, true) : null) ?? 'Other';
  const reads = /\b(?:invoice|receipt|cash\s*memo|bill|gst(?:in)?|qty|sub\s*-?\s*total|mrp|payment\s+(?:successful|completed|receipt)|paid\s+to|transaction\s+(?:successful|id)|upi)\b/i.test(text);
  return { amount, shop, day, category, sure: amount !== null && (reads || sure) && (sure || reads) };
}

const BILL = '(?:bill|receipt|invoice|payment|expenses?|amount|purchase|spend(?:ing)?|cash\\s+memo)';
/** "Add this to my spending", "log this bill", "note this receipt": with a photo. */
export function asksToAddBill(prompt: string): boolean {
  const p = prompt.trim().toLowerCase().replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
  return (
    new RegExp(`^(?:please\\s+)?(?:add|log|record|note|save|put|enter|track|count|include)\\s+(?:(?:this|the|that|my|it|a|down)\\s+)*(?:${BILL}\\b)?.{0,12}?(?:\\s*(?:to|in|into|as|on|under)\\s+(?:my\\s+|the\\s+|an?\\s+)*(?:spending|spends?|expenses?|money|expense\\s+(?:list|tracker))|${BILL})(?:\\s+(?:please|today|for\\s+me))?$`).test(p) ||
    /^(?:add|log|record|note|save)\s+(?:this|it|that)$/.test(p) ||
    new RegExp(`^(?:this\\s+(?:is\\s+)?(?:a|my)?\\s*)?(?:bill|receipt|expense)$`).test(p)
  );
}

/** "Scan a bill", "take a photo of the bill and add it": without a photo yet. */
export function asksToScanBill(prompt: string): boolean {
  const p = prompt.trim().toLowerCase().replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
  return /^(?:please\s+)?(?:scan|read|capture|(?:take|click|snap)\s+(?:a\s+)?(?:photo|picture|pic)\s+of|photo\s+of|add\s+(?:a\s+)?(?:photo|picture)\s+of)\s+(?:(?:this|the|my|a)\s+)*(?:bill|receipt|invoice)(?:\s+(?:photo|and\s+(?:add|log|save)\s+(?:it|this).*|to\s+(?:my\s+)?(?:expenses?|spending|money)))?$|^add\s+(?:a\s+|the\s+|this\s+|my\s+)?(?:bill|receipt)(?:\s+(?:photo|by\s+(?:camera|photo)|from\s+(?:the\s+)?camera))?$/.test(p);
}
