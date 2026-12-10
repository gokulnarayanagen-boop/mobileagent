import type { A2UIMessage, A2UIUserAction } from '../src/a2ui/types';
import {
  createAgentOrchestrator,
  type AgentCancelToken,
  type AgentContext,
} from '../src/agent/AgentOrchestrator';
import type { LlamaEngineInterface } from '../src/llm/LlamaEngine';
import type { DeviceAgent } from '../src/native/DeviceAgent';
import type { ToolCallTrace } from '../src/types/ui';

function makeContext(): AgentContext {
  return {
    preferences: {
      displayName: 'Alex',
      customInstructions: '',
      responseStyle: 'concise',
      memoryEnabled: true,
      memories: [],
      activeRoutineId: 'r_none',
      routines: [],
    },
    runtimeConfig: {
      contextLength: 4096,
      threads: 4,
      temperature: 0.4,
      gpuOffload: false,
    },
    toolPolicies: [],
  };
}

function makeDeviceMock(
  overrides: Partial<typeof DeviceAgent> = {},
): typeof DeviceAgent {
  return {
    isAvailable: jest.fn(() => true),
    getPermissionStatus: jest.fn(async () => ({
      smsRead: true,
      smsSend: true,
      contacts: true,
      callPhone: true,
      recordAudio: true,
      postNotifications: true,
      notificationListener: true,
      accessibility: true,
      overlay: false,
      writeSettings: true,
    })),
    requestRuntimePermissions: jest.fn(async () => ({}) as any),
    openSystemSetting: jest.fn(async () => true),
    getDeviceStatus: jest.fn(async () => ({
      batteryPct: 84,
      isCharging: false,
      wifiConnected: true,
      networkType: 'WiFi',
      mediaVolumePct: 55,
      ringVolumePct: 70,
      brightnessPct: 60,
      dndEnabled: false,
      flashlightOn: false,
      totalRamBytes: 12 * 1024 ** 3,
      availRamBytes: 5.4 * 1024 ** 3,
      localTime: '12:30 PM',
    })),
    setFlashlight: jest.fn(async () => true),
    setVolume: jest.fn(async (_stream: string, pct: number) => pct),
    setBrightness: jest.fn(async (pct: number) => pct),
    getClipboard: jest.fn(async () => 'Sample clipboard text'),
    setClipboard: jest.fn(async () => true),
    listInstalledApps: jest.fn(async () => []),
    openApp: jest.fn(async () => ({
      label: 'WhatsApp',
      packageName: 'com.whatsapp',
    })),
    openUrl: jest.fn(async (url: string) => url),
    setAlarm: jest.fn(async () => true),
    setTimer: jest.fn(async () => true),
    makeCall: jest.fn(async (phoneNumber: string) => ({
      mode: 'call' as const,
      phoneNumber,
    })),
    searchContacts: jest.fn(async () => [
      { name: 'Mom', phoneNumber: '+15550199' },
    ]),
    pickContact: jest.fn(async () => null),
    openWhatsAppChat: jest.fn(async (phoneNumber: string) => ({
      opened: true,
      phoneNumber,
      app: 'com.whatsapp',
    })),
    readSms: jest.fn(async () => [
      {
        id: '1',
        address: '+15550199',
        contactName: 'Mom',
        body: 'Call me when you reach home',
        timestamp: 1700000000000,
        isInbox: true,
      },
    ]),
    sendSms: jest.fn(async (phoneNumber: string) => ({
      sent: true,
      phoneNumber,
    })),
    getRecentNotifications: jest.fn(async () => []),
    replyToNotification: jest.fn(async () => true),
    readScreenText: jest.fn(async () => ({
      packageName: 'com.example.app',
      appName: 'Notes',
      text: 'Meeting at 4 PM\nBring charger',
    })),
    getScreenElements: jest.fn(async () => ({
      appName: 'Notes',
      elements: [],
    })),
    performUiAction: jest.fn(async () => ({
      success: true,
      message: 'Clicked',
    })),
    speakText: jest.fn(async () => true),
    stopSpeaking: jest.fn(async () => true),
    startSpeechRecognition: jest.fn(async () => true),
    stopSpeechRecognition: jest.fn(async () => true),
    subscribeVoiceEvents: jest.fn(() => () => {}),
    fetchUrlText: jest.fn(async (url: string) => ({
      url,
      title: 'Page',
      description: '',
      text: 'Body text of the page.',
    })),
    ...overrides,
  };
}

