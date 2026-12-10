import type { A2UIMessage, A2UIUserAction } from '../a2ui/types';
import type { ResponseStyleId, ToolCallTrace } from '../types/ui';
import {
  appAutomationSurface,
  deviceControlSurface,
  messageComposerSurface,
  screenBriefSurface,
  timerSurface,
  unreadDigestSurface,
} from './a2uiPresets';

export interface CancelToken {
  cancelled: boolean;
}

export interface DemoTurnCallbacks {
  onToolTraceUpsert: (trace: ToolCallTrace) => void;
  onTextDelta: (fullText: string) => void;
  onA2UIMessages: (messages: A2UIMessage[], attachSurfaceId?: string) => void;
  onFollowUps?: (chips: string[]) => void;
  onComplete: () => void;
}

let idCounter = 1;
export function nextDemoId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${Date.now()}_${idCounter}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function streamWords(
  text: string,
  token: CancelToken,
  onDelta: (accumulated: string) => void,
  delayMs = 18,
): Promise<void> {
  const tokens = text.split(/(\s+)/);
  let acc = '';
  for (const part of tokens) {
    if (token.cancelled) {
      return;
    }
    acc += part;
    onDelta(acc);
    if (part.trim().length > 0 && delayMs > 0) {
      await sleep(delayMs);
    }
  }
}

async function runSimulatedTool(
  toolName: string,
  args: Record<string, unknown>,
  resultSummary: string,
  resultObj: unknown,
  token: CancelToken,
  onToolTraceUpsert: (trace: ToolCallTrace) => void,
  durationMs = 360,
): Promise<boolean> {
  const id = nextDemoId('tool');
  onToolTraceUpsert({
    id,
    toolName,
    args,
    status: 'running',
  });

  await sleep(durationMs);
  if (token.cancelled) {
    onToolTraceUpsert({
      id,
      toolName,
      args,
      status: 'denied',
      resultSummary: 'Cancelled',
    });
    return false;
  }

  onToolTraceUpsert({
    id,
    toolName,
    args,
    status: 'success',
    durationMs,
    resultSummary,
    resultJson: JSON.stringify(resultObj, null, 2),
  });
  return true;
}

function extractRecipient(prompt: string): {
  recipient: string;
  body: string;
  channel: string;
} {
  const lower = prompt.toLowerCase();
  const channel = lower.includes('whatsapp')
    ? 'WhatsApp'
    : lower.includes('telegram')
      ? 'Telegram'
      : 'SMS';

  const toMatch = prompt.match(/(?:to|text|message|reply)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/);
  const recipient = toMatch ? toMatch[1] : 'Mom';

  const sayMatch = prompt.match(/(?:saying|that|:)\s*["']?([^"']+)["']?$/i);
  const body = sayMatch
    ? sayMatch[1].trim()
    : 'Hey! Just checking in — will reach out shortly.';

  return { recipient, body, channel };
}

function styleText(
  style: ResponseStyleId,
  variants: { concise: string; natural: string; executive: string },
): string {
  return variants[style] ?? variants.natural;
}

