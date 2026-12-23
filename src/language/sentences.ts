/** Cuts a reply into the pieces that are put into another language one by one. */

export interface Piece {
  /** Bullets, numbers, headings: kept as they are, in front. */
  lead: string;
  text: string;
  /** What follows it: a space, a new line. */
  gap: string;
  /** Nothing more is coming for it. */
  whole: boolean;
}

const LEAD = /^\s*(?:(?:[-*•✓]|\d{1,2}[.)]|#{1,4}|>|📞|🔑|🗺️|🎵|⏸)\s+)*/u;
/** "Rs.", "a.m.", "7.30": a dot that ends nothing. */
const NOT_END = /(?:\b(?:Dr|Mr|Mrs|Ms|St|Rs|vs|etc|No|approx|e\.g|i\.e|a\.m|p\.m)|(?:^|\s)[A-Z]|\d)\.$/i;

export function pieces(text: string, done: boolean): Piece[] {
  const out: Piece[] = [];
  const lines = text.split('\n');
  let code = false;
  lines.forEach((line, n) => {
    const last = n === lines.length - 1;
    const end = last ? '' : '\n';
    if (/^\s*```/.test(line)) code = !code;
    if (code || /^\s*```/.test(line) || !line.trim() || /^\s*\|/.test(line)) {
      out.push({ lead: line, text: '', gap: end, whole: true });
      return;
    }
    let lead = line.match(LEAD)?.[0] ?? '';
    const body = line.slice(lead.length);
    let from = 0;
    for (let i = 0; i < body.length; i += 1) {
      if (!/[.!?]/.test(body[i])) continue;
      // The quote or star that closes the sentence belongs to it.
      let to = i + 1;
      while (/["”’*)]/.test(body[to] ?? '')) to += 1;
      if (to < body.length && !/\s/.test(body[to])) continue;
      if (body[i] === '.' && to === i + 1 && to < body.length && NOT_END.test(body.slice(from, to))) continue;
      // Inside “…”: what someone said, in one piece.
      const open = (body.slice(from, to).match(/“/g) ?? []).length > (body.slice(from, to).match(/”/g) ?? []).length;
      if (open) continue;
      const space = body.slice(to).match(/^\s+/)?.[0] ?? '';
      const ended = to < body.length || !last || done;
      out.push({ lead, text: body.slice(from, to), gap: to + space.length >= body.length ? space + end : space, whole: ended });
      lead = '';
      from = to + space.length;
      i = from - 1;
    }
    if (from < body.length) out.push({ lead, text: body.slice(from), gap: end, whole: !last || done });
    else if (from === 0) out.push({ lead, text: '', gap: end, whole: true });
  });
  return out;
}
