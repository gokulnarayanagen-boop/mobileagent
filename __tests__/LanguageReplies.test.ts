import { createAgentOrchestrator } from '../src/agent/AgentOrchestrator';
import { ManualExpenses } from '../src/agent/ExpenseExclusions';
import { LoanStore } from '../src/day/loans';
import { replyIn } from '../src/language/inLanguage';
import { pieces } from '../src/language/sentences';
import { LanguageNative, Languages } from '../src/language/translate';
import { PlansStore } from '../src/plans/PlansStore';

const llm: any = { loadModel: jest.fn(), unloadModel: jest.fn(), isLoaded: () => false, getLoadedModelPath: () => null, generate: jest.fn(), stop: jest.fn() };
const device: any = new Proxy({}, {
  get: (_, k) => jest.fn(async () => (k === 'searchContacts' ? [{ name: 'Ravi', phoneNumber: '9000000001' }] : k === 'listInstalledApps' ? [{ label: 'YouTube', packageName: 'yt' }] : {})),
});
let onPhone: string[];
let sent: string[];

/** One chat, kept as the app keeps it: what was said, with its English beside it. */
function chat(preferences: object = {}) {
  const agent = createAgentOrchestrator({ llm, device });
  const history: any[] = [];
  return async (prompt: string, ctx: object = {}) => {
    let text = '';
    let chips: string[] = [];
    let needs: string | null = null;
    let english = { asked: '', reply: '' };
    let done = 0;
    await agent.runAgentTurn(
      prompt, [...history],
      { preferences: { displayName: '', customInstructions: '', responseStyle: 'concise', memoryEnabled: false, memories: [], activeRoutineId: null, routines: [], ...preferences } as any, runtimeConfig: { contextLength: 4096, threads: 4, temperature: 0.2, gpuOffload: false }, toolPolicies: [], ...ctx } as any,
      { cancelled: false },
      {
        onToolTraceUpsert: () => {}, onA2UIMessages: () => {},
        onTextDelta: (t: string) => (text = t), onFollowUps: (c: string[]) => (chips = c),
        onEnglish: (asked: string, reply: string) => (english = { asked, reply }), onNeedsLanguage: (l: string) => (needs = l), onComplete: () => (done += 1),
      } as any,
    );
    expect(done).toBe(1);
    history.push({ id: 'u', role: 'user', text: prompt, english: english.asked || undefined }, { id: 'a', role: 'assistant', text, english: english.reply || undefined });
    return { text, chips, needs, english };
  };
}

