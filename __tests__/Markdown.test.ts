import {
  markdownToPlain,
  markdownToSpeech,
  parseInline,
  parseMarkdown,
  splitThinking,
} from '../src/ui/markdown/parse';

describe('inline', () => {
  test('bold, italic, code, links and citations', () => {
    expect(parseInline('**Price:** ₹79,900 *approx* `INR` [Apple](https://apple.com) [2]')).toEqual([
      { t: 'bold', c: [{ t: 'text', v: 'Price:' }] },
      { t: 'text', v: ' ₹79,900 ' },
      { t: 'italic', c: [{ t: 'text', v: 'approx' }] },
      { t: 'text', v: ' ' },
      { t: 'code', v: 'INR' },
      { t: 'text', v: ' ' },
      { t: 'link', c: [{ t: 'text', v: 'Apple' }], url: 'https://apple.com' },
      { t: 'text', v: ' ' },
      { t: 'cite', n: 2 },
    ]);
  });

  test('leaves maths, snake_case and stray stars alone', () => {
    expect(parseInline('5 * 3 * 2 = 30')).toEqual([{ t: 'text', v: '5 * 3 * 2 = 30' }]);
    expect(parseInline('use file_name_here')).toEqual([{ t: 'text', v: 'use file_name_here' }]);
    expect(parseInline('**not closed')).toEqual([{ t: 'text', v: '**not closed' }]);
  });

  test('bare links lose trailing punctuation', () => {
    expect(parseInline('See https://example.com/a.')).toEqual([
      { t: 'text', v: 'See ' },
      { t: 'link', c: [{ t: 'text', v: 'https://example.com/a' }], url: 'https://example.com/a' },
      { t: 'text', v: '.' },
    ]);
  });
});

describe('blocks', () => {
  test('headings, lists with nesting, code, quote, table', () => {
    const md = [
      '## Plan',
      '1. Book flights',
      '2. Pack',
      '   - charger',
      '   - passport',
      '',
      '```js',
      'const a = 1;',
      '```',
      '> Note this',
      '',
      '| Item | Cost |',
      '|---|---:|',
      '| Stay | ₹9,000 |',
    ].join('\n');
    const blocks = parseMarkdown(md);
    expect(blocks.map(b => b.t)).toEqual(['h', 'list', 'code', 'quote', 'table']);
    const list = blocks[1] as Extract<(typeof blocks)[number], { t: 'list' }>;
    expect(list.ordered).toBe(true);
    expect(list.items).toHaveLength(2);
    expect(list.items[1].map(b => b.t)).toEqual(['p', 'list']);
    const code = blocks[2] as Extract<(typeof blocks)[number], { t: 'code' }>;
    expect(code).toEqual({ t: 'code', lang: 'js', v: 'const a = 1;', open: false });
    const table = blocks[4] as Extract<(typeof blocks)[number], { t: 'table' }>;
    expect(table.align).toEqual(['left', 'right']);
    expect(table.rows).toHaveLength(1);
  });

  test('half-streamed code block stays open', () => {
    const blocks = parseMarkdown('Here:\n```python\nprint(1)');
    expect(blocks[1]).toEqual({ t: 'code', lang: 'python', v: 'print(1)', open: true });
  });

  test('single newlines stay inside one paragraph', () => {
    const blocks = parseMarkdown('Line one\nLine two\n\nNext');
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toEqual({ t: 'p', c: [{ t: 'text', v: 'Line one\nLine two' }] });
  });
});

describe('thinking and plain text', () => {
  test('splits thinking notes from the answer, even mid-stream', () => {
    expect(splitThinking('<think>add 2+2</think>It is **4**.')).toEqual({
      thinking: 'add 2+2',
      thinkingDone: true,
      answer: 'It is **4**.',
    });
    expect(splitThinking('<think>still going')).toEqual({
      thinking: 'still going',
      thinkingDone: false,
      answer: '',
    });
    expect(splitThinking('notes</think>Answer')).toEqual({
      thinking: 'notes',
      thinkingDone: true,
      answer: 'Answer',
    });
  });

  test('copy and read-aloud drop symbols and thinking', () => {
    const reply = '<think>hmm</think>## Result\n- **Gold** is ₹7,200/g [1]\n- See https://x.com';
    expect(markdownToPlain(reply)).toBe('Result\n\n• Gold is ₹7,200/g [1]\n• See https://x.com');
    expect(markdownToSpeech(reply)).toBe('Result\n\n• Gold is ₹7,200/g\n• See a link');
  });
});
