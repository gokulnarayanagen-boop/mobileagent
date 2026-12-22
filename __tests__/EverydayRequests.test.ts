/**
 * Everyday sentences, typed and spoken, through the real reply engine with a
 * pretend phone. The model is loaded but must not be needed: when a request
 * reaches it, the reply is "(model)".
 */
import { createAgentOrchestrator, type AgentContext } from '../src/agent/AgentOrchestrator';
import { ExpenseExclusions, ManualExpenses } from '../src/agent/ExpenseExclusions';
import { tidyRequest } from '../src/agent/Normalize';
import { parseLinkedCommand } from '../src/mesh/LinkedDevices';
import { PlansStore } from '../src/plans/PlansStore';
import type { ChatMessage } from '../src/types/ui';
import { hearRight } from '../src/voice/HeardRight';

const APPS = [
  ['WhatsApp', 'com.whatsapp'], ['YouTube', 'com.google.android.youtube'], ['Instagram', 'com.instagram.android'], ['Netflix', 'com.netflix.mediaclient'],
  ['GPay', 'com.google.android.apps.nbu.paisa.user'], ['PhonePe', 'com.phonepe.app'], ['Kite', 'com.zerodha.kite3'], ['Swiggy: Food Delivery', 'in.swiggy.android'],
  ['Albums', 'com.vivo.gallery'], ['Camera', 'com.android.camera'], ['Brave', 'com.brave.browser'], ['Play Store', 'com.android.vending'], ['Clock', 'com.android.BBKClock'],
  ['Settings', 'com.android.settings'], ['Spotify', 'com.spotify.music'],
].map(([label, packageName]) => ({ label, packageName }));
const PEOPLE = [
  ['Amma', '+919800000001'], ['Ravi Kumar', '+919800000002'], ['Priya', '+919800000003'], ['Yugendher', '+919800000004'], ['Appa', '+919800000005'],
].map(([name, phoneNumber]) => ({ name, phoneNumber }));

interface Phone {
  say: (text: string) => Promise<string>;
  calls: Array<[string, ...unknown[]]>;
  chips: string[];
  history: ChatMessage[];
  generate: jest.Mock;
}

