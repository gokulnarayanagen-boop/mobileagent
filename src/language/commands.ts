/**
 * Requests said in Telugu or Hindi, turned into the English ones Dex already
 * knows. The translator is good with questions but not with short commands
 * ("అమ్మకి ఫోన్ చెయ్" comes back as "Phone chew"), so these are read here,
 * by how the words sound. That way "cheyyi" typed in English letters works too.
 *
 * What the user wants to say or be reminded of stays in their own words.
 */
import { inIndianScript, latinName, sound, type LangId } from './script';

export interface Help {
  /** A few words in English, for things (never for names or messages). */
  en: (text: string) => Promise<string>;
  /** The contact this sounds like, or the name in English letters. */
  person: (text: string) => string;
  /** The installed app this sounds like, or null. */
  app: (text: string) => string | null;
}

interface W {
  raw: string;
  s: string;
  /** "రవికి": the word without its "to". */
  to?: string;
}
type Spoken = 'te' | 'hi';

const any = (ws: W[], re: RegExp): boolean => ws.some(w => re.test(w.s));
const own = (ws: W[]): string => ws.map(w => w.raw).join(' ').trim();
const without = (ws: W[], ...res: RegExp[]): W[] => ws.filter(w => !res.some(re => re.test(w.s)));

const POLITE = /^(?:plis|plij|please|please|konjem|konjam|kasta|jara|krpaya|kripaya|dayacesi|hei|hey|hay|deks|are|bai|na?nu|naku|maku|muje|mujko|mai|main|maine|nenu)$/;
const DO = /^(?:cey(?:i|andi|andi|ava|u|ara|ali)?|ces(?:i|ey|eyi|eyandi|tava)|kar(?:o|en|na|do|dena|dijie|ie|iye|oge)?|kijie|do|den|dena|dijie|petu(?:ko)?|petandi|petava|petara|petey|set|laga(?:o|na|do|dena|en)?|maro|cupincu|cupinci|dikao)$/;

const NUMBERS: Record<string, number> = {
  oka: 1, okati: 1, rendu: 2, mudu: 3, nalugu: 4, aidu: 5, aru: 6, edu: 7, enimidi: 8, tomidi: 9, padi: 10, padakondu: 11, panendu: 12, padihenu: 15, iravai: 20, mupai: 30, nalabai: 40, yabai: 50, aravai: 60, debai: 70, enabai: 80, tombai: 90, vanda: 100, nuta: 100, veyi: 1000,
  ek: 1, do: 2, tin: 3, car: 4, panc: 5, ca: 6, ce: 6, sat: 7, at: 8, nau: 9, das: 10, gyara: 11, bara: 12, pandra: 15, bis: 20, pacis: 25, tis: 30, calis: 40, pacas: 50, ded: 1.5, dai: 2.5,
};
const TIMES: Array<[RegExp, number]> = [
  [/^(?:vandal[au]?|vandalu|sau|so)$/, 100],
  [/^(?:vel[au]|velu|hajar|tausend)$/, 1000],
  [/^(?:laks[au]?|laksalu|lak)$/, 100000],
];

/** The number starting at this word: "500", "₹1,200", "aidu vandalu". */
function numberAt(ws: W[], i: number): { value: number; len: number } | null {
  const digits = ws[i]?.raw.match(/^(?:₹|rs\.?)?(\d[\d,]*(?:\.\d+)?)(?:\/-|కి|కు|ki|ku|లు|के|का)?$/i);
  let value = digits ? Number(digits[1].replace(/,/g, '')) : ws[i]?.raw === 'साठ' ? 60 : NUMBERS[ws[i]?.s ?? ''];
  if (value === undefined || Number.isNaN(value)) return null;
  // "at" and "do" typed in English letters are English words.
  if (!digits && /^(?:at|do|car|so)$/i.test(ws[i].raw)) return null;
  let len = 1;
  const next = !digits && value >= 20 && value < 100 ? NUMBERS[ws[i + 1]?.s ?? ''] : undefined;
  if (next && next < 10) {
    value += next;
    len += 1;
  }
  for (const [re, by] of TIMES) {
    if (ws[i + len] && re.test(ws[i + len].s)) {
      value *= by;
      len += 1;
    }
  }
  return { value, len };
}

const RUPEES = /^(?:rupay(?:i|a|alu|alanu|ala)?|rupayilu|rupe(?:e|es|s)?|rupis?|rup(?:y|a)?(?:ye|e|ya|ae|aya|ai)|rs|dabu(?:lu|la)?|paise|paisa)$/;

/** The amount of money in it, and the words around it. */
function takeAmount(ws: W[]): { amount: number; rest: W[] } | null {
  for (let i = 0; i < ws.length; i += 1) {
    const n = numberAt(ws, i);
    if (!n || n.value < 1) continue;
    const after = ws[i + n.len] && RUPEES.test(ws[i + n.len].s) ? n.len + 1 : n.len;
    return { amount: n.value, rest: [...ws.slice(0, i), ...ws.slice(i + after)].filter(w => !RUPEES.test(w.s)) };
  }
  return null;
}

const DAYS: Array<[RegExp, string]> = [
  [/^soma?var(?:an|am)?$/, 'Monday'], [/^mangala?var(?:an|am)?$/, 'Tuesday'], [/^buda?var(?:an|am)?$/, 'Wednesday'], [/^guru?var(?:an|am)?$/, 'Thursday'],
  [/^sukra?var(?:an|am)?$/, 'Friday'], [/^sani?var(?:an|am)?$/, 'Saturday'], [/^(?:adi|ravi|it)var(?:an|am)?$/, 'Sunday'],
];
const PARTS: Array<[RegExp, 'am' | 'pm' | 'night']> = [
  [/^(?:udayan|udayam|poduna|podune|podu|telavarujamuna|suba|savere)$/, 'am'],
  [/^(?:madyahnan|madyahnam|madyanam|dopar|dupar)$/, 'pm'],
  [/^(?:sayantran|sayantram|sayankalan|sayankalam|sam)$/, 'pm'],
  [/^(?:ratri|ratriki|rat)$/, 'night'],
];
const PART_TIME = { am: '8 am', pm: '5 pm', night: '9 pm' };
const HOUR = /^(?:gant(?:a|alaku|alaki|alu|ala|aku|aki)|gantalake|baje|ki|ku)$/;
const MINUTES = /^(?:nimis(?:am|an|alu|ala|alaku|alaki|alo)|minat|minats|minut(?:e|es)?|minit(?:s|lu|la)?)$/;
const HOURS = /^(?:gant(?:a|alu|ala|e|on|alo)|hours?|our)$/;
const SECONDS = /^(?:sek(?:an|un|on|en)(?:d|ds|lu|dlu|dla|la)?|sekanla)$/;
const LATER = /^(?:tarvata|taruvata|taravata|bad|men|me|lo|lopala)$/;
const isKal = (w: W): boolean => w.s === 'kal' && (/^कल$/.test(w.raw) || /^kal$/i.test(w.raw));

