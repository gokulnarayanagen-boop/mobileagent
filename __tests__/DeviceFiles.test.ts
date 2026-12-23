/** One device showing its screen to the other, and passing files, on the user's word only. */
import { createAgentOrchestrator, type AgentContext } from '../src/agent/AgentOrchestrator';
import { personalTurns } from '../src/cloud/CloudEngine';
import { buildDeviceFilesSurface, parseDeviceFiles, readPeerFiles } from '../src/mesh/deviceFiles';
import { DexMesh, type LinkedDevice } from '../src/mesh/DexMesh';
import { parseLinkedCommand } from '../src/mesh/LinkedDevices';
import { fitIn, isOffline, touchOf, whyNot } from '../src/mesh/remote';
import { NetSecrets } from '../src/native/NetSecrets';

const D = '/storage/emulated/0/Download/';
const FILES = ['Asha_Resume_2024.pdf', 'Goa trip plan.pdf', 'LIC_policy.pdf'].map((name, i) => ({ name, path: D + name, size: 200000, modified: Date.now() - (i + 1) * 86400000 }));
const PHOTOS = [1, 2, 3].map(i => ({ name: `IMG_${i}.jpg`, path: `/storage/emulated/0/DCIM/Camera/IMG_${i}.jpg`, size: 1000, at: Date.now() - i * 1000, width: 3000, height: 4000 }));
const TAB: LinkedDevice = { id: 'abcdef0123456789', name: 'Study tab', url: 'http://192.168.1.20:43127', control: true };
const mesh = (more: object = {}) => ({ hostEnabled: true, hostPort: 43127, hostPin: '123456', pairedPeerName: '', pairedPeerUrl: '', offloadMode: 'phone_only', linkedDevices: [TAB], ...more }) as any;

const engineFor = (preferences: object, allowed = true) => {
  const device: any = new Proxy({}, {
    get: (_t, name: string) => async (...a: any[]) => {
      if (name === 'filesAllowed') return allowed;
      if (name === 'findFiles') return FILES.filter(f => !a[0].words.length || a[0].words.some((w: string) => f.name.toLowerCase().replace(/[^a-z0-9]/g, '').includes(w)));
      if (name === 'findPhotos') return { photos: PHOTOS.slice(0, a[0].limit), total: PHOTOS.length };
      if (name === 'getRecentNotifications' || name === 'searchContacts' || name === 'readSms' || name === 'listInstalledApps') return [];
      return undefined;
    },
  });
  const llm: any = { loadModel: jest.fn(), unloadModel: jest.fn(), isLoaded: () => false, getLoadedModelPath: () => null, generate: jest.fn(), stop: jest.fn() };
  const engine = createAgentOrchestrator({ llm, device });
  const base = {
    preferences: { displayName: 'Asha', customInstructions: '', responseStyle: 'concise', memoryEnabled: false, memories: [], activeRoutineId: null, routines: [], webSearch: { enabled: false }, ...preferences },
    runtimeConfig: { contextLength: 4096, threads: 4, temperature: 0.3, gpuOffload: false },
    toolPolicies: [],
  };
  const run = async (go: (cb: any) => Promise<void>) => {
    const said: string[] = [];
    const cards: any[] = [];
    const shown: string[] = [];
    await go({
      onToolTraceUpsert: () => {},
      onA2UIMessages: (m: any[]) => cards.push(...m.filter(x => x.updateComponents).map(x => x.updateComponents.components)),
      onTextDelta: (t: string) => said.push(t),
      onShowDevice: (id: string) => shown.push(id),
      onComplete: () => {},
    });
    const node = (id: string) => cards[cards.length - 1]?.find((c: any) => c.id === id);
    return { reply: said[said.length - 1] ?? '', said, cards, node, shown };
  };
  return {
    engine,
    say: (text: string, more: object = {}) => run(cb => engine.runAgentTurn(text, [], { ...base, ...more } as unknown as AgentContext, { cancelled: false }, cb)),
    tap: (name: string, context: object) => run(cb => engine.handleAgentA2UIAction({ action: { surfaceId: 's', name, context, timestamp: 1 } } as any, base as unknown as AgentContext, { cancelled: false }, cb)),
  };
};