export async function runDemoTurn(
  prompt: string,
  token: CancelToken,
  callbacks: DemoTurnCallbacks,
  options?: {
    streamDelayMs?: number;
    toolDelayMs?: number;
    responseStyle?: ResponseStyleId;
  },
): Promise<void> {
  const streamDelayMs = options?.streamDelayMs ?? 18;
  const toolDelayMs = options?.toolDelayMs ?? 360;
  const style = options?.responseStyle ?? 'natural';
  const lower = prompt.toLowerCase();

  try {
    if (lower.includes('morning brief') || lower.includes('briefing')) {
      const ok1 = await runSimulatedTool(
        'get_recent_notifications',
        { limit: 15 },
        'Checked 4 overnight messages',
        { count: 4, apps: ['WhatsApp', 'SMS', 'Gmail'] },
        token,
        callbacks.onToolTraceUpsert,
        toolDelayMs,
      );
      if (!ok1 || token.cancelled) return;

      const ok2 = await runSimulatedTool(
        'get_device_status',
        {},
        'Battery 84%, Wi-Fi connected',
        { batteryPct: 84, wifi: true },
        token,
        callbacks.onToolTraceUpsert,
        Math.round(toolDelayMs * 0.75),
      );
      if (!ok2 || token.cancelled) return;

      await streamWords(
        styleText(style, {
          concise:
            'Morning Brief: 84% battery, 4 overnight messages. Mom needs a dinner reply by 7 PM.',
          natural:
            'Good morning! Your phone is at 84% battery and you have 4 overnight messages. The top priority is Mom asking about dinner tonight. Everything is ready below:',
          executive:
            'Morning Brief — Battery: 84%. Priority: Reply to Mom (dinner by 7 PM). Also queued: Alex’s build check & Delivery PIN 4829.',
        }),
        token,
        callbacks.onTextDelta,
        streamDelayMs,
      );
      if (token.cancelled) return;

      const sid = nextDemoId('surf_brief');
      callbacks.onA2UIMessages(unreadDigestSurface(sid), sid);
      callbacks.onFollowUps?.(['Reply to Mom', 'Open phone controls']);
      return;
    }

    if (
      lower.includes('unread') ||
      lower.includes('catch') ||
      lower.includes('summarize') ||
      lower.includes('messages') ||
      lower.includes('notification') ||
      lower.includes('inbox')
    ) {
      if (lower.includes('screen')) {
        const ok = await runSimulatedTool(
          'read_screen_text',
          { includeElements: true },
          'Read Chrome screen content',
          { app: 'Chrome', chars: 1420 },
          token,
          callbacks.onToolTraceUpsert,
          toolDelayMs,
        );
        if (!ok || token.cancelled) return;

        await streamWords(
          styleText(style, {
            concise: 'Here is the summary of the Chrome page on your screen.',
            natural:
              'Here is a concise summary of what was open in Chrome, with quick actions below:',
            executive:
              'Priority: Local 3B models run offline on 8 GB phones. Key takeaways and actions below:',
          }),
          token,
          callbacks.onTextDelta,
          streamDelayMs,
        );
        if (token.cancelled) return;

        const sid = nextDemoId('surf_screen');
        callbacks.onA2UIMessages(screenBriefSurface(sid), sid);
        callbacks.onFollowUps?.([
          'Draft a message with this summary',
          'Set a reminder',
        ]);
        return;
      }

      const ok1 = await runSimulatedTool(
        'get_recent_notifications',
        { limit: 15 },
        'Found 4 unread items (WhatsApp, SMS, Gmail)',
        { count: 4, apps: ['WhatsApp', 'SMS', 'Gmail'] },
        token,
        callbacks.onToolTraceUpsert,
        toolDelayMs,
      );
      if (!ok1 || token.cancelled) return;

      const ok2 = await runSimulatedTool(
        'read_sms',
        { limit: 10 },
        'Checked recent SMS messages',
        { unread: 1, latestSender: 'Delivery Alert' },
        token,
        callbacks.onToolTraceUpsert,
        Math.round(toolDelayMs * 0.75),
      );
      if (!ok2 || token.cancelled) return;

      await streamWords(
        styleText(style, {
          concise:
            '4 unread messages. Mom is asking about dinner tonight by 7 PM.',
          natural:
            'You have 4 unread messages across WhatsApp, SMS, and Gmail. Mom is asking if you are coming home for dinner by 7 PM. Tap any message below to reply:',
          executive:
            'Priority: Reply to Mom (dinner by 7 PM). Also pending: Alex’s Drive build, Delivery PIN 4829, and Design Review.',
        }),
        token,
        callbacks.onTextDelta,
        streamDelayMs,
      );
      if (token.cancelled) return;

      const sid = nextDemoId('surf_digest');
      callbacks.onA2UIMessages(unreadDigestSurface(sid), sid);
      callbacks.onFollowUps?.([
        'Reply to Mom',
        'Reply to Alex',
        'Turn on Do Not Disturb',
      ]);
      return;
    }

    if (
      lower.includes('send') ||
      lower.includes('text ') ||
      lower.includes('reply') ||
      lower.includes('message ')
    ) {
      const { recipient, body, channel } = extractRecipient(prompt);
      const ok = await runSimulatedTool(
        'search_contacts',
        { query: recipient },
        `Found ${recipient}`,
        { name: recipient, phone: '+1 (555) 014-8920' },
        token,
        callbacks.onToolTraceUpsert,
        toolDelayMs,
      );
      if (!ok || token.cancelled) return;

      await streamWords(
        styleText(style, {
          concise: `Review the draft to ${recipient} below before sending.`,
          natural: `I drafted your message to ${recipient}. You can edit the app or wording below before sending:`,
          executive: `Draft ready for ${recipient} via ${channel}. Confirm or edit below to send.`,
        }),
        token,
        callbacks.onTextDelta,
        streamDelayMs,
      );
      if (token.cancelled) return;

      const sid = nextDemoId('surf_compose');
      callbacks.onA2UIMessages(
        messageComposerSurface(sid, recipient, channel, body),
        sid,
      );
      callbacks.onFollowUps?.([
        'Catch up on other messages',
        'Set a 15m timer',
      ]);
      return;
    }

    if (
      lower.includes('battery') ||
      lower.includes('device') ||
      lower.includes('status') ||
      lower.includes('control') ||
      lower.includes('volume') ||
      lower.includes('flashlight') ||
      lower.includes('do not disturb') ||
      lower.includes('silence') ||
      lower.includes('focus') ||
      lower.includes('phone')
    ) {
      const ok = await runSimulatedTool(
        'get_device_status',
        {},
        'Battery 84%, 4.2 GB free memory, Wi-Fi connected',
        { batteryPct: 84, freeRamGb: 4.2, mediaVolume: 45, wifi: true },
        token,
        callbacks.onToolTraceUpsert,
        toolDelayMs,
      );
      if (!ok || token.cancelled) return;

      await streamWords(
        styleText(style, {
          concise: 'Battery 84%, 4.2 GB memory free. Quick controls below.',
          natural:
            'Your phone is at 84% battery with 4.2 GB memory free. Adjust volume, brightness, or toggles directly below:',
          executive:
            'Status: 84% battery (~7h left), 4.2 GB free RAM. Adjust controls below and tap Apply Settings.',
        }),
        token,
        callbacks.onTextDelta,
        streamDelayMs,
      );
      if (token.cancelled) return;

      const sid = nextDemoId('surf_device');
      callbacks.onA2UIMessages(deviceControlSurface(sid), sid);
      callbacks.onFollowUps?.([
        'Set a 25m focus timer',
        'Summarize unread messages',
      ]);
      return;
    }

    if (lower.includes('screen') || lower.includes('reading')) {
      const ok = await runSimulatedTool(
        'read_screen_text',
        { includeElements: true },
        'Captured text from Chrome',
        { app: 'Chrome', chars: 1420 },
        token,
        callbacks.onToolTraceUpsert,
        toolDelayMs,
      );
      if (!ok || token.cancelled) return;

      await streamWords(
        styleText(style, {
          concise: 'Summary of your Chrome screen below.',
          natural: 'Here is what was on your screen in Chrome:',
          executive: 'Priority summary of your active Chrome tab:',
        }),
        token,
        callbacks.onTextDelta,
        streamDelayMs,
      );
      if (token.cancelled) return;

      const sid = nextDemoId('surf_screen');
      callbacks.onA2UIMessages(screenBriefSurface(sid), sid);
      callbacks.onFollowUps?.([
        'Draft a message with this summary',
        'Open phone controls',
      ]);
      return;
    }

    if (lower.includes('timer') || lower.includes('alarm')) {
      const minMatch = prompt.match(/(\d+)\s*(?:min|minute|m)/i);
      const duration = minMatch ? `${minMatch[1]}m` : '10m';
      await streamWords(
        styleText(style, {
          concise: `${duration} timer ready below.`,
          natural:
            'I set up a quick timer card. Pick a duration or label and tap Start Timer:',
          executive: `Timer preset (${duration}) ready. Tap Start Timer to begin.`,
        }),
        token,
        callbacks.onTextDelta,
        streamDelayMs,
      );
      if (token.cancelled) return;

      const sid = nextDemoId('surf_timer');
      callbacks.onA2UIMessages(timerSurface(sid, duration), sid);
      callbacks.onFollowUps?.([
        'Check phone battery & controls',
        'Summarize unread messages',
      ]);
      return;
    }

    if (
      lower.includes('automate') ||
      lower.includes('open ') ||
      lower.includes('whatsapp') ||
      lower.includes('ui')
    ) {
      const ok = await runSimulatedTool(
        'get_screen_elements',
        { maxElements: 40 },
        'Read WhatsApp screen buttons',
        { app: 'WhatsApp', interactiveCount: 3 },
        token,
        callbacks.onToolTraceUpsert,
        toolDelayMs,
      );
      if (!ok || token.cancelled) return;

      await streamWords(
        'Ready for the next step in WhatsApp. Confirm below before I tap Send:',
        token,
        callbacks.onTextDelta,
        streamDelayMs,
      );
      if (token.cancelled) return;

      const sid = nextDemoId('surf_auto');
      callbacks.onA2UIMessages(appAutomationSurface(sid), sid);
      callbacks.onFollowUps?.(['Catch up on unread messages']);
      return;
    }

    await streamWords(
      'I can catch you up on unread messages, draft and send texts, summarize your screen, adjust phone controls, or set timers — all locally on your phone.',
      token,
      callbacks.onTextDelta,
      streamDelayMs,
    );
    if (!token.cancelled) {
      callbacks.onFollowUps?.([
        'Summarize my unread messages',
        'Check phone controls',
      ]);
    }
  } finally {
    callbacks.onComplete();
  }
}

