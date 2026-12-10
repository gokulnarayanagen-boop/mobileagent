import { describeQuote, formatPrice, parseChart, parseQuoteRequest, pickSymbol } from '../src/web/Quotes';

describe('price questions', () => {
  test.each([
    ['sensex value', { symbol: '^BSESN', name: 'Sensex' }],
    ["what's nifty today", { symbol: '^NSEI', name: 'Nifty 50' }],
    ['bank nifty', { symbol: '^NSEBANK', name: 'Nifty Bank' }],
    ['dollar to rupee', { symbol: 'INR=X', name: 'US dollar in rupees' }],
    ['dollar rate', { symbol: 'INR=X', name: 'US dollar in rupees' }],
    ['reliance share price', { company: 'reliance' }],
    ['what is the TCS stock price', { company: 'TCS' }],
    ['share price of Infosys', { company: 'Infosys' }],
  ])('%s', (p, want) => {
    expect(parseQuoteRequest(p)).toEqual(want);
  });

  test.each(['today gold rate', 'how to buy stock', 'best share to invest', 'send hi to amma', 'download the file'])(
    'not a price question: %s',
    p => expect(parseQuoteRequest(p)).toBeNull(),
  );
});

describe('reading prices', () => {
  const now = Date.parse('2026-12-10T06:51:00Z'); // 12:21 IST
  const chart = {
    chart: {
      result: [
        {
          meta: {
            symbol: '^BSESN',
            currency: 'INR',
            regularMarketPrice: 84374.28,
            previousClose: 84512.45,
            regularMarketTime: now / 1000 - 60,
            regularMarketDayHigh: 84804.73,
            regularMarketDayLow: 84214.56,
            currentTradingPeriod: { regular: { start: now / 1000 - 3 * 3600, end: now / 1000 + 3 * 3600 } },
          },
        },
      ],
    },
  };

  test('live index, points not rupees, falling in red', () => {
    const q = parseChart(chart, 'Sensex', now)!;
    expect(q).toMatchObject({ name: 'Sensex', price: 84374.28, live: true });
    const d = describeQuote(q);
    expect(d.headline).toBe('84,374.28');
    expect(d.change).toBe('▼ 138.17 (−0.16%) today');
    expect(d.up).toBe(false);
    expect(d.when).toMatch(/^Live · /);
  });

  test('market closed', () => {
    const closed = JSON.parse(JSON.stringify(chart));
    closed.chart.result[0].meta.currentTradingPeriod.regular = { start: now / 1000 - 9 * 3600, end: now / 1000 - 3 * 3600 };
    expect(describeQuote(parseChart(closed, 'Sensex', now)!).when).toMatch(/^Market closed · last at /);
  });

  test('rupees in Indian grouping', () => {
    expect(formatPrice(1234567.891, 'INR')).toBe('₹12,34,567.89');
    expect(formatPrice(1301.8, 'INR')).toBe('₹1,301.80');
    expect(formatPrice(5432.1, 'USD')).toBe('$5,432.10');
  });

  test('Indian listing first', () => {
    expect(
      pickSymbol({
        quotes: [
          { symbol: 'RS', shortname: 'Reliance, Inc.', exchange: 'NYQ', quoteType: 'EQUITY' },
          { symbol: 'RELIANCE.BO', shortname: 'RELIANCE', exchange: 'BSE', quoteType: 'EQUITY' },
          { symbol: 'RELIANCE.NS', longname: 'Reliance Industries Limited', exchange: 'NSI', quoteType: 'EQUITY' },
        ],
      }),
    ).toEqual({ symbol: 'RELIANCE.NS', name: 'Reliance Industries Limited' });
  });
});