function phone(opts: { model?: (n: number, messages: any[]) => string; loaded?: boolean; ask?: boolean; overrides?: Record<string, unknown>; policies?: any[] } = {}): Phone {
  const calls: Phone['calls'] = [];
  const answers: Record<string, unknown> = {
    isAvailable: true,
    getPermissionStatus: { smsRead: true, smsSend: true, contacts: true, callPhone: true, notificationListener: true, accessibility: true, writeSettings: true },
    requestRuntimePermissions: {},
    getDeviceStatus: { batteryPct: 84, isCharging: false, wifiConnected: true, networkType: 'WiFi', mediaVolumePct: 55, ringVolumePct: 70, alarmVolumePct: 40, brightnessPct: 60, dndEnabled: false, flashlightOn: false, totalRamBytes: 12e9, availRamBytes: 5e9, localTime: '12:30 PM' },
    listInstalledApps: APPS,
    getRecentNotifications: [
      { key: 'k1', packageName: 'com.whatsapp', appName: 'WhatsApp', title: 'Amma', text: 'Dinner is ready', timestamp: Date.now() - 60000, canReply: true },
      { key: 'k2', packageName: 'com.google.android.gm', appName: 'Gmail', title: 'Bank', text: 'Your statement', timestamp: Date.now() - 90000, canReply: false },
    ],
    readSms: [],
    readSmsSince: [],
    getScreenElements: { appName: '', elements: [] },
    performUiAction: { success: true, message: 'ok' },
    controlMedia: { action: 'pause', ok: true },
    setTimer: true, setAlarm: true, setVolume: 50, setBrightness: 50, setFlashlight: true,
    openWifiPanel: { opened: true, mode: 'panel' },
    disableAccessibility: { disabled: true, wasEnabled: true },
    getClipboard: 'clip', setClipboard: true, openUrlInApp: true, openSystemSetting: true, pause: undefined,
    replyToNotification: true,
    seekMedia: true,
    dismissNotifications: { dismissed: 2 },
    ...opts.overrides,
  };
  const special: Record<string, (...a: any[]) => unknown> = {
    openApp: q => {
      const app = APPS.find(a => a.packageName === q);
      if (!app) throw Object.assign(new Error('no app'), { code: 'APP_NOT_FOUND' });
      return app;
    },
    searchContacts: (q: string) => PEOPLE.filter(p => p.name.toLowerCase().includes(String(q).toLowerCase())),
    setHotspot: (enabled: boolean) => ({ enabled, toggled: true, already: false }),
    setDnd: (enabled: boolean) => ({ enabled, applied: true }),
    setAutoRotate: (enabled: boolean) => ({ enabled, applied: true }),
    setRingerMode: (mode: string) => ({ mode, applied: true }),
    setBluetooth: (enabled: boolean) => ({ enabled, mode: 'prompt' }),
    makeCall: (phoneNumber: string) => ({ mode: phoneNumber === '112' ? 'dialer' : 'call', phoneNumber }),
    sendSms: (phoneNumber: string) => ({ sent: true, phoneNumber }),
    openWhatsAppChat: (phoneNumber: string) => ({ opened: true, phoneNumber, sent: false }),
    navigateTo: (destination: string, mode: string) => ({ opened: true, destination, mode }),
    searchMaps: (query: string) => ({ opened: true, query }),
    playMediaQuery: (query: string, app = 'Spotify') => ({ opened: true, query, app }),
    ringDevice: (durationSeconds: number, stop: boolean) => ({ ringing: !stop, durationSeconds }),
    openUrl: (u: string) => u,
  };
  const device: any = new Proxy({}, {
    get: (_t, name: string) => async (...a: unknown[]) => {
      calls.push([name, ...a]);
      if (name in (opts.overrides ?? {}) && typeof opts.overrides![name] === 'function') return (opts.overrides![name] as (...x: unknown[]) => unknown)(...a);
      return special[name] ? special[name](...a) : answers[name];
    },
  });
  let n = 0;
  const generate = jest.fn(async (messages: any[]) => {
    const content = opts.model ? opts.model(n++, messages) : '(model)';
    return { text: content, content, nativeToolCalls: [] };
  });
  const llm: any = { loadModel: jest.fn(), unloadModel: jest.fn(), isLoaded: () => opts.loaded !== false, getLoadedModelPath: () => '/qwen2.5-3b.gguf', generate, stop: jest.fn() };
  const engine = createAgentOrchestrator({ llm, device });
  const history: ChatMessage[] = [];
  const out: Phone = {
    calls, chips: [], history, generate,
    say: async text => {
      let reply = '';
      out.chips = [];
      calls.length = 0;
      const ctx = {
        preferences: { displayName: 'Asha', customInstructions: '', responseStyle: 'concise', memoryEnabled: true, memories: [], activeRoutineId: null, routines: [], webSearch: { enabled: false } },
        runtimeConfig: { contextLength: 4096, threads: 4, temperature: 0.3, gpuOffload: false },
        toolPolicies: opts.policies ?? (opts.ask === false ? ['send_sms', 'make_call', 'reply_to_notification', 'send_whatsapp'].map(name => ({ name, requireApproval: false })) : []),
      } as unknown as AgentContext;
      await engine.runAgentTurn(text, [...history], ctx, { cancelled: false }, {
        onToolTraceUpsert: () => {}, onA2UIMessages: () => {}, onComplete: () => {},
        onTextDelta: t => { reply = t; },
        onFollowUps: c => { out.chips = c; },
      });
      history.push(
        { id: `u${history.length}`, role: 'user', text, timestamp: 1 },
        { id: `a${history.length}`, role: 'assistant', text: reply, timestamp: 1 },
      );
      return reply;
    },
  };
  return out;
}
const did = (p: Phone, name: string) => p.calls.find(c => c[0] === name)?.slice(1);

