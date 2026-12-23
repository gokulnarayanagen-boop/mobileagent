/** "Send my resume to Ravi": what counts as a file, and through the reply engine. */
import { createAgentOrchestrator, type AgentContext } from '../src/agent/AgentOrchestrator';
import { parseMessageRequest } from '../src/agent/MessageRequest';
import { buildSendFileSurface, parseSendFile } from '../src/files/sendFile';
import type { ChatMessage } from '../src/types/ui';

const NOW = new Date(2026, 11, 23, 15, 0).getTime();

const cases: Array<[string, object]> = [
  ['send my resume to Ravi', { to: 'Ravi', app: null, file: { label: 'resume' } }],
  ['share my aadhaar card pdf with Asha on WhatsApp', { to: 'Asha', app: 'WhatsApp', file: { type: 'pdf' } }],
  ['send the offer letter to my brother', { to: 'brother', file: { sure: true } }],
  ['email my resume to hr@example.com', { to: 'hr@example.com', app: 'Email' }],
  ['send my resume to HR at hr@example.com', { to: 'hr@example.com', app: 'Email' }],
  ['mail my marksheet to Ravi', { to: 'Ravi', app: 'Email' }],
  ['whatsapp my resume to Ravi', { to: 'Ravi', app: 'WhatsApp' }],
  ['send my resume on whatsapp to Ravi', { to: 'Ravi', app: 'WhatsApp' }],
  ['send Ravi my resume', { to: 'Ravi', file: { label: 'resume' } }],
  ['forward goa trip pdf to Asha', { to: 'Asha', file: { type: 'pdf', label: 'goa trip' } }],
  ['send my last photo to Amma', { to: 'Amma', photos: { count: 1 } }],
  ['send my last 3 photos to Amma', { photos: { count: 3 } }],
  ['send the last screenshot to Ravi', { photos: { album: 'screenshots', count: 1 } }],
  ["send yesterday's photos to Amma", { photos: { count: null, when: { label: 'yesterday' } } }],
  ['send amma yesterday’s photos', { to: 'amma', photos: { when: { label: 'yesterday' } } }],
  ['send a photo to Ravi', { photos: { count: 1 } }],
  ['send my goa trip photos to Asha', { photos: { maybe: 'mine', album: 'goa trip' } }],
  ['send my passport photo to Ravi', { photos: { maybe: 'mine' }, file: { sure: true } }],
  ['send it to Ravi', { back: 'one', to: 'Ravi' }],
  ['share this file with Ravi on telegram', { back: 'one', app: 'Telegram' }],
  ['send these photos to Amma', { back: 'all' }],
  ['send my resume', { to: '' }],
];
test.each(cases)('%s', (said, want) => expect(parseSendFile(said, NOW)).toMatchObject(want));

test.each([
  'send hi to Ravi', 'send happy birthday to Amma', 'send a message to Ravi saying the report is ready', 'send 500 to Ravi', 'send my location to Ravi', 'send Ravi I will be late', 'share my wifi password with Ravi',
  'send my love to Amma', 'send me my resume', 'send my resume to Ravi tomorrow at 5', 'share the internet with my tablet', 'send my resume to google drive', 'what is my resume', 'mail', 'send good morning to dad', 'send https://example.com/a.pdf to Ravi',
])('not a file to send: %s', said => expect(parseSendFile(said, NOW)).toBeNull());

test('messages are still messages', () => {
  expect(parseMessageRequest('send hi to Ravi')).toMatchObject({ recipient: 'Ravi', body: 'hi' });
  expect(parseMessageRequest('tell Ravi I sent the file')).toMatchObject({ recipient: 'Ravi' });
});