/** "పది నిమిషాలు", "आधा घंटा", "గంటన్నర". */
function takeDuration(ws: W[]): { text: string; rest: W[]; later: boolean } | null {
  for (let i = 0; i < ws.length; i += 1) {
    const cut = (from: number, len: number, text: string) => {
      const later = /lo$/.test(ws[from + len - 1].s) || !!(ws[from + len] && LATER.test(ws[from + len].s));
      const end = from + len + (ws[from + len] && LATER.test(ws[from + len].s) ? 1 : 0);
      return { text, rest: [...ws.slice(0, from), ...ws.slice(end)], later };
    };
    if (/^gantanara/.test(ws[i].s)) return cut(i, 1, '90 minutes');
    if (/^(?:ara|ada|ade)$/.test(ws[i].s) && ws[i + 1] && HOURS.test(ws[i + 1].s)) return cut(i, 2, '30 minutes');
    const n = numberAt(ws, i);
    const unit = n && ws[i + n.len];
    if (!n || !unit) continue;
    if (MINUTES.test(unit.s)) return cut(i, n.len + 1, `${n.value} minutes`);
    if (SECONDS.test(unit.s)) return cut(i, n.len + 1, `${n.value} seconds`);
    if (HOURS.test(unit.s)) return cut(i, n.len + 1, Number.isInteger(n.value) ? `${n.value} ${n.value === 1 ? 'hour' : 'hours'}` : `${n.value * 60} minutes`);
  }
  return null;
}

const clock = (hour: number, minute: number, part: 'am' | 'pm' | 'night' | null): string => {
  const time = minute ? `${hour}:${String(minute).padStart(2, '0')}` : String(hour);
  const half = part === 'night' ? (hour === 12 || hour < 5 ? 'am' : 'pm') : part;
  return `at ${time}${half ? ` ${half}` : hour > 12 ? ':00'.slice(minute ? 3 : 0) : ''}`;
};

/** When it is: "రేపు ఉదయం 7 గంటలకు" → "tomorrow at 7 am", with the words left over. */
export function takeWhen(ws: W[]): { when: string; rest: W[] } {
  let rest = [...ws];
  let day = '';
  let part: 'am' | 'pm' | 'night' | null = null;
  let time = '';
  const drop = (i: number, len: number) => rest.splice(i, len);
  for (let i = 0; i < rest.length && !time; i += 1) {
    const w = rest[i];
    const exact = w.raw.match(/^(\d{1,2})[:.](\d{2})(?:కి|కు|ki|ku)?$/i);
    const half = w.s.match(/^(.+?)n?ara(?:ki|ku)?$/);
    const halfHour = half && (NUMBERS[half[1]] ?? NUMBERS[`${half[1]}u`] ?? NUMBERS[`${half[1]}i`] ?? (/^\d+$/.test(half[1]) ? Number(half[1]) : undefined));
    if (exact) {
      time = `${exact[1]}:${exact[2]}`;
      drop(i, rest[i + 1] && HOUR.test(rest[i + 1].s) ? 2 : 1);
    } else if (halfHour && halfHour <= 12) {
      time = `${halfHour}:30`;
      drop(i, rest[i + 1] && HOUR.test(rest[i + 1].s) ? 2 : 1);
    } else if (/^(?:sade|sava|paune)$/.test(w.s)) {
      const n = numberAt(rest, i + 1);
      if (!n) continue;
      time = w.s === 'sade' ? `${n.value}:30` : w.s === 'sava' ? `${n.value}:15` : `${n.value === 1 ? 12 : n.value - 1}:45`;
      drop(i, 1 + n.len + (rest[i + 1 + n.len]?.s === 'baje' ? 1 : 0));
    } else {
      const n = numberAt(rest, i);
      const next = n && rest[i + n.len];
      const glued = /^\d{1,2}(?:కి|కు|ki|ku)$/i.test(w.raw);
      if (!n || n.value > 24 || !(glued || (next && (HOUR.test(next.s) || /^gantanara/.test(next.s) || next.s === 'bajkar')))) continue;
      let len = n.len + (glued ? 0 : 1);
      let minute = next && /^gantanara/.test(next.s) ? 30 : 0;
      const m = numberAt(rest, i + len);
      if (m && rest[i + len + m.len] && MINUTES.test(rest[i + len + m.len].s)) {
        minute = m.value;
        len += m.len + 1;
      }
      time = minute ? `${n.value}:${String(minute).padStart(2, '0')}` : String(n.value);
      drop(i, len);
    }
  }
  if (!time) {
    const later = takeDuration(rest);
    if (later?.later) return { when: `in ${later.text}`, rest: later.rest };
  }
  let every = false;
  for (let i = 0; i < rest.length; i += 1) {
    const two = `${rest[i].s} ${rest[i + 1]?.s ?? ''}`;
    const named = DAYS.find(([re]) => re.test(rest[i].s.replace(/(?:na|ki|ku|ko)$/, '')) || re.test(rest[i].s));
    const found = /^(?:prati|har) (?:roju|roj|din)$/.test(two)
      ? ['every day', 2]
      : /^(?:prati|har)$/.test(rest[i].s)
        ? ['every', 1]
        : /^i roju?$/.test(two)
          ? ['today', 2]
          : /^(?:iroju?|ivala|aj)$/.test(rest[i].s)
            ? ['today', 1]
            : /^(?:roju|roj|rojana)$/.test(rest[i].s)
              ? ['every day', 1]
              : /^(?:repu|repatiki)$/.test(rest[i].s) || isKal(rest[i])
                ? ['tomorrow', 1]
                : /^(?:elundi|parson|parso)$/.test(rest[i].s)
                  ? ['day after tomorrow', 1]
                  : named
                    ? [named[1], 1]
                    : null;
    if (!found) continue;
    if (found[0] === 'every') every = true;
    else day = day && !every ? day : every ? `every ${found[0]}` : (found[0] as string);
    drop(i, (found[1] as number) + (/^(?:ko|ki|ku|na)$/.test(rest[i + (found[1] as number)]?.s ?? '') ? 1 : 0));
    i -= 1;
  }
  for (let i = 0; i < rest.length; i += 1) {
    const p = PARTS.find(([re]) => re.test(rest[i].s));
    if (!p) continue;
    part = p[1];
    drop(i, /^(?:ko|ki|ku)$/.test(rest[i + 1]?.s ?? '') ? 2 : 1);
    i -= 1;
  }
  const [h, m] = time.split(':').map(Number);
  const at = time ? clock(h, m || 0, part) : part ? `at ${PART_TIME[part]}` : '';
  return { when: [/^[A-Z]/.test(day) ? `on ${day}` : day, at].filter(Boolean).join(' '), rest };
}

