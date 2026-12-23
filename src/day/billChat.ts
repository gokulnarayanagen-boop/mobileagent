/** A bill from a photo: what Dex read, in boxes to put right, and counted only after a tap on Add. */
import type { A2UIComponentNode, A2UIMessage } from '../a2ui/types';
import { digits } from '../agent/Numbers';
import type { RouteKit } from '../agent/routeKit';
import { ExpenseExclusions, ManualExpenses } from '../agent/ExpenseExclusions';
import type { ParsedTransaction } from '../agent/OtpAndExpenses';
import type { Attachment } from '../types/ui';
import { DayStore, type Day } from './DayStore';
import { dayWords } from './onDay';
import { kindToSave } from './ownKinds';
import { readReceipt, type Receipt } from './receipt';
import { CATEGORIES, type ExpenseCategory } from './shops';
import { midnight, rupees, shopName } from './spending';

const FIRST: ExpenseCategory[] = ['Food', 'Groceries', 'Transport', 'Shopping', 'Bills', 'Health', 'Other'];

/** The bank told about this payment too: adding the bill would count it twice. */
export function seenAlready(amount: number, day: number, data: Pick<Day, 'week' | 'month' | 'check'> = DayStore.get()): ParsedTransaction | null {
  const near = (t: ParsedTransaction) => Math.abs(t.amount - amount) < 1 && Math.abs(midnight(t.timestamp) - day) <= 86400000;
  const counted = [...data.week, ...data.month].flatMap(d => d.items);
  return counted.find(near) ?? data.check.find(near) ?? null;
}

export function sayTwice(t: ParsedTransaction, now = Date.now()): string {
  const when = dayWords(midnight(t.timestamp), now);
  return t.id.startsWith('manual_')
    ? `${rupees(t.amount)} for ${shopName(t.merchant)} is in your spending already, from ${when}.`
    : `Your bank messages show ${rupees(t.amount)} to ${shopName(t.merchant)} ${when} already. Adding this may count it twice.`;
}

export function buildBillSurface(surfaceId: string, bill: Receipt, now = Date.now()): A2UIMessage[] {
  const day = bill.day ?? midnight(now);
  const kinds = [bill.category, ...FIRST.filter(k => k !== bill.category)];
  const twice = bill.amount ? seenAlready(bill.amount, day) : null;
  const nodes: A2UIComponentNode[] = [
    { id: 'root', component: 'Card', tone: 'warning', children: ['title', 'amount', 'shop', 'kind', 'day', ...(twice ? ['twice'] : []), 'btns'] },
    { id: 'title', component: 'Text', variant: 'title', text: 'Add to your spending' },
    { id: 'amount', component: 'TextField', label: 'Amount', placeholder: 'How much, in rupees', keyboardType: 'number', bindPath: '/bill/amount' },
    { id: 'shop', component: 'TextField', label: 'Where or what for', placeholder: 'Shop, or what it was', bindPath: '/bill/shop' },
    { id: 'kind', component: 'ChipGroup', label: 'Kind', options: kinds, bindPath: '/bill/kind' },
    { id: 'day', component: 'Text', variant: 'caption', tone: 'secondary', text: bill.day === null ? 'No date found on it, so it counts today.' : `Dated ${dayWords(bill.day, now)}.` },
    { id: 'twice', component: 'Text', variant: 'body', tone: 'warning', text: twice ? sayTwice(twice, now) : '' },
    { id: 'btns', component: 'Row', gap: 8, children: ['no', 'yes'] },
    { id: 'no', component: 'Button', label: 'Don’t add', variant: 'ghost', flex: true, action: { name: 'bill_drop', payload: {} } },
    {
      id: 'yes', component: 'Button', label: twice ? 'Add anyway' : 'Add', variant: 'primary', flex: true,
      action: { name: 'bill_add', payload: { amount: '@path:/bill/amount', shop: '@path:/bill/shop', kind: '@path:/bill/kind', day, guessed: bill.category } },
    },
  ];
  return [
    { createSurface: { surfaceId, rootId: 'root' } },
    { updateDataModel: { surfaceId, path: '/', value: { bill: { amount: bill.amount ? String(bill.amount) : '', shop: bill.shop, kind: bill.category } } } },
    { updateComponents: { surfaceId, rootId: 'root', components: nodes } },
  ];
}

function doneSurface(surfaceId: string, title: string, sub: string, undo?: string): A2UIMessage[] {
  return [
    { createSurface: { surfaceId, rootId: 'root' } },
    { updateDataModel: { surfaceId, path: '/', value: {} } },
    {
      updateComponents: {
        surfaceId,
        rootId: 'root',
        components: [
          { id: 'root', component: 'Card', children: ['row'] },
          { id: 'row', component: 'ListItem', icon: 'MONEY', title, subtitle: sub, subtitleTone: 'muted', ...(undo ? { actionLabel: 'Undo', action: { name: 'bill_undo', payload: { id: undo } } } : { done: true }) },
        ],
      },
    },
  ];
}

