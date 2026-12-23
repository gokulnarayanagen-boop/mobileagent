import { estimateTokens } from '../src/agent/ContextWindow';
import {
  buildSystemPrompt,
  dropToolNames,
  parseToolCalls,
  requiresApproval,
  TOOL_SPECS,
} from '../src/tools/ToolRegistry';
import type { ToolPolicyItem, UserPreferences } from '../src/types/ui';

const BASE_PREFS: UserPreferences = {
  displayName: 'Gokul',
  customInstructions: 'Always confirm before messaging anyone.',
  responseStyle: 'concise',
  memoryEnabled: true,
  memories: [
    { id: 'm1', text: 'Mom is saved under +919876543210', createdAt: 1000 },
  ],
  activeRoutineId: 'r_focus',
  routines: [
    {
      id: 'r_focus',
      name: 'Deep Focus',
      subtitle: 'Hold non-urgent alerts',
      instructions: 'Minimize interruptions unless urgent.',
      samplePrompt: 'Enable focus mode',
      builtIn: true,
    },
  ],
};

describe('ToolRegistry', () => {
  test('registers all 55 tools', () => {
    expect(Object.keys(TOOL_SPECS)).toHaveLength(55);
    expect(TOOL_SPECS.send_whatsapp.defaultConfirm).toBe(true);
    expect(TOOL_SPECS.send_telegram.defaultConfirm).toBe(true);
    // Examples name a contact; a sample number gets copied by small models.
    for (const t of Object.values(TOOL_SPECS)) {
      expect(t.parametersHint).not.toMatch(/\+?\d{7,}/);
    }
    expect(TOOL_SPECS.control_ir_appliance).toBeDefined();
    expect(TOOL_SPECS.control_ir_appliance.defaultConfirm).toBe(false);
    expect(TOOL_SPECS.ring_phone).toBeDefined();
    expect(TOOL_SPECS.ring_phone.defaultConfirm).toBe(false);
    expect(TOOL_SPECS.create_reminder).toBeDefined();
    expect(TOOL_SPECS.get_calendar_events).toBeDefined();
    expect(TOOL_SPECS.delete_calendar_event).toBeDefined();
    expect(TOOL_SPECS.navigate_to).toBeDefined();
    expect(TOOL_SPECS.search_maps).toBeDefined();
    expect(TOOL_SPECS.play_media_query).toBeDefined();
    expect(TOOL_SPECS.get_now_playing).toBeDefined();
    expect(TOOL_SPECS.send_email).toBeDefined();
    expect(TOOL_SPECS.save_contact).toBeDefined();
    expect(TOOL_SPECS.open_clock).toBeDefined();
    expect(TOOL_SPECS.get_latest_otp).toBeDefined();
    expect(TOOL_SPECS.dismiss_notifications).toBeDefined();
    expect(TOOL_SPECS.get_expense_summary).toBeDefined();
    expect(TOOL_SPECS.fetch_url).toBeDefined();
    expect(TOOL_SPECS.save_memory).toBeDefined();
    expect(TOOL_SPECS.forget_memory).toBeDefined();
    expect(TOOL_SPECS.search_past_chats).toBeDefined();
    expect(TOOL_SPECS.get_device_status).toBeDefined();
    expect(TOOL_SPECS.set_hotspot).toBeDefined();
    expect(TOOL_SPECS.set_hotspot.defaultConfirm).toBe(false);
    expect(TOOL_SPECS.set_ringer_mode).toBeDefined();
    expect(TOOL_SPECS.set_ringer_mode.defaultConfirm).toBe(false);
    expect(TOOL_SPECS.set_dnd).toBeDefined();
    expect(TOOL_SPECS.set_dnd.defaultConfirm).toBe(false);
    expect(TOOL_SPECS.set_auto_rotate).toBeDefined();
    expect(TOOL_SPECS.set_auto_rotate.defaultConfirm).toBe(false);
    expect(TOOL_SPECS.control_media).toBeDefined();
    expect(TOOL_SPECS.control_media.defaultConfirm).toBe(false);
    expect(TOOL_SPECS.set_wifi).toBeDefined();
    expect(TOOL_SPECS.set_wifi.defaultConfirm).toBe(false);
    expect(TOOL_SPECS.set_bluetooth).toBeDefined();
    expect(TOOL_SPECS.set_bluetooth.defaultConfirm).toBe(false);
    expect(TOOL_SPECS.open_system_setting).toBeDefined();
    expect(TOOL_SPECS.open_system_setting.defaultConfirm).toBe(false);
    expect(TOOL_SPECS.pause_accessibility).toBeDefined();
    expect(TOOL_SPECS.pause_accessibility.defaultConfirm).toBe(false);
    expect(TOOL_SPECS.send_sms.defaultConfirm).toBe(true);
    expect(TOOL_SPECS.read_sms.defaultConfirm).toBe(false);
  });

  test('parses single and multiple <tool_call> blocks and strips tags from cleanText', () => {
    const raw =
      'Checking battery and inbox.\n' +
      '<tool_call>{"name": "get_device_status", "arguments": {}}</tool_call>\n' +
      '<tool_call>{"name": "read_sms", "arguments": {"limit": 5}}</tool_call>';

    const parsed = parseToolCalls(raw);
    expect(parsed.cleanText).toBe('Checking battery and inbox.');
    expect(parsed.calls).toEqual([
      { name: 'get_device_status', arguments: {} },
      { name: 'read_sms', arguments: { limit: 5 } },
    ]);
  });

  test('falls back to fenced JSON tool calls when <tool_call> tags are omitted', () => {
    const raw =
      'Opening WhatsApp for you.\n```json\n{"name": "open_app", "arguments": {"query": "WhatsApp"}}\n```';

    const parsed = parseToolCalls(raw);
    expect(parsed.cleanText).toBe('Opening WhatsApp for you.');
    expect(parsed.calls).toEqual([
      { name: 'open_app', arguments: { query: 'WhatsApp' } },
    ]);
  });

  test('merges native tool_calls and ignores unknown tool names', () => {
    const raw =
      'Trying tool.\n<tool_call>{"name": "delete_all_files", "arguments": {}}</tool_call>';

    const parsed = parseToolCalls(raw, [
      { name: 'search_contacts', arguments: { query: 'Alex' } },
      { name: 'nonexistent_tool', arguments: {} },
    ]);

    expect(parsed.calls).toEqual([
      { name: 'search_contacts', arguments: { query: 'Alex' } },
    ]);
  });

  test('enforces default Tier-2 approval and respects user ToolPolicy overrides', () => {
    expect(requiresApproval('send_sms')).toBe(true);
    expect(requiresApproval('reply_to_notification')).toBe(true);
    expect(requiresApproval('make_call')).toBe(true);
    expect(requiresApproval('perform_ui_action')).toBe(true);
    expect(requiresApproval('get_device_status')).toBe(false);

    const policies: ToolPolicyItem[] = [
      {
        name: 'open_app',
        label: 'Open App',
        category: 'Navigation',
        requireApproval: true,
      },
      {
        name: 'send_sms',
        label: 'Send SMS',
        category: 'Messaging',
        requireApproval: false,
      },
    ];

    expect(requiresApproval('open_app', policies)).toBe(true);
    expect(requiresApproval('send_sms', policies)).toBe(false);
  });

  test('buildSystemPrompt includes user profile, routine instructions, memories, and tool hints', () => {
    const prompt = buildSystemPrompt(BASE_PREFS, '2026-12-09T10:00:00.000Z');
    expect(prompt).toContain('Gokul');
    expect(prompt).toContain('Always confirm before messaging anyone.');
    expect(prompt).toContain('Deep Focus');
    expect(prompt).toContain('Mom is saved under +919876543210');
    expect(prompt).toContain('<tool_call>');
    expect(prompt).toContain('get_device_status');
  });

  test('buildSystemPrompt stays compact for fast prefill while listing all tools and honoring exclude', () => {
    const prompt = buildSystemPrompt(BASE_PREFS, '2026-12-09T10:00:00.000Z');
    expect(estimateTokens(prompt)).toBeLessThan(1200);
    // What a chat really starts with: the tools come with the messages.
    expect(estimateTokens(buildSystemPrompt(BASE_PREFS, '2026-12-09T10:00:00.000Z', { toolsInMessages: true }))).toBeLessThan(300);
    for (const name of Object.keys(TOOL_SPECS)) {
      expect(prompt).toContain(name);
    }
    const filtered = buildSystemPrompt(BASE_PREFS, '2026-12-09T10:00:00.000Z', {
      exclude: ['save_memory', 'search_past_chats'],
    });
    expect(filtered).not.toContain('- save_memory(');
    expect(filtered).not.toContain('- search_past_chats(');
  });
  test('a call written as plain text is still caught, not shown', () => {
    const { cleanText, calls } = parseToolCalls(
      'Performing the action: send_sms{"recipient": "Amma", "message": "hi"}',
    );
    expect(calls).toEqual([{ name: 'send_sms', arguments: { recipient: 'Amma', message: 'hi' } }]);
    expect(cleanText).toBe('');
  });

  test('a call without its tags is run, not shown', () => {
    const calls = (t: string) => parseToolCalls(t).calls;
    expect(calls('{"name":"set_brightness","arguments":{"percent":30}}')).toEqual([
      { name: 'set_brightness', arguments: { percent: 30 } },
    ]);
    expect(calls('<tool_call>{"name":"get_device_status"}')).toEqual([{ name: 'get_device_status', arguments: {} }]);
    expect(calls('get_clipboard()')).toEqual([{ name: 'get_clipboard', arguments: {} }]);
    expect(calls('search_contacts(Ravi, 5)')).toEqual([
      { name: 'search_contacts', arguments: { query: 'Ravi', limit: 5 } },
    ]);
    expect(calls('print(hello)')).toEqual([]);
    expect(parseToolCalls('{"city": "Paris"}')).toEqual({ cleanText: '{"city": "Paris"}', calls: [] });
  });

  test('ordinary text with braces is left alone', () => {
    const { cleanText, calls } = parseToolCalls('Use settings{"a": 1} in config.');
    expect(calls).toEqual([]);
    expect(cleanText).toBe('Use settings{"a": 1} in config.');
  });

  test('parses set_hotspot tool calls and coerces enabled=false properly', async () => {
    const { calls } = parseToolCalls(
      '<tool_call>{"name": "set_hotspot", "arguments": {"enabled": true}}</tool_call>',
    );
    expect(calls).toEqual([{ name: 'set_hotspot', arguments: { enabled: true } }]);

    const setHotspot = jest.fn(async (enabled: boolean) => ({
      enabled,
      toggled: true,
      opened: false,
      already: false,
      method: 'quick_settings' as const,
    }));
    const device = { setHotspot } as unknown as Parameters<
      typeof TOOL_SPECS.set_hotspot.execute
    >[1];

    await TOOL_SPECS.set_hotspot.execute({ enabled: false }, device);
    await TOOL_SPECS.set_hotspot.execute({ enabled: 'false' }, device);
    await TOOL_SPECS.set_hotspot.execute({}, device);

    expect(setHotspot).toHaveBeenNthCalledWith(1, false);
    expect(setHotspot).toHaveBeenNthCalledWith(2, false);
    expect(setHotspot).toHaveBeenNthCalledWith(3, true);
  });
});

test('a written tool call is never shown', () => {
  const leaked = '{"name":"perform_ui_action","arguments":\n{"action":"click","elementIndex":2,"text":"Your List"}}}\nWould you like to view profiles?';
  expect(parseToolCalls(leaked)).toEqual({ cleanText: 'Would you like to view profiles?', calls: [] });
  expect(parseToolCalls('{"name":"get_clipboard","arguments":{}}}').calls).toHaveLength(1);
  expect(parseToolCalls('Here is JSON: {"name":"Asha","age":3}').cleanText).toContain('Asha');
});

test('tool names are left out of replies', () => {
  expect(dropToolNames('Call search_past_chats to find details about user profiles in Netflix.')).toBe('');
  expect(dropToolNames('Sure. I will use open_app now. Anything else?')).toBe('Sure. Anything else?');
  expect(dropToolNames('Your snake_case name is fine.')).toBe('Your snake_case name is fine.');
});
