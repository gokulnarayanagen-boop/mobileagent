import type { A2UIMessage, A2UIUserAction } from '../src/a2ui/types';
import {
  createAgentOrchestrator,
  type AgentCancelToken,
  type AgentContext,
} from '../src/agent/AgentOrchestrator';
import { DexMesh } from '../src/mesh/DexMesh';
import type { LlamaEngineInterface } from '../src/llm/LlamaEngine';
import type { DeviceAgent } from '../src/native/DeviceAgent';
import { NetSecrets } from '../src/native/NetSecrets';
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
    readingSince: jest.fn(async () => 0),
    filesAllowed: async () => false,
    findFiles: async () => [],
    readRows: async () => '',
    scanPaper: async () => null,
    findPhotos: async () => ({ photos: [], total: 0 }),
    sendFiles: jest.fn(async () => ({ app: 'WhatsApp' })),
    googleIt: async () => true,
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
    setHotspot: jest.fn(async (enabled: boolean) => ({
      enabled,
      toggled: true,
      opened: false,
      already: false,
      method: 'quick_settings' as const,
    })),
    setRingerMode: jest.fn(async (mode: 'normal' | 'vibrate' | 'silent') => ({
      mode,
      applied: true,
      needsDndAccess: false,
    })),
    setDnd: jest.fn(async (enabled: boolean) => ({
      enabled,
      applied: true,
      needsDndAccess: false,
    })),
    setAutoRotate: jest.fn(async (enabled: boolean) => ({
      enabled,
      applied: true,
      needsWriteSettings: false,
    })),
    controlMedia: jest.fn(async (action: string) => ({
      action,
      ok: true,
    })),
    openWifiPanel: jest.fn(async () => ({
      opened: true,
      mode: 'panel' as const,
    })),
    setBluetooth: jest.fn(async (enabled: boolean) => ({
      enabled,
      mode: enabled ? ('prompt' as const) : ('settings' as const),
    })),
    disableAccessibility: jest.fn(async () => ({
      disabled: true,
      wasEnabled: true,
    })),
    setVolume: jest.fn(async (_stream: string, pct: number) => pct),
    setBrightness: jest.fn(async (pct: number) => pct),
    getClipboard: jest.fn(async () => 'Sample clipboard text'),
    setClipboard: jest.fn(async () => true),
    listInstalledApps: jest.fn(async () => []),
    openApp: jest.fn(async () => ({
      label: 'WhatsApp',
      packageName: 'com.whatsapp',
    })),
    openUrlInApp: jest.fn(async () => true),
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
    readSmsSince: jest.fn(async () => []),
    getNowPlaying: jest.fn(async () => ({
      hasSession: true,
      playing: true,
      title: 'Kun Faya Kun',
      artist: 'A. R. Rahman',
      album: 'Rockstar',
      appName: 'Spotify',
      packageName: 'com.spotify.music',
    })),
    seekMedia: jest.fn(async () => true),
    dismissNotifications: jest.fn(async () => ({ dismissed: 3 })),
    navigateTo: jest.fn(async (destination: string, mode = 'driving') => ({
      opened: true,
      destination,
      mode,
    })),
    searchMaps: jest.fn(async (query: string) => ({
      opened: true,
      query,
    })),
    playMediaQuery: jest.fn(async (query: string, app = 'Spotify') => ({
      opened: true,
      query,
      app: app === 'spotify' ? 'Spotify' : app || 'Music player',
    })),
    composeEmail: jest.fn(async (to: string, subject = '') => ({
      opened: true,
      to,
      subject,
    })),
    openTelegramChat: jest.fn(async (target: string) => ({
      opened: true,
      target,
      app: 'org.telegram.messenger',
    })),
    insertContact: jest.fn(async (name: string, phone = '') => ({
      opened: true,
      name,
      phone,
    })),
    openClock: jest.fn(async (target = 'alarms') => ({
      opened: true,
      target,
    })),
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
    pause: jest.fn(async () => undefined),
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
    hasIrBlaster: jest.fn(async () => ({
      hasEmitter: true,
      supportedTvBrands: ['samsung', 'lg', 'sony'],
      supportedAcBrands: ['lg', 'voltas', 'daikin'],
    })),
    sendIrCommand: jest.fn(async (deviceType: string, brand: string, action: string) => ({
      ok: true,
      label: `${brand.toUpperCase()} ${deviceType.toUpperCase()} ${action}`,
      carrierHz: 38000,
      pulses: 68,
    })),
    sendRawIr: jest.fn(async (carrierHz: number, pattern: number[]) => ({
      ok: true,
      label: `Raw ${carrierHz}Hz`,
      carrierHz,
      pulses: pattern.length,
    })),
    ringDevice: jest.fn(async (durationSeconds = 8, stop = false) => ({
      ringing: !stop,
      durationSeconds: stop ? 0 : durationSeconds,
    })),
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
      'Anything important from Mom lately?',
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

  test('"call to yugendher sir" finds Yugender in contacts and shows the call card', async () => {
    const llm: LlamaEngineInterface = {
      loadModel: jest.fn(),
      unloadModel: jest.fn(),
      isLoaded: () => true,
      getLoadedModelPath: () => '/m.gguf',
      generate: jest.fn(),
      stop: jest.fn(),
    };
    const book = [
      { name: 'Yugender Sir', phoneNumber: '+91 90000 00001' },
      { name: 'Ravi', phoneNumber: '+91 90000 00003' },
    ];
    const device = makeDeviceMock({
      searchContacts: jest.fn(async (q: string) =>
        q ? book.filter(c => c.name.toLowerCase().includes(q.toLowerCase())) : book,
      ),
    });
    const orchestrator = createAgentOrchestrator({ llm, device });
    const spy = makeCallbacks();
    await orchestrator.runAgentTurn('call to yugendher sir', [], makeContext(), { cancelled: false }, spy.callbacks);
    expect(llm.generate).not.toHaveBeenCalled();
    expect(device.makeCall).not.toHaveBeenCalled();
    expect(draftOf(spy.a2ui)).toMatchObject({ recipient: 'Yugender Sir', phoneNumber: '+91 90000 00001' });
    expect(spy.deltas[spy.deltas.length - 1]).toContain('Call Yugender Sir (+91 90000 00001)?');
  });

  test('"what did amma say" then "reply: …" answers from her WhatsApp notification', async () => {
    const llm: LlamaEngineInterface = {
      loadModel: jest.fn(),
      unloadModel: jest.fn(),
      isLoaded: () => false,
      getLoadedModelPath: () => null,
      generate: jest.fn(),
      stop: jest.fn(),
    };
    const device = makeDeviceMock({
      getRecentNotifications: jest.fn(async () => [
        { key: 'k1', packageName: 'com.whatsapp', appName: 'WhatsApp', title: 'Amma (2 messages)', text: 'Call me when free', timestamp: Date.now() - 5 * 60000, canReply: true },
        { key: 'k2', packageName: 'com.whatsapp', appName: 'WhatsApp', title: 'Ravi', text: 'Hi', timestamp: Date.now(), canReply: true },
      ]),
    });
    const orchestrator = createAgentOrchestrator({ llm, device });

    const read = makeCallbacks();
    await orchestrator.runAgentTurn('What did Amma say?', [], makeContext(), { cancelled: false }, read.callbacks);
    expect(read.deltas[read.deltas.length - 1]).toContain('**Amma** · WhatsApp, 5 min ago\nCall me when free');

    const reply = makeCallbacks();
    const history = [{ id: 'u1', role: 'user' as const, text: 'What did Amma say?', timestamp: 1 }];
    await orchestrator.runAgentTurn("reply: I'll call in 10 minutes", history, makeContext(), { cancelled: false }, reply.callbacks);
    expect(draftOf(reply.a2ui)).toMatchObject({
      recipient: 'Amma',
      notificationKey: 'k1',
      channel: 'WhatsApp',
      body: "I'll call in 10 minutes",
    });
    expect(device.replyToNotification).not.toHaveBeenCalled();
  });

  describe('sending without asking (the user turned it off)', () => {
    const noAsk = () => ({
      ...makeContext(),
      toolPolicies: [
        { name: 'send_sms', label: 'Sending messages', category: 'x', requireApproval: false },
        { name: 'make_call', label: 'Calls', category: 'x', requireApproval: false },
        { name: 'reply_to_notification', label: 'Replies', category: 'x', requireApproval: false },
      ],
    });
    const offline: LlamaEngineInterface = {
      loadModel: jest.fn(),
      unloadModel: jest.fn(),
      isLoaded: () => false,
      getLoadedModelPath: () => null,
      generate: jest.fn(),
      stop: jest.fn(),
    };

    test('with a model loaded, the model writes the reply from the facts Dex gathered', async () => {
    const generate = jest.fn(async () => ({
      text: 'Amma wants you to call her when you are free.',
      content: 'Amma wants you to call her when you are free.',
      nativeToolCalls: [],
    }));
    const llm: LlamaEngineInterface = {
      loadModel: jest.fn(),
      unloadModel: jest.fn(),
      isLoaded: () => true,
      getLoadedModelPath: () => '/m.gguf',
      generate,
      stop: jest.fn(),
    };
    const device = makeDeviceMock({
      getRecentNotifications: jest.fn(async () => [
        { key: 'k1', packageName: 'com.whatsapp', appName: 'WhatsApp', title: 'Amma', text: 'Call me when free', timestamp: Date.now(), canReply: true },
      ]),
    });
    const spy = makeCallbacks();
    await createAgentOrchestrator({ llm, device }).runAgentTurn('What did Amma say?', [], makeContext(), { cancelled: false }, spy.callbacks);
    expect(generate).toHaveBeenCalledTimes(1);
    const sent = JSON.stringify((generate.mock.calls[0] as unknown[])[0]);
    expect(sent).toContain('Call me when free');
    expect(spy.deltas[spy.deltas.length - 1]).toBe('Amma wants you to call her when you are free.');
    expect(spy.surfaces).toHaveLength(1); // the messages card stays
  });

  test('SMS to a clear contact goes straight out', async () => {
      const device = makeDeviceMock();
      const spy = makeCallbacks();
      await createAgentOrchestrator({ llm: offline, device }).runAgentTurn(
        'text Mom saying reached home', [], noAsk(), { cancelled: false }, spy.callbacks,
      );
      expect(device.sendSms).toHaveBeenCalledWith('+15550199', 'reached home');
      expect(spy.surfaces).toHaveLength(0);
      expect(spy.deltas[spy.deltas.length - 1]).toContain('✓ Sent to Mom');
    });

    test('WhatsApp: replies from her latest message when there is one', async () => {
      const device = makeDeviceMock({
        getRecentNotifications: jest.fn(async () => [
          { key: 'k1', packageName: 'com.whatsapp', appName: 'WhatsApp', title: 'Mom', text: 'Where are you', timestamp: Date.now(), canReply: true },
        ]),
      });
      const spy = makeCallbacks();
      await createAgentOrchestrator({ llm: offline, device }).runAgentTurn(
        'send hi to mom on whatsapp', [], noAsk(), { cancelled: false }, spy.callbacks,
      );
      expect(device.replyToNotification).toHaveBeenCalledWith('k1', 'hi');
      expect(device.openWhatsAppChat).not.toHaveBeenCalled();
      expect(spy.deltas[spy.deltas.length - 1]).toContain('✓ Sent to Mom on WhatsApp');
    });

    test('WhatsApp: otherwise opens the chat, and Dex presses Send when it can', async () => {
      const device = makeDeviceMock({
        openWhatsAppChat: jest.fn(async (phoneNumber: string) => ({ opened: true, sent: true, phoneNumber, app: 'com.whatsapp' })),
      });
      const spy = makeCallbacks();
      await createAgentOrchestrator({ llm: offline, device }).runAgentTurn(
        'send hi to mom on whatsapp', [], noAsk(), { cancelled: false }, spy.callbacks,
      );
      expect(device.openWhatsAppChat).toHaveBeenCalledWith('+15550199', 'hi');
      expect(spy.deltas[spy.deltas.length - 1]).toContain('✓ Sent to Mom on WhatsApp');
    });

    test('still shows the card when it is not sure who', async () => {
      const device = makeDeviceMock({
        searchContacts: jest.fn(async () => [
          { name: 'Ravi Kumar', phoneNumber: '1111111111' },
          { name: 'Ravi Shankar', phoneNumber: '2222222222' },
        ]),
      });
      const spy = makeCallbacks();
      await createAgentOrchestrator({ llm: offline, device }).runAgentTurn(
        'text ravi saying hi', [], noAsk(), { cancelled: false }, spy.callbacks,
      );
      expect(device.sendSms).not.toHaveBeenCalled();
      expect(spy.surfaces).toHaveLength(1);
    });

    test('calls a clear contact directly', async () => {
      const device = makeDeviceMock();
      const spy = makeCallbacks();
      await createAgentOrchestrator({ llm: offline, device }).runAgentTurn(
        'call mom', [], noAsk(), { cancelled: false }, spy.callbacks,
      );
      expect(device.makeCall).toHaveBeenCalledWith('+15550199');
      expect(spy.deltas[spy.deltas.length - 1]).toContain('Calling Mom');
    });

    test('with asking on (the default), it always shows the card', async () => {
      const device = makeDeviceMock();
      const spy = makeCallbacks();
      await createAgentOrchestrator({ llm: offline, device }).runAgentTurn(
        'text Mom saying reached home', [], makeContext(), { cancelled: false }, spy.callbacks,
      );
      expect(device.sendSms).not.toHaveBeenCalled();
      expect(spy.surfaces).toHaveLength(1);
    });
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

  describe('hotspot controls', () => {
    test('"turn on hotspot" invokes setHotspot(true) directly even with LLM loaded', async () => {
      const llm: LlamaEngineInterface = {
        loadModel: jest.fn(),
        unloadModel: jest.fn(),
        isLoaded: () => true,
        getLoadedModelPath: () => '/m.gguf',
        generate: jest.fn(),
        stop: jest.fn(),
      };
      const device = makeDeviceMock();
      const orchestrator = createAgentOrchestrator({ llm, device });
      const spy = makeCallbacks();

      await orchestrator.runAgentTurn(
        'turn on hotspot',
        [],
        makeContext(),
        { cancelled: false },
        spy.callbacks,
      );

      expect(llm.generate).not.toHaveBeenCalled();
      expect(device.setHotspot).toHaveBeenCalledWith(true);
      expect(spy.deltas[spy.deltas.length - 1]).toBe(
        '✓ Turned on Mobile Hotspot.',
      );
      expect(spy.completed).toBe(true);
    });

    test('"turn off hotspot" without accessibility explains opening settings and Screen reader & taps', async () => {
      const llm: LlamaEngineInterface = {
        loadModel: jest.fn(),
        unloadModel: jest.fn(),
        isLoaded: () => false,
        getLoadedModelPath: () => null,
        generate: jest.fn(),
        stop: jest.fn(),
      };
      const device = makeDeviceMock({
        setHotspot: jest.fn(async (enabled: boolean) => ({
          enabled,
          toggled: false,
          opened: true,
          already: false,
          method: 'settings' as const,
          needsAccessibility: true,
        })),
      });
      const orchestrator = createAgentOrchestrator({ llm, device });
      const spy = makeCallbacks();

      await orchestrator.runAgentTurn(
        'turn off hotspot',
        [],
        makeContext(),
        { cancelled: false },
        spy.callbacks,
      );

      expect(device.setHotspot).toHaveBeenCalledWith(false);
      expect(spy.deltas[spy.deltas.length - 1]).toContain(
        'Opened Hotspot settings',
      );
      expect(spy.deltas[spy.deltas.length - 1]).toContain(
        'Screen reader & taps',
      );
    });

    test('"open hotspot settings" opens hotspot system settings', async () => {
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

      await orchestrator.runAgentTurn(
        'open hotspot settings',
        [],
        makeContext(),
        { cancelled: false },
        spy.callbacks,
      );

      expect(device.openSystemSetting).toHaveBeenCalledWith('hotspot');
      expect(spy.deltas[spy.deltas.length - 1]).toBe(
        'Opened Hotspot settings.',
      );
    });

    test('Local LLM tool call set_hotspot executes device.setHotspot(true)', async () => {
      let step = 0;
      const llm: LlamaEngineInterface = {
        loadModel: jest.fn(),
        unloadModel: jest.fn(),
        isLoaded: () => true,
        getLoadedModelPath: () => '/m.gguf',
        generate: jest.fn(async () => {
          step += 1;
          if (step === 1) {
            return {
              text: '<tool_call>{"name": "set_hotspot", "arguments": {"enabled": true}}</tool_call>',
              content:
                '<tool_call>{"name": "set_hotspot", "arguments": {"enabled": true}}</tool_call>',
              nativeToolCalls: [],
            };
          }
          return {
            text: 'Mobile hotspot is now on.',
            content: 'Mobile hotspot is now on.',
            nativeToolCalls: [],
          };
        }),
        stop: jest.fn(),
      };
      const device = makeDeviceMock();
      const orchestrator = createAgentOrchestrator({ llm, device });
      const spy = makeCallbacks();

      await orchestrator.runAgentTurn(
        'share my phone internet please',
        [],
        makeContext(),
        { cancelled: false },
        spy.callbacks,
      );

      expect(device.setHotspot).toHaveBeenCalledWith(true);
      expect(spy.deltas[spy.deltas.length - 1]).toBe(
        'Mobile hotspot is now on.',
      );
    });

    test('"what is a mobile hotspot?" does not call setHotspot', async () => {
      const llm: LlamaEngineInterface = {
        loadModel: jest.fn(),
        unloadModel: jest.fn(),
        isLoaded: () => true,
        getLoadedModelPath: () => '/m.gguf',
        generate: jest.fn(async () => ({
          text: 'A mobile hotspot lets other devices share your cellular data.',
          content:
            'A mobile hotspot lets other devices share your cellular data.',
          nativeToolCalls: [],
        })),
        stop: jest.fn(),
      };
      const device = makeDeviceMock();
      const orchestrator = createAgentOrchestrator({ llm, device });
      const spy = makeCallbacks();

      await orchestrator.runAgentTurn(
        'what is a mobile hotspot?',
        [],
        makeContext(),
        { cancelled: false },
        spy.callbacks,
      );

      expect(device.setHotspot).not.toHaveBeenCalled();
      expect(llm.generate).toHaveBeenCalledTimes(1);
    });
  });

  describe('direct no-Accessibility phone controls', () => {
    const loadedLlm: LlamaEngineInterface = {
      loadModel: jest.fn(),
      unloadModel: jest.fn(),
      isLoaded: () => true,
      getLoadedModelPath: () => '/m.gguf',
      generate: jest.fn(),
      stop: jest.fn(),
    };

    test('"turn off silent mode" switches ringer to normal', async () => {
      const device = makeDeviceMock();
      const orchestrator = createAgentOrchestrator({ llm: loadedLlm, device });
      const spy = makeCallbacks();

      await orchestrator.runAgentTurn(
        'turn off silent mode',
        [],
        makeContext(),
        { cancelled: false },
        spy.callbacks,
      );

      expect(device.setRingerMode).toHaveBeenCalledWith('normal');
      expect(spy.deltas[spy.deltas.length - 1]).toBe(
        '✓ Sound mode set to Ring (Silent mode off).',
      );
    });

    test('"turn off silent mode" without DND access prompts cleanly', async () => {
      const device = makeDeviceMock({
        setRingerMode: jest.fn(async () => ({
          mode: 'normal' as const,
          applied: false,
          needsDndAccess: true,
        })),
      });
      const orchestrator = createAgentOrchestrator({ llm: loadedLlm, device });
      const spy = makeCallbacks();

      await orchestrator.runAgentTurn(
        'turn off silent mode',
        [],
        makeContext(),
        { cancelled: false },
        spy.callbacks,
      );

      expect(spy.deltas[spy.deltas.length - 1]).toContain(
        'Do Not Disturb access',
      );
    });

    test('"turn on do not disturb", "pause music", "turn on wifi", "turn on bluetooth", "turn on flashlight", "set volume to 40%", and "banking mode"', async () => {
      const device = makeDeviceMock();
      const orchestrator = createAgentOrchestrator({ llm: loadedLlm, device });

      const s1 = makeCallbacks();
      await orchestrator.runAgentTurn('turn on do not disturb', [], makeContext(), { cancelled: false }, s1.callbacks);
      expect(device.setDnd).toHaveBeenCalledWith(true);
      expect(s1.deltas[s1.deltas.length - 1]).toBe('✓ Turned on Do Not Disturb.');

      const s2 = makeCallbacks();
      await orchestrator.runAgentTurn('pause music', [], makeContext(), { cancelled: false }, s2.callbacks);
      expect(device.controlMedia).toHaveBeenCalledWith('pause');
      expect(s2.deltas[s2.deltas.length - 1]).toBe('✓ Paused playback.');

      const s3 = makeCallbacks();
      await orchestrator.runAgentTurn('turn on wifi', [], makeContext(), { cancelled: false }, s3.callbacks);
      expect(device.openWifiPanel).toHaveBeenCalledTimes(1);
      expect(s3.deltas[s3.deltas.length - 1]).toContain('Internet panel');

      const s4 = makeCallbacks();
      await orchestrator.runAgentTurn('turn on bluetooth', [], makeContext(), { cancelled: false }, s4.callbacks);
      expect(device.setBluetooth).toHaveBeenCalledWith(true);
      expect(s4.deltas[s4.deltas.length - 1]).toContain('Allow');

      const s5 = makeCallbacks();
      await orchestrator.runAgentTurn('turn on flashlight', [], makeContext(), { cancelled: false }, s5.callbacks);
      expect(device.setFlashlight).toHaveBeenCalledWith(true);
      expect(s5.deltas[s5.deltas.length - 1]).toBe('✓ Turned on the flashlight.');

      const s6 = makeCallbacks();
      await orchestrator.runAgentTurn('set volume to 40%', [], makeContext(), { cancelled: false }, s6.callbacks);
      expect(device.setVolume).toHaveBeenCalledWith('media', 40);
      expect(s6.deltas[s6.deltas.length - 1]).toBe('✓ Set media volume to 40%.');

      const s7 = makeCallbacks();
      await orchestrator.runAgentTurn('banking mode', [], makeContext(), { cancelled: false }, s7.callbacks);
      expect(device.disableAccessibility).toHaveBeenCalledTimes(1);
      expect(s7.deltas[s7.deltas.length - 1]).toContain('banking apps');
    });

    test('"what is silent mode?" goes to LLM instead of running ringer control', async () => {
      const llm: LlamaEngineInterface = {
        loadModel: jest.fn(),
        unloadModel: jest.fn(),
        isLoaded: () => true,
        getLoadedModelPath: () => '/m.gguf',
        generate: jest.fn(async () => ({
          text: 'Silent mode mutes ringtones and notifications.',
          content: 'Silent mode mutes ringtones and notifications.',
          nativeToolCalls: [],
        })),
        stop: jest.fn(),
      };
      const device = makeDeviceMock();
      const orchestrator = createAgentOrchestrator({ llm, device });
      const spy = makeCallbacks();

      await orchestrator.runAgentTurn(
        'what is silent mode?',
        [],
        makeContext(),
        { cancelled: false },
        spy.callbacks,
      );

      expect(device.setRingerMode).not.toHaveBeenCalled();
      expect(llm.generate).toHaveBeenCalledTimes(1);
    });

    test('handles OTP copy, SMS UPI expenses card, offline math, Now Playing card, Maps, Spotify, and Telegram send', async () => {
      const now = Date.now();
      const device = makeDeviceMock({
        readSms: jest.fn(async () => [
          {
            id: 'otp1',
            address: 'AX-HDFCBK',
            contactName: '',
            body: 'Your OTP for HDFC transaction of Rs. 900 is 592811.',
            timestamp: now - 30_000,
            isInbox: true,
          },
        ]),
        readSmsSince: jest.fn(async () => [
          {
            id: 'tx1',
            address: 'AX-HDFCBK',
            contactName: '',
            body: 'Rs. 640.00 debited from A/c XX1234 to VPA zomato@axisbank on 10-12-26.',
            timestamp: now - 3600_000,
            isInbox: true,
          },
        ]),
      });
      const orchestrator = createAgentOrchestrator({ llm: loadedLlm, device });

      // 1. Instant OTP copy
      const otpSpy = makeCallbacks();
      await orchestrator.runAgentTurn("what's my latest otp?", [], makeContext(), { cancelled: false }, otpSpy.callbacks);
      expect(device.setClipboard).toHaveBeenCalledWith('592811');
      expect(otpSpy.deltas[otpSpy.deltas.length - 1]).toContain('**592811**');

      // 2. Expense summary + A2UI card
      const expSpy = makeCallbacks();
      await orchestrator.runAgentTurn('how much did I spend this week?', [], makeContext(), { cancelled: false }, expSpy.callbacks);
      expect(device.readSmsSince).toHaveBeenCalled();
      expect(expSpy.surfaces).toHaveLength(1);
      expect(expSpy.deltas[expSpy.deltas.length - 1]).toContain('₹640');

      // 3. Offline calculator (zero LLM calls)
      const mathSpy = makeCallbacks();
      await orchestrator.runAgentTurn('what is 18% of 2450', [], makeContext(), { cancelled: false }, mathSpy.callbacks);
      expect(mathSpy.deltas[mathSpy.deltas.length - 1]).toBe('**441** (18% of 2,450)');

      // 4. Now Playing + A2UI card
      const npSpy = makeCallbacks();
      await orchestrator.runAgentTurn('what song is playing?', [], makeContext(), { cancelled: false }, npSpy.callbacks);
      expect(device.getNowPlaying).toHaveBeenCalledTimes(1);
      expect(npSpy.surfaces).toHaveLength(1);
      expect(npSpy.deltas[npSpy.deltas.length - 1]).toContain('Kun Faya Kun');

      // 5. Maps navigation & Play on Spotify
      const navSpy = makeCallbacks();
      await orchestrator.runAgentTurn('navigate to Chennai Airport', [], makeContext(), { cancelled: false }, navSpy.callbacks);
      expect(device.navigateTo).toHaveBeenCalledWith('Chennai Airport', 'drive');

      const playSpy = makeCallbacks();
      await orchestrator.runAgentTurn('play A R Rahman on Spotify', [], makeContext(), { cancelled: false }, playSpy.callbacks);
      expect(device.playMediaQuery).toHaveBeenCalledWith('A R Rahman', 'spotify');

      // 6. Direct Telegram draft confirmation
      const tgSpy = makeCallbacks();
      await orchestrator.handleAgentA2UIAction(
        {
          action: {
            name: 'confirm_send_message',
            surfaceId: 'surf_tg_1',
            timestamp: now,
            context: {
              recipient: '@rahul_dev',
              channel: 'Telegram',
              body: 'Hey from Dex!',
            },
          },
        },
        makeContext(),
        { cancelled: false },
        tgSpy.callbacks,
      );
      expect(device.openTelegramChat).toHaveBeenCalledWith('@rahul_dev', 'Hey from Dex!');
      expect(tgSpy.deltas[tgSpy.deltas.length - 1]).toContain('Telegram is open');
    });

    test('Phase 2: IR blaster control, local ring_phone, and Dex Mesh forwarding with loop guard', async () => {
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

      // 1. IR TV command on phone (no paired peer)
      const tvSpy = makeCallbacks();
      await orchestrator.runAgentTurn('turn off Samsung TV', [], makeContext(), { cancelled: false }, tvSpy.callbacks);
      expect(device.sendIrCommand).toHaveBeenCalledWith('tv', 'samsung', 'power');
      expect(tvSpy.deltas[tvSpy.deltas.length - 1]).toContain('SAMSUNG TV power');

      // 2. Local Ring Phone when not paired
      const ringSpy = makeCallbacks();
      await orchestrator.runAgentTurn('ring this phone', [], makeContext(), { cancelled: false }, ringSpy.callbacks);
      expect(device.ringDevice).toHaveBeenCalledWith(8, false);
      expect(ringSpy.deltas[ringSpy.deltas.length - 1]).toContain('Ringing phone');

      // 3. Tablet paired to iQOO 15R forwards phone-only IR command via DexMesh
      const secretSpy = jest.spyOn(NetSecrets, 'getSecret').mockResolvedValue('tok_test_123');
      const meshPromptSpy = jest
        .spyOn(DexMesh, 'sendPromptToPeer')
        .mockResolvedValue({ ok: true, reply: '✓ Sent IR command: LG AC temp_down.' });
      const ringPeerSpy = jest.spyOn(DexMesh, 'ringPeer').mockResolvedValue(true);

      const pairedCtx = makeContext();
      pairedCtx.preferences.mesh = {
        hostEnabled: false,
        hostPort: 43127,
        hostPin: '',
        pairedPeerName: 'iQOO 15R',
        pairedPeerUrl: 'http://192.168.1.40:43127',
        offloadMode: 'phone_only',
        defaultTvBrand: 'samsung',
        defaultAcBrand: 'lg',
      };

      try {
        const tabletAcSpy = makeCallbacks();
        await orchestrator.runAgentTurn('make AC cooler', [], pairedCtx, { cancelled: false }, tabletAcSpy.callbacks);
        expect(meshPromptSpy).toHaveBeenCalledWith(
          'http://192.168.1.40:43127',
          'tok_test_123',
          'make AC cooler',
          'Alex',
        );
        expect(tabletAcSpy.deltas[tabletAcSpy.deltas.length - 1]).toContain('LG AC temp_down');

        // Explicit mesh ring_peer command
        const tabletRingSpy = makeCallbacks();
        await orchestrator.runAgentTurn('ring my phone', [], pairedCtx, { cancelled: false }, tabletRingSpy.callbacks);
        expect(ringPeerSpy).toHaveBeenCalledWith('http://192.168.1.40:43127', 'tok_test_123', 8, false);

        // skipMeshForward prevents forwarding loop on host
        meshPromptSpy.mockClear();
        const hostExecCtx = { ...pairedCtx, skipMeshForward: true };
        const hostSpy = makeCallbacks();
        await orchestrator.runAgentTurn('turn off Samsung TV', [], hostExecCtx, { cancelled: false }, hostSpy.callbacks);
        expect(meshPromptSpy).not.toHaveBeenCalled();
        expect(device.sendIrCommand).toHaveBeenCalledWith('tv', 'samsung', 'power');
      } finally {
        secretSpy.mockRestore();
        meshPromptSpy.mockRestore();
        ringPeerSpy.mockRestore();
      }
    });

    test('after opening an app on the tablet, "click …" carries on there', async () => {
      const llm: LlamaEngineInterface = {
        loadModel: jest.fn(),
        unloadModel: jest.fn(),
        isLoaded: () => false,
        getLoadedModelPath: () => null,
        generate: jest.fn(),
        stop: jest.fn(),
      };
      const orchestrator = createAgentOrchestrator({ llm, device: makeDeviceMock() });
      const secretSpy = jest.spyOn(NetSecrets, 'getSecret').mockResolvedValue('tok');
      const sent = jest.spyOn(DexMesh, 'sendPromptToPeer').mockResolvedValue({ ok: true, reply: 'Done.' });
      const ctx = makeContext();
      ctx.preferences.mesh = {
        hostEnabled: true,
        hostPort: 43127,
        hostPin: '',
        pairedPeerName: '',
        pairedPeerUrl: '',
        offloadMode: 'phone_only',
        defaultTvBrand: 'samsung',
        defaultAcBrand: 'lg',
        linkedDevices: [{ id: 't1', name: 'My Tab A9', url: 'http://192.168.1.50:43127', control: true }],
      };
      const say = async (p: string) => {
        sent.mockClear();
        const spy = makeCallbacks();
        await orchestrator.runAgentTurn(p, [], ctx, { cancelled: false }, spy.callbacks);
        return { forwarded: sent.mock.calls.map(c => c[2]), reply: spy.deltas[spy.deltas.length - 1] };
      };
      try {
        expect((await say('Click asha profile')).forwarded).toEqual([]);
        expect((await say('Open Netflix in tab')).forwarded).toHaveLength(1);
        const click = await say('Click asha profile');
        expect(click.forwarded).toEqual(['Click asha profile']);
        expect(click.reply).toContain('On **My Tab A9**');
        expect((await say('scroll down')).forwarded).toEqual(['scroll down']);
        // Opening something here moves back to this phone.
        expect((await say('Open Netflix')).forwarded).toEqual([]);
        expect((await say('Click asha profile')).forwarded).toEqual([]);
      } finally {
        secretSpy.mockRestore();
        sent.mockRestore();
      }
    });
  });

  describe('SMS history, permission retry & latency optimizations', () => {
    test('reads previous SMS directly even with LLM loaded and emits inbox surface', async () => {
      const llm: LlamaEngineInterface = {
        loadModel: jest.fn(),
        unloadModel: jest.fn(),
        isLoaded: () => true,
        getLoadedModelPath: () => '/m.gguf',
        generate: jest.fn(),
        stop: jest.fn(),
      };
      const now = Date.now();
      const device = makeDeviceMock({
        readSms: jest.fn(async () => [
          {
            id: 's1',
            address: '+919876543210',
            contactName: 'Mom',
            body: 'Picked up groceries on the way home',
            timestamp: now - 120_000,
            isInbox: true,
          },
          {
            id: 's2',
            address: 'AX-HDFCBK',
            contactName: '',
            body: 'Your A/c XX1234 credited Rs 2000',
            timestamp: now - 3600_000,
            isInbox: true,
          },
        ]),
      });
      const orchestrator = createAgentOrchestrator({ llm, device });
      const spy = makeCallbacks();

      await orchestrator.runAgentTurn(
        'read my previous messages',
        [],
        makeContext(),
        { cancelled: false },
        spy.callbacks,
      );

      expect(llm.generate).not.toHaveBeenCalled();
      expect(device.readSms).toHaveBeenCalledWith(10, undefined);
      expect(spy.deltas[spy.deltas.length - 1]).toContain('Picked up groceries');
      expect(spy.surfaces).toHaveLength(1);
    });

    test('requests sms_read permission and retries on permission error for SMS, OTP, and expenses', async () => {
      const llm: LlamaEngineInterface = {
        loadModel: jest.fn(),
        unloadModel: jest.fn(),
        isLoaded: () => true,
        getLoadedModelPath: () => '/m.gguf',
        generate: jest.fn(),
        stop: jest.fn(),
      };
      let smsAllowed = false;
      const now = Date.now();
      const device = makeDeviceMock({
        getPermissionStatus: jest.fn(async () => ({
          smsRead: smsAllowed,
          smsSend: false,
          contacts: true,
          callPhone: true,
          recordAudio: true,
          postNotifications: true,
          notificationListener: true,
          accessibility: true,
          overlay: false,
          writeSettings: true,
        })),
        requestRuntimePermissions: jest.fn(async () => {
          smsAllowed = true;
          return { smsRead: true } as any;
        }),
        readSms: jest.fn(async () => {
          if (!smsAllowed) throw new Error('Read SMS permission is not granted');
          return [
            {
              id: 's_otp',
              address: 'AX-HDFCBK',
              contactName: '',
              body: 'Your OTP for login is 482910.',
              timestamp: now - 60_000,
              isInbox: true,
            },
          ];
        }),
        readSmsSince: jest.fn(async () => {
          if (!smsAllowed) throw new Error('Read SMS permission is not granted');
          return [
            {
              id: 'tx_1',
              address: 'AX-HDFCBK',
              contactName: '',
              body: 'Rs. 450 debited from A/c XX4321 at Swiggy',
              timestamp: now - 60_000,
              isInbox: true,
            },
            { id: 'tx_2', address: 'AX-HDFCBK', contactName: '', body: 'Rs. 900 debited from A/c XX4321 to LOTUS IMPEX', timestamp: now - 90_000, isInbox: true },
          ];
        }),
      });
      const orchestrator = createAgentOrchestrator({ llm, device });

      // 1. Direct SMS read prompts sms_read and retries
      const smsSpy = makeCallbacks();
      await orchestrator.runAgentTurn('read my sms', [], makeContext(), { cancelled: false }, smsSpy.callbacks);
      expect(device.requestRuntimePermissions).toHaveBeenCalledWith(['sms_read']);
      expect(smsSpy.deltas[smsSpy.deltas.length - 1]).toContain('482910');

      // 2. OTP route checks permission when not granted and retries
      smsAllowed = false;
      (device.requestRuntimePermissions as jest.Mock).mockClear();
      const otpSpy = makeCallbacks();
      await orchestrator.runAgentTurn('what is my otp', [], makeContext(), { cancelled: false }, otpSpy.callbacks);
      expect(device.requestRuntimePermissions).toHaveBeenCalledWith(['sms_read']);
      expect(otpSpy.deltas[otpSpy.deltas.length - 1]).toContain('482910');

      // 3. Expense route prompts sms_read and retries
      smsAllowed = false;
      (device.requestRuntimePermissions as jest.Mock).mockClear();
      const expSpy = makeCallbacks();
      await orchestrator.runAgentTurn('how much did I spend this week?', [], makeContext(), { cancelled: false }, expSpy.callbacks);
      expect(device.requestRuntimePermissions).toHaveBeenCalledWith(['sms_read']);
      expect(expSpy.deltas[expSpy.deltas.length - 1]).toContain('₹450');
      expect(expSpy.deltas[expSpy.deltas.length - 1]).toContain('1 more payment waits for your yes or no in **Money**.');
    });

    test('"read previous messages from Amma" resolves contact alias "Mummy" and finds old SMS via senderQuery', async () => {
      const llm: LlamaEngineInterface = {
        loadModel: jest.fn(),
        unloadModel: jest.fn(),
        isLoaded: () => true,
        getLoadedModelPath: () => '/m.gguf',
        generate: jest.fn(),
        stop: jest.fn(),
      };
      const now = Date.now();
      const device = makeDeviceMock({
        searchContacts: jest.fn(async (q: string) =>
          q.toLowerCase() === 'mom' || q.toLowerCase() === 'mummy'
            ? [{ name: 'Mummy', phoneNumber: '+919876500001' }]
            : [],
        ),
        readSms: jest.fn(async (_limit?: number, senderQuery?: string) => {
          if (senderQuery && senderQuery.includes('9876500001')) {
            return [
              {
                id: 'old_mom',
                address: '+919876500001',
                contactName: 'Mummy',
                body: 'Reach home safely tonight',
                timestamp: now - 86_400_000,
                isInbox: true,
              },
            ];
          }
          return [];
        }),
      });
      const orchestrator = createAgentOrchestrator({ llm, device });
      const spy = makeCallbacks();

      await orchestrator.runAgentTurn(
        'read previous messages from Amma',
        [],
        makeContext(),
        { cancelled: false },
        spy.callbacks,
      );

      expect(llm.generate).not.toHaveBeenCalled();
      expect(device.readSms).toHaveBeenCalledWith(15, '9876500001');
      expect(spy.deltas[spy.deltas.length - 1]).toContain('Reach home safely tonight');
      expect(spy.surfaces).toHaveLength(1);
    });

    test('time and morning brief return directly without calling llm.generate', async () => {
      const llm: LlamaEngineInterface = {
        loadModel: jest.fn(),
        unloadModel: jest.fn(),
        isLoaded: () => true,
        getLoadedModelPath: () => '/m.gguf',
        generate: jest.fn(),
        stop: jest.fn(),
      };
      const now = Date.now();
      const device = makeDeviceMock({
        readSms: jest.fn(async () => [
          {
            id: 's1',
            address: '+15550199',
            contactName: 'Mom',
            body: 'Call me',
            timestamp: now - 60_000,
            isInbox: true,
          },
        ]),
      });
      const orchestrator = createAgentOrchestrator({ llm, device });

      const timeSpy = makeCallbacks();
      await orchestrator.runAgentTurn('what time is it?', [], makeContext(), { cancelled: false }, timeSpy.callbacks);
      expect(llm.generate).not.toHaveBeenCalled();
      expect(timeSpy.deltas[timeSpy.deltas.length - 1]).toMatch(/It's \*\*/);

      const briefSpy = makeCallbacks();
      await orchestrator.runAgentTurn('morning brief', [], makeContext(), { cancelled: false }, briefSpy.callbacks);
      expect(llm.generate).not.toHaveBeenCalled();
      expect(briefSpy.deltas[briefSpy.deltas.length - 1]).toContain('SMS: Mom');
    });

    test('caps voice LLM replies to 240 tokens and speak() replies to 160 tokens', async () => {
      const generate = jest.fn(async () => ({
        text: 'Short voice answer.',
        content: 'Short voice answer.',
        nativeToolCalls: [],
      }));
      const llm: LlamaEngineInterface = {
        loadModel: jest.fn(),
        unloadModel: jest.fn(),
        isLoaded: () => true,
        getLoadedModelPath: () => '/m.gguf',
        generate,
        stop: jest.fn(),
      };
      const device = makeDeviceMock({
        getRecentNotifications: jest.fn(async () => [
          {
            key: 'k_mom',
            packageName: 'com.whatsapp',
            appName: 'WhatsApp',
            title: 'Amma',
            text: 'Dinner is ready',
            timestamp: Date.now() - 60_000,
            canReply: true,
          },
        ]),
      });
      const orchestrator = createAgentOrchestrator({ llm, device });

      // 1. Voice chat turn passes maxTokens: 240
      const voiceSpy = makeCallbacks();
      await orchestrator.runAgentTurn(
        'Explain black holes simply',
        [],
        { ...makeContext(), fromVoice: true },
        { cancelled: false },
        voiceSpy.callbacks,
      );
      expect((generate.mock.calls[0] as unknown[])[3]).toEqual({ maxTokens: 240 });

      // 2. speak() fact rephrasing passes maxTokens: 160
      generate.mockClear();
      const readSpy = makeCallbacks();
      await orchestrator.runAgentTurn(
        'What did Amma say?',
        [],
        makeContext(),
        { cancelled: false },
        readSpy.callbacks,
      );
      expect((generate.mock.calls[0] as unknown[])[3]).toEqual({ maxTokens: 160 });
    });

    test('goes back to the app it opened and taps what was named', async () => {
      const el = (index: number, label: string) => ({
        index, label, className: 'View', centerX: 1, centerY: 1,
        clickable: true, editable: false, scrollable: false,
      });
      let opens = 0;
      let looks = 0;
      const device = makeDeviceMock({
        openApp: jest.fn(async () => {
          opens += 1;
          looks = 0;
          return { label: 'Netflix', packageName: 'com.netflix' };
        }),
        // Dex in front: nothing to see. After reopening, it loads for a moment.
        getScreenElements: jest.fn(async () => {
          looks += 1;
          return opens < 2 || looks < 3
            ? { appName: '', elements: [] }
            : { appName: 'Netflix', elements: [el(1, 'Amma'), el(2, 'Asha'), el(3, 'Buy a gift card')] };
        }),
      });
      const llm: LlamaEngineInterface = {
        loadModel: jest.fn(),
        unloadModel: jest.fn(),
        isLoaded: () => false,
        getLoadedModelPath: () => null,
        generate: jest.fn(),
        stop: jest.fn(),
      };
      const orchestrator = createAgentOrchestrator({ llm, device });
      const say = async (text: string) => {
        const spy = makeCallbacks();
        await orchestrator.runAgentTurn(text, [], makeContext(), { cancelled: false }, spy.callbacks);
        return spy.deltas[spy.deltas.length - 1];
      };
      await say('Open Netflix');
      expect(await say('click the asha profile')).toBe('Tapped **Asha** in **Netflix**.');
      expect(device.performUiAction).toHaveBeenCalledWith('click', 2, undefined);
      expect(await say('click gift card')).toContain("don't tap");
      expect(device.performUiAction).toHaveBeenCalledTimes(1);
    });

    test('answers greetings and quick device actions directly without calling llm.generate even when a model is loaded', async () => {
      const generate = jest.fn(async () => ({
        text: 'Slow LLM answer',
        content: 'Slow LLM answer',
        nativeToolCalls: [],
      }));
      const llm: LlamaEngineInterface = {
        loadModel: jest.fn(),
        unloadModel: jest.fn(),
        isLoaded: () => true,
        getLoadedModelPath: () => '/m.gguf',
        generate,
        stop: jest.fn(),
      };
      const device = makeDeviceMock();
      const orchestrator = createAgentOrchestrator({ llm, device });

      const greetSpy = makeCallbacks();
      await orchestrator.runAgentTurn('Hi', [], makeContext(), { cancelled: false }, greetSpy.callbacks);
      expect(greetSpy.deltas[greetSpy.deltas.length - 1]).toContain('Hey, Alex!');

      const openSpy = makeCallbacks();
      await orchestrator.runAgentTurn('Open WhatsApp', [], makeContext(), { cancelled: false }, openSpy.callbacks);
      expect(device.openApp).toHaveBeenCalledWith('WhatsApp');
      expect(openSpy.deltas[openSpy.deltas.length - 1]).toContain('Opened WhatsApp');

      const batterySpy = makeCallbacks();
      await orchestrator.runAgentTurn('Check battery and device controls', [], makeContext(), { cancelled: false }, batterySpy.callbacks);
      expect(device.getDeviceStatus).toHaveBeenCalled();
      expect(batterySpy.surfaces.length).toBeGreaterThan(0);

      const screenSpy = makeCallbacks();
      await orchestrator.runAgentTurn('Summarize what is on my screen', [], makeContext(), { cancelled: false }, screenSpy.callbacks);
      expect(device.readScreenText).toHaveBeenCalled();

      const timerSpy = makeCallbacks();
      await orchestrator.runAgentTurn('Set a 15 minute timer', [], makeContext(), { cancelled: false }, timerSpy.callbacks);
      expect(timerSpy.deltas[timerSpy.deltas.length - 1]).toBe('✓ Timer started for 15 minutes.');
      expect(device.setTimer).toHaveBeenCalledWith(900, 'Dex');

      const alarmSpy = makeCallbacks();
      await orchestrator.runAgentTurn('Set alarm for 7:30 am', [], makeContext(), { cancelled: false }, alarmSpy.callbacks);
      expect(device.setAlarm).toHaveBeenCalledWith(7, 30, 'Dex', []);

      const clipSpy = makeCallbacks();
      await orchestrator.runAgentTurn('Read my clipboard', [], makeContext(), { cancelled: false }, clipSpy.callbacks);
      expect(device.getClipboard).toHaveBeenCalled();
      expect(clipSpy.deltas[clipSpy.deltas.length - 1]).toContain('Sample clipboard text');

      expect(generate).not.toHaveBeenCalled();
    });
  });
});
