/**
 * "Find my resume pdf", "where is my aadhaar", "show my downloads": what file
 * is meant, read from the words alone. The search itself is in searchFiles.ts.
 */
import { parsePastRange } from '../memory/MemoryBank';

export type FileType = 'pdf' | 'word' | 'excel' | 'slides' | 'text' | 'zip' | 'book' | 'image' | 'audio' | 'video' | 'document';
export type FilePlace = 'downloads' | 'documents' | 'whatsapp' | 'telegram';

/** One thing the name should have, in any of these spellings. */
export interface NamePart {
  /** As the user said it. */
  said: string;
  /** Lower-case, no spaces. The first ones are the real names, `also` are likely stand-ins. */
  names: string[];
  also?: string[];
  /** "Updated", "final": better with it, fine without. */
  soft?: boolean;
}

export interface FileAsk {
  /** For the reply: "resume", "sbi statement". Empty when they only named a type or a folder. */
  label: string;
  parts: NamePart[];
  type: FileType | null;
  place: FilePlace | null;
  /** Only files from this time. */
  when: { start: number; end: number; label: string } | null;
  newest: boolean;
  /** "The pdf Ravi sent me": files don't say who sent them. */
  from: string | null;
  /** Clearly about a file. When false, it is only shown if a file by that name is there. */
  sure: boolean;
  /** "Open downloads", "open files": an app of that name goes first. */
  maybeApp: boolean;
}

export const EXTENSIONS: Record<FileType, string[]> = {
  pdf: ['pdf'],
  word: ['doc', 'docx', 'odt', 'rtf'],
  excel: ['xls', 'xlsx', 'xlsm', 'csv', 'ods'],
  slides: ['ppt', 'pptx', 'pps', 'ppsx', 'odp'],
  text: ['txt', 'md'],
  zip: ['zip', 'rar', '7z'],
  book: ['epub', 'mobi', 'azw3', 'pdf'],
  image: ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'gif', 'bmp'],
  audio: ['mp3', 'm4a', 'wav', 'opus', 'ogg', 'aac', 'flac', 'amr'],
  video: ['mp4', 'mkv', 'webm', '3gp', 'avi', 'mov'],
  document: ['pdf', 'doc', 'docx', 'odt', 'rtf', 'xls', 'xlsx', 'xlsm', 'csv', 'ods', 'ppt', 'pptx', 'pps', 'ppsx', 'odp', 'txt', 'md', 'epub', 'mobi', 'azw3'],
};
/** Everything a person would call a file. App data, caches and installers are left out. */
export const ANY_FILE = [...new Set([...EXTENSIONS.document, ...EXTENSIONS.zip, ...EXTENSIONS.image, ...EXTENSIONS.audio, ...EXTENSIONS.video])];

const TYPES: Array<{ type: FileType; re: RegExp; strong: boolean }> = [
  { type: 'pdf', re: /\bp\.?\s?d\.?\s?f\b\.?s?|\bpdfs\b/i, strong: true },
  { type: 'word', re: /\b(?:(?:ms\s+)?word\s+(?:files?|docs?|documents?)|docx?\s+files?|docx)\b/i, strong: true },
  { type: 'excel', re: /\b(?:(?:ms\s+)?excel(?:\s+(?:files?|sheets?))?|spread\s?sheets?|xlsx?|csv)\b/i, strong: true },
  { type: 'slides', re: /\b(?:pptx?s?|power\s?point|slide\s?decks?)\b/i, strong: true },
  { type: 'zip', re: /\b(?:zip|rar)(?:\s+files?)?\b/i, strong: true },
  { type: 'book', re: /\be-?books?\b|\bepubs?\b/i, strong: true },
  { type: 'text', re: /\b(?:text|txt)\s+files?\b/i, strong: true },
  { type: 'image', re: /\b(?:image|photo|picture|jpe?g|png)\s+files?\b/i, strong: true },
  { type: 'audio', re: /\b(?:audio|mp3)\s+files?\b/i, strong: true },
  { type: 'video', re: /\b(?:video|mp4)\s+files?\b/i, strong: true },
  { type: 'image', re: /\b(?:photos?|pictures?|images?|pics?|jpe?g|png)\b/i, strong: false },
  { type: 'document', re: /\bdocuments?\b|\bdocs?\b/i, strong: true },
];

