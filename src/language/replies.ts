/**
 * What Dex says most often, written by hand in Telugu and Hindi. The phone's
 * translator turns "Ravi owes you ₹500" into nonsense, and these are the
 * replies that must be right: money, times, who a message goes to.
 */
export type Written = 'te' | 'hi';
type Both = [te: string, hi: string];

const MONTHS: Record<string, Both> = {
  jan: ['జనవరి', 'जनवरी'], feb: ['ఫిబ్రవరి', 'फ़रवरी'], mar: ['మార్చి', 'मार्च'], apr: ['ఏప్రిల్', 'अप्रैल'], may: ['మే', 'मई'], jun: ['జూన్', 'जून'],
  jul: ['జూలై', 'जुलाई'], aug: ['ఆగస్టు', 'अगस्त'], sep: ['సెప్టెంబర్', 'सितंबर'], oct: ['అక్టోబర్', 'अक्टूबर'], nov: ['నవంబర్', 'नवंबर'], dec: ['డిసెంబర్', 'दिसंबर'],
};
const DAYS: Record<string, Both> = {
  sun: ['ఆదివారం', 'रविवार'], mon: ['సోమవారం', 'सोमवार'], tue: ['మంగళవారం', 'मंगलवार'], wed: ['బుధవారం', 'बुधवार'], thu: ['గురువారం', 'गुरुवार'], fri: ['శుక్రవారం', 'शुक्रवार'], sat: ['శనివారం', 'शनिवार'],
};
const KINDS: Record<string, Both> = {
  Food: ['ఆహారం', 'खाना'], Groceries: ['కిరాణా', 'किराना'], Travel: ['ప్రయాణం', 'यात्रा'], Transport: ['ప్రయాణం', 'यात्रा'], Fuel: ['పెట్రోల్', 'पेट्रोल'], Shopping: ['షాపింగ్', 'ख़रीदारी'],
  Bills: ['బిల్లులు', 'बिल'], Health: ['ఆరోగ్యం', 'सेहत'], Entertainment: ['వినోదం', 'मनोरंजन'], Rent: ['అద్దె', 'किराया'], Education: ['చదువు', 'पढ़ाई'], Other: ['ఇతరం', 'अन्य'],
};

/** "7:00 AM" as people say it: "ఉదయం 7 గంటలకు", "सुबह 7 बजे". */
function clock(h: number, m: string, pm: boolean, lang: Written, asks = false): string {
  const at = (h % 12) + (pm ? 12 : 0);
  const te = at < 4 ? 'రాత్రి' : at < 12 ? 'ఉదయం' : at < 16 ? 'మధ్యాహ్నం' : at < 19 ? 'సాయంత్రం' : 'రాత్రి';
  const hi = at < 4 ? 'रात' : at < 12 ? 'सुबह' : at < 16 ? 'दोपहर' : at < 19 ? 'शाम' : 'रात';
  if (lang === 'hi') return `${hi} ${h}${m === '00' ? '' : `:${m}`} बजे`;
  return m === '00' ? `${te} ${h} ${asks ? 'గంటలు' : 'గంటలకు'}` : `${te} ${h}:${m}${asks ? '' : 'కి'}`;
}

const UNITS: Array<[RegExp, Both]> = [
  [/^seconds?$/i, ['సెకన్లు', 'सेकंड']], [/^(?:min|mins|minutes?)$/i, ['నిమిషాలు', 'मिनट']], [/^(?:h|hours?)$/i, ['గంటలు', 'घंटे']], [/^days?$/i, ['రోజులు', 'दिन']], [/^weeks?$/i, ['వారాలు', 'हफ़्ते']], [/^months?$/i, ['నెలలు', 'महीने']], [/^years?$/i, ['సంవత్సరాలు', 'साल']],
];
const ONE_TE: Record<string, string> = { 'సెకన్లు': 'సెకను', 'నిమిషాలు': 'నిమిషం', 'గంటలు': 'గంట', 'రోజులు': 'రోజు', 'వారాలు': 'వారం', 'నెలలు': 'నెల', 'సంవత్సరాలు': 'సంవత్సరం' };

/** "10 minutes" → "10 నిమిషాలు". Null when it is not a length of time. */
export function lengthIn(text: string, lang: Written): string | null {
  const out: string[] = [];
  const left = text.replace(/(\d+|an?|one)\s*([a-z]+)/gi, (whole, n: string, unit: string) => {
    const u = UNITS.find(([re]) => re.test(unit));
    if (!u) return whole;
    const many = /^\d+$/.test(n) ? n : '1';
    const word = u[1][lang === 'te' ? 0 : 1];
    out.push(`${many} ${lang === 'te' && many === '1' ? ONE_TE[word] ?? word : many === '1' ? word.replace('घंटे', 'घंटा').replace('महीने', 'महीना') : word}`);
    return '';
  });
  return out.length && !/[a-z]/i.test(left.replace(/\band\b/gi, '')) ? out.join(' ') : null;
}