function makeCallbacks() {
  const traces: ToolCallTrace[] = [];
  const deltas: string[] = [];
  const a2ui: A2UIMessage[] = [];
  const surfaces: string[] = [];
  let followUps: string[] = [];
  let completed = false;

  return {
    traces,
    deltas,
    a2ui,
    surfaces,
    get followUps() {
      return followUps;
    },
    get completed() {
      return completed;
    },
    callbacks: {
      onToolTraceUpsert: (trace: ToolCallTrace) => {
        const idx = traces.findIndex(t => t.id === trace.id);
        if (idx >= 0) traces[idx] = trace;
        else traces.push(trace);
      },
      onTextDelta: (fullText: string) => {
        deltas.push(fullText);
      },
      onA2UIMessages: (messages: A2UIMessage[], attachSurfaceId?: string) => {
        a2ui.push(...messages);
        if (attachSurfaceId) surfaces.push(attachSurfaceId);
      },
      onFollowUps: (chips: string[]) => {
        followUps = chips;
      },
      onComplete: () => {
        completed = true;
      },
    },
  };
}

describe('AgentOrchestrator', () => {
  test('Direct Native Mode inspects battery & emits Phone Controls A2UI surface when no LLM is loaded', async () => {
    const llm: LlamaEngineInterface = {
      loadModel: jest.fn(),
      unloadModel: jest.fn(),
      isLoaded: () => false,
      getLoadedModelPath: () => null,
      generate: jest.fn(),
      stop: jest.fn(),
    };
    const device = makeDeviceMock();
    const orchestrator = createAgentOrchestrator({ llm, device });
    const spy = makeCallbacks();
    const token: AgentCancelToken = { cancelled: false };

    await orchestrator.runAgentTurn(
      'Check battery and phone controls',
      [],
      makeContext(),
      token,
      spy.callbacks,
    );

    expect(device.getDeviceStatus).toHaveBeenCalledTimes(1);
    expect(spy.traces).toHaveLength(1);
    expect(spy.traces[0].toolName).toBe('get_device_status');
    expect(spy.traces[0].status).toBe('success');
    expect(spy.surfaces).toHaveLength(1);
    expect(spy.deltas[spy.deltas.length - 1]).toContain('84%');
    expect(spy.completed).toBe(true);
  });

  test('Local LLM Mode executes ReAct tool call loop and produces final response', async () => {
    let callIdx = 0;
    const llm: LlamaEngineInterface = {
      loadModel: jest.fn(),
      unloadModel: jest.fn(),
      isLoaded: () => true,
      getLoadedModelPath: () => '/models/qwen.gguf',
      generate: jest.fn(async () => {
        callIdx += 1;
        if (callIdx === 1) {
          return {
            text: '<tool_call>{"name": "read_sms", "arguments": {"limit": 3}}</tool_call>',
            content:
              '<tool_call>{"name": "read_sms", "arguments": {"limit": 3}}</tool_call>',
            nativeToolCalls: [],
          };
        }
        return {
          text: 'Mom texted asking you to call when you reach home.',
          content: 'Mom texted asking you to call when you reach home.',
          nativeToolCalls: [],
        };
      }),
      stop: jest.fn(),
    };
    const device = makeDeviceMock();
    const orchestrator = createAgentOrchestrator({ llm, device });
    const spy = makeCallbacks();

    await orchestrator.runAgentTurn(
      'Did Mom text me?',
      [],
      makeContext(),
      { cancelled: false },
      spy.callbacks,
    );

    expect(device.readSms).toHaveBeenCalledWith(3, undefined);
    expect(llm.generate).toHaveBeenCalledTimes(2);
    expect(spy.deltas[spy.deltas.length - 1]).toContain('Mom texted');
    expect(spy.surfaces).toHaveLength(1);
    expect(spy.completed).toBe(true);
  });

  function draftOf(a2ui: A2UIMessage[]): Record<string, string> | undefined {
    for (const m of a2ui) {
      if ('updateDataModel' in m) {
        const v = (m.updateDataModel as { value?: { draft?: Record<string, string> } }).value;
        if (v?.draft) return v.draft;
      }
    }
    return undefined;
  }

  test('Local LLM Mode pauses Tier-2 send_sms behind A2UI confirmation card, with the contact’s number, never the model’s', async () => {
    const call =
      '<tool_call>{"name": "send_sms", "arguments": {"recipient": "Mom", "phoneNumber": "+19998887777", "message": "On my way!"}}</tool_call>';
    const llm: LlamaEngineInterface = {
      loadModel: jest.fn(),
      unloadModel: jest.fn(),
      isLoaded: () => true,
      getLoadedModelPath: () => '/models/qwen.gguf',
      generate: jest.fn(async () => ({ text: call, content: call, nativeToolCalls: [] })),
      stop: jest.fn(),
    };
    const device = makeDeviceMock();
    const orchestrator = createAgentOrchestrator({ llm, device });
    const spy = makeCallbacks();

    await orchestrator.runAgentTurn(
      'Let Mom know I am on my way',
      [],
      makeContext(),
      { cancelled: false },
      spy.callbacks,
    );

    expect(device.sendSms).not.toHaveBeenCalled();
    expect(device.searchContacts).toHaveBeenCalledWith('Mom', 6);
    expect(spy.surfaces).toHaveLength(1);
    expect(draftOf(spy.a2ui)?.phoneNumber).toBe('+15550199');
    expect(spy.deltas[spy.deltas.length - 1]).toContain('SMS message to Mom (+15550199)');
    expect(spy.completed).toBe(true);
  });

  test('a made-up number with no name is not used', async () => {
    const call =
      'Performing the action: send_sms{"phoneNumber": "+15550100", "message": "hi"}';
    const llm: LlamaEngineInterface = {
      loadModel: jest.fn(),
      unloadModel: jest.fn(),
      isLoaded: () => true,
      getLoadedModelPath: () => '/models/qwen.gguf',
      generate: jest.fn(async () => ({ text: call, content: call, nativeToolCalls: [] })),
      stop: jest.fn(),
    };
    const device = makeDeviceMock();
    const orchestrator = createAgentOrchestrator({ llm, device });
    const spy = makeCallbacks();

    await orchestrator.runAgentTurn('yes', [], makeContext(), { cancelled: false }, spy.callbacks);

    expect(device.sendSms).not.toHaveBeenCalled();
    expect(draftOf(spy.a2ui)?.phoneNumber).toBe('');
    expect(spy.deltas[spy.deltas.length - 1]).toContain('Who should I send it to?');
  });

  test('"send hi message to amma on WhatsApp" goes straight to a WhatsApp draft, no model guessing', async () => {
    const llm: LlamaEngineInterface = {
      loadModel: jest.fn(),
      unloadModel: jest.fn(),
      isLoaded: () => true,
      getLoadedModelPath: () => '/models/qwen.gguf',
      generate: jest.fn(),
      stop: jest.fn(),
    };
    const device = makeDeviceMock({
      searchContacts: jest.fn(async () => [{ name: 'Amma', phoneNumber: '+91 98765 43210' }]),
    });
    const orchestrator = createAgentOrchestrator({ llm, device });
    const spy = makeCallbacks();

    await orchestrator.runAgentTurn(
      'Can u send hi message to amma on WhatsApp',
      [],
      makeContext(),
      { cancelled: false },
      spy.callbacks,
    );

    expect(llm.generate).not.toHaveBeenCalled();
    expect(draftOf(spy.a2ui)).toMatchObject({
      recipient: 'Amma',
      phoneNumber: '+91 98765 43210',
      channel: 'WhatsApp',
      body: 'hi',
    });

    // Send Now on a WhatsApp draft opens WhatsApp; it never sends an SMS.
    const sendSpy = makeCallbacks();
    await orchestrator.handleAgentA2UIAction(
      {
        action: {
          name: 'confirm_send_message',
          surfaceId: 'surf_x',
          timestamp: 1733745600000,
          context: {
            recipient: 'Amma',
            resolvedFor: 'Amma',
            phoneNumber: '+91 98765 43210',
            channel: 'WhatsApp',
            body: 'hi',
          },
        },
      },
      makeContext(),
      { cancelled: false },
      sendSpy.callbacks,
    );
    expect(device.sendSms).not.toHaveBeenCalled();
    expect(device.openWhatsAppChat).toHaveBeenCalledWith('+91 98765 43210', 'hi');
    expect(sendSpy.deltas[sendSpy.deltas.length - 1]).toContain('Tap Send there');
  });

  test('several matching contacts become choices on the card; none found still offers Choose contact', async () => {
    const llm: LlamaEngineInterface = {
      loadModel: jest.fn(),
      unloadModel: jest.fn(),
      isLoaded: () => false,
      getLoadedModelPath: () => null,
      generate: jest.fn(),
      stop: jest.fn(),
    };
    const device = makeDeviceMock({
      searchContacts: jest.fn(async () => [
        { name: 'Ravi Kumar', phoneNumber: '+91 11111 11111' },
        { name: 'Ravi Shankar', phoneNumber: '+91 22222 22222' },
      ]),
    });
    const orchestrator = createAgentOrchestrator({ llm, device });
    const spy = makeCallbacks();
    await orchestrator.runAgentTurn('text ravi saying hi', [], makeContext(), { cancelled: false }, spy.callbacks);
    const draft = draftOf(spy.a2ui) as unknown as { matchNumbers: Record<string, string> };
    expect(draft.matchNumbers).toEqual({
      'Ravi Kumar': '+91 11111 11111',
      'Ravi Shankar': '+91 22222 22222',
    });
    expect(JSON.stringify(spy.a2ui)).toContain('choose_contact_match');
    expect(spy.deltas[spy.deltas.length - 1]).toContain('Pick the right one');

    const none = makeDeviceMock({ searchContacts: jest.fn(async () => []) });
    const o2 = createAgentOrchestrator({ llm, device: none });
    const spy2 = makeCallbacks();
    await o2.runAgentTurn('text zoya saying hi', [], makeContext(), { cancelled: false }, spy2.callbacks);
    expect(JSON.stringify(spy2.a2ui)).toContain('pick_contact');
    expect(spy2.deltas[spy2.deltas.length - 1]).toContain('Choose contact');
  });

  test('no Contacts permission: asks for it, then finds Amma saved as "Mummy"', async () => {
    const llm: LlamaEngineInterface = {
      loadModel: jest.fn(),
      unloadModel: jest.fn(),
      isLoaded: () => false,
      getLoadedModelPath: () => null,
      generate: jest.fn(),
      stop: jest.fn(),
    };
    let allowed = false;
    const device = makeDeviceMock({
      searchContacts: jest.fn(async (q: string) => {
        if (!allowed) throw new Error('Contacts permission is not granted');
        return q === 'mummy' ? [{ name: 'Mummy', phoneNumber: '+91 66666 66666' }] : [];
      }),
      requestRuntimePermissions: jest.fn(async () => {
        allowed = true;
        return { contacts: true } as any;
      }),
    });
    const orchestrator = createAgentOrchestrator({ llm, device });
    const spy = makeCallbacks();
    await orchestrator.runAgentTurn('send hi to amma on whatsapp', [], makeContext(), { cancelled: false }, spy.callbacks);
    expect(device.requestRuntimePermissions).toHaveBeenCalledWith(['contacts']);
    expect(draftOf(spy.a2ui)).toMatchObject({ recipient: 'Mummy', phoneNumber: '+91 66666 66666', channel: 'WhatsApp' });
  });

  test('a picked contact fills To and the number', () => {
    const { buildDraftRecipientUpdate } = require('../src/agent/RealSurfaceBuilder');
    expect(buildDraftRecipientUpdate('s1', { name: 'Amma', phoneNumber: '+91 98765 43210' })).toEqual([
      { updateDataModel: { surfaceId: 's1', path: '/draft/recipient', value: 'Amma' } },
      { updateDataModel: { surfaceId: 's1', path: '/draft/resolvedFor', value: 'Amma' } },
      { updateDataModel: { surfaceId: 's1', path: '/draft/phoneNumber', value: '+91 98765 43210' } },
      { updateDataModel: { surfaceId: 's1', path: '/draft/numberLabel', value: 'Number: +91 98765 43210' } },
    ]);
  });

  test('handleAgentA2UIAction confirms SMS send after contact lookup and applies device settings', async () => {
    const llm: LlamaEngineInterface = {
      loadModel: jest.fn(),
      unloadModel: jest.fn(),
      isLoaded: () => false,
      getLoadedModelPath: () => null,
      generate: jest.fn(),
      stop: jest.fn(),
    };
    const device = makeDeviceMock();
    const orchestrator = createAgentOrchestrator({ llm, device });

    // 1. Confirm SMS send with contact name resolution
    const sendSpy = makeCallbacks();
    const sendAction: A2UIUserAction = {
      action: {
        name: 'confirm_send_message',
        surfaceId: 'surf_msg_1',
        timestamp: 1733745600000,
        context: {
          recipient: 'Mom',
          channel: 'SMS',
          body: 'Reached safely',
        },
      },
    };
    await orchestrator.handleAgentA2UIAction(
      sendAction,
      makeContext(),
      { cancelled: false },
      sendSpy.callbacks,
    );

    expect(device.searchContacts).toHaveBeenCalledWith('Mom', 3);
    expect(device.sendSms).toHaveBeenCalledWith('+15550199', 'Reached safely');
    expect(sendSpy.a2ui.some(m => 'updateDataModel' in m && m.updateDataModel.value === 'Sent ✓')).toBe(
      true,
    );

    // 2. Apply live device controls
    const ctrlSpy = makeCallbacks();
    const ctrlAction: A2UIUserAction = {
      action: {
        name: 'apply_device_settings',
        surfaceId: 'surf_dev_1',
        timestamp: 1733745660000,
        context: {
          mediaVolume: 40,
          brightness: 75,
          flashlight: true,
        },
      },
    };
    await orchestrator.handleAgentA2UIAction(
      ctrlAction,
      makeContext(),
      { cancelled: false },
      ctrlSpy.callbacks,
    );

    expect(device.setVolume).toHaveBeenCalledWith('media', 40);
    expect(device.setBrightness).toHaveBeenCalledWith(75);
    expect(device.setFlashlight).toHaveBeenCalledWith(true);
    expect(ctrlSpy.completed).toBe(true);
  });
});
