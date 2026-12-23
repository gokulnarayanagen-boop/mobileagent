import { answerIn, asTitle, commandIn, typedIn, type Help } from '../src/language/commands';
import { bones, langIn, latinName, sound } from '../src/language/script';

const contacts = ['Ravi', 'Amma', 'Kiran Kumar', 'Mummy', 'Raju'];
const apps = ['YouTube', 'WhatsApp', 'Camera'];
/** As the phone's own translator gave them. */
const english: Record<string, string> = { 'నూడుల్స్': 'Noodles', 'ఆటో': 'Auto', 'नूडल्स': 'Noodles', 'पेट्रोल': 'Petrol', 'రెజ్యూమ్ ఫైల్': 'Resume file', 'रिज्यूमे': 'Resume', 'కూరగాయలు': 'Vegetables' };
const help: Help = {
  en: async t => english[t] ?? t,
  person: t => contacts.find(c => sound(c) === sound(t) || sound(c.split(' ')[0]) === sound(t)) ?? latinName(t),
  app: t => apps.find(a => bones(a).replace(/h/g, '') === bones(t).replace(/h/g, '')) ?? null,
};
const read = async (t: string) => {
  const lang = langIn(t) ?? typedIn(t);
  return lang === 'te' || lang === 'hi' ? commandIn(t, lang, help) : null;
};

