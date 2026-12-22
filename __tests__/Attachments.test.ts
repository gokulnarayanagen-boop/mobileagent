import {
  attachmentContext,
  attachmentMeta,
  defaultAttachmentPrompt,
  describeAttachmentsBasic,
  messageTextWithAttachments,
  partsAbout,
  readAttachment,
} from '../src/attachments/Attachments';
import { modelText, mergeSameRole } from '../src/agent/ContextWindow';
import type { Attachment, ChatMessage } from '../src/types/ui';

const reader = {
  recognizeText: jest.fn(async () => ({ text: 'TOTAL  ₹540 \r\n\n\n\nThank you' })),
  pdfToText: jest.fn(async () => ({ text: 'Page one\nPage two', pages: 12, totalPages: 30 })),
  readTextFile: jest.fn(async () => 'plain notes'),
};

const photo: Attachment = {
  id: 'a1',
  kind: 'image',
  name: 'bill.jpg',
  path: '/data/att/bill.jpg',
  text: 'TOTAL ₹540',
};

describe('Attachments', () => {
  it('reads photos, PDFs and text files', async () => {
    const img = await readAttachment({ kind: 'image', path: '/p.jpg', name: 'p.jpg' }, reader);
    expect(img.text).toBe('TOTAL  ₹540\n\nThank you');
    const pdf = await readAttachment({ kind: 'pdf', path: '/d.pdf', name: 'd.pdf' }, reader);
    expect(pdf.pages).toBe(30);
    const txt = await readAttachment({ kind: 'text', path: '/n.txt', name: 'n.txt' }, reader);
    expect(txt.text).toBe('plain notes');
  });

  it('never throws when reading fails', async () => {
    const bad = { ...reader, recognizeText: jest.fn(async () => { throw new Error('x'); }) };
    const a = await readAttachment({ kind: 'image', path: '/p.jpg', name: 'p.jpg' }, bad);
    expect(a.text).toBe('');
    expect(attachmentMeta(a)).toBe('No words in it');
  });

  it('labels chips', () => {
    expect(attachmentMeta(photo)).toBe('2 words');
    expect(attachmentMeta({ ...photo, kind: 'pdf', pages: 3 })).toBe('3 pages · 2 words');
  });

  it('tells the model what was found, and whether it can see', () => {
    expect(attachmentContext([photo])).toContain('Text found in it:\n"""\nTOTAL ₹540');
    const blank = { ...photo, text: '' };
    expect(attachmentContext([blank])).toMatch(/can't see pictures/);
    expect(attachmentContext([blank], { canSee: true })).toMatch(/You can see it/);
  });

  it('keeps attachment text in later turns', () => {
    const m: ChatMessage = { id: 'u', role: 'user', text: 'how much?', timestamp: 0, attachments: [photo] };
    expect(modelText(m)).toBe('how much?\n[Attached photo "bill.jpg": TOTAL ₹540]');
    expect(messageTextWithAttachments('', [photo])).toBe('[Attached photo "bill.jpg": TOTAL ₹540]');
  });

  it('keeps pictures when merging turns', () => {
    const merged = mergeSameRole([
      { role: 'user', content: 'a' },
      { role: 'user', content: 'b', images: ['/x.jpg'] },
    ]);
    expect(merged).toEqual([{ role: 'user', content: 'a\n\nb', images: ['/x.jpg'] }]);
  });

  it('shows the text in Basic mode', () => {
    const out = describeAttachmentsBasic([photo], '');
    expect(out).toContain('> TOTAL ₹540');
    expect(out).toContain('Load a model');
    expect(defaultAttachmentPrompt([photo])).toBe('What is in this photo?');
  });

  describe('a long text is cut to what is asked', () => {
    const filler = (n: number) => `Paragraph ${n} is about the old temple, the river and the people who live near the river. `.repeat(3).trim();
    const long = ['Nellore is a city in Andhra Pradesh.', ...Array.from({ length: 20 }, (_, n) => filler(n)), 'As of the 2011 census, the city had a population of 505,258.', ...Array.from({ length: 20 }, (_, n) => filler(n + 20))].join('\n');

    it('keeps the start and the part that answers', () => {
      const got = partsAbout(long, 'what is the population', 2000)!;
      expect(got.length).toBeLessThanOrEqual(2000);
      expect(got).toMatch(/^Nellore is a city in Andhra Pradesh\./);
      expect(got).toContain('population of 505,258');
      expect(got).toContain('…');
      const sent = attachmentContext([{ ...photo, kind: 'text', path: '', name: 'The page', text: long }], { ask: 'what is the population' });
      expect(sent).toContain('505,258');
      expect(sent.length).toBeLessThan(3600);
    });

    it('but a summary gets the start and the end', () => {
      expect(partsAbout(long, 'Summarize this page', 2000)).toBeNull();
      expect(partsAbout(long, 'who is the mayor', 2000)).toBeNull();
      expect(attachmentContext([{ ...photo, kind: 'text', path: '', name: 'The page', text: long }], { ask: 'summarize this' })).toContain('more characters cut');
    });

    it('a word that is everywhere still fills the room', () => {
      expect(partsAbout(long, 'tell me about the river', 2000)!.length).toBeGreaterThan(1500);
    });
  });
});