/** "1,240.50", "₹1240", "two hundred" → a number; null when it is none. */
export function amountTyped(text: string): number | null {
  const m = digits(text).replace(/(\d),(?=\d{2,3}(?!\d))/g, '$1').match(/^\D{0,5}(\d{1,7}(?:\.\d{1,2})?)\D{0,8}$/);
  const n = m ? Number(m[1]) : 0;
  return n > 0 ? n : null;
}

/** Counts it, on the day of the bill. */
export async function addBill(input: { amount: number; shop: string; kind: ExpenseCategory; day: number }, now = Date.now()): Promise<ParsedTransaction> {
  // Another day: at noon, so it stays on that day.
  const at = input.day === midnight(now) ? now : input.day + 12 * 3600000;
  const tx = await ManualExpenses.add({ amount: input.amount, note: input.shop.trim() || 'Bill', category: input.kind }, at);
  // The kind is what the card said: no guessing over it.
  await ManualExpenses.setCategory(tx.id, input.kind);
  DayStore.refresh().catch(() => undefined);
  return tx;
}

/** The buttons of the card; a text when something has to be put right first. */
export async function billAction(name: string, context: Record<string, unknown>, surfaceId: string, now = Date.now()): Promise<A2UIMessage[] | string> {
  if (name === 'bill_drop') return doneSurface(surfaceId, 'Not added', 'Your spending stays as it was');
  if (name === 'bill_undo') {
    await ExpenseExclusions.exclude(String(context.id ?? ''));
    DayStore.refresh().catch(() => undefined);
    return doneSurface(surfaceId, 'Taken out again', 'It is no longer counted');
  }
  const amount = amountTyped(String(context.amount ?? ''));
  if (!amount) return 'Write how much it was, in numbers.';
  const said = String(context.kind ?? '') as ExpenseCategory;
  const kind = CATEGORIES.includes(said) ? said : 'Other';
  const shop = String(context.shop ?? '').trim();
  const day = Number(context.day) || midnight(now);
  const tx = await addBill({ amount, shop, kind: kind === 'Other' && shop ? kindToSave(shop) : kind, day }, now);
  return doneSurface(surfaceId, `${rupees(amount)} · ${shopName(tx.merchant)}`, `Added: ${tx.category}, ${dayWords(day, now)}`, tx.id);
}

/** True when it was answered. `asked`: they said to add it; otherwise only a clear bill counts. */
export async function answerBills(atts: Attachment[], asked: boolean, readRows: (path: string) => Promise<string>, kit: RouteKit, now = Date.now()): Promise<boolean> {
  const papers = atts.filter(a => a.kind !== 'text');
  if (!papers.length || (!asked && (papers.length > 1 || !readReceipt(papers[0].text ?? '', now).sure))) return false;
  const bills: Receipt[] = [];
  for (const a of papers) {
    // Read once more, line by line: the names have to stand beside their amounts.
    const rows = await readRows(a.path).catch(() => a.text ?? '');
    if (kit.cancelled()) return true;
    bills.push(readReceipt(rows || a.text || '', now));
  }
  if (!asked && !bills[0].amount) return false;
  kit.say(asked ? sayBills(bills) : `This looks like a bill. ${sayBills(bills)}`);
  for (const b of bills) kit.card(id => buildBillSurface(id, b, now));
  if (!asked) kit.chips(['What does it say?']);
  return true;
}

export function sayBills(bills: Receipt[]): string {
  if (bills.length > 1) return `I read ${bills.length} bills. Check each amount, then tap **Add**.`;
  const [b] = bills;
  if (!b.amount) return 'I couldn’t read an amount in it. Write it on the card, then tap **Add**.';
  return `**${rupees(b.amount)}**${b.shop ? ` at ${b.shop}` : ''}. Check it, then tap **Add** to count it.`;
}

/** The camera, and then the card. */
export async function scanBill(scan: () => Promise<string | null>, kit: RouteKit, now = Date.now()): Promise<void> {
  const rows = await scan().catch(() => undefined);
  if (rows === undefined) {
    kit.say('I couldn’t open the camera. You can also attach a photo of the bill with the + button and say “add this to my spending”.');
    return;
  }
  if (rows === null) {
    kit.say('Okay, no photo taken.');
    return;
  }
  const bill = readReceipt(rows, now);
  kit.say(sayBills([bill]));
  kit.card(id => buildBillSurface(id, bill, now));
}