const file = (name: string, days = 1, dir = '/storage/emulated/0/Download') => ({ name, path: `${dir}/${name}`, size: 1000, modified: Date.now() - days * 86400000 });
const FILES = [file('Asha_Resume_2024.pdf'), file('Goa trip plan.pdf', 2), file('Goa trip bill.pdf', 3), file('passport_photo.jpg', 4)];
const PHOTOS = [1, 2, 3].map(i => ({ name: `IMG_${i}.jpg`, path: `/storage/emulated/0/DCIM/Camera/IMG_${i}.jpg`, size: 1000, at: Date.now() - i * 1000, width: 3000, height: 4000 }));
const PEOPLE = [{ name: 'Ravi Kumar', phoneNumber: '+91 90000 00001' }, { name: 'Asha', phoneNumber: '+91 90000 00002' }, { name: 'Kiran Rao', phoneNumber: '1' }, { name: 'Kiran Das', phoneNumber: '2' }];

function phone(opts: { allowed?: boolean } = {}) {
  const sent: any[] = [];
  const device: any = new Proxy({}, {
    get: (_t, name: string) => async (...a: any[]) => {
      if (name === 'filesAllowed') return opts.allowed ?? true;
      if (name === 'findFiles') return FILES.filter(f => !a[0].words.length || a[0].words.some((w: string) => f.name.toLowerCase().replace(/[^a-z0-9]/g, '').includes(w)));
      if (name === 'findPhotos') return a[0].album && a[0].album !== 'screenshots' ? { photos: [], total: 0 } : { photos: PHOTOS.slice(0, a[0].limit), total: 3 };
      if (name === 'searchContacts') return PEOPLE.filter(p => p.name.toLowerCase().includes(String(a[0]).toLowerCase()));
      if (name === 'sendFiles') { sent.push(a); return { app: a[1].app === 'Email' ? 'Gmail' : a[1].app }; }
      if (name === 'listInstalledApps' || name === 'getRecentNotifications' || name === 'readSms') return [];
      return undefined;
    },
  });
  const generate = jest.fn(async () => ({ text: '(model)', content: '(model)', nativeToolCalls: [] }));
  const llm: any = { loadModel: jest.fn(), unloadModel: jest.fn(), isLoaded: () => true, getLoadedModelPath: () => '/qwen2.5-3b.gguf', generate, stop: jest.fn() };
  const engine = createAgentOrchestrator({ llm, device });
  const base = { preferences: { displayName: 'Asha', responseStyle: 'concise', memories: [], routines: [], webSearch: { enabled: false } }, runtimeConfig: { contextLength: 4096 }, toolPolicies: [] };
  const run = async (go: (cb: any) => Promise<void>) => {
    let reply = '';
    const cards: any[] = [];
    let data: any = null;
    await go({
      onToolTraceUpsert: () => {},
      onA2UIMessages: (m: any[]) => m.forEach(x => { if (x.updateComponents) cards.push(x.updateComponents.components); if (x.updateDataModel) data = x.updateDataModel.value; }),
      onTextDelta: (t: string) => { reply = t; },
      onComplete: () => {},
    });
    const node = (id: string) => cards.flat().find((c: any) => c.id === id);
    return { reply, cards, data, node };
  };
  return {
    generate, sent,
    say: (text: string, more: object = {}, history: ChatMessage[] = []) => run(cb => engine.runAgentTurn(text, history, { ...base, ...more } as unknown as AgentContext, { cancelled: false }, cb)),
    tap: (name: string, context: object) => run(cb => engine.handleAgentA2UIAction({ action: { surfaceId: 's', name, context, timestamp: 1 } } as any, base as unknown as AgentContext, { cancelled: false }, cb)),
  };
}

