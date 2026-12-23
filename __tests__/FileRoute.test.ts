/** Files through the real reply engine: found without the model, never sent to the cloud. */
import { createAgentOrchestrator, type AgentContext } from '../src/agent/AgentOrchestrator';
import * as Cloud from '../src/cloud/CloudEngine';
import { buildFilesSurface } from '../src/files/fileCard';
import { NetSecrets } from '../src/native/NetSecrets';
import type { ChatMessage } from '../src/types/ui';

const D = '/storage/emulated/0/Download/';
const FILES = ['Asha_Resume_2024.pdf', 'Goa trip plan.pdf', 'EAadhaar_01.pdf'].map((name, i) => ({ name, path: D + name, size: 1000, modified: Date.now() - (i + 1) * 86400000 }));
const PHOTOS = [1, 2, 3].map(i => ({ name: `IMG_${i}.jpg`, path: `/storage/emulated/0/DCIM/Camera/IMG_${i}.jpg`, size: 1000, at: Date.now() - i * 1000, width: 3000, height: 4000 }));
const APPS = [{ label: 'WhatsApp', packageName: 'com.whatsapp' }, { label: 'Files', packageName: 'com.files' }];

function phone(opts: { allowed?: boolean; model?: string; apps?: typeof APPS; preferences?: object } = {}) {
  const calls: string[] = [];
  const device: any = new Proxy({}, {
    get: (_t, name: string) => async (...a: any[]) => {
      calls.push(name);
      if (name === 'filesAllowed') return opts.allowed ?? true;
      if (name === 'findFiles') return FILES.filter(f => !a[0].words.length || a[0].words.some((w: string) => f.name.toLowerCase().replace(/[^a-z0-9]/g, '').includes(w)));
      if (name === 'findPhotos' && a[0].album && !['screenshots', 'goa trip'].includes(a[0].album)) return { photos: [], total: 0 };
      if (name === 'findPhotos' && a[0].album === 'goa trip') return { photos: PHOTOS.map(x => ({ ...x, path: x.path.replace('DCIM/Camera', 'Pictures/Goa Trip') })), total: 3 };
      if (name === 'findPhotos') return { photos: PHOTOS.slice(0, a[0].limit), total: PHOTOS.length };
      if (name === 'listInstalledApps') return opts.apps ?? APPS;
      if (name === 'openApp') return APPS.find(x => x.packageName === a[0]);
      if (name === 'getRecentNotifications' || name === 'searchContacts' || name === 'readSms') return [];
      return undefined;
    },
  });
  const generate = jest.fn(async (_m: any[]) => ({ text: opts.model ?? '(model)', content: opts.model ?? '(model)', nativeToolCalls: [] }));
  const llm: any = { loadModel: jest.fn(), unloadModel: jest.fn(), isLoaded: () => true, getLoadedModelPath: () => '/qwen2.5-3b.gguf', generate, stop: jest.fn() };
  const engine = createAgentOrchestrator({ llm, device });
  const base = {
    preferences: { displayName: 'Asha', customInstructions: '', responseStyle: 'concise', memoryEnabled: false, memories: [], activeRoutineId: null, routines: [], webSearch: { enabled: false }, ...opts.preferences },
    runtimeConfig: { contextLength: 4096, threads: 4, temperature: 0.3, gpuOffload: false },
    toolPolicies: [],
  };
  const run = async (go: (cb: any) => Promise<void>) => {
    let reply = '';
    const cards: any[] = [];
    const steps: any[] = [];
    calls.length = 0;
    await go({
      onToolTraceUpsert: (t: any) => steps.push(t),
      onA2UIMessages: (m: any[]) => cards.push(...m.filter(x => x.updateComponents).map(x => x.updateComponents.components)),
      onTextDelta: (t: string) => { reply = t; },
      onComplete: () => {},
    });
    return { reply, cards, steps, calls: [...calls] };
  };
  return {
    generate,
    say: (text: string, more: object = {}, history: ChatMessage[] = []) => run(cb => engine.runAgentTurn(text, history, { ...base, ...more } as unknown as AgentContext, { cancelled: false }, cb)),
    tap: (name: string, context: object) => run(cb => engine.handleAgentA2UIAction({ action: { surfaceId: 's', name, context, timestamp: 1 } } as any, base as unknown as AgentContext, { cancelled: false }, cb)),
  };
}

