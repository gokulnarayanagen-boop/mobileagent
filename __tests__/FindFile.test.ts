/** "Find my resume pdf": what is meant, which file it is, and what Dex says and shows. */
import { tidyRequest } from '../src/agent/Normalize';
import { buildFileAccessSurface, buildFilesSurface, dateLabel, sizeLabel } from '../src/files/fileCard';
import { ANY_FILE, argsFromAsk, askFromArgs, parseFindFile } from '../src/files/findFile';
import { extOf, placeLabel, rank, sayFound, searchFiles, wordsToLookFor, withoutCopies, type FileQuery, type PhoneFile } from '../src/files/searchFiles';

const NOW = new Date(2026, 11, 23, 12, 0).getTime();
const DAY = 86400000;
const D = '/storage/emulated/0/Download/';
const W = '/storage/emulated/0/Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Documents/';
const file = (path: string, daysAgo: number, size = 200_000): PhoneFile => ({ path, name: path.slice(path.lastIndexOf('/') + 1), size, modified: NOW - daysAgo * DAY });

const PHONE: PhoneFile[] = [
  file(`${D}Asha_Resume_2024.pdf`, 300, 240_000),
  file(`${D}MyResumeFinal.pdf`, 12, 260_000),
  file(`${W}MyResumeFinal (1).pdf`, 13, 260_000),
  file(`${W}Sent/Asha CV.docx`, 40),
  file(`${D}EAadhaar_0123xxxx.pdf`, 90),
  file(`${D}recvd_items.pdf`, 3),
  file(`${D}Payslip_Mar_2026.pdf`, 260),
  file(`${D}Payslip_Apr_2026.pdf`, 230),
  file(`${D}10th marks memo.jpg`, 500),
  file(`${D}SBI_Statement_Nov.pdf`, 25),
  file(`${W}Physics unit 3 notes.pdf`, 1),
  file(`${W}Ravi_project_report.pdf`, 6),
  file('/storage/emulated/0/Documents/Goa trip plan.xlsx', 70),
  file('/storage/emulated/0/Pictures/resume photo.jpg', 2),
  file(`${D}song.mp3`, 1),
];
const look = async (q: FileQuery) =>
  PHONE.filter(f => {
    const flat = f.name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    return q.exts.includes(extOf(f.name)) && (!q.words.length || q.words.some(w => flat.includes(w))) && (!q.since || f.modified >= q.since) && (!q.until || f.modified < q.until);
  });
const find = async (said: string) => {
  const ask = parseFindFile(tidyRequest(said), NOW);
  if (!ask) throw new Error(`not understood: ${said}`);
  // The way it goes in the app: through the tool's plain arguments.
  const r = await searchFiles(askFromArgs(argsFromAsk(ask), NOW), look);
  return { how: r.how, names: r.files.map(f => f.name), text: sayFound(r) };
};