beforeEach(() => {
  jest.spyOn(NetSecrets, 'getSecret').mockResolvedValue('tok');
});
afterEach(() => jest.restoreAllMocks());

const PHONE = mesh();
const TABLET = mesh({ linkedDevices: [], pairedPeerUrl: 'http://192.168.1.2:43127', pairedPeerName: 'Vivo' });

describe('what is meant', () => {
  test.each([
    ['send my resume to my tablet', 'to', 'my resume'],
    ['Send my last 3 photos to Study tab.', 'to', 'my last 3 photos'],
    ['copy my last screenshot to my tab', 'to', 'my last screenshot'],
    ['put my resume on my tablet', 'to', 'my resume'],
    ['send my tablet the last photo', 'to', 'the last photo'],
    ['send it to my tablet', 'to', 'it'],
    ['get my resume from my tablet', 'from', 'my resume'],
    ['send my last photo from my tablet to my phone', 'from', 'my last photo'],
    ['find the resume pdf on my tablet', 'from', 'the resume pdf'],
  ])('%s', (said, way, what) => {
    expect(parseDeviceFiles(said, PHONE)).toMatchObject({ way, what, device: { id: TAB.id } });
  });

  test.each(['send "hello" to my tablet', 'send clipboard to my tablet', 'send milk list to my tablet', 'get clipboard from my tablet', 'open youtube on my tablet', 'send my resume to Ravi', 'find restaurants on my tablet', 'get latest otp from my tablet'])('%s: not about a file', said => {
    expect(parseDeviceFiles(said, PHONE)).toBeNull();
  });

  test('from the tablet to the phone it is paired with', () => {
    expect(parseDeviceFiles('send this photo to my phone', TABLET)).toMatchObject({ way: 'to', device: { id: 'peer', name: 'Vivo' }, ask: { back: 'one' } });
    // This is the phone: nothing else is called that.
    expect(parseDeviceFiles('send this photo to my phone', PHONE)).toBeNull();
  });

  test.each(["show my tablet's screen", 'control my tab from my phone', 'control tab from mobile', 'I want to control my tablet from my mobile', 'mirror my tablet', 'show my tablet', 'open Study tab screen', 'see the screen of my tablet'])('%s: its screen, live', said => {
    expect(parseLinkedCommand(said, [TAB])?.command).toEqual({ kind: 'view_screen' });
  });

  test.each(['read my tablet screen', "what's on my tablet's screen", 'open YouTube on my tablet', 'control the volume', 'show my photos'])('%s: not its live screen', said => {
    expect(parseLinkedCommand(said, [TAB])?.command.kind).not.toBe('view_screen');
  });
});