test.each(['find resume pdf in my mobile', 'Find my resume.', 'hey dex where is my resume pdf', 'open my resume', 'check my mobile for resume', 'show the resume pdf from my downloads'])('%s: found, without the model', async said => {
  const p = phone();
  const r = await p.say(said);
  expect(r.reply).toBe('Found **Asha_Resume_2024.pdf** in Downloads. Tap it to open it.');
  expect(r.cards[0][1]).toMatchObject({ component: 'FileItem', title: 'Asha_Resume_2024.pdf' });
  expect(p.generate).not.toHaveBeenCalled();
});

test('access is off: said, with a button that goes on with the search', async () => {
  const p = phone({ allowed: false });
  const r = await p.say('find resume pdf in my mobile');
  expect(r.reply).toBe('To find “resume”, Dex needs Android’s **All files access**. It is off now.');
  expect(r.calls).not.toContain('findFiles');
  expect(r.steps).toEqual([]);
  const button = r.cards[0].find((c: any) => c.component === 'Button');
  expect(button.action.name).toBe('files_allow');
  const after = await phone().tap('files_allow', button.action.payload);
  expect(after.reply).toMatch(/^Found \*\*Asha_Resume_2024\.pdf/);
  expect(after.cards[0][1].text).toBe('File access is on');
});

test('words that may mean something else: only when a file has that name', async () => {
  expect((await phone().say('find goa trip in my phone')).reply).toMatch(/Goa trip plan\.pdf/);
  const p = phone();
  expect((await p.say('find wedding list in my phone')).reply).toBe('(model)');
  expect((await phone({ allowed: false }).say('find goa trip in my phone')).reply).toBe('(model)');
});

test('"open files" is the app, if there is one', async () => {
  const r = await phone().say('open files');
  expect(r.calls).toContain('openApp');
  const none = await phone({ apps: [APPS[0]] }).say('open downloads');
  expect(none.reply).toBe('Your newest files in Downloads, the latest first. Tap one to open it.');
});

test('the model can look too, and what it found is said as it is', async () => {
  const p = phone({ model: '<tool_call>{"name":"find_files","arguments":{"query":"aadhaar"}}</tool_call>' });
  const r = await p.say('my aadhaar document is missing, help me please');
  expect(r.reply).toBe('Found **EAadhaar_01.pdf** in Downloads. Tap it to open it.');
  expect(p.generate).toHaveBeenCalledTimes(1);
});

test('asked from another device: the names are in the words', async () => {
  const r = await phone().say('find my resume', { skipMeshForward: true });
  expect(r.reply).toBe('Found **Asha_Resume_2024.pdf** in Downloads.\n- Asha_Resume_2024.pdf (Downloads)');
});

describe('photos on this phone', () => {
  test('a row in the chat, without the model', async () => {
    const p = phone();
    const r = await p.say('show my last 2 photos');
    expect(r.reply).toBe('Your last 2 photos, the newest first. Tap one to see it big.');
    expect(r.cards[0][1]).toMatchObject({ component: 'PhotoRow', photos: [{ name: 'IMG_1.jpg' }, { name: 'IMG_2.jpg' }] });
    expect(p.generate).not.toHaveBeenCalled();
    expect((await p.say('show me my screenshots')).calls).toContain('findPhotos');
  });

  test('access is off: a button that goes on with the same photos', async () => {
    const r = await phone({ allowed: false }).say('show my last 2 photos');
    expect(r.reply).toMatch(/^To show your photos here/);
    expect(r.calls).not.toContain('findPhotos');
    const button = r.cards[0].find((c: any) => c.component === 'Button');
    const after = await phone().tap('files_allow', button.action.payload);
    expect(after.reply).toBe('Your last 2 photos, the newest first. Tap one to see it big.');
    expect(after.cards[1][1].photos).toHaveLength(2);
  });

  test.each(['show my goa trip photos', 'photos from the goa trip folder', 'show photos of goa trip'])('%s: the folder', async said => {
    const r = await phone().say(said);
    expect(r.reply).toBe('3 photos in your **goa trip** folder. Tap one to see it big.');
    expect(r.cards[0][1].photos).toHaveLength(3);
  });

  test('no such folder: a file by that name, or the web as before', async () => {
    const r = await phone().say('show my aadhaar photo');
    expect(r.reply).not.toMatch(/photo folder/);
    expect(r.calls).toContain('findFiles');
    expect((await phone().say('show me pictures of tigers')).reply).not.toMatch(/folder/);
  });

  test('"open my photos" is still the gallery app', async () => {
    const apps = [...APPS, { label: 'Gallery', packageName: 'com.vivo.gallery' }];
    expect((await phone({ apps }).say('open my photos')).calls).not.toContain('findPhotos');
  });

  test('asked from another device: no pictures are sent, only how many', async () => {
    const r = await phone().say('show photos from today', { skipMeshForward: true });
    expect(r.reply).toBe('3 photos today. Open Dex on that device to see them.');
    expect(r.cards).toEqual([]);
  });

  test('the model can show them too, and nothing about them goes to the cloud', async () => {
    const r = await phone({ model: '<tool_call>{"name":"show_photos","arguments":{"when":"today"}}</tool_call>' }).say('i want to look back at the pics from today, the nice ones');
    expect(r.reply).toBe('3 photos today. Tap one to see it big.');
    expect(Cloud.isPersonalTool('find_photos')).toBe(true);
  });

  test('a picture file that was found has a preview', () => {
    const card = buildFilesSurface('s', [{ name: 'Aadhaar.jpg', path: `${D}Aadhaar.jpg`, size: 5, modified: 9 }, { name: 'a.pdf', path: `${D}a.pdf`, size: 5, modified: 9 }]) as any[];
    const [, first, second] = card[1].updateComponents.components;
    expect(first.photo).toEqual({ path: `${D}Aadhaar.jpg`, name: 'Aadhaar.jpg', size: 5, at: 9 });
    expect(second.photo).toBeUndefined();
  });
});