describe('what is a request for a file', () => {
  test.each([
    'find resume pdf in my mobile', 'find my resume', 'search for resume in my phone', 'where is my resume pdf', 'open resume pdf', 'open my resume', 'show my downloads',
    'find files named resume', 'check my mobile for resume', 'find the pdf Ravi sent me', 'hey dex can you please find my aadhaar card pdf in my phone', 'show my pan card',
    'where did i save my marksheet', 'do i have any pdf about physics', 'latest pdf', 'what did i download today', 'show pdfs i downloaded yesterday', 'i need my hall ticket',
    'resume pdf', "i can't find my 10th certificate", 'find word document project report', 'list all pdf files', 'find my cv', 'is there any file called agreement',
    'find resume in pdf format', 'find form 16', 'any pdf in my phone', 'read my resume', 'search resume in mobile', 'find ppt on machine learning',
  ])('%s', said => {
    expect(parseFindFile(tidyRequest(said), NOW)?.sure).toBe(true);
  });

  test.each([
    'find my phone', 'where is my phone', 'find my keys', "find Ravi's number", 'find restaurants near me', 'find messages from Ravi', 'find resume templates online', 'how to make a resume',
    'write a resume for me', 'make a resume pdf', 'convert pdf to word', 'what is a pdf', 'open whatsapp', 'open google docs', 'open adobe pdf reader app', 'find photos of goa', 'show my photos',
    'find the email with the invoice', 'send my resume to Ravi', 'delete resume pdf', 'search for shoes in amazon', 'find the otp', 'show my expenses', 'show my bills', 'check my messages',
    'check my phone battery', 'check my phone for viruses', 'find song hello in my phone', 'remind me to send resume', 'i need a resume', 'resume the song', 'resume', 'open my notes',
    'show my plans', 'find the report card format', 'what documents are needed for passport', 'show documents needed for visa', 'find certificate courses', 'is there any message from amma',
  ])('not: %s', said => {
    expect(parseFindFile(tidyRequest(said), NOW)).toBeNull();
  });

  test.each(['find goa trip in my phone', 'find my train ticket', 'find the prescription'])('only if such a file is there: %s', said => {
    expect(parseFindFile(said, NOW)).toMatchObject({ sure: false });
  });

  test('type, folder, time and sender', () => {
    expect(parseFindFile('find resume in whatsapp documents', NOW)).toMatchObject({ label: 'resume', place: 'whatsapp', type: null });
    expect(parseFindFile('find the resume Ravi Kumar sent me yesterday', NOW)).toMatchObject({ label: 'resume', from: 'Ravi Kumar', when: { label: 'yesterday' } });
    expect(parseFindFile('find the document my brother shared', NOW)).toMatchObject({ label: '', from: 'your brother', type: 'document' });
    expect(parseFindFile('find my sbi bank statement from last month', NOW)?.when).toEqual({ start: new Date(2026, 10, 1).getTime(), end: new Date(2026, 11, 1).getTime(), label: 'last month' });
    expect(parseFindFile('open downloads', NOW)?.maybeApp).toBe(true);
    expect(parseFindFile('open my downloads folder for the resume', NOW)?.maybeApp).toBe(false);
  });

  test("a model's own arguments", () => {
    expect(askFromArgs({ query: 'resume.pdf' }, NOW)).toMatchObject({ label: 'resume', type: 'pdf' });
    expect(askFromArgs({ query: 'my resume', type: 'any' }, NOW)).toMatchObject({ label: 'resume', type: null });
    expect(askFromArgs({ name: 'budget', type: 'xlsx', folder: 'Download' }, NOW)).toMatchObject({ label: 'budget', type: 'excel', place: 'downloads' });
    expect(askFromArgs({}, NOW)).toMatchObject({ label: '', parts: [] });
  });
});