/**
 * Papers people keep on a phone, with the names their files usually have.
 * `sure`: always a paper of one's own. The others ("ticket", "report") are
 * just as often a message, so a file has to be there by that name.
 */
const PAPERS: Array<{ re: RegExp; names: string[]; also?: string[]; sure?: boolean }> = [
  { re: /\b(?:resum[eé]e?s?|résumés?|c\.?v\.?s?|curriculum\s+vitae|bio\s?-?data)\b/i, names: ['resume', 'cv', 'curriculumvitae', 'biodata'], sure: true },
  { re: /\bcover(?:ing)?\s+letters?\b/i, names: ['coverletter', 'coveringletter'], also: ['cover'], sure: true },
  { re: /\b(?:e-?\s?)?a+dh?a+r+(?:\s+card)?\b|\badh?aa?r+(?:\s+card)?\b/i, names: ['aadhaar', 'aadhar', 'adhar', 'adhaar', 'aadaar', 'adar'], also: ['uidai'], sure: true },
  { re: /\be-?pan(?:\s+card)?\b|\bpan\s?card\b|\bpan(?=\s+(?:pdf|copy|photo|file|image))/i, names: ['pancard', 'pan', 'epan'], sure: true },
  { re: /\bpassport(?=\s+(?:size|photo))(?:\s+size)?\b/i, names: ['passport'], sure: true },
  { re: /\bpassports?\b/i, names: ['passport'], sure: true },
  { re: /\bvoter(?:'?s)?\s*(?:id|card)?(?:\s+card)?\b/i, names: ['voter', 'voterid', 'epic'], sure: true },
  { re: /\b(?:driv(?:ing|er'?s?)\s+)licen[cs]e\b/i, names: ['drivinglicence', 'drivinglicense', 'licence', 'license', 'dl'], sure: true },
  { re: /\brc\s+(?:book|card|copy)\b/i, names: ['rcbook', 'rccard', 'rc'], also: ['registration'], sure: true },
  { re: /\b(?:marks?\s?-?(?:sheets?|memos?|lists?|cards?)|grade\s?(?:sheets?|cards?)|report\s+cards?)\b/i, names: ['marksheet', 'markssheet', 'marksmemo', 'markmemo', 'marklist', 'markslist', 'markscard', 'gradesheet', 'gradecard', 'reportcard'], also: ['marks', 'memo', 'grades', 'result'], sure: true },
  { re: /\b(?:hall\s?-?tickets?|admit\s?-?cards?)\b/i, names: ['hallticket', 'admitcard'], also: ['admit', 'halltkt'], sure: true },
  { re: /\bquestion\s+papers?\b/i, names: ['questionpaper'], also: ['question', 'qp', 'paper'], sure: true },
  { re: /\b(?:pay\s?-?slips?|salary\s+slips?|pay\s+stubs?)\b/i, names: ['payslip', 'salaryslip', 'paystub'], also: ['salary', 'payroll'], sure: true },
  { re: /\b(?:offer|appointment|joining)\s+letters?\b/i, names: ['offerletter', 'appointmentletter', 'joiningletter'], also: ['offer', 'appointment', 'joining'], sure: true },
  { re: /\b(?:experience|relieving|service)\s+letters?\b/i, names: ['experienceletter', 'relievingletter', 'serviceletter'], also: ['relieving', 'experience'], sure: true },
  { re: /\bform\s?-?\s?16\b/i, names: ['form16'], sure: true },
  { re: /\b(?:itr|income\s+tax\s+returns?)\b/i, names: ['itr', 'itrv'], also: ['incometax'], sure: true },
  { re: /\b(?:bank|account|a\/c|card)\s+statements?\b/i, names: ['statement', 'stmt', 'acctstatement'], also: ['passbook'], sure: true },
  { re: /\bcertificates?\b/i, names: ['certificate', 'certificates', 'cert', 'certi'], sure: true },
  { re: /\binvoices?\b/i, names: ['invoice', 'inv'], also: ['bill', 'receipt'], sure: true },
  { re: /\bproject\s+reports?\b/i, names: ['projectreport'], also: ['project', 'report'], sure: true },
  { re: /\b(?:receipts?|bills?)\b/i, names: ['receipt', 'bill', 'invoice'] },
  { re: /\bstatements?\b/i, names: ['statement', 'stmt'] },
  { re: /\bboarding\s+pass(?:es)?\b/i, names: ['boardingpass', 'boarding'] },
  { re: /\b(?:e-?)?tickets?\b/i, names: ['ticket', 'eticket', 'tkt'] },
  { re: /\breports?\b/i, names: ['report'] },
  { re: /\bprescriptions?\b/i, names: ['prescription'], also: ['rx'] },
  { re: /\b(?:insurance(?:\s+policy)?|polic(?:y|ies))\b/i, names: ['insurance', 'policy'] },
  { re: /\b(?:agreements?|contracts?)\b/i, names: ['agreement', 'contract'] },
  { re: /\bassignments?\b/i, names: ['assignment'] },
  { re: /\bsyllabus\b/i, names: ['syllabus'] },
  { re: /\btime\s?-?tables?\b/i, names: ['timetable'] },
  { re: /\bpresentations?\b/i, names: ['presentation', 'ppt'] },
  { re: /\bbrochures?\b/i, names: ['brochure'] },
  { re: /\bdegree(?:\s+certificate)?\b/i, names: ['degree', 'provisional', 'convocation'] },
];

const DEVICE = '(?:phone|mobile|cell\\s?phone|handset|device|tab|tablet|(?:internal|phone|mobile|device)\\s+(?:storage|memory)|storage|memory|sd\\s?card|file\\s+manager|gallery|files?|folders?)';
const FOLDERS = '(?:downloads?(?:\\s+folder)?|documents?\\s+folder|whats\\s?app(?:\\s+(?:documents?|files?|folder|media))?|telegram(?:\\s+(?:documents?|files?|folder))?)';
const PLACE_RE = new RegExp(
  `\\b(?:(?:some|any)where\\s+)?(?:in|on|from|inside|within|at|of|through)\\s+(?:my\\s+|the\\s+|this\\s+|your\\s+)?(?:whole\\s+|entire\\s+|own\\s+)?(${FOLDERS}|${DEVICE})(?:\\s+(?:of|in|on)\\s+(?:my\\s+|the\\s+|this\\s+)?${DEVICE})?\\b`,
  'i',
);

/** "Check my mobile for resume" → "find resume in my mobile". */
const LOOK_THROUGH = new RegExp(
  `^(?:check|search|look|scan|see|go)\\s+(?:in|on|through|inside|into|across)?\\s*(?:my\\s+|the\\s+|this\\s+)?(?:whole\\s+|entire\\s+)?(${FOLDERS}|documents|${DEVICE})\\s+(?:for|and\\s+(?:find|search|get|look\\s+for|show)(?:\\s+me)?|if\\s+(?:there\\s+is|i\\s+have)|whether\\s+i\\s+have)\\s+(.{2,})$`,
  'i',
);

const STRONG_VERB =
  /^(?:find(?:\s+(?:out|me))?|search(?:\s+(?:for|up))?|look(?:ing)?\s+(?:for|up)|locate|track\s+down|where(?:['’]?s|\s+(?:is|are|did\s+i\s+(?:save|keep|put|store|download)|do\s+i\s+(?:have|keep)|can\s+i\s+find))|(?:do\s+i\s+have|have\s+i\s+got|did\s+i\s+(?:save|download))|(?:is|are)\s+there|i\s+(?:can['’]?t|cannot|can\s+not|could\s?n['’]?t|am\s+not\s+able\s+to|am\s+unable\s+to)\s+find|can['’]?t\s+find|i['’]?\s?a?m\s+(?:looking|searching)\s+for|which\s+(?:folder|place)\s+(?:has|is))\b/i;
const WEAK_VERB =
  /^(?:open(?:\s+up)?|show(?:\s+me)?|list|see|view|display|get(?:\s+me)?|fetch|bring(?:\s+up)?|pull\s+up|give(?:\s+me)?|read|check(?:\s+(?:for|if\s+i\s+have|whether\s+i\s+have))?|i\s+(?:need|want)(?:\s+to\s+(?:see|open|find|get))?|need|want|what\s+(?:are|is|files|pdfs|documents))\b/i;

/** Not something kept on the phone: the web, another app, or how to do it. */
const ELSEWHERE =
  /\b(?:online|internet|google(?!\s+(?:form|pay))|you\s?tube|website|web\s?sites?|browser|play\s?store|amazon|flipkart|near\s?(?:by|me|est)?|templates?|samples?|examples?|tips|ideas|reader|viewer|editor|convert(?:er|ing)?|scanner|maker|builder|generator|apps?|application|laptop|computer|pc|google\s+drive|drive|cloud|e-?mails?|gmail|mail|inbox|sms|messages?|msgs?|texts|chats?|contacts?|notifications?|calendar|reminders?|alarms?|price|cost|buy|shop|store|movies?|songs?|recipes?|restaurants?|courses?|colleges?)\b/i;
const HOW_TO = /\b(?:needed|required|necessary)\b|^(?:how|why|when|who|what\s+(?:is|are|does|do|was)\s+(?:an?\s+|the\s+(?:meaning|full|difference|best)|pdf|cv\b|resume\b)|explain|define|tell\s+me\s+about|is\s+(?:a|an|the|my|this)\b)/i;
/** Something to do with a file, not a search for one. */
const OTHER_JOB =
  /^(?:make|create|write|draft|send|share|delete|remove|erase|edit|convert|merge|join|split|print|compress|sign|translate|summari[sz]e|upload|attach|forward|e?mail|update|rename|move|copy|save|build|prepare|fill|apply|call|play|pause|remind|add|set|turn|scan|download|install|buy|order|book|pay|remember|forget|note|resume|stop)\b/i;
/** Never the name of a file just because "in my phone" follows. */
const NOT_A_NAME =
  /\b(?:numbers?|contacts?|photos?|pictures?|pics?|images?|videos?|songs?|music|apps?|games?|calls?|battery|storage|space|virus(?:es)?|malware|updates?|signal|network|settings?|otp|wi-?fi|passwords?|names?|keys?|wallet|time|date|weather|bluetooth|sim|volume|brightness|problems?|issues?|model|version|speed|ram|money|payments?|expenses?|spending|screenshots?|recordings?|everything|anything|something|someone|person|people|location|temperature|charge|language|friends?|alarm|torch|light|sound)\b/i;

const FILLER = new Set(
  ('a an the my your our his her their any all some that this those these it its i me we you he she they have has had got get did do does is are was were be been am can could will would should not ' +
    'saved stored kept named called titled name title file files folder folders copy soft scanned please pls of for in on with from and or to at by about related regarding if there where which what who when whether ' +
    'old phone mobile device tab tablet storage memory now just also here somewhere anywhere thing things stuff downloaded download downloads received sent recently recent latest newest last new find search look see show list open one ones thing kind type format named').split(' '),
);

export const squeeze = (s: string): string =>
  s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

const SENT = '(?:has\\s+|had\\s+|have\\s+)?(?:sent|shared|forwarded|gave|send)\\b(?:\\s+(?:to\\s+)?(?:me|us)\\b)?';
const NOT_A_PERSON = '(?!(?:my|the|this|today|yesterday|last|downloads?|whats\\s?app|telegram|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\\d)\\w*\\b)';
/** "Ravi", or "Ravi Kumar" when both are written as names. */
const SENT_BY: RegExp[] = [
  new RegExp(`\\s(?:(?:that|which)\\s+)?(?:my\\s+|the\\s+)?(\\p{Lu}[\\p{L}.'’]*\\s+\\p{Lu}[\\p{L}.'’]*)\\s+${SENT}`, 'u'),
  new RegExp(`\\s(?:(?:that|which)\\s+)?(?:my\\s+|the\\s+)?([\\p{L}.'’]+)\\s+${SENT}`, 'iu'),
  new RegExp(`\\s(?:sent|shared|forwarded|received|given)\\s+(?:to\\s+me\\s+)?(?:by|from)\\s+(?:my\\s+|the\\s+)?([\\p{L}.'’]+(?:\\s+\\p{Lu}[\\p{L}.'’]*)?)`, 'u'),
  new RegExp(`\\s[Ff]rom\\s+(?:my\\s+)?${NOT_A_PERSON}([\\p{L}.'’]+(?:\\s+\\p{Lu}[\\p{L}.'’]*)?)`, 'u'),
];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A month or year back, on top of what earlier-chat search knows. */
export function timeOf(text: string, now: number): { when: FileAsk['when']; rest: string } {
  const d = new Date(now);
  const month = text.match(/\b(this|last|past|previous)\s+(month|year)\b/i);
  if (month) {
    const last = !/this/i.test(month[1]);
    const y = d.getFullYear();
    const m = d.getMonth();
    const span = /month/i.test(month[2])
      ? last ? [new Date(y, m - 1, 1), new Date(y, m, 1)] : [new Date(y, m, 1), new Date(now + 1)]
      : last ? [new Date(y - 1, 0, 1), new Date(y, 0, 1)] : [new Date(y, 0, 1), new Date(now + 1)];
    return {
      when: { start: span[0].getTime(), end: span[1].getTime(), label: `${last ? 'last' : 'this'} ${month[2].toLowerCase()}` },
      rest: text.replace(month[0], ' '),
    };
  }
  const range = parsePastRange(text, now);
  if (!range || /\brecently\b/i.test(text)) return { when: null, rest: text };
  const rest = text.replace(
    /\b(?:(?:on|from|since)\s+)?(?:earlier\s+today|today|this\s+morning|yesterday|last\s+night|(?:\d+|two|three|four|five|six)\s+days?\s+ago|(?:last|this)\s+week|past\s+(?:few|couple\s+of)\s+days|(?:last\s+)?(?:sun|mon|tues|wednes|thurs|fri|satur)day)(?:['’]s)?\b/gi,
    ' ',
  );
  return { when: { start: range.start, end: range.end, label: range.label }, rest };
}

function placeOf(said: string): FilePlace | null {
  if (/whats\s?app/i.test(said)) return 'whatsapp';
  if (/telegram/i.test(said)) return 'telegram';
  if (/download/i.test(said)) return 'downloads';
  if (/document/i.test(said)) return 'documents';
  return null;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const SOFT = /^(?:updated|final|original|signed|official|main|personal|important|full|complete|correct|proper|own|scanned)$/;

/** Other ways a word is written in a file's name: "March" as "Mar" or "03", "10th" as "SSC". */
function wordPart(w: string): NamePart {
  const part: NamePart = { said: w, names: [squeeze(w)] };
  const month = w.length >= 3 ? MONTHS.findIndex(m => m === w || (w.length <= 4 && m.startsWith(w))) : -1;
  if (month >= 0) return { said: w, names: [MONTHS[month], MONTHS[month].slice(0, 3)], also: [String(month + 1).padStart(2, '0')] };
  if (/^(?:10th|tenth)$/.test(w)) return { said: w, names: ['10th', 'tenth', 'ssc', 'sslc'], also: ['10'] };
  if (/^(?:12th|twelfth)$/.test(w)) return { said: w, names: ['12th', 'twelfth', 'inter', 'hsc'], also: ['12'] };
  return SOFT.test(w) ? { ...part, soft: true } : part;
}

/** The papers and other words in what is left, in the order they were said. */
function partsOf(text: string): { parts: NamePart[]; papers: typeof PAPERS } {
  let rest = ` ${text} `;
  const found: Array<{ at: number; part: NamePart }> = [];
  const papers: typeof PAPERS = [];
  for (const p of PAPERS) {
    const m = rest.match(p.re);
    if (!m || m.index === undefined) continue;
    papers.push(p);
    found.push({ at: m.index, part: { said: m[0].trim().toLowerCase(), names: p.names, ...(p.also ? { also: p.also } : null) } });
    // Blanked, not cut, so the places of the other words stay the same.
    rest = `${rest.slice(0, m.index)}${' '.repeat(m[0].length)}${rest.slice(m.index + m[0].length)}`;
  }
  for (const m of rest.matchAll(/[\p{L}\p{N}][\p{L}\p{N}\p{M}'’]*/gu)) {
    const w = m[0].toLowerCase().replace(/['’]s?$/, '');
    if (FILLER.has(w) || squeeze(w).length < (/\d/.test(w) ? 1 : 2)) continue;
    // "… card" and "… copy" say nothing once the paper is known.
    if (papers.length && /^(?:card|copy|xerox|scan|letter|size|proof|details?)$/.test(w)) continue;
    found.push({ at: m.index ?? 0, part: wordPart(w) });
  }
  const parts = found.sort((a, b) => a.at - b.at).map(f => f.part).slice(0, 6);
  // "Find the final pdf": then it is all there is to go by.
  return { parts: parts.every(x => x.soft) ? parts.map(({ soft: _soft, ...x }) => x) : parts, papers };
}

/** Null when it isn't about a file on the phone. */
export function parseFindFile(prompt: string, now = Date.now()): FileAsk | null {
  let p = prompt.trim().replace(/[?!.,\s]+$/, '').replace(/\s+/g, ' ');
  if (!p || p.length > 140 || /https?:\/\//i.test(p)) return null;
  const through = p.match(LOOK_THROUGH);
  if (through) p = `find ${through[2]} in my ${through[1]}`;
  if (HOW_TO.test(p)) return null;
  // "In pdf format" is about the type, "resume format" about a layout to copy.
  p = p.replace(/\b(?:in|as|on)\s+(?:an?\s+)?(pdf|word|excel|ppt)\s*(?:format|form|version|file)?\b/gi, ' $1 ');
  if (ELSEWHERE.test(p.replace(/\bwhats\s?app\s+(?:messages?|chats?)\b/i, 'messages')) || /\bformats?$|\b(?:resume|cv|letter|certificate|invoice|report)\s+formats?\b/i.test(p)) return null;

  const strong = STRONG_VERB.exec(p);
  const weak = strong ? null : WEAK_VERB.exec(p);
  const verb = strong ?? weak;
  // "Resume pdf" is the paper; "resume the song" isn't about a file at all.
  if (!verb && OTHER_JOB.test(p) && !/^resume\s+(?:pdf|docx?|file|word)\b/i.test(p)) return null;
  // Kept apart from the words after it, so each can be matched with a space in front.
  let rest = verb ? p.slice(verb[0].length) : ` ${p}`;
  const own = /\b(?:my|our|the|this|that)\b/i.test(rest);

  // What was downloaded, and when: "what did I download today", "today's downloads"
  const downloaded = /\b(?:what|which|show|list|find|open|see|my|recent|latest|last|new|today['’]?s|yesterday['’]?s)\b.*\bdownload(?:s|ed)?\b/i.test(p);
  let place: FilePlace | null = null;
  let onPhone = false;
  for (let i = 0; i < 2; i += 1) {
    const m = rest.match(PLACE_RE);
    if (!m) break;
    place = place ?? placeOf(m[1]);
    onPhone = true;
    rest = rest.replace(m[0], ' ');
  }
  if (!place && downloaded) place = 'downloads';
  const chatFiles = rest.match(/\b(whats\s?app|telegram)\s+(?=(?:documents?|docs?|files?|pdfs?)\b)/i);
  if (!place && chatFiles) {
    place = placeOf(chatFiles[1]);
    rest = rest.replace(chatFiles[0], ' ');
  }

  const newest = /\b(?:latest|newest|most\s+recent|recent(?:ly)?|last)\b(?!\s+(?:week|month|year|night|sun|mon|tue|wed|thu|fri|sat))/i.test(rest);
  const time = timeOf(rest, now);
  rest = time.rest;

  let from: string | null = null;
  for (const re of SENT_BY) {
    const m = rest.match(re);
    if (!m) continue;
    const who = m[1].trim().split(/\s+/).filter(w => !FILLER.has(w.toLowerCase())).join(' ');
    if (!who || TYPES.some(t => t.re.test(who)) || PAPERS.some(x => x.re.test(who))) continue;
    from = /\bmy\s/i.test(m[0]) ? `your ${who.toLowerCase()}` : cap(who);
    rest = rest.replace(m[0], ' ');
    break;
  }

  let type: FileType | null = null;
  let typed = false;
  for (const t of TYPES) {
    if (!t.re.test(rest)) continue;
    if (t.strong || !type) type = type ?? t.type;
    typed = typed || t.strong;
    rest = rest.replace(new RegExp(t.re.source, 'gi'), ' ');
    if (typed) break;
  }
  const fileWord = /\bfiles?\b/i.test(rest);
  const { parts, papers } = partsOf(rest);
  const surePaper = papers.some(x => x.sure);
  const label = parts.map(x => x.said).join(' ');

  const mine = own || onPhone;
  let sure: boolean;
  if (strong) sure = typed || fileWord || surePaper || (place !== null && (parts.length > 0 || downloaded));
  else if (weak) {
    // "Show documents about visas" may be a question; "show my documents" is not.
    sure =
      (typed && (type !== 'document' || mine || !parts.length)) ||
      (fileWord && (mine || !parts.length || /\b(?:named|called)\b/i.test(p))) ||
      (surePaper && mine) ||
      (place !== null && (downloaded || papers.length > 0));
  }
  // "Resume pdf", "latest pdf", with no verb at all.
  else sure = (p.split(' ').length <= 5 && ((typed && (parts.length > 0 || newest || onPhone)) || (surePaper && mine))) || (downloaded && !parts.length);
  const nothingAsked = !parts.length && !type && !fileWord && !place;
  if (nothingAsked) return null;
  if (!sure) {
    // "Find goa trip in my phone", "find my train ticket": only if a file has that name.
    // "Show my bills" is about money, not files.
    if (!strong && !(weak && (typed || (papers.length && own && !/\b(?:bills?|receipts?)\b/i.test(p))))) return null;
    if (!parts.length || !(onPhone || papers.length || typed) || NOT_A_NAME.test(rest)) return null;
  }
  // "Open documents", "open files", "go to downloads" may be the name of an app.
  const maybeApp = /^(?:open|go\s+to|launch|start)\b/i.test(p) && !parts.length && (type === null || type === 'document');
  return { label, parts, type, place, when: time.when, newest, from, sure, maybeApp };
}

/** The same from a tool call's plain arguments. */
export function askFromArgs(args: Record<string, unknown>, now = Date.now()): FileAsk {
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const query = str(args.query ?? args.name ?? args.file ?? args.filename ?? args.text);
  const kind = str(args.type ?? args.kind ?? args.extension).toLowerCase().replace(/^\./, '');
  const place = placeOf(str(args.folder ?? args.place ?? args.location));
  const time = timeOf(` ${str(args.when ?? args.time)} `, now);
  let rest = ` ${query.replace(/\.(\p{L}{3,4})$/u, ' $1')} `;
  let type: FileType | null = null;
  for (const t of TYPES) {
    if (t.re.test(rest) && (t.strong || !type)) {
      type = type ?? t.type;
      rest = rest.replace(new RegExp(t.re.source, 'gi'), ' ');
    }
  }
  const named = (Object.keys(EXTENSIONS) as FileType[]).find(t => t === kind || (t !== 'document' && t !== 'book' && EXTENSIONS[t].includes(kind)));
  const { parts } = partsOf(rest);
  return {
    label: parts.map(p => p.said).join(' '),
    parts,
    type: named ?? type,
    place,
    when: time.when,
    newest: args.newest === true || /\b(?:latest|newest|recent)\b/i.test(`${query} ${str(args.when)}`),
    from: str(args.from) || null,
    sure: true,
    maybeApp: false,
  };
}

/** Plain arguments for the tool, so a step in the chat reads "query: resume, type: pdf". */
export function argsFromAsk(ask: FileAsk): Record<string, unknown> {
  return {
    query: ask.label,
    ...(ask.type ? { type: ask.type } : null),
    ...(ask.place ? { folder: ask.place } : null),
    ...(ask.when ? { when: ask.when.label } : null),
    ...(ask.newest ? { newest: true } : null),
    ...(ask.from ? { from: ask.from } : null),
  };
}