test.each([
  // Messages keep the user's own words
  ['రవికి నేను ఆలస్యంగా వస్తాను అని మెసేజ్ పంపు', 'send a message to Ravi saying నేను ఆలస్యంగా వస్తాను'],
  ['రవికి మెసేజ్ పంపు', 'send a message to Ravi'],
  ['రవికి వాట్సాప్ లో నేను రేపు వస్తా అని మెసేజ్ పెట్టు', 'send a WhatsApp message to Ravi saying నేను రేపు వస్తా'],
  ['రవికి లేట్ అవుతుంది అని చెప్పు', 'send a message to Ravi saying లేట్ అవుతుంది'],
  ['రవికి చెప్పు నేను రావట్లేదు', 'send a message to Ravi saying నేను రావట్లేదు'],
  ['रवि को मैसेज भेजो कि मैं देर से आऊंगा', 'send a message to Ravi saying मैं देर से आऊंगा'],
  ['रवि को व्हाट्सएप करो कि कल मिलते हैं', 'send a WhatsApp message to Ravi saying कल मिलते हैं'],
  // Calls
  ['అమ్మకి ఫోన్ చెయ్', 'call Amma'],
  ['మా అమ్మకు ఫోన్ చేయండి', 'call Amma'],
  ['కిరణ్‌కి కాల్ చెయ్', 'call Kiran Kumar'],
  ['मम्मी को कॉल करो', 'call Mammi'],
  // Alarms and timers
  ['రేపు ఉదయం 7 గంటలకు అలారం పెట్టు', 'set an alarm for tomorrow at 7 am'],
  ['రేపు ఉదయం ఏడున్నరకి అలారం పెట్టు', 'set an alarm for tomorrow at 7:30 am'],
  ['20 నిమిషాల్లో నన్ను లేపు', 'set an alarm in 20 minutes'],
  ['అలారం ఆపు', 'turn off my alarm'],
  ['कल सुबह साढ़े सात बजे का अलार्म लगाओ', 'set an alarm for tomorrow at 7:30 am'],
  ['पंद्रह मिनट का टाइमर लगाओ', 'set a timer for 15 minutes'],
  ['పది నిమిషాలు టైమర్ పెట్టు', 'set a timer for 10 minutes'],
  // Reminders, by time and by place
  ['పాలు కొనమని సాయంత్రం 6 గంటలకు గుర్తు చెయ్', 'remind me to పాలు కొనాలి at 6 pm'],
  ['ప్రతి రోజు రాత్రి 9 గంటలకు మందులు వేసుకోమని గుర్తు చెయ్', 'remind me to మందులు వేసుకోవాలి every day at 9 pm'],
  ['ఆఫీస్ నుంచి బయలుదేరినప్పుడు పాలు కొనమని గుర్తు చెయ్', 'remind me to పాలు కొనాలి when I leave office'],
  ['ఇంటికి వెళ్ళినప్పుడు అమ్మకి ఫోన్ చేయమని గుర్తు చెయ్', 'remind me to అమ్మకి ఫోన్ చేయాలి when I reach home'],
  ['రేపు సాయంత్రం రవికి ఫోన్ చెయ్యాలి', 'remind me to రవికి ఫోన్ చెయ్యాలి tomorrow at 5 pm'],
  ['शाम 6 बजे दूध खरीदने की याद दिलाना', 'remind me to दूध खरीदना at 6 pm'],
  ['जब मैं ऑफिस से निकलूं तो दूध खरीदने की याद दिलाना', 'remind me to दूध खरीदना when I leave office'],
  ['हर रोज सुबह 7 बजे दवाई लेने की याद दिलाओ', 'remind me to दवाई लेना every day at 7 am'],
  // Money
  ['రాజుకి 500 రూపాయలు ఇచ్చాను, అతను తిరిగి ఇస్తాడు', 'I gave Raju 500, he will return it'],
  ['రవికి ఐదు వందలు ఇచ్చాను', 'I gave Ravi 500'],
  ['రవి దగ్గర 500 తీసుకున్నాను', 'I borrowed 500 from Ravi'],
  ['నేను రవికి 500 ఇవ్వాలి', 'I owe Ravi 500'],
  ['రవి నాకు ఎంత ఇవ్వాలి?', 'how much does Ravi owe me?'],
  ['రవి డబ్బులు తిరిగి ఇచ్చాడు', 'Ravi paid me back'],
  ['నాకు ఎవరు డబ్బులు ఇవ్వాలి?', 'who owes me money?'],
  ['నేను ఎవరికి డబ్బులు ఇవ్వాలి?', 'who do I owe?'],
  ['मैंने रवि को 500 रुपये दिए, वह वापस करेगा', 'I gave Ravi 500, he will return it'],
  ['रवि ने मुझे 500 रुपये वापस कर दिए', 'Ravi paid me back 500'],
  ['मुझे किससे पैसे लेने हैं?', 'who owes me money?'],
  ['मुझे रवि को 500 देने हैं', 'I owe Ravi 500'],
  ['रवि को मुझे 500 देने हैं', 'Ravi owes me 500'],
  ['నూడుల్స్‌కి 120 ఖర్చు అయింది', 'I spent 120 on noodles'],
  ['पेट्रोल पर 500 रुपये खर्च हुए', 'I spent 500 on petrol'],
  ['ఈ నెల ఎంత ఖర్చు అయింది?', 'how much did I spend this month?'],
  ['आज मेरा कितना खर्च हुआ?', 'how much did I spend today?'],
  // The phone
  ['వైఫై ఆఫ్ చెయ్యి', 'turn off wifi'],
  ['టార్చ్ ఆన్ చెయ్', 'turn on the flashlight'],
  ['ఫోన్ సైలెంట్ లో పెట్టు', 'put the phone on silent'],
  ['యూట్యూబ్ ఓపెన్ చెయ్', 'open YouTube'],
  ['సౌండ్ తగ్గించు', 'turn the volume down'],
  ['వాల్యూమ్ 40% పెట్టు', 'set volume to 40%'],
  ['నాటు నాటు పాట పెట్టు', 'play Natu Natu'],
  ['వాట్సాప్ తెరువు', 'open WhatsApp'],
  ['टॉर्च चालू करो', 'turn on the flashlight'],
  ['आवाज कम करो', 'turn the volume down'],
  ['तुम ही हो गाना चलाओ', 'play Tum Hi Ho'],
  ['టాబ్లెట్‌లో యూట్యూబ్ ఓపెన్ చెయ్', 'open YouTube on my tablet'],
  ['నా టాబ్లెట్ స్క్రీన్ చూపించు', "show my tablet's screen"],
  ['నా మొబైల్ నుండి టాబ్లెట్ కంట్రోల్ చెయ్యాలి', 'control my tablet'],
  ['టాబ్లెట్ రింగ్ చెయ్', 'ring my tablet'],
  ['లాస్ట్ ఫోటో టాబ్లెట్‌కి పంపు', 'send my last photo to my tablet'],
  ['టాబ్లెట్ నుండి లాస్ట్ ఫోటో తీసుకురా', 'get my last photo from my tablet'],
  ['లాస్ట్ 3 ఫోటోలు రవికి పంపించు', 'send my last 3 photos to Ravi'],
  ['టైమ్ ఎంత అయింది?', 'what time is it?'],
  ['ఈ రోజు వాతావరణం ఎలా ఉంది?', "what's the weather today?"],
  ['నా రెజ్యూమ్ ఫైల్ వెతుకు', 'find my resume file'],
  ['ఇది మా ఇల్లు', 'this is my home'],
  // Questions are for the translator
  ['భారతదేశ రాజధాని ఏమిటి?', null],
  ['వైఫై ఎలా ఆన్ చెయ్యాలి?', null],
  ['రవి ఫోన్ చేసాడా?', null],
  ['बिरयानी कैसे बनाते हैं?', null],
])('%s', async (said, expected) => {
  expect(await read(said)).toBe(expected);
});