describe('sending', () => {
  test('looked at on a card first, and only the tap sends it', async () => {
    const send = jest.spyOn(DexMesh, 'sendFile').mockResolvedValue({ status: 200, name: 'Asha_Resume_2024.pdf' });
    const p = engineFor({ mesh: PHONE });
    const r = await p.say('send my resume to my tablet');
    expect(r.reply).toBe('**Asha_Resume_2024.pdf**. Tap **Send** and it goes into Downloads on Study tab.');
    expect(r.node('title').text).toBe('Send to Study tab');
    expect(send).not.toHaveBeenCalled();
    const after = await p.tap('device_send', r.node('go_btn').action.payload);
    expect(send).toHaveBeenCalledWith(TAB.url, 'tok', 'your phone', FILES[0].path);
    expect(after.said).toEqual(['Sending **Asha_Resume_2024.pdf**…', '**Asha_Resume_2024.pdf** is on Study tab now, in Downloads there.']);
    expect(after.node('title').text).toBe('Sent to Study tab');
  });

  test('several photos, and one that doesn’t arrive', async () => {
    const send = jest.spyOn(DexMesh, 'sendFile').mockResolvedValueOnce({ status: 200, name: 'IMG_1.jpg' }).mockRejectedValue(new Error('failed to connect to /192.168.1.20'));
    const p = engineFor({ mesh: PHONE });
    const r = await p.say('send my last 3 photos to my tablet');
    expect(r.node('go_btn')).toMatchObject({ label: 'Send 3 photos', action: { payload: { paths: PHOTOS.map(x => x.path) } } });
    const after = await p.tap('device_send', r.node('go_btn').action.payload);
    expect(send).toHaveBeenCalledTimes(2);
    expect(after.reply).toBe('1 of 3 went over. Can’t reach Study tab. Open Dex on it and keep both on the same Wi-Fi or hotspot.');
    expect(after.cards).toEqual([]);
  });

  test('“my lic policy” is a file only because there is one; other words go as text', async () => {
    const text = jest.spyOn(DexMesh, 'pushClipboard').mockResolvedValue(true);
    const p = engineFor({ mesh: PHONE });
    expect((await p.say('send my lic policy to my tablet')).node('go_btn').label).toBe('Send');
    await p.say('send my best wishes to my tablet');
    expect(text).toHaveBeenCalledWith(TAB.url, 'tok', 'my best wishes');
  });

  test('without access to files the button goes on with it', async () => {
    const r = await engineFor({ mesh: PHONE }, false).say('send my resume to my tablet');
    const button = r.cards[0].find((c: any) => c.component === 'Button');
    expect(button.action).toMatchObject({ name: 'files_allow', payload: { args: { device: 'send my resume to my tablet' } } });
    expect((await engineFor({ mesh: PHONE }).tap('files_allow', button.action.payload)).node('title').text).toBe('Send to Study tab');
  });

  test('a tablet that allows nothing, or none at all, is said', async () => {
    const closed = await engineFor({ mesh: mesh({ linkedDevices: [{ ...TAB, url: '', control: false }] }) }).say('send my resume to my tablet');
    expect(closed.reply).toMatch(/turn on “Let your phone control this device”/);
    const none = engineFor({ mesh: mesh({ linkedDevices: [] }) });
    for (const said of ['send my resume to my tablet', 'get my resume from my tablet', "show my tablet's screen", 'control my tablet']) expect((await none.say(said)).reply).toMatch(/^No tablet is connected to Dex yet/);
  });
});

describe('getting', () => {
  test('names first, the file on a tap, and then it is here', async () => {
    jest.spyOn(DexMesh, 'filesOn').mockResolvedValue({ status: 200, reply: JSON.stringify({ files: FILES.slice(0, 2), all: false }) });
    const get = jest.spyOn(DexMesh, 'getFile').mockResolvedValue({ status: 200, name: 'Goa trip plan.pdf', path: `${D}Goa trip plan.pdf` });
    const p = engineFor({ mesh: PHONE });
    const r = await p.say('get my resume from my tablet');
    expect(DexMesh.filesOn).toHaveBeenCalledWith(TAB.url, 'tok', 'my resume');
    expect(r.node('file_chips').options).toEqual(['Asha_Resume_2024.pdf', 'Goa trip plan.pdf']);
    expect(get).not.toHaveBeenCalled();
    const after = await p.tap('device_get', { ...r.node('go_btn').action.payload, file: 'Goa trip plan.pdf' });
    expect(get).toHaveBeenCalledWith(TAB.url, 'tok', `${D}Goa trip plan.pdf`);
    expect(after.reply).toBe('**Goa trip plan.pdf** is on this device now, in Downloads.');
    expect(after.node('file_0')).toMatchObject({ component: 'FileItem', open: { name: 'file_open' } });
  });

  test('what the other device says is taken only as names', () => {
    const read = readPeerFiles(JSON.stringify({ files: [{ name: 'a.pdf', path: `${D}a.pdf`, size: '5', evil: 1 }, { name: 'x', path: '/data/data/x' }, { path: D }, null], all: 'yes', note: 5 }));
    expect(read).toEqual({ files: [{ name: 'a.pdf', path: `${D}a.pdf`, size: 5, modified: 0 }], all: false, note: undefined, needsAccess: false });
    expect(readPeerFiles('oops').files).toEqual([]);
  });

  test('the side that is asked gives names, never a file', async () => {
    const { engine } = engineFor({});
    expect(JSON.parse(await engine.filesForPeer('my resume'))).toMatchObject({ files: [{ name: 'Asha_Resume_2024.pdf' }], all: false });
    expect(JSON.parse(await engine.filesForPeer('my last 2 photos')).files).toHaveLength(2);
    expect(JSON.parse(await engine.filesForPeer('hello there'))).toEqual({ files: [] });
    expect(JSON.parse(await engineFor({}, false).engine.filesForPeer('my resume'))).toEqual({ files: [], needsAccess: true });
  });

  test('files that are elsewhere have no Open button yet', () => {
    const parts = (buildDeviceFilesSurface('s', { way: 'from', device: TAB, files: FILES, all: true })[2] as any).updateComponents.components;
    expect(JSON.stringify(parts)).not.toMatch(/file_open/);
    expect(parts.find((c: any) => c.id === 'go_btn').label).toBe('Get 3 files');
  });
});

