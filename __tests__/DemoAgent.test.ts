import { applyA2UIMessages } from '../src/a2ui/engine';
import type { A2UISurface } from '../src/a2ui/types';
import {
  type CancelToken,
  handleDemoA2UIAction,
  runDemoTurn,
} from '../src/demo/demoAgent';
import type { ToolCallTrace } from '../src/types/ui';

describe('DemoAgent', () => {
  test('runDemoTurn streams reply, emits tool traces, and creates unread digest surface', async () => {
    const traces: ToolCallTrace[] = [];
    let finalText = '';
    let surfaces: Record<string, A2UISurface> = {};
    let attachedId: string | undefined;
    let completed = false;

    const token: CancelToken = { cancelled: false };

    await runDemoTurn(
      'Summarize my unread messages',
      token,
      {
        onToolTraceUpsert: t => {
          const idx = traces.findIndex(x => x.id === t.id);
          if (idx >= 0) traces[idx] = t;
          else traces.push(t);
        },
        onTextDelta: text => {
          finalText = text;
        },
        onA2UIMessages: (msgs, sid) => {
          surfaces = applyA2UIMessages(surfaces, msgs);
          attachedId = sid;
        },
        onComplete: () => {
          completed = true;
        },
      },
      { streamDelayMs: 0, toolDelayMs: 0 },
    );

    expect(completed).toBe(true);
    expect(traces.length).toBeGreaterThanOrEqual(2);
    expect(traces.every(t => t.status === 'success')).toBe(true);
    expect(finalText.toLowerCase()).toContain('unread');
    expect(attachedId).toBeDefined();
    expect(surfaces[attachedId!]).toBeDefined();
  });

  test('handleDemoA2UIAction handles draft_reply and confirm_send_message', async () => {
    let surfaces: Record<string, A2UISurface> = {};
    let replySurfaceId: string | undefined;

    await handleDemoA2UIAction(
      {
        action: {
          surfaceId: 'digest_1',
          name: 'draft_reply',
          context: {
            recipient: 'Mom',
            channel: 'WhatsApp',
            suggestedBody: 'On my way!',
          },
          timestamp: Date.now(),
        },
      },
      { cancelled: false },
      {
        onToolTraceUpsert: () => {},
        onTextDelta: () => {},
        onA2UIMessages: (msgs, sid) => {
          surfaces = applyA2UIMessages(surfaces, msgs);
          replySurfaceId = sid;
        },
        onComplete: () => {},
      },
      { streamDelayMs: 0, toolDelayMs: 0 },
    );

    expect(replySurfaceId).toBeDefined();
    expect(surfaces[replySurfaceId!].dataModel.status).toBe(
      'Review Draft',
    );

    const sendTraces: ToolCallTrace[] = [];
    let confirmText = '';
    await handleDemoA2UIAction(
      {
        action: {
          surfaceId: replySurfaceId!,
          name: 'confirm_send_message',
          context: {
            recipient: 'Mom',
            channel: 'WhatsApp',
            body: 'On my way!',
          },
          timestamp: Date.now(),
        },
      },
      { cancelled: false },
      {
        onToolTraceUpsert: t => {
          const idx = sendTraces.findIndex(x => x.id === t.id);
          if (idx >= 0) sendTraces[idx] = t;
          else sendTraces.push(t);
        },
        onTextDelta: text => {
          confirmText = text;
        },
        onA2UIMessages: msgs => {
          surfaces = applyA2UIMessages(surfaces, msgs);
        },
        onComplete: () => {},
      },
      { streamDelayMs: 0, toolDelayMs: 0 },
    );

    expect(sendTraces[0].toolName).toBe('reply_to_notification');
    expect(sendTraces[0].status).toBe('success');
    expect(surfaces[replySurfaceId!].dataModel.status).toBe('Sent ✓');
    expect(confirmText).toContain('Mom');
  });

  test('runDemoTurn respects cancellation token', async () => {
    const token: CancelToken = { cancelled: true };
    let surfaces: Record<string, A2UISurface> = {};
    let completed = false;

    await runDemoTurn(
      'Summarize my unread messages',
      token,
      {
        onToolTraceUpsert: () => {},
        onTextDelta: () => {},
        onA2UIMessages: msgs => {
          surfaces = applyA2UIMessages(surfaces, msgs);
        },
        onComplete: () => {
          completed = true;
        },
      },
      { streamDelayMs: 0, toolDelayMs: 0 },
    );

    expect(completed).toBe(true);
    expect(Object.keys(surfaces)).toHaveLength(0);
  });

  test('runDemoTurn emits contextual follow-up chips for Morning Brief', async () => {
    let emittedFollowUps: string[] | undefined;
    let finalText = '';

    await runDemoTurn(
      'Give me my Morning Brief',
      { cancelled: false },
      {
        onToolTraceUpsert: () => {},
        onTextDelta: text => {
          finalText = text;
        },
        onA2UIMessages: () => {},
        onFollowUps: chips => {
          emittedFollowUps = chips;
        },
        onComplete: () => {},
      },
      { streamDelayMs: 0, toolDelayMs: 0, responseStyle: 'executive' },
    );

    expect(finalText).toContain('Morning Brief');
    expect(emittedFollowUps).toEqual(['Reply to Mom', 'Open phone controls']);
  });
});