describe('a file found on the phone never goes to Smart answers', () => {
  const att = { id: 'a', kind: 'pdf' as const, name: 'Asha_Resume_2024.pdf', path: '/att/doc_1.pdf', text: 'Asha, Kotlin developer, secret-word', staysHere: true };

  test('also when a smart answer is asked for', async () => {
    const ask = jest.spyOn(Cloud, 'askClaude').mockResolvedValue({ text: 'cloud', model: 'claude', fallbackUsed: false } as any);
    jest.spyOn(NetSecrets, 'getSecret').mockResolvedValue('key');
    const p = phone({ preferences: { cloud: { mode: 'auto', keyHint: 'sk…', model: 'claude', shareMemories: false } } });
    const r = await p.say('explain this resume step by step', { smart: true, attachments: [att] });
    expect(ask).not.toHaveBeenCalled();
    expect(r.reply).toBe('_Files found on this phone are never sent out. Answered on the phone instead._\n\n(model)');
    expect((await p.say('explain this resume step by step', { attachments: [att] })).reply).toBe('(model)');
    expect(ask).not.toHaveBeenCalled();
    // One the user attached themselves goes, as before.
    await p.say('explain this step by step', { smart: true, attachments: [{ ...att, staysHere: undefined }] });
    expect(ask).toHaveBeenCalledTimes(1);
    ask.mockRestore();
  });

  test('nor anything said about it later', () => {
    const history = [
      { id: '1', role: 'user', text: 'What is compound interest?', timestamp: 1 },
      { id: '2', role: 'assistant', text: 'Interest on interest.', timestamp: 2 },
      { id: '3', role: 'user', text: 'What are the skills?', timestamp: 3, attachments: [att] },
      { id: '4', role: 'assistant', text: 'secret-word and Kotlin', timestamp: 4 },
      { id: '5', role: 'user', text: 'And the college?', timestamp: 5 },
      { id: '6', role: 'assistant', text: 'secret-college', timestamp: 6 },
      { id: '7', role: 'user', text: 'Explain gravity', timestamp: 7 },
      { id: '8', role: 'assistant', text: 'Masses attract.', timestamp: 8, cloudModel: 'Claude' },
    ] as ChatMessage[];
    expect([...Cloud.personalTurns(history)].sort()).toEqual([2, 3, 4, 5]);
    const sent = JSON.stringify(Cloud.buildCloudRequest({ question: 'Give an example', history, preferences: { displayName: '', customInstructions: '', memories: [] } as any, settings: Cloud.DEFAULT_CLOUD }));
    expect(sent).not.toMatch(/secret|Resume|college/);
    expect(sent).toMatch(/Masses attract/);
  });

  test('nor the names of files', () => {
    const found = [
      { id: '1', role: 'user', text: 'find my resume', timestamp: 1 },
      { id: '2', role: 'assistant', text: 'Found **Asha_Resume_2024.pdf**', timestamp: 2, toolCalls: [{ id: 't', toolName: 'find_files', args: {}, status: 'success' }] },
    ] as ChatMessage[];
    expect(Cloud.personalTurns(found).size).toBe(2);
  });
});
