/**
 * A small Markdown reader for chat replies: headings, bold/italic/strike,
 * inline code, fenced code blocks, lists (one level of nesting), quotes,
 * tables, links, bare URLs and [1]-style source citations. It never throws
 * and copes with half-streamed text (an unclosed ``` becomes an open block).
 */

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'bold'; c: Inline[] }
  | { t: 'italic'; c: Inline[] }
  | { t: 'strike'; c: Inline[] }
  | { t: 'code'; v: string }
  | { t: 'link'; c: Inline[]; url: string }
  | { t: 'cite'; n: number };

export type Block =
  | { t: 'p'; c: Inline[] }
  | { t: 'h'; level: 1 | 2 | 3; c: Inline[] }
  | { t: 'code'; lang: string; v: string; open: boolean }
  | { t: 'quote'; c: Block[] }
  | { t: 'list'; ordered: boolean; start: number; items: Block[][] }
  | { t: 'table'; head: Inline[][]; rows: Inline[][][]; align: Array<'left' | 'center' | 'right'> }
  | { t: 'hr' };

const ESCAPABLE = /[\\`*_~[\]()#>|!-]/;

function findClosing(s: string, mark: string, from: number): number {
  let i = s.indexOf(mark, from);
  while (i > 0 && s[i - 1] === '\\') i = s.indexOf(mark, i + 1);
  return i;
}

export function parseInline(s: string): Inline[] {
  const out: Inline[] = [];
  let buf = '';
  const flush = () => {
    if (buf) {
      out.push({ t: 'text', v: buf });
      buf = '';
    }
  };
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    const prev = i > 0 ? s[i - 1] : ' ';

    if (ch === '\\' && i + 1 < s.length && ESCAPABLE.test(s[i + 1])) {
      buf += s[i + 1];
      i += 2;
      continue;
    }

    if (ch === '`') {
      const end = s.indexOf('`', i + 1);
      if (end > i + 1) {
        flush();
        out.push({ t: 'code', v: s.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    if ((ch === '*' || ch === '_') && s[i + 1] === ch && s[i + 2] && s[i + 2] !== ' ') {
      const mark = ch + ch;
      const end = findClosing(s, mark, i + 2);
      if (end > i + 2 && s[end - 1] !== ' ') {
        flush();
        out.push({ t: 'bold', c: parseInline(s.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }

    if (ch === '~' && s[i + 1] === '~') {
      const end = findClosing(s, '~~', i + 2);
      if (end > i + 2) {
        flush();
        out.push({ t: 'strike', c: parseInline(s.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }

    if ((ch === '*' || ch === '_') && s[i + 1] && s[i + 1] !== ' ' && s[i + 1] !== ch) {
      // "_" inside words (snake_case) is not emphasis; "*" needs a non-space after.
      if (ch === '*' || !/[A-Za-z0-9]/.test(prev)) {
        let end = findClosing(s, ch, i + 1);
        while (
          end > 0 &&
          (s[end - 1] === ' ' || (ch === '_' && /[A-Za-z0-9]/.test(s[end + 1] ?? '')))
        ) {
          end = findClosing(s, ch, end + 1);
        }
        if (end > i + 1 && !s.slice(i + 1, end).includes('\n')) {
          flush();
          out.push({ t: 'italic', c: parseInline(s.slice(i + 1, end)) });
          i = end + 1;
          continue;
        }
      }
    }

    if (ch === '[') {
      const close = s.indexOf(']', i + 1);
      if (close > i + 1 && !s.slice(i + 1, close).includes('\n')) {
        const label = s.slice(i + 1, close);
        if (s[close + 1] === '(') {
          const pe = s.indexOf(')', close + 2);
          const url = pe > 0 ? s.slice(close + 2, pe).trim() : '';
          if (/^(https?:\/\/|mailto:|tel:)\S+$/i.test(url)) {
            flush();
            out.push({ t: 'link', c: parseInline(label), url });
            i = pe + 1;
            continue;
          }
        } else if (/^\d{1,2}$/.test(label)) {
          flush();
          out.push({ t: 'cite', n: Number(label) });
          i = close + 1;
          continue;
        }
      }
    }

    if ((ch === 'h' || ch === 'H') && !/[A-Za-z0-9]/.test(prev)) {
      const m = s.slice(i).match(/^https?:\/\/[^\s<>()[\]]+/i);
      if (m) {
        const url = m[0].replace(/[.,;:!?'"”’]+$/, '');
        flush();
        out.push({ t: 'link', c: [{ t: 'text', v: url }], url });
        i += url.length;
        continue;
      }
    }

    buf += ch;
    i += 1;
  }
  flush();
  return out;
}

const LIST_RE = /^(\s*)([-*+•]|\d{1,3}[.)])\s+(.*)$/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const FENCE_RE = /^\s*(```|~~~)\s*([\w+#.-]*)\s*$/;

function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map(c => c.trim());
}

function isBlockStart(line: string, next?: string): boolean {
  return (
    FENCE_RE.test(line) ||
    /^\s{0,3}#{1,6}\s/.test(line) ||
    /^\s{0,3}>/.test(line) ||
    LIST_RE.test(line) ||
    (line.includes('|') && next !== undefined && TABLE_SEP_RE.test(next))
  );
}

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) {
      blocks.push({ t: 'p', c: parseInline(para.join('\n')) });
      para = [];
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    const fence = line.match(FENCE_RE);
    if (fence) {
      flushPara();
      const body: string[] = [];
      let j = i + 1;
      let closed = false;
      for (; j < lines.length; j += 1) {
        if (/^\s*(```|~~~)\s*$/.test(lines[j])) {
          closed = true;
          break;
        }
        body.push(lines[j]);
      }
      blocks.push({ t: 'code', lang: fence[2] ?? '', v: body.join('\n'), open: !closed });
      i = j;
      continue;
    }

    if (!line.trim()) {
      flushPara();
      continue;
    }

    const h = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) {
      flushPara();
      blocks.push({ t: 'h', level: Math.min(3, h[1].length) as 1 | 2 | 3, c: parseInline(h[2]) });
      continue;
    }

    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flushPara();
      blocks.push({ t: 'hr' });
      continue;
    }

    if (/^\s{0,3}>/.test(line)) {
      flushPara();
      const q: string[] = [];
      let j = i;
      while (j < lines.length && /^\s{0,3}>/.test(lines[j])) {
        q.push(lines[j].replace(/^\s{0,3}>\s?/, ''));
        j += 1;
      }
      blocks.push({ t: 'quote', c: parseMarkdown(q.join('\n')) });
      i = j - 1;
      continue;
    }

    if (line.includes('|') && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1])) {
      flushPara();
      const head = splitRow(line);
      const align = splitRow(lines[i + 1]).map(c =>
        c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : 'left',
      ) as Array<'left' | 'center' | 'right'>;
      const rows: Inline[][][] = [];
      let j = i + 2;
      while (j < lines.length && lines[j].includes('|') && lines[j].trim()) {
        const cells = splitRow(lines[j]);
        rows.push(head.map((_, k) => parseInline(cells[k] ?? '')));
        j += 1;
      }
      blocks.push({ t: 'table', head: head.map(c => parseInline(c)), rows, align });
      i = j - 1;
      continue;
    }

    const li = line.match(LIST_RE);
    if (li) {
      flushPara();
      const baseIndent = li[1].length;
      const ordered = /\d/.test(li[2]);
      const start = ordered ? parseInt(li[2], 10) || 1 : 1;
      const items: string[][] = [];
      let j = i;
      while (j < lines.length) {
        const cur = lines[j];
        const m = cur.match(LIST_RE);
        if (m && m[1].length <= baseIndent + 1) {
          if (/\d/.test(m[2]) !== ordered) break;
          items.push([m[3]]);
          j += 1;
          continue;
        }
        if (!cur.trim()) {
          // A blank line ends the list unless another item of it follows.
          const next = lines[j + 1];
          const nm = next?.match(LIST_RE);
          if (nm && nm[1].length <= baseIndent + 1 && /\d/.test(nm[2]) === ordered) {
            j += 1;
            continue;
          }
          break;
        }
        const indent = cur.match(/^\s*/)![0].length;
        if (indent > baseIndent && items.length > 0) {
          items[items.length - 1].push(cur.slice(Math.min(indent, baseIndent + 2)));
          j += 1;
          continue;
        }
        if (items.length > 0 && !isBlockStart(cur, lines[j + 1])) {
          // Lazy continuation of the last item's text.
          items[items.length - 1].push(cur.trim());
          j += 1;
          continue;
        }
        break;
      }
      blocks.push({
        t: 'list',
        ordered,
        start,
        items: items.map(it => parseMarkdown(it.join('\n'))),
      });
      i = j - 1;
      continue;
    }

    para.push(line.trim());
  }
  flushPara();
  return blocks;
}

/** Splits a reasoning model's <think> notes from its answer. */
export function splitThinking(text: string): {
  thinking: string | null;
  thinkingDone: boolean;
  answer: string;
} {
  const open = text.indexOf('<think>');
  if (open === -1) {
    // Some chat templates open the block themselves, so only </think> shows.
    const close = text.indexOf('</think>');
    if (close >= 0) {
      return {
        thinking: text.slice(0, close).trim() || null,
        thinkingDone: true,
        answer: text.slice(close + 8).trim(),
      };
    }
    return { thinking: null, thinkingDone: true, answer: text };
  }
  const close = text.indexOf('</think>', open);
  const before = text.slice(0, open);
  if (close === -1) {
    return { thinking: text.slice(open + 7).trim(), thinkingDone: false, answer: before.trim() };
  }
  return {
    thinking: text.slice(open + 7, close).trim() || null,
    thinkingDone: true,
    answer: `${before}${text.slice(close + 8)}`.trim(),
  };
}

function inlineToPlain(nodes: Inline[]): string {
  return nodes
    .map(n => {
      switch (n.t) {
        case 'text':
        case 'code':
          return n.v;
        case 'link': {
          const label = inlineToPlain(n.c);
          return label === n.url ? n.url : `${label} (${n.url})`;
        }
        case 'cite':
          return `[${n.n}]`;
        default:
          return inlineToPlain(n.c);
      }
    })
    .join('');
}

function blocksToPlain(blocks: Block[], forSpeech: boolean): string {
  return blocks
    .map(b => {
      switch (b.t) {
        case 'p':
        case 'h':
          return inlineToPlain(b.c);
        case 'code':
          return forSpeech ? 'There is a code block here.' : b.v;
        case 'quote':
          return blocksToPlain(b.c, forSpeech);
        case 'list':
          return b.items
            .map((it, k) => `${b.ordered ? `${b.start + k}.` : '•'} ${blocksToPlain(it, forSpeech)}`)
            .join('\n');
        case 'table':
          return [b.head, ...b.rows].map(r => r.map(c => inlineToPlain(c)).join(' | ')).join('\n');
        case 'hr':
          return '';
      }
      return '';
    })
    .filter(Boolean)
    .join('\n\n');
}

/** Readable text without Markdown symbols or thinking: for Copy. */
export function markdownToPlain(text: string): string {
  return blocksToPlain(parseMarkdown(splitThinking(text).answer), false);
}

/** Text for read-aloud: no symbols, links, citations or code. */
export function markdownToSpeech(text: string): string {
  return blocksToPlain(parseMarkdown(splitThinking(text).answer), true)
    .replace(/\s*\[\d{1,2}\]/g, '')
    .replace(/\s*\(https?:\/\/[^)\s]+\)/g, '')
    .replace(/https?:\/\/\S+/g, 'a link');
}