/** "7:00 AM tomorrow", "on Friday 25 December": the day first, as it is said. Null when it isn't only a time. */
export function whenIn(text: string, lang: Written): string | null {
  const te = lang === 'te';
  let day = '';
  let time = '';
  let every = '';
  let left = ` ${text.replace(/\*\*/g, '')} `;
  const take = (re: RegExp, use: (...m: string[]) => void) => {
    left = left.replace(re, (...m) => {
      use(...(m as string[]));
      return ' ';
    });
  };
  const inTime = left.match(/^\s*in\s+(.+?)\s*$/i);
  if (inTime) {
    const long = lengthIn(inTime[1], lang);
    return long ? (te ? `${long.replace(/లు$/, 'ల్లో').replace(/ం$/, 'ంలో').replace(/(గంట|నెల|రోజు|సెకను)$/, '$1లో')}` : `${long} में`) : null;
  }
  let after = '';
  take(/\b(and\s+)?every\s+(day|weekday|week|month|year)(?:\s+after\s+that)?\b/i, (_, and, u) => {
    const each = ({ day: ['ప్రతి రోజు', 'हर दिन'], weekday: ['సోమ నుంచి శుక్ర వరకు', 'सोमवार से शुक्रवार'], week: ['ప్రతి వారం', 'हर हफ़्ते'], month: ['ప్రతి నెల', 'हर महीने'], year: ['ప్రతి సంవత్సరం', 'हर साल'] } as Record<string, Both>)[u.toLowerCase()][te ? 0 : 1];
    if (and) after = te ? `, ఆ తర్వాత ${each}` : `, फिर ${each}`;
    else every = each;
  });
  take(/\b(\d{1,2}):(\d{2})\s*(AM|PM)\b/i, (_, h, m, p) => {
    time = clock(Number(h), m, /p/i.test(p), lang);
  });
  take(/\bday after tomorrow\b/i, () => (day = te ? 'ఎల్లుండి' : 'परसों'));
  take(/\b(today|tomorrow|yesterday)\b/i, (_, d) => {
    day = ({ today: ['ఈరోజు', 'आज'], tomorrow: ['రేపు', 'कल'], yesterday: ['నిన్న', 'कल'] } as Record<string, Both>)[d.toLowerCase()][te ? 0 : 1];
  });
  let every1 = false;
  take(/\bevery\b/i, () => (every1 = true));
  take(/\b(sun|mon|tue|wed|thu|fri|sat)(?:day|sday|nesday|rsday|urday|s|r|rs)?\b,?/i, (_, d) => {
    day = `${every1 ? (te ? 'ప్రతి ' : 'हर ') : ''}${DAYS[d.toLowerCase()][te ? 0 : 1]}`;
  });
  take(/\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s+(\d{4}))?\b/i, (_, d, mon, y) => {
    const name = MONTHS[mon.toLowerCase()][te ? 0 : 1];
    const date = te ? `${typeof y === 'string' ? `${y} ` : ''}${name} ${d}` : `${d} ${name}${typeof y === 'string' ? ` ${y}` : ''}`;
    day = day ? `${day}, ${date}` : date;
  });
  if (/[a-z0-9]/i.test(left.replace(/\b(?:at|on|by|for|the|since|and)\b/gi, ''))) return null;
  const said = [every, day, time].filter(Boolean).join(' ');
  return said ? said + after : null;
}

/** "a, b and c", each a day. */
const daysIn = (text: string, lang: Written): string | null => {
  const each = text.split(/,\s*(?:and\s+)?|\s+and\s+/).map(d => whenIn(d, lang));
  return each.every(Boolean) ? each.join(', ') : null;
};

/** $1 as it is, w a time, d a length, n a sum's kind, l a list of days. "" when it was left out. */
type Rule = [RegExp, te: string, hi: string];

