import { briefCity, buildMorningBrief, isBriefRequest, nextBriefTime, summarizeNotices } from '../src/brief/MorningBrief';
import { noticeFrom, parseReadRequest, parseReplyRequest } from '../src/agent/MessageRequest';

describe('morning brief', () => {
  test('all parts, with sources numbered in order', async () => {
    const brief = await buildMorningBrief(
      { city: 'Nellore', name: 'Gokul N', now: new Date(2026, 11, 10, 7, 30) },
      {
        weather: async () => ({ place: 'Nellore, Andhra Pradesh', temp: 24, desc: 'mainly clear', emoji: '☀️', min: 20, max: 29, rainChance: 0 }),
        news: async () => [{ title: 'Gold rate today: 22K at ₹7,150', url: 'https://n/1', site: 'The Hindu' }],
        topNews: async () => [
          { title: 'Story one', url: 'https://n/2', site: 'NDTV' },
          { title: 'Story two', url: 'https://n/3', site: 'Indian Express' },
        ],
        agenda: async () => ['Dentist at 4:30 PM'],
        notifications: async () => [
          { appName: 'WhatsApp', title: 'Amma (2 messages)' },
          { appName: 'WhatsApp', title: 'Ravi' },
          { appName: 'WhatsApp', title: 'WhatsApp' },
        ],
      },
    );
    expect(brief.text).toBe(
      [
        '**Good morning, Gokul!**',
        '☀️ **Weather:** 24°C and mainly clear in Nellore, Andhra Pradesh, today 20–29°C, 0% chance of rain.',
        '🪙 **Gold:** Gold rate today: 22K at ₹7,150 (The Hindu) [1]',
        '📅 **Today:** Dentist at 4:30 PM.',
        '💬 **Messages:** WhatsApp: Amma, Ravi.',
        '📰 **Top news:**',
        '- Story one (NDTV) [2]',
        '- Story two (Indian Express) [3]',
      ].join('\n'),
    );
    expect(brief.sources.map(s => s.url)).toEqual(['https://n/1', 'https://n/2', 'https://n/3']);
  });

  test('no city yet, nothing online: still a brief', async () => {
    const brief = await buildMorningBrief(
      { city: null, now: new Date(2026, 11, 10, 18, 0) },
      {
        weather: async () => null,
        news: async () => {
          throw new Error('offline');
        },
        topNews: async () => [],
        agenda: async () => [],
        notifications: async () => [],
      },
    );
    expect(brief.text).toContain('Good evening!');
    expect(brief.text).toContain('set your city in You › Morning note');
    expect(brief.text).toContain('nothing planned');
  });

  test('city from settings, else from what the user told Dex', () => {
    expect(briefCity({ memories: [], brief: { city: 'Chennai' } })).toBe('Chennai');
    expect(briefCity({ memories: [{ id: '1', text: 'I live in Nellore', createdAt: 1 }] })).toBe('Nellore');
    expect(briefCity({ memories: [] })).toBeNull();
  });

  test('next time and requests', () => {
    const now = new Date(2026, 11, 10, 8, 0);
    expect(new Date(nextBriefTime('07:30', now)).getDate()).toBe(11);
    expect(new Date(nextBriefTime('09:00', now)).getHours()).toBe(9);
    expect(isBriefRequest('brief me')).toBe(true);
    expect(isBriefRequest('morning brief')).toBe(true);
    expect(isBriefRequest('every morning at 8 brief me')).toBe(true); // the task route runs first
    expect(isBriefRequest('send hi to amma')).toBe(false);
  });

  test('includes recent SMS in Messages when provided', async () => {
    const brief = await buildMorningBrief(
      { city: 'Nellore', name: 'Gokul', now: new Date(2026, 11, 10, 8, 0) },
      {
        weather: async () => null,
        news: async () => [],
        topNews: async () => [],
        agenda: async () => [],
        notifications: async () => [],
        sms: async () => [{ sender: 'Mom' }, { sender: 'AX-HDFCBK' }],
      },
    );
    expect(brief.text).toContain('💬 **Messages:** SMS: Mom, AX-HDFCBK.');
  });

  test('who is waiting is said instead of every sender', async () => {
    const say = async (waiting: string[] | null) =>
      (await buildMorningBrief(
        { city: null, now: new Date(2026, 11, 10, 8, 0) },
        {
          weather: async () => null, news: async () => [], topNews: async () => [], agenda: async () => [],
          notifications: async () => [{ appName: 'System UI', title: 'Notification cooldown is on' }],
          sms: async () => [{ sender: 'AX-HDFCBK' }],
          waiting: async () => waiting,
        },
      )).text;
    expect(await say(['Amma', 'Ravi'])).toContain('💬 **Waiting for an answer:** Amma, Ravi.');
    expect(await say(['Amma', 'Ravi'])).not.toContain('HDFCBK');
    expect(await say([])).toContain('nobody is waiting');
    expect(await say(null)).toContain('SMS: AX-HDFCBK');
  });

  test('who messaged', () => {
    expect(summarizeNotices([
      { appName: 'WhatsApp', title: 'A' }, { appName: 'WhatsApp', title: 'B' },
      { appName: 'WhatsApp', title: 'C' }, { appName: 'WhatsApp', title: 'D' },
      { appName: 'Gmail', title: 'Bank' },
    ])).toBe('WhatsApp: A, B, C and 1 more · Gmail: Bank');
  });
});

describe('reading and replying', () => {
  test.each([
    ['What did Amma say?', 'Amma'],
    ['what has Yugendher sir sent', 'Yugendher'],
    ['any messages from Ravi', 'Ravi'],
    ["read amma's messages", 'amma'],
    ['did Mom text me', 'Mom'],
    ['what did amma say on whatsapp', 'amma'],
  ])('%s', (p, from) => {
    expect(parseReadRequest(p)).toEqual({ from });
  });

  test('replies', () => {
    expect(parseReplyRequest("reply to Amma: I'll call in 10 minutes")).toEqual({ to: 'Amma', body: "I'll call in 10 minutes" });
    expect(parseReplyRequest('reply amma saying ok')).toEqual({ to: 'amma', body: 'ok' });
    expect(parseReplyRequest('reply: on my way')).toEqual({ to: null, body: 'on my way' });
    expect(parseReplyRequest('what is a reply')).toBeNull();
  });

  test('whose notification', () => {
    expect(noticeFrom('amma', 'Amma (3 messages)')).toBe(true);
    expect(noticeFrom('amma', 'Mom ❤️')).toBe(true);
    expect(noticeFrom('yugendher', 'Yugender Sir')).toBe(true);
    expect(noticeFrom('amma', 'Ravi')).toBe(false);
  });
});