/** Everything before the first "to": who it is for. */
function takePerson(ws: W[], lang: Spoken): { person: string; rest: W[] } | null {
  const own1 = /^(?:ma|na|mi|mere|meri|apne|apni)$/;
  for (let i = 0; i < ws.length; i += 1) {
    const mark = lang === 'te' ? /^(?:ki|ku)$/.test(ws[i].s) : /^ko$/.test(ws[i].s);
    if (mark && i > 0) return { person: own(ws.slice(0, i).filter(w => !own1.test(w.s))), rest: ws.slice(i + 1) };
    if (lang === 'te' && ws[i].to && !/^(?:inti|apis|apisu|gantala|na|ma|evari)$/.test(sound(ws[i].to!))) {
      return { person: [...ws.slice(0, i).filter(w => !own1.test(w.s)).map(w => w.raw), ws[i].to].join(' '), rest: ws.slice(i + 1) };
    }
  }
  return null;
}

/** "పాలు కొనమని" → "పాలు కొనాలి", "दूध खरीदने की" → "दूध खरीदना": how it reads in a list. */
export function asTitle(text: string): string {
  return text
    .replace(/[\s,]+$/, '')
    .replace(/([\u0c15-\u0c39])(?:మని|డం|డానికి|డానికని)$/, '$1ాలి')
    .replace(/([\u0c3e-\u0c4c])(?:మని)$/, '$1వాలి')
    .replace(/ాలని$/, 'ాలి')
    .replace(/ने\s+(?:की|के\s+लिए|का|को)$/, 'ना')
    .replace(/ने$/, 'ना')
    .trim();
}

/** Words for a file or picture, and the verbs for sending, bringing and showing one. */
const FILE = /^(?:poto(?:lu|ni|s)?|tasvir(?:en)?|pikcar\w*|skrin[so]a?t\w*|pidiep\w*|r[ie][js]yum\w*|pail\w*|dakyu?ment\w*|dastavej|adar|vidiyo\w*|tik[ae]t\w*|bil[ul]*|patram|sartipiket\w*)$/;
const SENDS = /^(?:pamp(?:u|incu|andi|incandi|ey|eyi|iya|ali|incali)|bej(?:o|na|do|dena|en|dijie|iye)?|ser|pet(?:u|andi))$/;
const BRINGS = /^(?:tisukur\w*|tisuk\w*|tec\w*|tepinc\w*|te|tevali|lao|la|lana|lado|mangao|manga|mangana|do|den|kavali|cahie|cahiye|pamp(?:u|incu|andi|ey)|bej(?:o|do)?|ivu)$/;
const SHOWS = /^(?:cup(?:u|incu|inci|incandi|andi|incava|etu)|dika(?:o|do|na|dena|en|iye)?|cudali|cudu|cudandi|dekna|deko|open|on|kolo|cey(?:i|andi)?)$/;
const LAST = /^(?:last(?:u)?|civari|akari|akiri|picl[aei]|latest|let[ea]st|kota)$/;
const THIS = /^(?:i|idi|ide|ye|yah|yahi|ivi)$/;

/** "లాస్ట్ ఫోటో", "ఆఖరి 3 ఫోటోలు", "నా రెజ్యూమ్": as it is asked for in English. */
async function fileIn(ws: W[], help: Help): Promise<string> {
  const left = without(ws, POLITE, /^(?:na|ma|mera|meri|mere|apna|apni|ni|nu|ko|ka|ki|ke|ku|oka|ek|unca|una|cey(?:i|andi)?|karo|kardo|do)$/);
  const shots = any(left, /^skrin[so]a?t/);
  if (shots || any(left, /^(?:poto|tasvir|pikcar)/)) {
    const thing = shots ? 'screenshot' : 'photo';
    const n = left.map((_w, i) => numberAt(left, i)).find(x => x && x.value >= 2 && x.value <= 30)?.value;
    if (n) return `my last ${n} ${thing}s`;
    if (any(left, THIS) && !any(left, LAST)) return `this ${thing}`;
    if (any(left, /^(?:nina|ninati)$/) || left.some(isKal)) return `yesterday's ${thing}s`;
    return `my last ${thing}`;
  }
  const words = without(left, THIS);
  if (!words.length) return 'it';
  return `my ${(await help.en(words.map(w => w.to ?? w.raw).join(' '))).replace(/[.!]+$/, '').replace(/^(?:my|the)\s+/i, '').toLowerCase()}`;
}