/** "ki" is said as part of the word before it only in Telugu letters. */
const RULES: Rule[] = [
  // Alarms, timers, reminders
  [/^Alarm set for (.+)\.$/, '{w1} అలారం పెట్టాను.', '{w1} का अलार्म लगा दिया।'],
  [/^(?:Timer|(.+) timer) started for (.+)\.$/, '{d2} టైమర్ మొదలైంది.', '{d2} का टाइमर शुरू हो गया।'],
  [/^Dismissed ringing alarm\.$/, 'మోగుతున్న అలారం ఆపాను.', 'बजता अलार्म बंद कर दिया।'],
  [/^Opened your timers\.$/, 'మీ టైమర్లు తెరిచాను.', 'आपके टाइमर खोल दिए।'],
  [/^What time\?$/, 'ఎన్ని గంటలకు?', 'कितने बजे?'],
  [/^For how long\?$/, 'ఎంతసేపు?', 'कितनी देर के लिए?'],
  [/^Done\.$/, 'సరే.', 'ठीक है।'],
  [/^I['’]ll remind you ((?:on |today|tomorrow|in |at |every ).+)\.$/, '{l1} గుర్తు చేస్తాను.', '{l1} याद दिलाया जाएगा।'],
  [/^You didn['’]t say when, so pick another time if you like\.$/, 'ఎప్పుడో చెప్పలేదు, కావాలంటే సమయం మార్చుకోండి.', 'आपने समय नहीं बताया, चाहें तो बदल लें।'],
  [/^What should I remind you about\?$/, 'ఏమి గుర్తు చేయాలి?', 'क्या याद दिलाना है?'],
  [/^I['’]ll remind you when you (leave|reach) (?:the )?(.+): (.+)\.$/, '{p2} {v1} గుర్తు చేస్తాను: $3.', '{p2} {v1} याद दिलाया जाएगा: $3।'],
  [/^It can come a few minutes late\.$/, 'కొన్ని నిమిషాలు ఆలస్యం కావచ్చు.', 'कुछ मिनट देर हो सकती है।'],
  [/^Location is not fully on in this phone, so it can['’]t ring yet\.$/, 'ఈ ఫోన్‌లో లొకేషన్ పూర్తిగా ఆన్‌లో లేదు, అందుకే ఇంకా గుర్తు చేయలేను.', 'इस फ़ोन में लोकेशन पूरी तरह चालू नहीं है, इसलिए अभी याद नहीं दिलाया जा सकता।'],
  [/^Noted: (.+), when you (leave|reach) (?:the )?(.+)\.$/, 'రాసుకున్నాను: $1, {p3} {v2}.', 'लिख लिया: $1, {p3} {v2}।'],
  [/^I don['’]t know where your (.+) is yet\.$/, 'మీ {q1} ఎక్కడో నాకు ఇంకా తెలియదు.', 'आपका {q1} कहाँ है, यह अभी पता नहीं।'],
  [/^When you are there, open Dex and say “this is my (.+)”\.$/, 'అక్కడ ఉన్నప్పుడు Dex తెరిచి “ఇది నా {q1}” అని చెప్పండి.', 'वहाँ पहुँचकर Dex खोलें और कहें “यह मेरा {q1} है”।'],
  [/^The reminder works from then on\.$/, 'అప్పటి నుంచి గుర్తు చేస్తాను.', 'उसके बाद से याद दिलाया जाएगा।'],
  [/^Saved: this is your (.+)\.$/, 'సేవ్ చేశాను: ఇది మీ {q1}.', 'सेव कर लिया: यह आपका {q1} है।'],

  // Messages and calls
  [/^Here['’]s your (.+) message to (.+?) \((.+)\)\. Check it, then tap Send Now(?:: .+)?\.$/, '$2 ($3) కి మీ $1 మెసేజ్ ఇదిగో. చూసి, Send Now నొక్కండి.', '$2 ($3) के लिए आपका $1 मैसेज यह रहा। देखकर Send Now दबाएँ।'],
  [/^WhatsApp opens with it typed in, and you tap Send there\.$/, 'WhatsApp తెరుచుకుంటుంది, అక్కడ Send నొక్కండి.', 'WhatsApp खुलेगा, वहाँ Send दबाएँ।'],
  [/^What should the (.+) to (.+) say\?$/, '$2 కి ఏమని పంపాలి?', '$2 को क्या लिखना है?'],
  [/^What should I reply to (.+)\?$/, '$1 కి ఏమని జవాబు ఇవ్వాలి?', '$1 को क्या जवाब देना है?'],
  [/^Who should I send it to\?$/, 'ఎవరికి పంపాలి?', 'किसे भेजना है?'],
  [/^Who should I call\?$/, 'ఎవరికి కాల్ చేయాలి?', 'किसे कॉल करना है?'],
  [/^Call (.+?) \((.+)\)\? Tap Call Now\.$/, '$1 ($2) కి కాల్ చేయాలా? Call Now నొక్కండి.', '$1 ($2) को कॉल करना है? Call Now दबाएँ।'],
  [/^Calling (.+?) \((.+)\)\.$/, '$1 ($2) కి కాల్ వెళ్తోంది.', '$1 ($2) को कॉल लग रहा है।'],
  [/^(.+?) \((.+)\) is ready in your phone app\. Press the call button\.$/, '$1 ($2) నంబర్ ఫోన్ యాప్‌లో సిద్ధంగా ఉంది. కాల్ బటన్ నొక్కండి.', '$1 ($2) का नंबर फ़ोन ऐप में तैयार है। कॉल बटन दबाएँ।'],
  [/^Sent to (.+?) on (WhatsApp|Telegram): (“.+”)$/s, '$1 కి $2 లో పంపాను: $3', '$1 को $2 पर भेज दिया: $3'],
  [/^Sent to (.+?) \((.+?)\) by SMS: (“.+”)$/s, '$1 ($2) కి SMS పంపాను: $3', '$1 ($2) को SMS भेज दिया: $3'],
  [/^Replied to (.+?) on (.+?): (“.+”)$/s, '$1 కి $2 లో జవాబు పంపాను: $3', '$1 को $2 पर जवाब भेज दिया: $3'],
  [/^WhatsApp is open with your message to (.+)\. Tap Send there\.$/, '$1 కి మీ మెసేజ్‌తో WhatsApp తెరిచాను. అక్కడ Send నొక్కండి.', '$1 के लिए आपके मैसेज के साथ WhatsApp खुल गया। वहाँ Send दबाएँ।'],

  // Files, and the other device
  [/^\*\*([^*]+)\*\*\. Tap \*\*(Send|Get)\*\* and it goes into Downloads on (.+)\.$/, '**$1**. **$2** నొక్కితే అది $3 లోని Downloads కి వెళ్తుంది.', '**$1**. **$2** दबाने पर यह $3 के Downloads में चली जाएगी।'],
  [/^These (\d+)\. Tap \*\*(Send|Get)\*\* and they go into Downloads on (.+)\.$/, 'ఈ $1. **$2** నొక్కితే అవి $3 లోని Downloads కి వెళ్తాయి.', 'ये $1. **$2** दबाने पर ये $3 के Downloads में चली जाएँगी।'],
  [/^\*\*([^*]+)\*\* for (.+)\. Check it, then tap \*\*Open to send\*\*\. Nothing goes until you tap Send there\.$/, '$2 కోసం **$1**. చూసుకుని **Open to send** నొక్కండి. అక్కడ మీరు Send నొక్కే వరకు ఏదీ వెళ్ళదు.', '$2 के लिए **$1**. देखकर **Open to send** दबाएँ। वहाँ आपके Send दबाने तक कुछ नहीं जाएगा।'],
  [/^The screen of \*\*([^*]+)\*\* is open\. Tap and swipe on it as if it were in your hand\.$/, '**$1** స్క్రీన్ తెరిచాను. మీ చేతిలో ఉన్నట్టే దానిపై నొక్కండి, జరపండి.', '**$1** की स्क्रीन खुल गई। जैसे वह आपके हाथ में हो, वैसे ही उस पर टैप और स्वाइप करें।'],
  [/^Can['’]t reach (.+)\. Open Dex on it and keep both on the same Wi-Fi or hotspot\.$/, '$1 అందడం లేదు. దానిలో Dex తెరిచి, రెండింటినీ ఒకే Wi-Fi లేదా హాట్‌స్పాట్‌లో ఉంచండి.', '$1 तक पहुँच नहीं हो रही। उस पर Dex खोलें और दोनों को एक ही Wi-Fi या हॉटस्पॉट पर रखें।'],

  // Money
  [/^Noted: (.+) owes you \*\*([^*]+)\*\*(?:, back (?:by )?(.+))?\.$/, 'రాసుకున్నాను: $1 మీకు **$2** ఇవ్వాలి{w3?, | లోపు}.', 'लिख लिया: $1 को आपको **$2** देने हैं{w3?, | तक}।'],
  [/^Noted: you owe (.+) \*\*([^*]+)\*\*(?:, back (?:by )?(.+))?\.$/, 'రాసుకున్నాను: మీరు $1 కి **$2** ఇవ్వాలి{w3?, | లోపు}.', 'लिख लिया: आपको $1 को **$2** देने हैं{w3?, | तक}।'],
  [/^That makes (.+) in all\.$/, 'మొత్తం $1 అయింది.', 'कुल $1 हो गए।'],
  [/^You didn['’]t say when it comes back, so I['’]ll remind you in a week, on (.+)\.$/, 'ఎప్పుడు తిరిగి వస్తుందో చెప్పలేదు, కాబట్టి ఒక వారంలో ({w1}) గుర్తు చేస్తాను.', 'कब वापस होगा, यह नहीं बताया, इसलिए एक हफ़्ते में ({w1}) याद दिलाया जाएगा।'],
  [/^It is not counted as spending\.$/, 'దీన్ని ఖర్చులో లెక్కించలేదు.', 'इसे ख़र्च में नहीं गिना गया।'],
  [/^Will (.+) give the (.+) back\?$/, '$1 ఆ $2 తిరిగి ఇస్తారా?', 'क्या $1 वे $2 वापस देंगे?'],
  [/^Added (₹[\d,.]+) for (.+) to your spending\.$/, '$2 కోసం ఇచ్చిన $1 మీ ఖర్చులో కలిపాను.', '$2 के लिए $1 आपके ख़र्च में जोड़ दिए।'],
  [/^(.+) gave back \*\*([^*]+)\*\*\.$/, '$1 **$2** తిరిగి ఇచ్చారు.', '$1 ने **$2** वापस कर दिए।'],
  [/^You gave (.+) back \*\*([^*]+)\*\*\.$/, 'మీరు $1 కి **$2** తిరిగి ఇచ్చారు.', 'आपने $1 को **$2** वापस कर दिए।'],
  [/^Nothing is left\.$/, 'ఇంకేమీ బాకీ లేదు.', 'अब कुछ बाकी नहीं।'],
  [/^(.+) still owes you (.+)\.$/, '$1 ఇంకా మీకు $2 ఇవ్వాలి.', '$1 को अभी आपको $2 और देने हैं।'],
  [/^You still owe (.+) (₹[\d,.]+)\.$/, 'మీరు ఇంకా $1 కి $2 ఇవ్వాలి.', 'आपको अभी $1 को $2 और देने हैं।'],
  [/^You owe (.+?) \*\*(₹[\d,.]+)\*\*, (since|due back|was due back) (.+)\.$/, 'మీరు $1 కి **$2** ఇవ్వాలి ({w4} {s3}).', 'आपको $1 को **$2** देने हैं ({w4} {s3})।'],
  [/^(.+?) owes you \*\*(₹[\d,.]+)\*\*, (since|due back|was due back) (.+)\.$/, '$1 మీకు **$2** ఇవ్వాలి ({w4} {s3}).', '$1 को आपको **$2** देने हैं ({w4} {s3})।'],
  [/^(One|\d+) (?:person owes|people owe) you \*\*([^*]+)\*\*\.$/, '{c1} మీకు మొత్తం **$2** ఇవ్వాలి.', '{c1} को आपको कुल **$2** देने हैं।'],
  [/^You owe (one person|\d+ people) \*\*([^*]+)\*\*\.$/, 'మీరు {c1} కి మొత్తం **$2** ఇవ్వాలి.', 'आपको {c1} को कुल **$2** देने हैं।'],
  [/^(One|\d+) (?:person owes|people owe) you \*\*([^*]+)\*\*, and you owe (one person|\d+ people) \*\*([^*]+)\*\*\.$/, '{c1} మీకు మొత్తం **$2** ఇవ్వాలి, మీరు {c3} కి **$4** ఇవ్వాలి.', '{c1} को आपको कुल **$2** देने हैं, और आपको {c3} को **$4** देने हैं।'],
  [/^Nothing noted: as far as I know, (.+) doesn['’]t owe you anything\.$/, 'ఏమీ రాసి లేదు: నాకు తెలిసి $1 మీకు ఏమీ ఇవ్వక్కర్లేదు.', 'कुछ लिखा नहीं है: $1 को आपको कुछ नहीं देना है।'],
  [/^Nobody, as far as I know\..*$/s, 'నాకు తెలిసి ఎవరూ లేరు. “రవికి 500 ఇచ్చాను, తిరిగి ఇస్తాడు” అని చెప్తే రాసుకుని గుర్తు చేస్తాను.', 'मेरी जानकारी में कोई नहीं। “मैंने रवि को 500 दिए, वह वापस करेगा” कहें, तो लिखकर याद दिलाया जाएगा।'],
  [/^Added (₹[\d,.]+) for (.+) \((.+)\)\.$/, '{t2} కోసం $1 కలిపాను ({n3}).', '{t2} के लिए $1 जोड़ दिए ({n3})।'],
  [/^(Today|Yesterday|This week|This month|Last month|Last 7 days|Last 30 days): \*\*([^*]+)\*\* spent\.$/, '{r1}: **$2** ఖర్చు.', '{r1}: **$2** ख़र्च।'],
  [/^\*\*(Today|Yesterday|This week|This month|Last month|Last 7 days|Last 30 days):\*\* spent \*\*([^*]+)\*\* across (\d+) transactions?\.$/, '**{r1}:** {e3} **$2** ఖర్చు.', '**{r1}:** {e3} **$2** ख़र्च।'],
  [/^Top category: \*\*([^*]+)\*\* \((.+)\)\.$/, 'ఎక్కువ ఖర్చు: **{n1}** ($2).', 'सबसे ज़्यादा: **{n1}** ($2)।'],
  [/^Nothing counted for \*\*([^*]+)\*\* yet\.$/, '**{r1}** ఇంకా ఖర్చు ఏమీ లేదు.', '**{r1}** अभी कोई ख़र्च नहीं।'],

  // Expiry dates
  [/^(?:Saved|Changed): (.+) (?:expires|ends) on \*\*([^*]+)\*\*\.$/, 'సేవ్ చేశాను: {x1} గడువు **{w2}** తో ముగుస్తుంది.', 'सेव कर लिया: {y1} की आख़िरी तारीख़ **{w2}** है।'],
  [/^(Your .+): \*\*([^*]+)\*\*, (?:in (.+)|today|tomorrow)\.$/, '{x1}: **{w2}**.', '{x1}: **{w2}**।'],

  // The phone
  [/^Turned (on|off) (.+)\.$/, '{g2} {o1} చేశాను.', '{g2} {o1} कर दिया।'],
  [/^(.+) is already (on|off)\.$/, '{g1} ఇప్పటికే {o2} లో ఉంది.', '{g1} पहले से {o2} है।'],
  [/^Opened the Internet panel — tap (.+) to turn it (on|off)\.$/, 'ఇంటర్నెట్ ప్యానెల్ తెరిచాను. {g1} {o2} చేయడానికి నొక్కండి.', 'इंटरनेट पैनल खोल दिया। {g1} {o2} करने के लिए दबाएँ।'],
  [/^Opened (.+) settings — tap the switch to turn it (on|off)\.$/, '{g1} సెట్టింగ్స్ తెరిచాను. {o2} చేయడానికి స్విచ్ నొక్కండి.', '{g1} की सेटिंग खोल दी। {o2} करने के लिए स्विच दबाएँ।'],
  [/^Tap Allow on the popup to turn Bluetooth on\.$/, 'బ్లూటూత్ ఆన్ చేయడానికి పాపప్‌లో Allow నొక్కండి.', 'ब्लूटूथ ऑन करने के लिए पॉपअप में Allow दबाएँ।'],
  [/^(?:Set media volume to|Media volume is now(?: about)?) (.+?)\.$/, 'సౌండ్ ఇప్పుడు $1.', 'आवाज़ अब $1 है।'],
  [/^(?:Set brightness to|Brightness is now(?: about)?) (.+?)\.$/, 'బ్రైట్‌నెస్ ఇప్పుడు $1.', 'ब्राइटनेस अब $1 है।'],
  [/^Sound mode set to Silent\.$/, 'ఫోన్ సైలెంట్‌లో పెట్టాను.', 'फ़ोन साइलेंट पर कर दिया।'],
  [/^Sound mode set to Vibrate\.$/, 'ఫోన్ వైబ్రేట్‌లో పెట్టాను.', 'फ़ोन वाइब्रेट पर कर दिया।'],
  [/^Sound mode set to Ring \(Silent mode off\)\.$/, 'సైలెంట్ తీసేశాను, ఫోన్ రింగ్ అవుతుంది.', 'साइलेंट हटा दिया, अब फ़ोन बजेगा।'],
  [/^Battery is (\d+%) \((charging|on battery)\).*$/, 'బ్యాటరీ $1 ఉంది{b2}.', 'बैटरी $1 है{b2}।'],
  [/^Opened (?:\*\*)?([^*]+?)(?:\*\*)?\.$/, '$1 తెరిచాను.', '$1 खोल दिया।'],
  [/^Opened \*\*([^*]+)\*\* for “(.+)”\.$/, '“$2” కోసం $1 తెరిచాను.', '“$2” के लिए $1 खोल दिया।'],
  [/^Playing \*\*([^*]+)\*\* on YouTube\.$/, 'YouTube లో **$1** ప్లే అవుతోంది.', 'YouTube पर **$1** चल रहा है।'],
  [/^Paused(?: playback)?\.$/, 'పాట ఆపాను.', 'गाना रोक दिया।'],
  [/^(?:Resumed playback|Playing again)\.$/, 'మళ్ళీ ప్లే అవుతోంది.', 'फिर से चल रहा है।'],
  [/^Skipped to next track\.$/, 'తర్వాతి పాట పెట్టాను.', 'अगला गाना लगा दिया।'],
  [/^I couldn['’]t find an app called [“"](.+)[”"] on this (?:phone|device)\.$/, 'ఈ ఫోన్‌లో “$1” అనే యాప్ కనిపించలేదు.', 'इस फ़ोन पर “$1” नाम का ऐप नहीं मिला।'],
  [/^Found \*\*([^*]+)\*\* in (.+)\.$/, '**$1** దొరికింది ($2).', '**$1** मिल गई ($2)।'],
  [/^Tap (?:it|one) to open it\.$/, 'తెరవడానికి నొక్కండి.', 'खोलने के लिए दबाएँ।'],

  // The time, and talk
  [/^It's \*\*([^*]+)\*\* on (.+)\.$/, 'ఇప్పుడు **{k1}**, {w2}.', 'अभी **{k1}** हैं, {w2}।'],
  [/^Today is (.+)\.$/, 'ఈరోజు {w1}.', 'आज {w1} है।'],
  [/^It's (.+) today \((.+)\)\.$/, 'ఈరోజు {w1} ({w2}).', 'आज {w1} है ({w2})।'],
  [/^Which city are you in\?$/, 'మీరు ఏ ఊరిలో ఉన్నారు?', 'आप किस शहर में हैं?'],
  [/^It['’]s (.+?°C) and (.+) in (.+) now\.$/, '$3 లో ఇప్పుడు $1, {t2}.', '$3 में अभी $1 है, {t2}।'],
  [/^Today (.+?°C), (\d+%) chance of rain\.$/, 'ఈరోజు $1, వర్షం పడే అవకాశం $2.', 'आज $1, बारिश की संभावना $2।'],
  [/^(?:Hey|Hello|Hi)(, .+)?! How can I help\?$/, 'నమస్తే$1! ఏం చేయమంటారు?', 'नमस्ते$1! क्या मदद चाहिए?'],
  [/^You['’]re welcome! Let me know if you need anything else\.$/, 'పర్వాలేదు! ఇంకేమైనా కావాలంటే చెప్పండి.', 'कोई बात नहीं! और कुछ चाहिए तो बताइए।'],
  [/^You['’]re welcome!$/, 'పర్వాలేదు!', 'कोई बात नहीं!'],
  [/^Let me know if you need anything else\.$/, 'ఇంకేమైనా కావాలంటే చెప్పండి.', 'और कुछ चाहिए तो बताइए।'],
  [/^Okay, leaving it\.$/, 'సరే, వదిలేస్తున్నాను.', 'ठीक है, रहने देते हैं।'],
  [/^Cancelled\. Nothing was sent or changed\.$/, 'రద్దు చేశాను. ఏమీ పంపలేదు, ఏమీ మార్చలేదు.', 'रद्द कर दिया। कुछ भेजा या बदला नहीं गया।'],
  [/^Nothing planned this week\.$/, 'ఈ వారం ఏమీ లేదు.', 'इस हफ़्ते कुछ नहीं है।'],
];

const PLACES: Record<string, Both> = { office: ['ఆఫీస్', 'ऑफ़िस'], home: ['ఇల్లు', 'घर'], gym: ['జిమ్', 'जिम'], school: ['స్కూల్', 'स्कूल'], college: ['కాలేజ్', 'कॉलेज'] };
const PLACES_FROM: Record<string, string> = { office: 'ఆఫీస్', home: 'ఇంటి' };
const PERIODS: Record<string, Both> = {
  today: ['ఈరోజు', 'आज'], yesterday: ['నిన్న', 'कल'], 'this week': ['ఈ వారం', 'इस हफ़्ते'], 'this month': ['ఈ నెల', 'इस महीने'], 'last month': ['గత నెల', 'पिछले महीने'], 'last 7 days': ['గత 7 రోజులు', 'पिछले 7 दिन'], 'last 30 days': ['గత 30 రోజులు', 'पिछले 30 दिन'],
};
const GADGETS: Record<string, Both> = {
  'the flashlight': ['టార్చ్', 'टॉर्च'], bluetooth: ['బ్లూటూత్', 'ब्लूटूथ'], 'wi-fi': ['వైఫై', 'वाई-फ़ाई'], 'mobile hotspot': ['హాట్‌స్పాట్', 'हॉटस्पॉट'], hotspot: ['హాట్‌స్పాట్', 'हॉटस्पॉट'], 'mobile data': ['మొబైల్ డేటా', 'मोबाइल डेटा'], location: ['లొకేషన్', 'लोकेशन'], 'airplane mode': ['ఎయిర్‌ప్లేన్ మోడ్', 'एयरप्लेन मोड'], 'do not disturb': ['డు నాట్ డిస్టర్బ్', 'डू नॉट डिस्टर्ब'], 'auto-rotate': ['ఆటో రొటేట్', 'ऑटो रोटेट'],
};
const PAPERS: Array<[RegExp, Both]> = [
  [/driving licence/i, ['డ్రైవింగ్ లైసెన్స్', 'ड्राइविंग लाइसेंस']], [/passport/i, ['పాస్‌పోర్ట్', 'पासपोर्ट']], [/insurance/i, ['ఇన్సూరెన్స్', 'बीमा']], [/warranty/i, ['వారంటీ', 'वारंटी']],
];

/** Rules for more than one sentence have a sentence's end inside them. */
const SPANS = /(?:\\[.?]|[!?]) (?=\S)|\.\*\$/;

/**
 * The hand-written version of one sentence, or null when there is none (then
 * it goes to the translator). `more` puts single words into the language;
 * `several` is for a few sentences that belong together.
 */
export async function writtenIn(sentence: string, lang: Written, more: (words: string) => Promise<string>, several = false): Promise<string | null> {
  const te = lang === 'te';
  const n = te ? 0 : 1;
  for (const [re, teText, hiText] of RULES) {
    if (several && !SPANS.test(re.source)) continue;
    const m = sentence.trim().match(re);
    if (!m) continue;
    let ok = true;
    const part = async (kind: string, i: number, rest?: string): Promise<string> => {
      const said = m[i] ?? '';
      const need = (v: string | null | undefined): string => {
        if (!v) ok = false;
        return v ?? '';
      };
      switch (kind) {
        case 'w': {
          // {w3?, | లోపు}: only with something in it, and what goes around it.
          if (rest !== undefined) {
            if (!said) return '';
            const [before, after] = rest.split('|');
            const when = need(whenIn(said, lang));
            return `${before}${when}${/^(?:today|tomorrow)$/.test(said) ? '' : after}`;
          }
          return need(whenIn(said, lang));
        }
        case 'l': return need(whenIn(said, lang) ?? daysIn(said, lang));
        case 'd': return need(lengthIn(said, lang)).replace(/లు$/, 'ల').replace(/నిమిషం$/, 'నిమిషం').replace(/గంట$/, 'గంట');
        case 'k': {
          const t = said.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
          return t ? clock(Number(t[1]), t[2], /p/i.test(t[3]), lang, true) : need(null);
        }
        case 'n': return KINDS[said]?.[n] ?? said;
        case 't': return (await more(said)).replace(/[.।]+$/, '');
        case 'r': return PERIODS[said.toLowerCase()]?.[n] ?? need(null);
        case 'g': return GADGETS[said.toLowerCase()]?.[n] ?? said;
        case 'o': return te ? (said === 'on' ? 'ఆన్' : 'ఆఫ్') : said === 'on' ? 'ऑन' : 'ऑफ़';
        case 'b': return said === 'charging' ? (te ? ', ఛార్జ్ అవుతోంది' : ', चार्ज हो रही है') : '';
        case 's': return te ? (said === 'since' ? 'నుంచి' : 'తిరిగి ఇవ్వాలి') : said === 'since' ? 'से' : 'तक';
        case 'q': return PLACES[said.toLowerCase()]?.[n] ?? said;
        case 'p': return te ? `${PLACES_FROM[said.toLowerCase()] ?? said}` : PLACES[said.toLowerCase()]?.[1] ?? said;
        case 'v': return te ? (said === 'leave' ? 'నుంచి బయలుదేరినప్పుడు' : 'కి చేరినప్పుడు') : said === 'leave' ? 'से निकलने पर' : 'पहुँचने पर';
        case 'c': return /one/i.test(said) ? (te ? 'ఒకరు' : 'एक व्यक्ति') : `${said.replace(/\D/g, '')} ${te ? 'మంది' : 'लोगों'}`;
        case 'e': return said === '1' ? (te ? 'ఒకసారి' : 'एक बार में') : te ? `${said} సార్లు కలిపి` : `${said} बार में कुल`;
        case 'y':
        case 'x': {
          const paper = PAPERS.find(([p]) => p.test(said));
          if (kind === 'y') return `${/वारंटी/.test(paper?.[1][1] ?? '') ? 'आपकी' : 'आपके'} ${paper?.[1][1] ?? said.replace(/^your\s+/i, '')}`;
          return paper ? `${te ? 'మీ ' : 'आपका '}${paper[1][n]}` : said.replace(/^your\s+/i, te ? 'మీ ' : 'आपका ');
        }
        default: return '';
      }
    };
    let out = '';
    let at = 0;
    const text = te ? teText : hiText;
    for (const hit of text.matchAll(/\{(\w)(\d)(?:\?([^}]*))?\}|\$(\d)/g)) {
      out += text.slice(at, hit.index);
      out += hit[4] ? m[Number(hit[4])] ?? '' : await part(hit[1], Number(hit[2]), hit[3]);
      at = hit.index! + hit[0].length;
    }
    if (!ok) return null;
    return (out + text.slice(at)).replace(/ఒకరు కి/, 'ఒకరికి').replace(/ఇంటి కి/, 'ఇంటికి').replace(/ఆఫీస్ కి/, 'ఆఫీస్‌కి').replace(/మంది కి/, 'మందికి');
  }
  return null;
}