beforeEach(() => {
  LoanStore.reset();
  ManualExpenses.reset();
  Languages.reset();
  onPhone = ['te', 'hi'];
  sent = [];
  jest.useFakeTimers({ now: new Date(2026, 11, 23, 14, 0), doNotFake: ['setTimeout', 'setImmediate', 'nextTick', 'queueMicrotask'] });
  let n = 0;
  jest.spyOn(PlansStore, 'add').mockImplementation(async i => ({ item: { id: `rem_${(n += 1)}`, ...i, createdAt: 0 }, exact: true }) as never);
  jest.spyOn(PlansStore, 'remove').mockResolvedValue(undefined);
  jest.spyOn(LanguageNative, 'ready').mockImplementation(async () => onPhone as never);
  jest.spyOn(LanguageNative, 'translate').mockImplementation(async (texts, from, to) => {
    sent.push(...texts);
    return texts.map(t => (to === 'en' ? ({ 'నూడుల్స్': 'Noodles', 'భారతదేశ రాజధాని ఏమిటి?': 'What is the capital of India?' } as any)[t] ?? `en(${t})` : t === 'noodles' ? 'నూడుల్స్' : `${to}(${t})`));
  });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('money lent, in Telugu, from start to end', async () => {
  const say = chat();
  const first = await say('రవికి 500 రూపాయలు ఇచ్చాను');
  expect(first.text).toBe('Ravi ఆ ₹500 తిరిగి ఇస్తారా?');
  expect(first.english).toEqual({ asked: 'I gave Ravi 500', reply: 'Will Ravi give the ₹500 back?' });
  // The chip is tapped: it is Telugu on the screen, and Dex still knows what it means.
  const yes = await say(first.chips[0]);
  expect(yes.text).toBe('✓ రాసుకున్నాను: Ravi మీకు **₹500** ఇవ్వాలి. ఎప్పుడు తిరిగి వస్తుందో చెప్పలేదు, కాబట్టి ఒక వారంలో (బుధవారం, డిసెంబర్ 30) గుర్తు చేస్తాను. దీన్ని ఖర్చులో లెక్కించలేదు.');
  expect((await say('నాకు ఎవరు డబ్బులు ఇవ్వాలి?')).text).toBe('Ravi మీకు **₹500** ఇవ్వాలి (ఈరోజు నుంచి).');
  expect((await say('రవి 200 తిరిగి ఇచ్చాడు')).text).toBe('✓ Ravi **₹200** తిరిగి ఇచ్చారు. Ravi ఇంకా మీకు ₹300 ఇవ్వాలి.');
  // Nothing of it went through the translator, only the two chips.
  expect(sent).toEqual(['Yes, it will come back', 'No, count it as spending']);
});

test('the same in Hindi, answered with a word', async () => {
  const say = chat();
  expect((await say('मैंने रवि को 500 रुपये दिए')).text).toBe('क्या Ravi वे ₹500 वापस देंगे?');
  expect((await say('हाँ')).text).toMatch(/^✓ लिख लिया: Ravi को आपको \*\*₹500\*\* देने हैं।/);
  expect((await say('मुझे रवि को 200 देने हैं')).text).toMatch(/आपको Ravi को \*\*₹200\*\* देने हैं/);
});

test('spending: the thing in both languages', async () => {
  const say = chat();
  expect((await say('నూడుల్స్ కి 120 ఖర్చు చేశాను')).text).toBe('✓ నూడుల్స్ కోసం ₹120 కలిపాను (ఆహారం).');
});

test('what Dex says most, by hand and not by the translator', async () => {
  const te = replyIn('te', true);
  const hi = replyIn('hi', true);
  const both = async (en: string) => [await te(en, true), await hi(en, true)];
  expect(await both('**Today:** spent **₹120** across 1 transaction. Top category: **Food** (₹120, 100%).')).toEqual(['**ఈరోజు:** ఒకసారి **₹120** ఖర్చు. ఎక్కువ ఖర్చు: **ఆహారం** (₹120, 100%).', '**आज:** एक बार में **₹120** ख़र्च। सबसे ज़्यादा: **खाना** (₹120, 100%)।']);
  expect(await both('✓ Alarm set for 7:00 AM tomorrow.')).toEqual(['✓ రేపు ఉదయం 7 గంటలకు అలారం పెట్టాను.', '✓ कल सुबह 7 बजे का अलार्म लगा दिया।']);
  expect(await both('✓ Timer started for 10 minutes.')).toEqual(['✓ 10 నిమిషాల టైమర్ మొదలైంది.', '✓ 10 मिनट का टाइमर शुरू हो गया।']);
  expect(await both('Done. I’ll remind you tomorrow at 7:30 PM and every day after that.')).toEqual(['సరే. రేపు రాత్రి 7:30కి, ఆ తర్వాత ప్రతి రోజు గుర్తు చేస్తాను.', 'ठीक है। कल रात 7:30 बजे, फिर हर दिन याद दिलाया जाएगा।']);
  expect(await both('Call Ravi (9000000001)? Tap Call Now.')).toEqual(['Ravi (9000000001) కి కాల్ చేయాలా? Call Now నొక్కండి.', 'Ravi (9000000001) को कॉल करना है? Call Now दबाएँ।']);
  expect(await both('✓ Turned on the flashlight.')).toEqual(['✓ టార్చ్ ఆన్ చేశాను.', '✓ टॉर्च ऑन कर दिया।']);
  expect(await both('✓ I’ll remind you when you reach home: పాలు. It can come a minute or two late.')).toEqual(['✓ ఇంటికి చేరినప్పుడు గుర్తు చేస్తాను: పాలు. ఒకటి రెండు నిమిషాలు ఆలస్యం కావచ్చు.', '✓ घर पहुँचने पर याद दिलाया जाएगा: పాలు। एक-दो मिनट देर हो सकती है।']);
  expect(await both('✓ Saved: your driving licence expires on **12 March 2027**. I’ll remind you on 10 February 2027, on 5 March 2027 and on 11 March 2027.')).toEqual(['✓ సేవ్ చేశాను: మీ డ్రైవింగ్ లైసెన్స్ గడువు **2027 మార్చి 12** తో ముగుస్తుంది. 2027 ఫిబ్రవరి 10, 2027 మార్చి 5, 2027 మార్చి 11 గుర్తు చేస్తాను.', '✓ सेव कर लिया: आपके ड्राइविंग लाइसेंस की आख़िरी तारीख़ **12 मार्च 2027** है। 10 फ़रवरी 2027, 5 मार्च 2027, 11 मार्च 2027 याद दिलाया जाएगा।']);
  expect(await both('Opened the Internet panel — tap Wi-Fi to turn it on.')).toEqual(['ఇంటర్నెట్ ప్యానెల్ తెరిచాను. వైఫై ఆన్ చేయడానికి నొక్కండి.', 'इंटरनेट पैनल खोल दिया। वाई-फ़ाई ऑन करने के लिए दबाएँ।']);
  expect(await both('Opened YouTube.')).toEqual(['YouTube తెరిచాను.', 'YouTube खोल दिया।']);
  expect(await both('One person owes you **₹500**, and you owe 2 people **₹800**.')).toEqual(['ఒకరు మీకు మొత్తం **₹500** ఇవ్వాలి, మీరు 2 మందికి **₹800** ఇవ్వాలి.', 'एक व्यक्ति को आपको कुल **₹500** देने हैं, और आपको 2 लोगों को **₹800** देने हैं।']);
  expect(sent).toEqual([]);
});

test('a message: who, then what, in the words it was said in', async () => {
  const say = chat();
  expect((await say('రవికి మెసేజ్ పంపు')).text).toBe('Ravi కి ఏమని పంపాలి?');
  const card = await say('నేను రేపు వస్తాను');
  expect(card.text).toMatch(/^Ravi \(9000000001\) కి మీ SMS మెసేజ్ ఇదిగో\. చూసి, Send Now నొక్కండి\./);
  expect(sent).toEqual([]);
});

test('without the download: known requests work, others offer it', async () => {
  onPhone = [];
  const say = chat();
  expect(await say('టైమ్ ఎంత అయింది?')).toMatchObject({ text: 'ఇప్పుడు **మధ్యాహ్నం 2 గంటలు**, బుధవారం, 2026 డిసెంబర్ 23.', needs: null });
  // The chips stay in English, and a tap on one is still answered in Telugu.
  expect((await say('రవికి 500 ఇచ్చాను')).chips).toEqual(['Yes, it will come back', 'No, count it as spending']);
  expect((await say('Yes, it will come back')).text).toMatch(/^✓ రాసుకున్నాను: Ravi/);
  expect(await say('భారతదేశ రాజధాని ఏమిటి?')).toMatchObject({ text: '', needs: 'te' });
  expect(LanguageNative.translate).not.toHaveBeenCalled();
});

test('English is untouched, and the cloud gets the message as it is', async () => {
  const say = chat({ language: 'te' });
  expect(await say('what time is it?')).toMatchObject({ text: "It's **2:00 PM** on Wednesday, 23 December 2026.", needs: null, english: { asked: '', reply: '' } });
  expect((await say('I gave Kiran 200')).chips).toEqual(['Yes, it will come back', 'No, count it as spending']);
  expect((await say('Yes, it will come back')).text).toMatch(/^✓ Noted: Kiran owes you/);
  expect((await say('wifi off cheyyi')).needs).toBeNull();
  expect(LanguageNative.translate).not.toHaveBeenCalled();
});

test('a long reply comes in by the sentence, each put across once', async () => {
  const turn = replyIn('te', true);
  expect(await turn('New Delhi is the capital. It is home to', false)).toBe('te(New Delhi is the capital.) ');
  expect(await turn('New Delhi is the capital. It is home to 33 million people. [1]\n\n- **Old** city', true)).toBe('te(New Delhi is the capital.) te(It is home to 33 million people.) [1]\n\n- te(Old city)');
  expect(sent).toEqual(['New Delhi is the capital.', 'It is home to 33 million people.', 'Old city']);
  expect(await replyIn('te', false)('Something new.', true)).toBe('Something new.');
});

test('sentences: lists, amounts, short forms and quotes stay whole', () => {
  const text = (t: string) => pieces(t, true).map(p => p.lead + p.text + p.gap);
  expect(text('Rs. 500 at 7.30 p.m. today. Then go.')).toEqual(['Rs. 500 at 7.30 p.m. today. ', 'Then go.']);
  expect(text('1. Soak rice.\n2. Cook it.')).toEqual(['1. Soak rice.\n', '2. Cook it.']);
  expect(text('✓ Sent to Ravi on WhatsApp: “Hi. Coming.”')).toEqual(['✓ Sent to Ravi on WhatsApp: “Hi. Coming.”']);
  expect(pieces('One. Two', false).map(p => p.whole)).toEqual([true, false]);
  expect(text('```\nlet a = 1. b\n```')).toEqual(['```\n', 'let a = 1. b\n', '```']);
});
