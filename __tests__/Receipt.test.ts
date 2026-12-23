import { asksToAddBill, asksToScanBill, readReceipt } from '../src/day/receipt';
import { fullDate } from '../src/day/onDay';

const NOW = new Date(2026, 11, 23, 14, 0).getTime();
const on = (y: number, m: number, d: number) => new Date(y, m - 1, d).getTime();
const read = (...lines: string[]) => readReceipt(lines.join('\n'), NOW);

test('a restaurant bill', () => {
  expect(read(
    'SRI UDUPI VEG RESTAURANT', 'No 12, 80 Feet Road, Indiranagar', 'Bengaluru 560038  Ph: 080 25201234', 'GSTIN: 29ABCDE1234F1Z5', 'TAX INVOICE',
    'Bill No: 4521  Date: 22/12/2026  Time: 20:41', 'Table: 7  Covers: 2', 'Item  Qty  Rate  Amount', 'Masala Dosa  2  90.00  180.00', 'Filter Coffee  2  35.00  70.00',
    'Sub Total  250.00', 'CGST 2.5%  6.25', 'SGST 2.5%  6.25', 'Round Off  0.50', 'Grand Total  ₹263.00', 'Thank you, visit again',
  )).toEqual({ amount: 263, shop: 'SRI Udupi Veg Restaurant'.replace('SRI', 'Sri'), day: on(2026, 12, 22), category: 'Food', sure: true });
});

test('a supermarket bill, with a count and savings', () => {
  const r = read('MORE SUPERMARKET', 'CIN: L52100', 'Date 20-Dec-26 18:05', 'AASHIRVAAD ATTA 5KG  1  285.00  285.00', 'AMUL TAAZA 1L  2  72.00  144.00', 'Total Items: 3', 'Total Qty: 3', 'Total  3  429.00', 'You Saved  Rs. 512.00', 'Cash  500.00', 'Change  71.00');
  expect(r).toMatchObject({ amount: 429, day: on(2026, 12, 20), category: 'Groceries', sure: true });
});

test('petrol, with the amount under its name', () => {
  expect(read('INDIAN OIL', 'Sai Filling Station', 'Nozzle No: 3', 'Product: Petrol', 'Rate  102.86', 'Volume  4.86 L', 'Amount', 'Rs. 500.00', '23/12/2026 09:12')).toMatchObject({ amount: 500, category: 'Transport', day: on(2026, 12, 23) });
});

test('a UPI payment screen', () => {
  expect(read('9:41', 'Payment successful', '₹250', 'Paid to', 'Sri Balaji Stores', 'balajistores@ybl', '22 Dec 2026, 7:15 pm', 'UPI transaction ID', '435612345678')).toMatchObject({ amount: 250, shop: 'Sri Balaji Stores', day: on(2026, 12, 22), sure: true });
  expect(read('To RAVI KUMAR', '₹1,500.00', 'Completed', '21 Dec 2026, 10:02 am', 'UPI transaction ID', '4356123')).toMatchObject({ amount: 1500, shop: 'Ravi Kumar', category: 'Friends & Family', sure: true });
});

test('a chemist: the medicine’s expiry is not the date of the bill', () => {
  expect(read('APOLLO PHARMACY', 'Dolo 650  Batch D123  Exp 08/09/2026  30.50', 'Net Amount  61.00', 'Date: 19.12.2026')).toMatchObject({ amount: 61, category: 'Health', day: on(2026, 12, 19) });
});

test('large amounts and split numbers', () => {
  expect(read('Kiran Electronics', 'Invoice', 'Total Amount Payable  Rs 1,24,999.00').amount).toBe(124999);
  expect(read('Cafe', 'Total  1,240 . 50').amount).toBe(1240.5);
  expect(read('Hotel', 'T0TAL  340').amount).toBe(340);
});

test('not a bill', () => {
  expect(read('Happy birthday Asha', '25 December')).toMatchObject({ amount: null, sure: false });
  expect(read('Platform 4', 'Train 12627 leaves 19:20')).toMatchObject({ sure: false });
  expect(read('')).toMatchObject({ amount: null, shop: '', day: null });
});

test('dates on paper', () => {
  expect(['22/12/2026', 'Dt. 22.12.26', '22-Dec-2026 7pm', 'Dec 22, 2026', '2026-12-22T10:00', '12/22/2026'].map(fullDate)).toEqual(Array(6).fill(on(2026, 12, 22)));
  expect(['080-2520-1234', '12.50', '192.168.1.1', '22 December', '31/02/2026'].map(fullDate)).toEqual([null, null, null, null, null]);
});

test('asked for', () => {
  for (const p of ['add this to my spending', 'Add this bill', 'add this', 'log this receipt', 'add it to expenses', 'note this expense', 'add this bill to my expenses please', 'save this payment', 'put this in my spending', 'bill']) expect([p, asksToAddBill(p)]).toEqual([p, true]);
  for (const p of ['what is in this photo', 'add a caption', 'translate this bill', 'add this to my to-do list', 'how much is the bill', 'add this number to contacts', 'save this photo']) expect([p, asksToAddBill(p)]).toEqual([p, false]);
  for (const p of ['scan a bill', 'scan this receipt', 'take a photo of the bill and add it', 'add a bill', 'add bill photo']) expect([p, asksToScanBill(p)]).toEqual([p, true]);
  for (const p of ['scan the QR code', 'pay the bill', 'show my bills', 'take a photo', 'add 50 for tea']) expect([p, asksToScanBill(p)]).toEqual([p, false]);
});