test('the screen opens from the chat, and a device that may not be controlled says so', async () => {
  const p = engineFor({ mesh: PHONE });
  const r = await p.say("show my tablet's screen");
  expect(r.shown).toEqual([TAB.id]);
  const closed = await engineFor({ mesh: mesh({ linkedDevices: [{ ...TAB, control: false }] }) }).say('control my tablet');
  expect(closed.shown).toEqual([]);
  expect(closed.reply).toMatch(/Let your phone control this device/);
});

test('what the other device answered is never sent to Smart answers later', () => {
  const history = [
    { id: '1', role: 'user', text: 'get latest otp from my phone', timestamp: 1 },
    { id: '2', role: 'assistant', text: 'Your code is 112233', timestamp: 2, toolCalls: [{ id: 't', toolName: 'dex_mesh', args: {}, status: 'success' }] },
  ] as any;
  expect([...personalTurns(history)].sort()).toEqual([0, 1]);
});

describe('a finger on the picture', () => {
  const box = fitIn({ w: 400, h: 600 }, { w: 2000, h: 1200 });
  test('the picture fits, in the middle', () => {
    expect(box).toEqual({ x: 0, y: 180, w: 400, h: 240 });
    expect(fitIn({ w: 0, h: 5 }, { w: 1, h: 1 }).w).toBe(0);
  });
  test('tap, long press, drag, and beside it', () => {
    expect(touchOf([{ x: 200, y: 300, t: 0 }, { x: 203, y: 301, t: 90 }], box)).toEqual({ points: [0.5, 0.5], ms: 60 });
    expect(touchOf([{ x: 200, y: 300, t: 0 }, { x: 200, y: 300, t: 800 }], box)).toEqual({ points: [0.5, 0.5], ms: 800 });
    expect(touchOf([{ x: 200, y: 400, t: 0 }, { x: 200, y: 300, t: 100 }, { x: 200, y: 100, t: 200 }], box)).toEqual({ points: [0.5, 0.9167, 0.5, 0.5, 0.5, 0], ms: 200 });
    expect(touchOf([{ x: 200, y: 100, t: 0 }], box)).toBeNull();
    expect(touchOf([], box)).toBeNull();
    const long = Array.from({ length: 200 }, (_x, i) => ({ x: 100 + i, y: 300, t: i * 10 }));
    expect(touchOf(long, box)!.points.length).toBeLessThanOrEqual(50);
  });
});

test('troubles are said in plain words', () => {
  expect(isOffline('failed to connect to /192.168.1.20 (port 43127)')).toBe(true);
  expect(isOffline('Turn on All files access for Dex first.')).toBe(false);
  expect(whyNot(404, 'Unknown endpoint /screen', 'Study tab')).toMatch(/older version/);
  expect(whyNot(401, 'removed', 'Study tab')).toMatch(/Pair them again/);
});
