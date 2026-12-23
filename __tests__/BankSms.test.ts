import { readFileSync } from 'fs';
import { join } from 'path';
import { readPayment } from '../src/day/bankSms';
import { guessCategory } from '../src/day/shops';

const AT = new Date(2026, 8, 13).getTime();
const rows = (name: string) =>
  readFileSync(join(__dirname, 'fixtures', name), 'utf8').split('\n').filter(l => l.trim()).map(l => l.split('\t'));

describe('reading a bank SMS', () => {
  // The Spencheck app's own messages (names and numbers made up) and its answers to them.
  it('gives the same answers as Spencheck, for all 247 messages', () => {
    const messages = rows('bankSms.tsv');
    const answers = rows('bankSmsExpected.tsv');
    expect(messages).toHaveLength(247);
    expect(answers).toHaveLength(messages.length);
    const wrong: string[] = [];
    messages.forEach(([from, body], i) => {
      const [verdict, amount = '', shop = '', last4 = '', upi = '', category = ''] = answers[i];
      const p = readPayment(body, from, AT);
      const got = p ? [p.sure ? 'DETECT' : 'REVIEW', p.amount, p.shop, p.last4 ?? '', String(p.upi), guessCategory(p.shop) ?? 'Other'] : ['REJECT', '', '', '', '', ''];
      // With no shop in the message, Spencheck shows the sender in its place.
      const named = shop === from || shop === 'Unknown' ? '' : shop;
      const want = [verdict, amount && Number(amount), named, last4, upi, category];
      if (got.join('|') !== want.join('|')) wrong.push(`${i + 1} [${from}] ${body.slice(0, 90)}\n   want ${want.join(' | ')}\n   got  ${got.join(' | ')}`);
    });
    expect(wrong).toEqual([]);
  });
});

describe('what a shop sells', () => {
  it.each(rows('shopCategories.tsv').filter(r => !r[0].startsWith('#')))('%s: %s', (category, shop) => {
    expect(guessCategory(shop)).toBe(category);
  });
});