test('a card first; only the tap opens the other app, for that person', async () => {
  const p = phone();
  const r = await p.say('send my resume to Ravi');
  expect(r.reply).toBe('**Asha_Resume_2024.pdf** for Ravi Kumar. Check it, then tap **Open to send**. Nothing goes until you tap Send there.');
  expect(r.data.draft).toMatchObject({ recipient: 'Ravi Kumar', phoneNumber: '+91 90000 00001', app: 'WhatsApp' });
  expect(p.sent).toEqual([]);
  expect(p.generate).not.toHaveBeenCalled();
  const payload = r.node('send_btn').action.payload;
  const after = await p.tap('confirm_send_file', { ...payload, recipient: 'Ravi Kumar', resolvedFor: 'Ravi Kumar', phoneNumber: '+91 90000 00001', app: 'WhatsApp' });
  expect(p.sent).toEqual([[[FILES[0].path], { app: 'WhatsApp', number: '+91 90000 00001', email: '' }]]);
  expect(after.reply).toBe('WhatsApp is open with it for Ravi Kumar. Check the name and the file, then tap Send there.');
});

test('two files with that name: the user picks', async () => {
  const p = phone();
  const r = await p.say('send my goa trip pdf to Asha');
  expect(r.reply).toMatch(/^Pick the right file, for Asha\./);
  expect(r.node('file_chips').options).toEqual(['Goa trip plan.pdf', 'Goa trip bill.pdf']);
  await p.tap('confirm_send_file', { ...r.node('send_btn').action.payload, file: 'Goa trip bill.pdf', recipient: 'Asha', resolvedFor: 'Asha', phoneNumber: '2', app: 'Telegram' });
  expect(p.sent[0][0]).toEqual([FILES[2].path]);
});

test('photos, a passport photo, and what was just shown', async () => {
  const p = phone();
  expect((await p.say('send my last 2 photos to Asha')).node('file_0').photos).toHaveLength(2);
  expect((await p.say('send my passport photo to Asha')).node('file_0').title).toBe('passport_photo.jpg');
  await p.say('find my resume');
  expect((await p.say('send it to Ravi')).reply).toMatch(/^\*\*Asha_Resume_2024\.pdf\*\* for Ravi Kumar/);
});

test('nothing by that name, two people, no access, and from another device', async () => {
  const p = phone();
  expect((await p.say('send my marksheet to Ravi')).reply).toMatch(/none is like “marksheet”/);
  const two = await p.say('send my resume to Kiran');
  expect(two.node('match_chips').options).toHaveLength(2);
  expect(two.reply).toMatch(/More than one contact matches/);
  // The name was changed on the card to one that fits two people: never a guess.
  expect((await p.tap('confirm_send_file', { paths: [FILES[0].path], recipient: 'Kiran', resolvedFor: 'Ravi Kumar', phoneNumber: '1', app: 'WhatsApp' })).reply).toMatch(/More than one contact/);
  expect(p.sent).toEqual([]);
  const off = await phone({ allowed: false }).say('send my resume to Ravi');
  expect(off.reply).toMatch(/All files access/);
  const go = off.node('allow').action.payload;
  expect((await p.tap('files_allow', go)).reply).toMatch(/for Ravi Kumar/);
  expect((await p.say('send my resume to Ravi', { skipMeshForward: true })).reply).toMatch(/device they are on/);
});

test('who to is asked when it was not said, and an attached photo can be sent', async () => {
  const p = phone();
  const ask = await p.say('send my resume');
  expect(ask.reply).toBe('Who should I send it to?');
  expect((await p.say('Ravi', {}, [{ id: '1', role: 'assistant', text: ask.reply } as any])).reply).toMatch(/for Ravi Kumar/);
  const r = await p.say('send this to Asha', { attachments: [{ id: 'a', kind: 'image', name: 'bill.jpg', path: '/data/x/bill.jpg', text: '' }] });
  expect(r.reply).toMatch(/^\*\*bill\.jpg\*\* for Asha/);
});

test('files with one name are told apart by folder', () => {
  const [, , card] = buildSendFileSurface('s', { send: [file('a.pdf')], oneOf: [file('a.pdf'), file('a.pdf', 1, '/storage/emulated/0/Documents')], to: 'Asha', number: '', numberLabel: '', app: 'WhatsApp' }) as any[];
  expect(card.updateComponents.components.find((c: any) => c.id === 'file_chips').options).toEqual(['a.pdf', 'a.pdf (Documents)']);
});