export async function handleDemoA2UIAction(
  userAction: A2UIUserAction,
  token: CancelToken,
  callbacks: DemoTurnCallbacks,
  options?: { streamDelayMs?: number; toolDelayMs?: number },
): Promise<void> {
  const { surfaceId, name, context } = userAction.action;
  const streamDelayMs = options?.streamDelayMs ?? 15;
  const toolDelayMs = options?.toolDelayMs ?? 300;

  try {
    switch (name) {
      case 'draft_reply': {
        const recipient = String(context.recipient ?? 'Contact');
        const channel = String(context.channel ?? 'WhatsApp');
        const suggestedBody = String(context.suggestedBody ?? '');
        const composeId = nextDemoId('surf_reply');

        await streamWords(
          `Prepared a ${channel} reply to ${recipient}. Edit if needed and tap Send Now:`,
          token,
          callbacks.onTextDelta,
          streamDelayMs,
        );
        if (token.cancelled) return;
        callbacks.onA2UIMessages(
          messageComposerSurface(composeId, recipient, channel, suggestedBody),
          composeId,
        );
        return;
      }

      case 'confirm_send_message': {
        const recipient = String(context.recipient ?? 'Recipient');
        const channel = String(context.channel ?? 'SMS');
        const body = String(context.body ?? '');

        const toolName =
          channel === 'SMS' ? 'send_sms' : 'reply_to_notification';
        const ok = await runSimulatedTool(
          toolName,
          { recipient, channel, body },
          `Sent via ${channel} to ${recipient}`,
          { status: 'sent', recipient, channel, timestamp: Date.now() },
          token,
          callbacks.onToolTraceUpsert,
          toolDelayMs,
        );
        if (!ok || token.cancelled) return;

        callbacks.onA2UIMessages([
          {
            updateDataModel: {
              surfaceId,
              path: '/status',
              value: 'Sent ✓',
            },
          },
          {
            updateComponents: {
              surfaceId,
              rootId: 'root',
              components: [
                {
                  id: 'root',
                  component: 'Card',
                  tone: 'success',
                  children: ['top_row', 'body_preview'],
                },
                {
                  id: 'top_row',
                  component: 'Row',
                  justify: 'between',
                  children: ['title', 'status_badge'],
                },
                {
                  id: 'title',
                  component: 'Text',
                  variant: 'title',
                  text: `Sent to ${recipient} · ${channel}`,
                },
                {
                  id: 'status_badge',
                  component: 'Badge',
                  label: '@path:/status',
                  tone: 'success',
                },
                {
                  id: 'body_preview',
                  component: 'Text',
                  variant: 'body',
                  tone: 'secondary',
                  text: `"${body}"`,
                },
              ],
            },
          },
        ]);

        await streamWords(
          `Sent to ${recipient} via ${channel}.`,
          token,
          callbacks.onTextDelta,
          streamDelayMs,
        );
        callbacks.onFollowUps?.([
          'Catch up on other messages',
          'Check phone controls',
        ]);
        return;
      }

      case 'cancel_action': {
        callbacks.onA2UIMessages([
          {
            updateDataModel: {
              surfaceId,
              path: '/status',
              value: 'Cancelled',
            },
          },
          {
            updateComponents: {
              surfaceId,
              rootId: 'root',
              components: [
                {
                  id: 'root',
                  component: 'Card',
                  tone: 'default',
                  children: ['top_row', 'cancelled_note'],
                },
                {
                  id: 'top_row',
                  component: 'Row',
                  justify: 'between',
                  children: ['title', 'status_badge'],
                },
                {
                  id: 'title',
                  component: 'Text',
                  variant: 'title',
                  text: 'Cancelled',
                },
                {
                  id: 'status_badge',
                  component: 'Badge',
                  label: 'Cancelled',
                  tone: 'muted',
                },
                {
                  id: 'cancelled_note',
                  component: 'Text',
                  variant: 'caption',
                  tone: 'muted',
                  text: 'Nothing was sent or changed.',
                },
              ],
            },
          },
        ]);
        await streamWords(
          'Cancelled. Nothing was sent or changed.',
          token,
          callbacks.onTextDelta,
          streamDelayMs,
        );
        return;
      }

      case 'apply_device_settings': {
        const ok = await runSimulatedTool(
          'apply_device_controls',
          context,
          `Volume ${context.mediaVolume ?? 45}%, Brightness ${context.brightness ?? 65}%, Torch ${context.flashlight ? 'ON' : 'OFF'}`,
          { applied: true, ...context },
          token,
          callbacks.onToolTraceUpsert,
          toolDelayMs,
        );
        if (!ok || token.cancelled) return;

        await streamWords(
          `Updated: Volume ${context.mediaVolume ?? 45}%, brightness ${context.brightness ?? 65}%, flashlight ${context.flashlight ? 'on' : 'off'}, Do Not Disturb ${context.dnd ? 'on' : 'off'}.`,
          token,
          callbacks.onTextDelta,
          streamDelayMs,
        );
        return;
      }

      case 'start_timer': {
        const duration = String(context.duration ?? '10m');
        const label = String(context.label ?? 'Timer');
        const ok = await runSimulatedTool(
          'set_timer',
          { duration, label },
          `Started ${duration} timer ("${label}")`,
          { scheduled: true, duration, label },
          token,
          callbacks.onToolTraceUpsert,
          toolDelayMs,
        );
        if (!ok || token.cancelled) return;

        callbacks.onA2UIMessages([
          {
            updateDataModel: {
              surfaceId,
              path: '/status',
              value: `Running · ${duration}`,
            },
          },
        ]);
        await streamWords(
          `Started a ${duration} timer for ${label}.`,
          token,
          callbacks.onTextDelta,
          streamDelayMs,
        );
        return;
      }

      case 'filter_urgent_messages': {
        await streamWords(
          'Priority item: Mom asked on WhatsApp if you are coming home for dinner tonight and wants a reply by 7 PM.',
          token,
          callbacks.onTextDelta,
          streamDelayMs,
        );
        callbacks.onFollowUps?.(['Reply to Mom']);
        return;
      }

      case 'copy_text': {
        const label = String(context.label ?? 'Text');
        const text = String(context.text ?? '');
        const ok = await runSimulatedTool(
          'set_clipboard',
          { text },
          `Copied ${label}`,
          { copied: true, length: text.length },
          token,
          callbacks.onToolTraceUpsert,
          240,
        );
        if (!ok || token.cancelled) return;
        await streamWords(
          `Copied ${label} ("${text}") to clipboard.`,
          token,
          callbacks.onTextDelta,
          streamDelayMs,
        );
        return;
      }

      case 'create_reminder': {
        await streamWords(
          `Saved note: "${String(context.title ?? 'Follow up')}"`,
          token,
          callbacks.onTextDelta,
          streamDelayMs,
        );
        return;
      }

      case 'open_source_app': {
        const appName = String(context.app ?? 'App');
        const ok = await runSimulatedTool(
          'open_app',
          { query: appName },
          `Opened ${appName}`,
          { launched: true, app: appName },
          token,
          callbacks.onToolTraceUpsert,
          250,
        );
        if (!ok || token.cancelled) return;
        await streamWords(
          `Opened ${appName}.`,
          token,
          callbacks.onTextDelta,
          streamDelayMs,
        );
        return;
      }

      case 'approve_ui_step': {
        const ok = await runSimulatedTool(
          'perform_ui_action',
          { action: 'click', elementIndex: context.elementIndex ?? 3 },
          `Tapped Send in ${String(context.app ?? 'App')}`,
          { success: true, stepCompleted: 2 },
          token,
          callbacks.onToolTraceUpsert,
          toolDelayMs,
        );
        if (!ok || token.cancelled) return;

        callbacks.onA2UIMessages([
          {
            updateDataModel: {
              surfaceId,
              path: '/step',
              value: 'Completed ✓',
            },
          },
          {
            updateDataModel: {
              surfaceId,
              path: '/proposedAction',
              value: 'Sent message in WhatsApp.',
            },
          },
        ]);
        await streamWords(
          `Done — tapped Send in ${String(context.app ?? 'App')}.`,
          token,
          callbacks.onTextDelta,
          streamDelayMs,
        );
        return;
      }

      default:
        await streamWords(
          `Completed "${name}".`,
          token,
          callbacks.onTextDelta,
          streamDelayMs,
        );
    }
  } finally {
    callbacks.onComplete();
  }
}
