/**
 * Photos and documents sent with a message. Everything is read on the phone:
 * ML Kit finds the words in photos and scanned PDFs, text files are read as
 * they are. Only the found text reaches the model (and the picture itself,
 * when a model that can see is loaded).
 */
import type { Attachment } from '../types/ui';
import type { PickedFile } from '../native/Files';

/** Text of one attachment sent with the current message. */
const NOW_CHARS = 3500;
/** Text of attachments from earlier messages (kept shorter). */
export const HISTORY_CHARS = 900;

interface FileReader {
  recognizeText(path: string): Promise<{ text: string }>;
  pdfToText(path: string, maxPages?: number): Promise<{ text: string; pages: number; totalPages: number }>;
  readTextFile(path: string, maxChars?: number): Promise<string>;
}

let counter = 0;

function cleanText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Reads the words out of a picked file. Never throws: no text is fine. */
export async function readAttachment(file: PickedFile, reader: FileReader): Promise<Attachment> {
  counter += 1;
  const base: Attachment = {
    id: `att_${Date.now()}_${counter}`,
    kind: file.kind,
    name: file.name || (file.kind === 'image' ? 'Photo' : 'Document'),
    path: file.path,
    width: file.width,
    height: file.height,
  };
  try {
    if (file.kind === 'image') {
      const { text } = await reader.recognizeText(file.path);
      return { ...base, text: cleanText(text) };
    }
    if (file.kind === 'pdf') {
      const res = await reader.pdfToText(file.path, 12);
      const more = res.totalPages > res.pages ? res.totalPages : undefined;
      return { ...base, text: cleanText(res.text), pages: more ?? res.pages };
    }
    const text = await reader.readTextFile(file.path, 60000);
    return { ...base, text: cleanText(text) };
  } catch {
    return { ...base, text: '' };
  }
}

export function wordCount(text: string | undefined): number {
  const t = (text ?? '').trim();
  return t ? t.split(/\s+/).length : 0;
}

export function kindLabel(a: Attachment): string {
  if (a.kind === 'image') return 'photo';
  if (a.kind === 'pdf') return 'PDF';
  return 'file';
}

/** Short line for a chip: "312 words" / "No words found" / "4 pages". */
export function attachmentMeta(a: Attachment): string {
  const words = wordCount(a.text);
  const pages = a.kind === 'pdf' && a.pages ? `${a.pages} ${a.pages === 1 ? 'page' : 'pages'} · ` : '';
  if (!words) return `${pages}${a.kind === 'image' ? 'No words in it' : 'No text found'}`;
  return `${pages}${words} ${words === 1 ? 'word' : 'words'}`;
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = Math.floor(max * 0.8);
  return `${text.slice(0, head).trimEnd()}\n… (${text.length - max} more characters cut) …\n${text.slice(-(max - head)).trimStart()}`;
}

/** Words that say nothing about what is asked. */
const FILLER = new Set(
  ('what whats when whens where wheres which who whos whom whose why how the and for from with this that these those its your you are was were does did can could should would will ' +
    'has have had much many any some there here about into out over please tell show give need want know get got him her his she they them their our not but all just say says said ' +
    'means mean meaning page text article document file photo picture image summarize summary explain key points simple words translate').split(' '),
);