/** "నా రెజ్యూమ్ రవికి పంపు", "रवि को आखिरी फोटो भेजो": a file for someone. */
async function sendsFile(ws: W[], lang: Spoken, help: Help): Promise<string | null> {
  const verb = ws.findIndex(w => /^(?:pamp|bej)/.test(w.s) && SENDS.test(w.s));
  if (verb < 1 || !any(ws, FILE) || any(ws, MESSAGE)) return null;
  const said = ws.slice(0, verb);
  const mark = lang === 'te' ? /^(?:ki|ku)$/ : /^ko$/;
  const end = said.findIndex((w, i) => (i > 0 && mark.test(w.s)) || (lang === 'te' && !!w.to && !FILE.test(w.s)));
  if (end < 0) return `send ${await fileIn(said, help)}`;
  const name = mark.test(said[end].s) ? end - 1 : end;
  // The name starts after the words for the file, if those come first.
  let start = name;
  while (start > 0 && !FILE.test(said[start - 1].s) && !LAST.test(said[start - 1].s) && !/^(?:kard\w*|na|ma|mera|meri|mere|ni|nu|unca)$/.test(said[start - 1].s)) start -= 1;
  const what = [...said.slice(0, start), ...said.slice(end + 1)];
  if (!any(what, FILE)) return null;
  const person = said.slice(start, name + 1).map(w => w.to ?? w.raw).join(' ');
  return `send ${await fileIn(what, help)} to ${help.person(person)}`;
}

const placeIn = async (ws: W[], help: Help): Promise<string> => {
  const left = without(ws, /^(?:nunci|nundi|se|ki|ku|ko|na|ma|mera|mere|meri|main|mai|nenu|jab|men|lo|par|pe)$/);
  const s = left[0]?.s ?? '';
  if (/^(?:apis|opis|aphis|opees)/.test(s)) return 'office';
  if (/^(?:il|inti|gar)/.test(s)) return 'home';
  return left.length ? (await help.en(left.map(w => w.to ?? w.raw).join(' '))).replace(/^(?:the|to)\s+/i, '').toLowerCase() : '';
};

const DEVICES: Array<[RegExp, string]> = [
  [/^(?:vai?pai|vaipi|vipi)$/, 'wifi'], [/^blutut$/, 'bluetooth'], [/^(?:t[ao]rc|tarci|plas|plaslait|lait|laitu|laits|batti)$/, 'the flashlight'], [/^h[ao]t[ao]?spat$|^hotaspot$|^hotspot$/, 'hotspot'],
  [/^(?:lokesan|lokesn|lokation|jipies)$/, 'location'], [/^(?:deta|data)$/, 'mobile data'], [/^(?:eroplen|plait|erplen)$/, 'airplane mode'],
];
const ON = /^(?:an|on|calu|vey(?:i|andi|u)?|jala(?:o|na|do|dena)?)$/;
const OFF = /^(?:ap|op|of|band|band|buja(?:o|na|do|dena)?|apey(?:i|andi)?|apandi|arpu|arpey(?:i|andi)?|tisey(?:i|andi)?)$/;
const STOP = /^(?:apu|apandi|apey(?:i|andi)?|ap|op|band|roko|kansel|kyansil|kyansal|cancel|tisey(?:i|andi)?|hata(?:o|do|na|dena)?|radu)$/;
/** అప్పు, a loan, sounds like ఆపు, stop. */
const isLoan = (w: W): boolean => /ప్ప/.test(w.raw) || /^appu$/i.test(w.raw) || w.s === 'udar';
const CALL = (w: W): boolean => /^(?:pon|pone|ring)$/.test(w.s) || (/^(?:kal|kol)$/.test(w.s) && !isKal(w));
const MESSAGE = /^(?:m[ea]i?sej(?:i|ulu|e)?|mesage|mesaj|sandes(?:an|am|h)?|text|tekst|esemes|vatsap(?:lo|ulo|u)?|vh?atsa[ei]?p|telegram(?:lo)?)$/;
const SEND = /^(?:pamp(?:u|incu|andi|incandi|ey|eyi|iya)|bej(?:o|na|do|dena|en)?|dal(?:o|do)|lik(?:o|do)|cepu|cepandi|cepey|cepava|bol(?:o|do|na|dena)?|bata(?:o|do|na|dena)?)$/;
const TELL = /^(?:cep(?:u|andi|ey|ava)|bol(?:o|do|na|dena)?|bata(?:o|do|na|dena)?)$/;
const ASKS_HOW = /^(?:ela|enduku|kaise|kyon|kyun|kyo|emiti|enti)$/;
const HOW_MUCH = /^(?:enta|entha|kitna|kitne|kitni|ento)$/;

const period = (ws: W[]): string => {
  const line = ` ${ws.map(w => w.s).join(' ')} `;
  if (/ (?:i nela|is mahine|is mahina|is mahin) /.test(line)) return 'this month';
  if (/ (?:gata nela|poyina nela|picle mahine) /.test(line)) return 'last month';
  if (/ (?:i varan|i varam|is hapte|is hapta) /.test(line)) return 'this week';
  if (/ nina /.test(line) || ws.some(isKal)) return 'yesterday';
  return 'today';
};