beforeEach(async () => {
  ManualExpenses.reset();
  ExpenseExclusions.reset?.();
  for (const r of [...PlansStore.all()]) await PlansStore.remove(r.id);
});

describe('one sentence, one right action', () => {
  const rows: Array<[string, string, unknown[], RegExp?]> = [
    // apps
    ['open insta', 'openApp', ['com.instagram.android'], /Opened Instagram/],
    ["hey dex can you please open what's app for me", 'openApp', ['com.whatsapp'], /Opened WhatsApp/],
    ['Open Zerodha Kite.', 'openApp', ['com.zerodha.kite3']],
    ['open swiggy', 'openApp', ['in.swiggy.android']],
    ['go to Instagram', 'openApp', ['com.instagram.android']],
    ['open google pay', 'openApp', ['com.google.android.apps.nbu.paisa.user']],
    ['launch the camera app', 'openApp', ['com.android.camera']],
    ['open my photos', 'openApp', ['com.vivo.gallery']],
    ['I want to open YouTube', 'openApp', ['com.google.android.youtube']],
    // timers and alarms
    ['set a timer for ten minutes', 'setTimer', [600, 'Dex'], /started for 10 minutes/],
    ['timer for half an hour', 'setTimer', [1800, 'Dex']],
    ['start a 1 hour 30 minutes timer', 'setTimer', [5400, 'Dex']],
    ['wake me up at 5.45', 'setAlarm', [5, 45, expect.anything(), []], /5:45 AM/],
    ['set an alarm for half past six in the morning', 'setAlarm', [6, 30, 'Dex', []], /6:30 AM/],
    ['alarm at 6 am every weekday', 'setAlarm', [6, 0, 'Dex', [2, 3, 4, 5, 6]], /on weekdays/],
    // phone settings
    ['turn on the torch', 'setFlashlight', [true]],
    ['flash light off', 'setFlashlight', [false]],
    ['Turn on hot spot', 'setHotspot', [true]],
    ['put my phone on silent', 'setRingerMode', ['silent']],
    ['turn on do not disturb', 'setDnd', [true]],
    ['set the volume to fifty percent', 'setVolume', ['media', 50]],
    ['increase the volume', 'setVolume', ['media', 70]],
    ['reduce brightness', 'setBrightness', [40]],
    ['full brightness', 'setBrightness', [100]],
    ['switch off bluetooth', 'setBluetooth', [false]],
    // music, places
    ['pause the music', 'controlMedia', ['pause']],
    ['next song', 'controlMedia', ['next']],
    ['navigate to Chennai airport', 'navigateTo', ['Chennai airport', expect.anything()]],
    ['ring my phone', 'ringDevice', [8, false]],
    ['call the police', 'makeCall', ['112'], /Press the call button/],
  ];
  test.each(rows.map(([said, name, args, reply]) => [said, name, args, reply ?? /./] as const))('%s', async (said, name, args, reply) => {
    const p = phone();
    const text = await p.say(said);
    expect(did(p, name)).toEqual(args);
    expect(p.generate).not.toHaveBeenCalled();
    expect(text).toMatch(reply);
  });
});