test.each([
  ['ravi ki 500 icchanu', 'I gave Ravi 500'],
  ['repu udayam 7 gantalaki alarm pettu', 'set an alarm for tomorrow at 7 am'],
  ['ravi ki nenu late ga vastha ani message pettu', 'send a message to Ravi saying nenu late ga vastha'],
  ['maine ravi ko 500 diye', 'I gave Ravi 500'],
  ['kal subah 7 baje ka alarm lagao', 'set an alarm for tomorrow at 7 am'],
  ['wifi off cheyyi', 'turn off wifi'],
])('typed in English letters: %s', async (said, expected) => {
  expect(await read(said)).toBe(expected);
});

test.each(['what is the capital of india', 'call ravi and tell him to come at 5', 'I gave Ravi 500, he will return it', 'do you know Kiran', 'can you play the pump song', 'set an alarm for 7 am tomorrow', 'open the band app', 'me and Sam had tea at 8'])('English is left alone: %s', said => {
  expect(langIn(said)).toBeNull();
  expect(typedIn(said)).toBeNull();
});

test('short answers to what Dex asked', () => {
  const a = (t: string, q: string) => answerIn(t, langIn(t) ?? 'te', q, help);
  expect(a('రవికి', 'Who should I send it to?')).toBe('Ravi');
  expect(a('పది నిమిషాలు', 'For how long?')).toBe('10 minutes');
  expect(a('पांच मिनट', 'For how long?')).toBe('5 minutes');
  expect(a('ఉదయం 7 గంటలకు', 'What time?')).toBe('at 7 am');
  expect(a('అవును', 'Will Ravi give the ₹500 back?')).toBe('yes');
  expect(a('नहीं', 'Will Ravi give the ₹500 back?')).toBe('no');
  expect(a('వదిలెయ్', 'What time?')).toBe('never mind');
});

test('scripts, names and titles', () => {
  expect(langIn('Ravi కి మెసేజ్ పంపు')).toBe('te');
  expect(langIn('my friend రవి is here today')).toBeNull();
  expect(langIn('उद्या सकाळी', 'mr')).toBe('mr');
  expect(langIn('രവി')).toBeNull();
  expect(['రవి', 'किरण', 'लक्ष्मी', 'ரவி', 'ಆಶಾ', 'গোপাল'].map(latinName)).toEqual(['Ravi', 'Kiran', 'Lakshmi', 'Ravi', 'Asha', 'Gopal']);
  expect(asTitle('పాలు కొనాలని')).toBe('పాలు కొనాలి');
});