function wordsOf(text: string): W[] {
  return text
    .replace(/[\u200b-\u200d]/g, '')
    .replace(/[?!।,;"“”]+/g, ' ')
    .replace(/\.(?=\s|$)/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(raw => {
      const s = sound(raw);
      const te = raw.match(/^(.{2,}?)(?:కి|కు|కీ)$/u) ?? (inIndianScript(raw) ? null : raw.match(/^([a-z]{2,}?)(?:ki|ku)$/i));
      return te ? { raw, s, to: te[1] } : { raw, s };
    });
}

const TE_TYPED = /^(?:cey(?:i|andi|ava)?|petu|petandi|pampu|pampincu|gurtu|ican[au]|ica|icadu|icindi|istadu|cesanu|karcu|naku|nenu|repu|ivala|enta|evaru|nunci|gantalaki|gantalaku|nimisalu|nimisala|vadu|avunu|sare|vetuku|tagincu|pencu|ani|undi|ayindi|konanu|ela)$/;
const HI_TYPED = /^(?:karo|kardo|bejo|lagao|dilana|dilao|muje|mera|meri|maine|kitna|kitne|baje|subah?|sam|hai|nahin?|kolo|band|calu|bolo|batao|diye|die|liye|ko|kya|kal|aj|vapas|udar)$/;

/** Words no English sentence has: one is enough, if it then reads as a request. */
const STRONG = /^(?:cey(?:i|andi|ava)?|petu|petandi|pampu|pampincu|gurtuceyi?|icanu|cesanu|karo|kardo|bejo|lagao|kolo|batao|dilana|vetuku|tagincu|pencu)$/;

/** Telugu or Hindi typed in English letters: only when its own words are there. */
export function typedIn(text: string): Spoken | null {
  if (inIndianScript(text)) return null;
  const ws = wordsOf(text);
  const te = ws.filter(w => TE_TYPED.test(w.s) || (w.to && w.to.length > 2 && /^(?:ki|ku)$/i.test(w.raw.slice(w.to.length)))).length;
  const hi = ws.filter(w => HI_TYPED.test(w.s)).length;
  if (Math.max(te, hi) < 2 && !ws.some(w => STRONG.test(w.s))) return null;
  return te >= hi ? 'te' : 'hi';
}

/** A short reply to something Dex asked: a name, a time, a length, yes or no. */
export function answerIn(text: string, lang: LangId, question: string, help: Help): string | null {
  const spoken: Spoken = lang === 'te' ? 'te' : 'hi';
  const ws = wordsOf(text);
  const line = ws.map(w => w.s).join(' ');
  if (/^(?:avunu|avnu|sare|ok|oke|ha|han|ji|ji han|han ji|tik hai|tike|cey|ceyi|ceyandi|kar do|karo|avunu ceyi)$/.test(line)) return 'yes';
  if (/^(?:vadu|vadandi|kadu|ledu|nahin|nahi|nai|na|mat karo|mat|ji nahin|nako)$/.test(line)) return 'no';
  if (/^(?:vadiley|vadileyi|vadileyandi|kansel|kyansil|kyansal|rahne do|rene do|jane do|coro)$/.test(line)) return 'never mind';
  if (ws.length > 7) return null;
  const long = takeDuration(ws);
  if (long && !long.rest.length) return long.text;
  const when = takeWhen(ws);
  if (when.when && !without(when.rest, POLITE, DO).length) return when.when;
  const money = takeAmount(ws);
  if (money && !without(money.rest, POLITE, DO).length) return String(money.amount);
  if (/^who\b|\bwho\b[^?]*\?$/i.test(question) && ws.length <= 4) {
    const to = takePerson(ws, spoken);
    return help.person(to ? to.person : own(without(ws, DO, POLITE)));
  }
  return null;
}

/**
 * The English request for something said in Telugu or Hindi, or null when it
 * is not one of the known ones (then it is translated as it is).
 */
export async function commandIn(text: string, lang: Spoken, help: Help): Promise<string | null> {
  let ws = wordsOf(text);
  // "టాబ్లెట్‌లో యూట్యూబ్ ఓపెన్ చెయ్": the same request, for the other device.
  const other = ws.findIndex(w => /^t[aeiy]*b(?:let|lat)?(?:lo|ulo|u|ki|ku|ni|nu|loni|nunci|nundi)?$/.test(w.s) && !/^(?:tab)$/i.test(w.raw));
  if (other >= 0 && ws.length > 1) {
    const from = /(?:nunci|nundi)$/.test(ws[other].s) || /^(?:nunci|nundi|se)$/.test(ws[other + 1]?.s ?? '');
    ws = ws.filter((w, i) => i !== other && !(i === other + 1 && /^(?:lo|men|par|pe|ni|nu|ko|ki|ku|ka|ke|nunci|nundi|se)$/.test(w.s)) && !(i === other - 1 && /^(?:na|ma|mera|mere|meri)$/.test(w.s)));
    if (any(ws, /^skrin(?:i|ni|nu)?$/) && !ws.some(w => OFF.test(w.s)) && any(ws, SHOWS)) return "show my tablet's screen";
    if (any(ws, /^kantrol/) && ws.length <= 6) return 'control my tablet';
    if (any(ws, /^ring\w*$/) && ws.length <= 3) return ws.some(w => STOP.test(w.s)) ? 'stop ringing my tablet' : 'ring my tablet';
    if (any(ws, FILE)) {
      if (from && any(ws, BRINGS)) return `get ${await fileIn(without(ws, BRINGS), help)} from my tablet`;
      if (!from && any(ws, SENDS)) return `send ${await fileIn(without(ws, SENDS), help)} to my tablet`;
    }
    const there = ws.length > 1 ? await commandIn(own(ws), lang, help) : null;
    return there && !/^(?:remind|i |who|send |call)/i.test(there) ? `${there.replace(/\?$/, '')} on my tablet` : null;
  }
  if (!ws.length || ws.length > 40) return null;
  const line = ws.map(w => w.s).join(' ');
  if (ws.length <= 3) {
    if (/^(?:namaskaran|namaskaram|namaste|namaskar|halo|hai)(?: deks)?$/.test(line)) return 'hello';
    if (/^(?:(?:cala )?danyavad\w*|sukriya|(?:bahut )?danyavad|tanks|tenks)$/.test(line)) return 'thank you';
    if (/^(?:vadiley|vadileyi|rahne do|jane do)$/.test(line)) return 'never mind';
  }
  const asks = any(ws, ASKS_HOW);

  // Reminders come first: "call Amma" may be what to be reminded of.
  const reminds = any(ws, /^(?:gurtu(?:cey\w*|ces\w*)?|rimaind(?:ar)?|rimainder|jnapakan|yad)$/) && !any(ws, /^(?:cupincu|cupinci|cupandi|dikao|unaya|enti)$/);
  if (reminds && !asks) {
    const stop = any(ws, /^(?:tisey(?:i|andi)?|dilit|dilet|hatao|hata)$/);
    if (stop) return null;
    const said = without(ws, /^(?:gurtu(?:cey\w*|ces\w*)?|rimaind(?:ar)?|rimainder|jnapakan|yad|dila(?:o|na|do|dena|en|iye)?|naku|nanu|muje|mujko|plis|plij|please)$/, /^(?:cey(?:i|andi|ava|u|ali)?|ces\w*|petu|petandi)$/);
    // Telugu puts the place's verb last: "ఆఫీస్ నుంచి బయలుదేరినప్పుడు". Hindi may: "जब मैं ऑफिस से निकलूं तो".
    const at = said.findIndex(w => /^(?:bayaluder\w*|vel\w*(?:apudu|gane|taruvata)|cer\w*|vacin?apudu|vacaka|vac\w*(?:apudu|gane)|nika?l\w*|pahunc\w*|pahuc\w*)$/.test(w.s));
    if (at > 0) {
      const from = said[0].s === 'jab' ? 1 : lang === 'te' ? Math.max(0, said.slice(0, at).findIndex(w => /^(?:apis|opis|inti|gar)/.test(w.s))) : 0;
      const spot = said.slice(from, at);
      const leaves = /^(?:bayal|nik)/.test(said[at].s) || (/^vel/.test(said[at].s) && any(spot, /^(?:nunci|nundi)$|nunci$|nundi$/));
      const place = await placeIn(spot.map(w => ({ ...w, raw: w.raw.replace(/(?:నుంచి|నుండి)$/, ''), s: w.s.replace(/(?:nunci|nundi)$/, '') || w.s })), help);
      const title = asTitle(own(without([...said.slice(0, from), ...said.slice(at + 1)], /^(?:jab|to|hi|par|pe|samay|vakt|ani|tab)$/)));
      if (place && title) return `remind me to ${title} when I ${leaves ? 'leave' : 'reach'} ${place}`;
    }
    const { when, rest } = takeWhen(said);
    const ki = rest.findIndex(w => w.raw === 'कि' || w.s === 'ki');
    const title = asTitle(own(without(ki > 0 && ki < rest.length - 1 ? rest.slice(ki + 1) : rest, /^ani$/)));
    return `remind me${title ? ` to ${title}` : ''}${when ? ` ${when}` : ''}`;
  }

  const duration = takeDuration(ws);
  if (any(ws, /^(?:tai?mar|taimer|timer)$/) && !asks) {
    if (ws.some(w => STOP.test(w.s))) return 'cancel the timer';
    return duration ? `set a timer for ${duration.text}` : 'set a timer';
  }
  const wakes = any(ws, /^(?:lepu|lepandi|nidralepu|jagana|jagao|jaga|utana|uta|utao)$/) && (any(ws, /^(?:nanu|muje|naku)$/) || any(ws, /^nidralepu$/));
  if ((any(ws, /^alar(?:a?m|a?n|amu|anu|amlu|am)$/) || wakes) && !asks) {
    if (!wakes && ws.some(w => STOP.test(w.s))) return 'turn off my alarm';
    const { when } = takeWhen(ws);
    return `set an alarm${when ? (when.startsWith('in ') ? ` ${when}` : ` for ${when.replace(/^at /, '')}`) : ''}`;
  }

  // "రవికి … అని మెసేజ్ పంపు", "रवि को मैसेज भेजो कि …", "రవికి … అని చెప్పు".
  const says = any(ws, MESSAGE) && ws.some(w => SEND.test(w.s) || DO.test(w.s));
  const ani = ws.findIndex(w => /^(?:ani|anta)$/.test(w.s));
  const that = ws.findIndex(w => w.raw === 'कि' || /^ki$/i.test(w.raw));
  const told = takePerson(ws, lang);
  // "రవికి చెప్పు నేను రావట్లేదు": told right after the name.
  const direct = !!told?.person && told.rest.length > 1 && TELL.test(told.rest[0].s);
  const tells = direct || (ws.some(w => TELL.test(w.s)) && (lang === 'te' ? ani > 0 : that > 0));
  if ((says || tells) && !asks) {
    const to = told;
    if (to?.person) {
      const app = any(ws, /^v?h?atsa|^vatsap/) ? 'WhatsApp ' : any(ws, /^telegram/) ? 'Telegram ' : '';
      let body = to.rest;
      const end = body.findIndex(w => /^(?:ani|anta)$/.test(w.s));
      const start = body.findIndex(w => w.raw === 'कि' || /^ki$/i.test(w.raw));
      if (lang === 'te' && end >= 0) body = body.slice(0, end);
      else if (lang === 'hi' && start >= 0) body = body.slice(start + 1);
      else if (direct) body = body.slice(1);
      else {
        const m = body.findIndex(w => MESSAGE.test(w.s));
        const verb = body.findIndex((w, i) => i > m && (SEND.test(w.s) || DO.test(w.s)));
        body = [...body.slice(0, Math.max(0, m)), ...(verb >= 0 ? body.slice(verb + 1) : [])];
      }
      // "… on WhatsApp" is where to send it, not what to say.
      while (body.length && (MESSAGE.test(body[0].s) || (body[0].s === 'deks') || (app && /^(?:lo|men|par|pe)$/.test(body[0].s)))) body = body.slice(1);
      return `send a ${app}message to ${help.person(to.person)}${body.length ? ` saying ${own(body)}` : ''}`;
    }
  }

  if (!asks) {
    const file = await sendsFile(ws, lang, help);
    if (file) return file;
  }

  // Money lent and borrowed.
  const owes = any(ws, /^(?:ivali|ivalsi|baki|dena|dene|deni|lena|lene|leni)$/) && !any(ws, /^(?:ceyi|cey|mesej)$/);
  const money = takeAmount(ws);
  if (owes) {
    if (/\bevaru\b.*\bnaku\b|\bnaku\b.*\bevaru\b/.test(line) || /\bmuje\b.*\b(?:kise|kisne|kis se)\b.*\blen/.test(line) || /\bkisko\b.*\bmuje\b.*\bden/.test(line)) return 'who owes me money?';
    if (/\bevariki\b/.test(line) || /\bmuje\b.*\b(?:kisko|kise|kis ko)\b.*\bden/.test(line)) return 'who do I owe?';
  }
  if (money || (owes && any(ws, HOW_MUCH))) {
    const rest = money ? money.rest : ws;
    const back = any(rest, /^(?:tirigi|vapas|venaki|vapasu|lauta\w*)$/);
    const amount = money?.amount ?? 0;
    const names = (list: W[]) => help.person(own(without(list, POLITE, /^(?:ni|nu|ne|ko|se|ki|ku|dagara|nunci|nundi|appu|udar|tirigi|vapas|venaki|ma|na|mera|mere|kal|nina|ivala|aj|repu|iroju|i|roju)$/).filter(w => !isLoan(w))));
    // "రవి నాకు 500 ఇవ్వాలి", "रवि को मुझे 500 देने हैं", "मुझे रवि से 500 लेने हैं".
    if (owes) {
      const i = rest.findIndex(w => /^(?:ivali|ivalsi|baki|den[aei]|len[aei])$/.test(w.s));
      const before = without(rest.slice(0, i), HOW_MUCH);
      const iOwe = lang === 'te' ? !!takePerson(before.filter(w => w.s !== 'naku'), 'te') && !any(before, /^naku$/) : /^den/.test(rest[i].s) ? !/\bko\b.*\bmuje\b/.test(line) : false;
      const who = names((lang === 'te' && iOwe ? before.map(w => (w.to && w.s !== 'naku' ? { ...w, raw: w.to } : w)) : before));
      if (who && !money) return iOwe ? `how much do I owe ${who}?` : `how much does ${who} owe me?`;
      if (who) return iOwe ? `I owe ${who} ${amount}` : `${who} owes me ${amount}`;
    }
    const i = rest.findIndex(w => /^(?:ic(?:a|anu|esa|esanu)|die|diya|di|dia|diye)$/.test(w.s));
    const theirs = rest.findIndex(w => /^(?:ic(?:adu|indi|aru|esadu|esindi|esaru|iesadu))$/.test(w.s));
    const took = rest.findIndex(w => /^(?:tisukuna|tisukunanu|tiskuna|tiskunanu|lie|liya|liye|li)$/.test(w.s));
    if (money && theirs > 0) {
      const who = names(rest.slice(0, theirs).filter(w => !/^(?:naku|maku)$/.test(w.s)));
      if (who) return `${who} ${back ? `paid me back ${amount}` : `gave me ${amount}`}`;
    }
    if (money && lang === 'hi' && /\bne\b.*\bmuje\b/.test(line) && i > 0) {
      const who = names(rest.slice(0, rest.findIndex(w => w.s === 'ne')));
      if (who) return `${who} ${back ? `paid me back ${amount}` : `gave me ${amount}`}`;
    }
    if (money && i > 0) {
      const who = takePerson(without(rest.slice(0, i), /^(?:nenu|maine|main|mai|nina|kal|aj|ivala|tirigi|vapas|venaki)$/), lang);
      if (who?.person) {
        if (back && !rest.slice(i + 1).length) return `I paid ${help.person(who.person)} back ${amount}`;
        const after = rest.slice(i + 1);
        const returns = any(after, /^(?:ista\w*|kareg[aie]|deg[aie]|lautaeg[aie]|tirigi|vapas|rav?ali)$/) || rest.slice(0, i).some(isLoan);
        const when = takeWhen(after).when;
        return `I gave ${help.person(who.person)} ${amount}${returns ? `, he will return it${when ? ` ${when}` : ''}` : ''}`;
      }
    }
    if (money && took > 0 && (rest.some(isLoan) || any(rest, /^(?:dagara|nunci|nundi|se|vada)$/)) && !any(rest, /^(?:kona\w*|karid\w*)$/)) {
      const who = names(rest.slice(0, took));
      if (who) return `I borrowed ${amount} from ${who}`;
    }
    // Spending: "నూడుల్స్ కి 120 ఖర్చు చేశాను", "नूडल्स पर 120 खर्च किए".
    const spends = any(rest, /^karc(?:u|ulu|ayindi|aindi|e|a|a?yayi)?$/);
    if (money && !asks && !any(rest, HOW_MUCH) && (spends || any(rest, /^(?:kona(?:nu)?|karid[aei])$/))) {
      const thing = without(rest, POLITE, DO, /^(?:karc\w*|cesanu|cesa|ayindi|aindi|ayayi|hua|hue|hui|kie|kiye|kiya|ki|ku|mida|kosan|kosam|par|pe|men|ke|lie|liye|ka|kona(?:nu)?|karid[aei]|peti|iroju|roju|i|ivala|aj|nina|kal|hai|hain|anta)$/)
        .map(w => w.to ?? w.raw)
        .join(' ');
      const on = thing ? (await help.en(thing)).replace(/[.!]+$/, '').replace(/^the\s+/i, '').toLowerCase() : '';
      return `I spent ${amount}${on ? ` on ${on}` : ''}${period(ws) === 'yesterday' ? ' yesterday' : ''}`;
    }
  }
  if (!money && any(ws, /^(?:tirigi|vapas|venaki)$/)) {
    const i = ws.findIndex(w => /^(?:ic(?:adu|indi|aru|esadu|esindi|esaru)|die|diye|diya|lauta\w*)$/.test(w.s));
    const mine = lang === 'te' || any(ws, /^muje$/);
    const who = i > 0 && mine ? own(without(ws.slice(0, i), /^(?:naku|maku|muje|tirigi|vapas|venaki|ne|kar|paise|dabulu|dabu)$/)) : '';
    if (who) return `${help.person(who)} paid me back`;
  }
  if (any(ws, /^karc(?:u|ulu)?$/) && any(ws, HOW_MUCH)) return `how much did I spend ${period(ws)}?`;

  const day = any(ws, /^repu$/) || ws.some(isKal) ? 'tomorrow' : 'today';
  if (any(ws, /^(?:vatavaran\w*|veder|vedar|weather|mausam)$/) && ws.length <= 9) return `what's the weather ${day}?`;
  if (asks) return null;
  if (any(ws, /^sail[ea]nt$/)) return any(ws, OFF) || any(ws, /^(?:nunci|se|tisey\w*|hatao)$/) ? 'turn off silent mode' : 'put the phone on silent';
  // "రేపు సాయంత్రం రవికి ఫోన్ చెయ్యాలి": something to do later, not now.
  const must = takeWhen(ws);
  if (must.when && (/ాలి$/.test(ws[ws.length - 1].raw) || /\b(?:karna|jana|dena|lena|karni) (?:hai|he)$/.test(line)) && must.rest.length > 1) {
    return `remind me to ${asTitle(own(without(must.rest, /^(?:nenu|naku|muje|maine)$/)))} ${must.when}`;
  }
  if (ws.some(CALL) && !any(ws, /^(?:ces(?:ad|in|ar)\w*|kiya|vacindi|aya|vaci\w*|enti|evaru|kisne|kiska)$/)) {
    const to = takePerson(ws, lang);
    const rest = to ? to.person : own(ws.filter(w => !CALL(w) && !DO.test(w.s) && !POLITE.test(w.s)));
    if (to || ws.length <= 4) return rest ? `call ${help.person(rest)}` : 'call';
  }

  const percent = text.match(/(\d{1,3})\s*(?:%|శాతం|प्रतिशत|percent)/i)?.[1];
  const loud = any(ws, /^(?:saundu?|v[ao]lyu?mu?|volume|avaj|sabdan|sabdam)$/);
  const bright = any(ws, /^(?:brai?t?nes|braitanes|braitnesu|veluturu|rosni|brightnes)$/);
  if (loud || bright) {
    const what = loud ? 'volume' : 'brightness';
    if (percent) return `set ${what} to ${percent}%`;
    if (any(ws, /^(?:penc(?:u|andi|ey|eyi)|ekuva|bada(?:o|do|na|dena)?|jyada|tej|unca)$/)) return `turn the ${what} up`;
    if (any(ws, /^(?:taginc?(?:u|andi|ey|eyi)|takuva|kam|gata(?:o|do|na|dena)?|dima|dimi)$/)) return `turn the ${what} down`;
  }
  const device = DEVICES.find(([re]) => any(ws, re));
  if (device && ws.length <= 7) {
    const off = ws.some(w => OFF.test(w.s) && w.raw !== 'आप' && !isLoan(w)) || any(ws, /^apu$/);
    const on = any(ws, ON);
    if (off || on) return `turn ${off ? 'off' : 'on'} ${device[1]}`;
  }

  const music = any(ws, /^(?:pata(?:lu|lanu|ni)?|gan[aeo]|songs?|sang|sangs|myujik|miyujik|sangit)$/);
  const plays = any(ws, /^(?:ple|play|bajao|bajana|calao|sunao|vinipincu|petu|petandi|vey(?:i|andi)?|lagao|cey(?:i|andi)?|karo|kardo)$/);
  if (music) {
    if (any(ws, /^(?:nekst|tarvati|taruvati|agla|agli|maro)$/)) return 'next song';
    if (ws.some(w => STOP.test(w.s) && !isLoan(w))) return 'pause the music';
    if (plays) {
      const name = without(ws, POLITE, DO, /^(?:pata(?:lu|lanu|ni)?|gan[aeo]|songs?|sang|sangs|myujik|miyujik|sangit|ple|play|bajao|bajana|calao|sunao|vinipincu|vey(?:i|andi)?|yutyub(?:lo)?|lo|men|par|pe|ka|ki|ke|oka|ek|koi)$/);
      return `play ${name.length ? latinName(own(name)) : 'music'}${any(ws, /^yutyub/) ? ' on YouTube' : ''}`;
    }
  }

  if (any(ws, /^(?:open|opan|opn|terucu|teruvu|terava|teravandi|terici|kol(?:o|en|na|do|dena|iye))$/) && ws.length <= 6) {
    const app = own(without(ws, POLITE, DO, /^(?:open|opan|opn|terucu|teruvu|terava|teravandi|terici|kol(?:o|en|na|do|dena|iye)|yap|ep|ap|app|ni|nu|ko)$/));
    if (app) return `open ${help.app(app) ?? (await help.en(app)).replace(/[.!]+$/, '')}`;
  }
  if (any(ws, /^(?:vetuku|vetakandi|vetiki|vetakava|kanuko|dundo?|dundna|dundkar|dundlo|kojo|kojna)$/) && ws.length <= 8) {
    const what = own(without(ws, POLITE, DO, /^(?:vetuku|vetakandi|vetiki|vetakava|kanuko|dundo?|dundna|dundkar|dundlo|kojo|kojna|na|ma|mera|meri|mere|ni|nu|ko|do|petu|ivu|pon|ponlo|men)$/));
    if (what) return `find my ${(await help.en(what)).replace(/[.!]+$/, '').replace(/^(?:my|the)\s+/i, '').toLowerCase()}`;
  }

  if (ws.length <= 5 && /^(?:idi|ide|ya|ye|yahi)$/.test(ws[0].s) && any(ws, /^(?:na|ma|mera|meri|hamara)$/)) {
    const name = await placeIn(without(ws.slice(1), /^(?:hai|he|na|ma|mera|meri|hamara)$/), help);
    if (/^(?:office|home|gym|school|college)$/.test(name)) return `this is my ${name}`;
  }
  if (ws.length <= 7) {
    if (/\b(?:taim|tain|time|samay)\b.*\b(?:enta|kya|kitn[aei])\b|\b(?:kya|kitn[aei]) (?:taim|samay|baj\w*)\b|\beni gantal/.test(line) && !/\btrain|bas\b/.test(line)) return 'what time is it?';
    if (/\b(?:tedi|tarik|det|deti|tedhi)\b/.test(line) && any(ws, /^(?:i|iroju|ivala|aj|enta|emiti|enti|kya|kaunsi|konsi)$/)) return "what is today's date?";
    if (/\be varan\b|\be varam\b|\b(?:kaun ?sa|konsa|kya) din\b/.test(line)) return 'what day is it today?';
  }
  if (any(ws, /^(?:varsan|varsam|vana|baris)$/) && any(ws, /^(?:padutunda|vastunda|paduta\w*|hogi|padegi|ayegi|aegi)$/) && ws.length <= 8) return `will it rain ${day}?`;
  if (any(ws, /^(?:b[ay]a?t[aeiu]?ri|baitri|carjing)$/) && any(ws, HOW_MUCH)) return 'how much battery is left?';
  return null;
}