describe('which file it is', () => {
  test('by name, the newest first, copies once, a CV too', async () => {
    const r = await find('find resume pdf in my mobile');
    expect(r).toMatchObject({ how: 'named', names: ['MyResumeFinal.pdf', 'Asha_Resume_2024.pdf'] });
    expect(r.text).toBe('Found 2 PDFs named like “resume”. Tap one to open it.');
    // No type: the Word file as well, and the photo last.
    expect((await find('find my resume')).names).toEqual(['MyResumeFinal.pdf', 'Asha CV.docx', 'Asha_Resume_2024.pdf', 'resume photo.jpg']);
  });

  test('one file is named in the reply', async () => {
    expect((await find('find my aadhar')).text).toBe('Found **EAadhaar_0123xxxx.pdf** in Downloads. Tap it to open it.');
  });

  test('"cv" inside another word is not a CV', async () => {
    expect((await find('find my cv')).names).not.toContain('recvd_items.pdf');
  });

  test('a month, a class, a slip of the finger', async () => {
    expect((await find('get my payslip for march')).names).toEqual(['Payslip_Mar_2026.pdf']);
    expect((await find('find my 10th marksheet')).names).toEqual(['10th marks memo.jpg']);
    expect((await find('find the physcs notes pdf')).names).toEqual(['Physics unit 3 notes.pdf']);
  });

  test('another type or folder than asked is said', async () => {
    const r = await find('find goa trip pdf in my phone');
    expect(r).toMatchObject({ how: 'other', names: ['Goa trip plan.xlsx'] });
    expect(r.text).toBe('No PDF named like “goa trip”, but there is **Goa trip plan.xlsx** in Documents. Tap it to open it.');
  });

  test('nothing by that name is said plainly, with the newest instead', async () => {
    const r = await find('find my passport pdf');
    expect(r.how).toBe('newest');
    expect(r.names[0]).toBe('Physics unit 3 notes.pdf');
    expect(r.text).toBe('I looked through the file names on this phone, and none is like “passport”. It may be saved under another name: these are your newest PDFs.');
  });

  test('part of the words', async () => {
    const r = await find('find my sbi credit card statement pdf');
    expect(r.how).toBe('close');
    expect(r.names).toContain('SBI_Statement_Nov.pdf');
    expect(r.text).toMatch(/^No file has all of “/);
  });

  test('the newest, by time and folder', async () => {
    expect((await find('show pdfs from yesterday')).names).toEqual(['Physics unit 3 notes.pdf']);
    expect((await find('show my downloads')).names[0]).toBe('song.mp3');
    expect((await find('find excel files in downloads')).text).toBe('There are no Excel files in Downloads on this phone.');
  });

  test('who sent it is not known, unless the name says so', async () => {
    expect(await find('find the pdf Ravi sent me')).toMatchObject({ how: 'named', names: ['Ravi_project_report.pdf'] });
    const r = await find('find the pdf Priya sent me');
    expect(r.text).toBe('Files don’t say who sent them, so I can’t pick out the ones from Priya. These are the newest PDFs from WhatsApp, Telegram and Downloads.');
    expect(r.names[0]).toBe('Physics unit 3 notes.pdf');
  });

  test('helpers', () => {
    expect(wordsToLookFor([{ said: 'cv', names: ['cv', 'resume'] }])).toEqual(['cv', 'resu']);
    expect(rank([file(`${D}a.pdf`, 1)], { parts: [{ said: 'x', names: ['resume'] }], type: null, newest: false })).toEqual([]);
    expect(withoutCopies([file('/a/b (1).pdf', 1, 5), file('/c/b.pdf', 1, 5), file('/c/b.pdf', 1, 6)])).toHaveLength(2);
    expect(placeLabel(`${W}a.pdf`)).toBe('WhatsApp');
    expect(placeLabel(`${W}Sent/a.pdf`)).toBe('WhatsApp, sent by you');
    expect(placeLabel(`${D}College/a.pdf`)).toBe('Downloads › College');
    expect(placeLabel('/storage/1A2B-3C4D/Docs/a.pdf')).toBe('SD card › Docs');
    expect(placeLabel('/storage/emulated/0/a.pdf')).toBe('Phone storage');
    expect(ANY_FILE).not.toContain('apk');
  });
});

describe('the card', () => {
  const parts = (msgs: any[]) => msgs.find(m => m.updateComponents).updateComponents.components as any[];

  test('name, folder, date and size; open, share and ask', () => {
    const c = parts(buildFilesSurface('s', [file(`${D}Asha_Resume_2024.pdf`, 11, 240_000), file(`${D}a.zip`, 0)], 5, NOW));
    expect(c[1]).toMatchObject({ component: 'FileItem', title: 'Asha_Resume_2024.pdf', subtitle: 'Downloads · 12 Dec · 234 KB', open: { name: 'file_open' }, share: { name: 'file_share' }, ask: { name: 'file_ask' } });
    // Dex can't read a zip.
    expect(c[2].ask).toBeUndefined();
  });

  test('a long list comes in parts', () => {
    const many = Array.from({ length: 17 }, (_, i) => file(`${D}${i}.pdf`, i));
    expect(parts(buildFilesSurface('s', many))[0].children).toEqual(['file_0', 'file_1', 'file_2', 'file_3', 'file_4', 'more']);
    expect(parts(buildFilesSurface('s', many)).at(-1)).toMatchObject({ label: 'Show 10 more', action: { name: 'files_more', payload: { shown: 15 } } });
    expect(parts(buildFilesSurface('s', many, 25))[0].children).toHaveLength(17);
  });

  test('labels, and the button for access', () => {
    expect([sizeLabel(500), sizeLabel(2_500_000), sizeLabel(40_000_000)]).toEqual(['500 B', '2.4 MB', '38 MB']);
    expect([dateLabel(NOW, NOW), dateLabel(NOW - DAY, NOW), dateLabel(NOW - 400 * DAY, NOW)]).toEqual(['Today', 'Yesterday', '18 Nov 2025']);
    expect(parts(buildFileAccessSurface('s', { query: 'resume' })).at(-1)).toMatchObject({ action: { name: 'files_allow', payload: { args: { query: 'resume' } } } });
  });
});