describe('messages and calls: checked on a card first', () => {
  test.each([
    ['call Yugendher sir', /^Call Yugendher \(\+919800000004\)\?/],
    ['call mom', /^Call Amma/],
    ['give appa a call', /^Call Appa/],
    ['text Priya good morning', /message to Priya/],
    ["tell Ravi I'll be late", /message to Ravi Kumar/],
    ["send hi to Amma on what's app", /WhatsApp message to Amma/],
    ["ask Priya if she is coming", /I put it this way[\s\S]*message to Priya/],
    ['message Priya on Instagram saying hello', /can't write in Instagram/],
    ['video call Amma', /not video calls/],
    ['send 500 rupees to Ravi', /can't send money/],
    ['share my location with Priya', /can't share your location/],
    ['send my OTP to Ravi', /very likely a scam/],
    ['text Ravi and Priya I reached home', /One message each for Ravi and Priya/],
    ['call Zoravar', /couldn't find "Zoravar"/],
  ])('%s', async (said, reply) => {
    const p = phone();
    expect(await p.say(said)).toMatch(reply);
    expect(did(p, 'sendSms') ?? did(p, 'makeCall') ?? did(p, 'openWhatsAppChat')).toBeUndefined();
    expect(p.generate).not.toHaveBeenCalled();
  });
  test('with asking turned off: sent when sure, a card when Dex reworded it', async () => {
    const p = phone({ ask: false });
    expect(await p.say('text Priya good morning')).toMatch(/^✓ Sent to Priya/);
    expect(did(p, 'sendSms')).toEqual(['+919800000003', 'good morning']);
    expect(await p.say('ask Priya if she is coming')).toMatch(/I put it this way/);
    expect(did(p, 'sendSms')).toBeUndefined();
  });
  test('a person worked out from a sound gets a card, even with asking turned off', async () => {
    const known = { apps: [], people: PEOPLE.map(x => x.name) };
    const p = phone({ ask: false });
    const call = hearRight(['Go, you Jendher.'], known);
    expect(await p.say(call)).toMatch(/^Call Yugendher \(\+919800000004\)\?/);
    expect(did(p, 'makeCall')).toBeUndefined();
    const message = hearRight(['Message Freeya I am on the way'], known);
    expect(await p.say(message)).toMatch(/message to Priya/);
    expect(did(p, 'sendSms')).toBeUndefined();
    // Heard clearly: called straight away.
    await p.say(hearRight(['Call Amma.'], known));
    expect(did(p, 'makeCall')).toEqual(expect.arrayContaining(['+919800000001']));
  });
  test('"him" is whoever was last talked about', async () => {
    const p = phone();
    await p.say('call Ravi');
    expect(await p.say("tell him I'm running late")).toMatch(/message to Ravi Kumar/);
    expect(await p.say('call him')).toMatch(/^Call Ravi Kumar/);
  });
  test('reply without saying what, then the words', async () => {
    const p = phone();
    expect(await p.say('reply to Amma')).toBe('What should I reply to Amma?');
    expect(await p.say('coming in ten minutes')).toMatch(/^Reply to Amma on WhatsApp\?/);
  });
});

describe('a question back, and its answer', () => {
  test('timer', async () => {
    const p = phone();
    expect(await p.say('set a timer')).toBe('For how long?');
    expect(p.chips).toContain('10 minutes');
    expect(await p.say('10 minutes')).toMatch(/started for 10 minutes/);
    expect(did(p, 'setTimer')).toEqual([600, 'Dex']);
  });
  test('alarm, answered in words', async () => {
    const p = phone();
    expect(await p.say('set an alarm')).toBe('What time?');
    await p.say('half past six in the morning');
    expect(did(p, 'setAlarm')?.slice(0, 2)).toEqual([6, 30]);
  });
  test('message', async () => {
    const p = phone();
    expect(await p.say('send a message to Priya')).toMatch(/What should the text to Priya say\?/);
    expect(await p.say('I reached home')).toMatch(/message to Priya/);
  });
  test('changed their mind', async () => {
    const p = phone();
    await p.say('set a timer');
    expect(await p.say('never mind')).toBe('Okay, leaving it.');
    await p.say('set an alarm');
    expect(await p.say('open the YouTube app')).toBe('Opened YouTube.');
  });
  test('not for a later question', async () => {
    const p = phone();
    await p.say('set a timer');
    await p.say('what is 5 + 5');
    expect(await p.say('10 minutes')).toBe('(model)');
  });
});

describe('plans and money', () => {
  test('reminder, list, cancel by its words', async () => {
    const p = phone();
    expect(await p.say('remind me to call the bank tomorrow at 10 am')).toMatch(/^Done\. I’ll remind you tomorrow at 10:00 AM\.$/);
    expect(await p.say('remind me to drink water every day at 9 am')).toMatch(/every day after that/);
    expect(await p.say('remind me to stretch every hour')).toMatch(/can’t repeat it every hour/);
    expect(await p.say('delete the reminder about calling the bank')).toBe('Deleted the reminder “Call the bank”.');
    expect(await p.say('delete all my reminders')).toBe('Delete all 2 reminders?');
    expect(await p.say('yes')).toBe('Deleted 2 reminders.');
  });
  test("don't forget to …", async () => {
    const p = phone();
    expect(await p.say("don't forget to pay rent tomorrow at 9 am")).toMatch(/^Done\. I’ll remind you tomorrow/);
    expect(await p.say('remember to buy milk')).toMatch(/to your to-do list/);
  });
  test('expenses', async () => {
    const p = phone();
    expect(await p.say('Tell me my total expenses today')).toMatch(/No spending found for \*\*today/);
    expect(await p.say('add 50 rupees for tea')).toMatch(/^✓ Added ₹50 for tea/);
    expect(await p.say('Tell me my total expenses today')).toMatch(/spent \*\*₹50\*\*/);
    expect(await p.say('how much did I spend on food today')).toMatch(/\*\*₹50\*\* on Food/);
    expect(await p.say('spent 200 on petrol yesterday')).toMatch(/yesterday/);
    expect(await p.say('how much did I spend yesterday')).toMatch(/₹200/);
    expect(p.generate).not.toHaveBeenCalled();
  });
  test('one app\'s messages', async () => {
    const p = phone();
    const text = await p.say('read my WhatsApp messages');
    expect(text).toMatch(/Dinner is ready/);
    expect(text).not.toMatch(/statement/);
    expect(did(p, 'readSms')).toBeUndefined();
  });
});

test('two requests in one sentence', async () => {
  const p = phone();
  expect(await p.say('turn off the flashlight and set a timer for 5 minutes')).toBe('✓ Turned off the flashlight.\n✓ Timer started for 5 minutes.');
});

describe('left for the model', () => {
  test.each(['my day was awful', 'best plans for Jio', 'open the door means what', 'why is the sky blue', 'tell me a joke', 'write a message for my boss about leave', 'what is an alarm', 'explain how phone calls work'])('%s', async said => {
    const p = phone();
    expect(await p.say(said)).toBe('(model)');
  });
});

describe('chats that went wrong on the phone', () => {
  const el = (index: number, label: string) => ({ index, label, className: 'View', centerX: 1, centerY: 1, clickable: true, editable: false, scrollable: false });
  const netflix = { getScreenElements: () => ({ appName: 'Netflix', elements: [el(1, 'Asha'), el(2, 'gokul'), el(3, 'Kids')] }) };
  test('What user profiles there in Netflix', async () => {
    const text = await phone({ overrides: netflix }).say('What user profiles there in Netflix');
    expect(text).toMatch(/You can tap these in \*\*Netflix\*\*[\s\S]*gokul/);
  });
  test('Open Netflix and click gokul profile intab', async () => {
    // "in tab": on the paired tablet, with the whole request passed on.
    const tablet = [{ id: 't', name: 'Tab', url: 'http://x', control: true }];
    expect(parseLinkedCommand(tidyRequest('Open Netflix and click gokul profile intab'), tablet)?.command).toEqual({
      kind: 'forward_prompt',
      prompt: 'Open Netflix and click gokul profile',
    });
    // The tablet (or this phone) then does both steps.
    const p = phone({ overrides: netflix });
    expect(await p.say('Open Netflix and click gokul profile')).toBe('Tapped **gokul** in **Netflix**.');
    expect(did(p, 'performUiAction')).toEqual(['click', 2, undefined]);
  });
  test('the model writes the actions as code: they run, and no code is shown', async () => {
    const p = phone({
      overrides: netflix,
      model: () => '{"name":"open_app","arguments":{"query":"Netflix"}}}>{"name":"perform_ui_action","arguments":{"action":"click","elementIndex":1,"text":"gokul"}}',
    });
    const text = await p.say('In Netflix I would like the gokul one');
    expect(text).toMatch(/Tapped \*\*gokul\*\*/);
    expect(text).not.toMatch(/[{}]|perform_ui/);
  });
  test('What profiles available, after opening it', async () => {
    const p = phone({ overrides: netflix });
    await p.say('open Netflix');
    expect(await p.say('What profiles available')).toMatch(/gokul/);
  });
});

describe('replies from the model', () => {
  const call = (name: string, args: object) => `<tool_call>${JSON.stringify({ name, arguments: args })}</tool_call>`;
  test('says it did something it did not: told to do it', async () => {
    const p = phone({ model: n => (n === 0 ? "I've turned on the Wi-Fi for you." : call('set_wifi', { enabled: true })) });
    const text = await p.say('connect my phone to the wireless network');
    expect(did(p, 'openWifiPanel')).toBeDefined();
    expect(text).not.toMatch(/I've turned on/);
  });
  test('keeps saying so: an honest answer', async () => {
    const p = phone({ model: () => 'Done! I have booked the ticket.' });
    expect(await p.say('book me a ticket to Goa')).toMatch(/couldn’t work out how/);
  });
  test('nothing filled in: asks, and the answer finishes it', async () => {
    const p = phone({ model: n => (n === 0 ? call('set_volume', {}) : call('set_volume', { percent: 30 })) });
    expect(await p.say('fix the sound level')).toMatch(/What volume/);
    expect(did(p, 'setVolume')).toBeUndefined();
    await p.say('30');
    expect(did(p, 'setVolume')).toEqual(['media', 30]);
  });
  test('the same action over and over runs once, and the reply says what was done', async () => {
    const p = phone({ model: () => call('open_app', { query: 'YouTube' }) });
    expect(await p.say('I feel like watching something, start it up and tell me')).toMatch(/Opened YouTube/);
    expect(p.calls.filter(c => c[0] === 'openApp')).toHaveLength(1);
  });
  test('an action that does not exist is not shown as done', async () => {
    const p = phone({ model: n => (n === 0 ? call('book_cab', { to: 'home' }) : 'I can’t book cabs, but I can open Uber.') });
    expect(await p.say('get me a cab home')).toBe('I can’t book cabs, but I can open Uber.');
  });
  test('an action the user wants to be asked about shows a card', async () => {
    const p = phone({ model: () => call('open_app', { query: 'YouTube' }), policies: [{ name: 'open_app', requireApproval: true }] });
    expect(await p.say('something to watch would be nice')).toMatch(/Is it okay to do this\?/);
    expect(did(p, 'openApp')).toBeUndefined();
  });
  test('a wrong number in the wording is not passed on', async () => {
    const p = phone({ model: () => 'Amma sent it 45 minutes ago and wants 300 rupees.' });
    expect(await p.say('What did Amma say?')).toMatch(/Dinner is ready/);
  });
  test('a question about the phone is never answered without looking', async () => {
    const p = phone({ model: (n: number) => (n === 0 ? 'Your battery is at 20%. Charge it soon.' : 'You have 84% left, so you are fine.') });
    const text = await p.say('how long before my battery runs out');
    expect(did(p, 'getDeviceStatus')).toBeDefined();
    expect(text).toBe('You have 84% left, so you are fine.');
  });
  test("“you can't” for something it can do: told so, and it does it", async () => {
    const p = phone({ model: (n: number) => (n === 0 ? "You can't directly show what's on Instagram. Try opening the Instagram app." : call('open_app', { query: 'Instagram' })) });
    expect(await p.say('show me what is on Instagram')).toMatch(/Opened Instagram/);
  });
  test('the timer runs for the time they said, not the one the model worked out', async () => {
    const p = phone({ model: () => call('set_timer', { seconds: 780 }) });
    await p.say('the rice needs twelve minutes, let me know when it is ready');
    expect(did(p, 'setTimer')?.[0]).toBe(720);
  });
});
