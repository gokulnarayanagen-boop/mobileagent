import { groupsFor, plainlyMeant, selectTools, TOOL_GROUPS } from '../src/tools/ToolSelection';
import { buildSystemPrompt, TOOL_SPECS } from '../src/tools/ToolRegistry';
import type { UserPreferences } from '../src/types/ui';

const available = (n: string) => !!TOOL_SPECS[n];

describe('picking tools for a request', () => {
  test('every tool belongs to a group', () => {
    const grouped = new Set(Object.values(TOOL_GROUPS).flatMap(g => g.tools));
    expect(Object.keys(TOOL_SPECS).filter(t => !grouped.has(t))).toEqual([]);
  });

  test.each([
    ['turn on the torch', 'device'],
    ['set an alarm for 6 am', 'time'],
    ['send hi to amma on whatsapp', 'messages'],
    ['play some music', 'media'],
    ["what's my otp", 'money'],
    ['turn off the tv', 'home'],
    ['open youtube', 'apps'],
  ])('%s → %s', (p, group) => {
    expect(groupsFor(p)).toContain(group);
  });

  test('plain conversation gets no tools at all', () => {
    expect(selectTools('tell me a joke', null, { memory: false, available })).toEqual([]);
  });

  test('a follow-up keeps the previous subject', () => {
    const tools = selectTools('make it louder', 'play some music', { memory: false, available });
    expect(tools).toContain('control_media');
    expect(tools).toContain('set_volume');
  });

  // Offered with every message, a small model used it for everything it could not place.
  test('memory saving is offered for lasting facts, not for small talk', () => {
    const saves = (t: string, memory = true) => selectTools(t, null, { memory, available }).includes('save_memory');
    expect(saves('remember that my locker is 42')).toBe(true);
    expect(saves('I am allergic to peanuts')).toBe(true);
    expect(saves('my sister lives in Chennai')).toBe(true);
    expect(saves('tell me a joke')).toBe(false);
    expect(saves('my day was awful')).toBe(false);
    expect(saves('I am allergic to peanuts', false)).toBe(false);
  });

  test.each([
    ['it is too dark here, give me some light', 'set_flashlight'],
    ['share internet from my phone', 'set_hotspot'],
    ['I need cash, where is an ATM', 'search_maps'],
    ['stop the screen from turning when I lie down', 'set_auto_rotate'],
    ['I cannot find my phone, make it ring', 'ring_phone'],
    ['let Priya know I am late', 'send_sms'],
    ['put on some old songs', 'play_media_query'],
    ['I do not want any calls for an hour', 'set_dnd'],
  ])('%s → %s is among the first', (said, tool) => {
    expect(selectTools(said, null, { memory: true, available }).slice(0, 4)).toContain(tool);
  });

  test('what must be read first, and what can be done', () => {
    const look = (t: string) => plainlyMeant(t, available).look;
    expect(look('is my phone about to die')).toBe('get_device_status');
    expect(look('who sang this')).toBe('get_now_playing');
    expect(look('did the bank send me a code')).toBe('get_latest_otp');
    expect(look('how does a battery work')).toBeNull();
    expect(look('turn on the torch')).toBeNull();
    expect(plainlyMeant('show me what is on Instagram', available).act).toBe('open_app');
    expect(plainlyMeant('why is the sky blue', available)).toEqual({ look: null, act: null });
  });

  test('far fewer tools than the full list', () => {
    const tools = selectTools('turn on the torch', null, { memory: true, available });
    expect(tools.length).toBeLessThan(15);
    expect(tools).toContain('set_flashlight');
  });
});

describe('the prompt with picked tools', () => {
  const prefs = {
    displayName: 'Gokul', customInstructions: '', responseStyle: 'concise', memoryEnabled: true,
    memories: [{ id: 'm', text: 'Likes tea', createdAt: 1 }], activeRoutineId: null, routines: [],
  } as unknown as UserPreferences;

  test('is much shorter, and the start is the same for every request', () => {
    const all = buildSystemPrompt(prefs, '2026-12-11T09:00:00Z');
    const torch = buildSystemPrompt(prefs, '2026-12-11T09:00:00Z', { only: ['set_flashlight', 'save_memory'] });
    const chat = buildSystemPrompt(prefs, '2026-12-11T09:00:00Z', { only: [] });
    expect(torch.length).toBeLessThan(all.length / 3);
    expect(torch).toContain('set_flashlight');
    expect(torch).not.toContain('send_whatsapp');
    expect(chat).not.toContain('<tool_call>');
    // Profile and memories come before the tools, so they can be reused.
    const shared = torch.slice(0, torch.indexOf('Call a tool'));
    expect(chat.startsWith(shared.trimEnd())).toBe(true);
    expect(shared).toContain('Likes tea');
  });
});
