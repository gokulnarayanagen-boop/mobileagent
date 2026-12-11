import { groupsFor, selectTools, TOOL_GROUPS } from '../src/tools/ToolSelection';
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

  test('memory saving stays available when memory is on', () => {
    expect(selectTools('tell me a joke', null, { memory: true, available })).toEqual(['save_memory']);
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