/** The words of a text, lower-case, without a plural "s". Shorter than three letters are left out. */
export const wordsOf = (t: string): string[] =>
  (t.toLowerCase().replace(/['’]/g, '').match(/[\p{L}\p{N}]{3,}/gu) ?? []).map(w => w.replace(/(?<=\p{L}{3})s$/u, ''));

/** What a question names: its words without the filler. */
export const askedFor = (ask: string): string[] => [...new Set(wordsOf(ask).filter(w => !FILLER.has(w)))];

const PIECE = 420;
/** A long text in pieces of about a paragraph. */
function pieces(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    let rest = line.trim();
    while (rest.length > PIECE) {
      const stop = Math.max(rest.lastIndexOf('. ', PIECE), rest.lastIndexOf('? ', PIECE), rest.lastIndexOf('; ', PIECE));
      const at = stop > PIECE / 3 ? stop + 1 : rest.lastIndexOf(' ', PIECE) > 0 ? rest.lastIndexOf(' ', PIECE) : PIECE;
      out.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    // Short lines belong with the one before.
    const last = out.length - 1;
    if (rest && last >= 0 && out[last].length + rest.length < PIECE) out[last] += `\n${rest}`;
    else if (rest) out.push(rest);
  }
  return out;
}

/**
 * The parts of a long text that a question is about: how it starts, and the
 * pieces that share the rarest words with the question, in their own order.
 * Null when the question names nothing that is in it.
 */
export function partsAbout(text: string, ask: string, max: number): string | null {
  const want = askedFor(ask);
  if (!want.length) return null;
  const all = pieces(text);
  const has = all.map(p => new Set(wordsOf(p)));
  // A word that is on every other line tells less than one that is there once.
  const worth: Array<[string, number]> = [];
  for (const w of want) {
    const n = has.filter(h => h.has(w)).length;
    if (n) worth.push([w, 1 / Math.sqrt(n)]);
  }
  if (!worth.length) return null;
  const figures = /\b(?:how|when|price|cost|total|amount|number|date|time|population|age)\b/i.test(ask);
  const score = has.map((h, i) => worth.reduce((n, [w, v]) => n + (h.has(w) ? v : 0), 0) * (figures && /\d/.test(all[i]) ? 1.3 : 1));
  const best = all.map((_, i) => i).filter(i => score[i] > 0).sort((a, b) => score[b] - score[a] || a - b);
  // Then what follows the best ones, then the rest from the top, while there is room.
  const inTurn = [0, ...best, ...best.slice(0, 3).map(i => i + 1).filter(i => i < all.length), ...all.keys()];
  const keep = new Set<number>();
  let used = 0;
  for (const i of inTurn) {
    if (keep.has(i) || used + all[i].length + 4 > max) continue;
    keep.add(i);
    used += all[i].length + 4;
  }
  const order = [...keep].sort((a, b) => a - b);
  return order.map((i, n) => `${n && i !== order[n - 1] + 1 ? '…\n' : ''}${all[i]}`).join('\n');
}

/**
 * What the model gets told about the attachments of a message.
 * `canSee`: the picture itself is also passed (vision model).
 */
export function attachmentContext(
  atts: Attachment[],
  opts: { maxChars?: number; canSee?: boolean; /** The question: a long text is cut to what it is about. */ ask?: string } = {},
): string {
  if (!atts.length) return '';
  const max = opts.maxChars ?? NOW_CHARS;
  const per = Math.max(300, Math.floor(max / atts.length));
  const parts = atts.map(a => {
    const what = `${kindLabel(a)} "${a.name}"`;
    const text = (a.text ?? '').trim();
    if (!text) {
      if (a.kind === 'image') {
        return opts.canSee
          ? `The user attached a ${what}. You can see it; no printed words were found in it.`
          : `The user attached a ${what}. No words were found in it, and you can't see pictures. Say so if they ask what's in it.`;
      }
      return `The user attached a ${what}, but no text could be read from it.`;
    }
    const fit = text.length > per ? partsAbout(text, opts.ask ?? '', per) ?? clip(text, per) : text;
    // Shared or read off the screen: there is no file to speak of.
    if (!a.path) return `${a.name}:\n"""\n${fit}\n"""`;
    const pages = a.kind === 'pdf' && a.pages ? ` (${a.pages} pages)` : '';
    return `The user attached a ${what}${pages}. Text found in it:\n"""\n${fit}\n"""`;
  });
  return parts.join('\n\n');
}

/** Text of a past message for the model, including what it had attached. */
export function messageTextWithAttachments(text: string, atts: Attachment[] | undefined): string {
  if (!atts?.length) return text;
  const note = atts
    .map(a => {
      const t = (a.text ?? '').replace(/\s+/g, ' ').trim();
      const body = t ? `: ${t.length > HISTORY_CHARS ? `${t.slice(0, HISTORY_CHARS)}…` : t}` : ' (no text)';
      return `[Attached ${kindLabel(a)} "${a.name}"${body}]`;
    })
    .join('\n');
  return text ? `${text}\n${note}` : note;
}

/** Basic mode (no model): show what was found, and what a model would add. */
export function describeAttachmentsBasic(atts: Attachment[], prompt: string): string {
  const lines: string[] = [];
  for (const a of atts) {
    const text = (a.text ?? '').trim();
    if (!text) {
      lines.push(
        a.kind === 'image'
          ? `I couldn't find any words in **${a.name}**.`
          : `I couldn't read any text from **${a.name}**.`,
      );
      continue;
    }
    const shown = text.length > 1500 ? `${text.slice(0, 1500).trimEnd()}…` : text;
    const words = wordCount(text);
    lines.push(
      `Text in **${a.name}** (${words} ${words === 1 ? 'word' : 'words'}):`,
      '',
      ...shown.split('\n').map(l => `> ${l}`),
      '',
    );
  }
  const hasImage = atts.some(a => a.kind === 'image');
  lines.push(
    prompt.trim()
      ? 'To answer questions about it, load a model in **Models**.'
      : 'Load a model in **Models** to summarize it or ask about it.',
  );
  if (hasImage) {
    lines.push('To understand pictures, not just words, use Gemma 3 4B with photo understanding.');
  }
  return lines.join('\n');
}

/** A prompt for an attachment sent without any words. */
export function defaultAttachmentPrompt(atts: Attachment[]): string {
  if (atts.length === 1 && atts[0].kind === 'image') return 'What is in this photo?';
  if (atts.length === 1) return 'Summarize this document.';
  return 'Summarize these.';
}
