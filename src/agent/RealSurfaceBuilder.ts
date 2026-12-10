import type { A2UIComponentNode, A2UIMessage } from '../a2ui/types';
import type {
  CapturedNotificationInfo,
  NativeDeviceStatus,
  ScreenTextInfo,
  SmsMessageInfo,
  UiElementInfo,
} from '../native/DeviceAgent';

function mapAppIcon(appName: string): string {
  const lower = appName.toLowerCase();
  if (lower.includes('whatsapp')) return 'WA';
  if (lower.includes('gmail') || lower.includes('mail')) return 'GM';
  if (lower.includes('message') || lower.includes('sms')) return 'SM';
  return 'AI';
}

function formatShortAge(timestamp: number): string {
  if (!timestamp) return '';
  const diffMins = Math.max(0, Math.floor((Date.now() - timestamp) / 60000));
  if (diffMins < 1) return 'Now';
  if (diffMins < 60) return `${diffMins}m`;
  const hrs = Math.floor(diffMins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

export function buildRealInboxSurface(
  surfaceId: string,
  notifications: CapturedNotificationInfo[],
  smsMessages: SmsMessageInfo[],
): A2UIMessage[] {
  const components: A2UIComponentNode[] = [];
  const childrenIds: string[] = ['header_row', 'sub_text'];

  const totalCount = notifications.length + smsMessages.length;

  components.push(
    {
      id: 'header_row',
      component: 'Row',
      justify: 'between',
      children: ['title', 'badge'],
    },
    {
      id: 'title',
      component: 'Text',
      variant: 'title',
      text: 'Messages & Alerts',
    },
    {
      id: 'badge',
      component: 'Badge',
      label: totalCount > 0 ? `${totalCount} items` : 'All caught up',
      tone: totalCount > 0 ? 'default' : 'success',
    },
    {
      id: 'sub_text',
      component: 'Text',
      variant: 'caption',
      tone: 'muted',
      text:
        totalCount > 0
          ? 'Tap any item to draft a quick reply.'
          : 'No unread notifications or SMS messages found right now.',
    },
  );

  notifications.slice(0, 4).forEach((n, idx) => {
    const id = `notif_${idx}`;
    childrenIds.push(id);
    components.push({
      id,
      component: 'ListItem',
      icon: mapAppIcon(n.appName),
      title: `${n.title} · ${n.appName}`,
      subtitle: n.text || 'Notification',
      badge: formatShortAge(n.timestamp),
      actionLabel: n.canReply ? 'Reply' : 'Open',
      action: n.canReply
        ? {
            name: 'draft_reply',
            payload: {
              recipient: n.title,
              channel: n.appName,
              notificationKey: n.key,
              suggestedBody: '',
            },
          }
        : {
            name: 'open_source_app',
            payload: { app: n.appName },
          },
    });
  });

  smsMessages.slice(0, 3).forEach((s, idx) => {
    const id = `sms_${idx}`;
    const sender = s.contactName || s.address || 'SMS';
    childrenIds.push(id);
    components.push({
      id,
      component: 'ListItem',
      icon: 'SM',
      title: `${sender} · SMS`,
      subtitle: s.body,
      badge: formatShortAge(s.timestamp),
      actionLabel: 'Reply',
      action: {
        name: 'draft_reply',
        payload: {
          recipient: sender,
          phoneNumber: s.address,
          channel: 'SMS',
          suggestedBody: '',
        },
      },
    });
  });

  components.unshift({
    id: 'root',
    component: 'Column',
    gap: 10,
    children: childrenIds,
  });

  return [
    { createSurface: { surfaceId, rootId: 'root' } },
    { updateDataModel: { surfaceId, path: '/', value: { totalCount } } },
    { updateComponents: { surfaceId, rootId: 'root', components } },
  ];
}

function numberLabel(phoneNumber: string): string {
  return phoneNumber
    ? `Number: ${phoneNumber}`
    : 'No number yet. Tap Choose contact, or type a number in To.';
}

/** The card's To and number after a contact is picked. */
export function buildDraftRecipientUpdate(
  surfaceId: string,
  contact: { name: string; phoneNumber: string },
): A2UIMessage[] {
  const set = (path: string, value: string) => ({
    updateDataModel: { surfaceId, path, value },
  });
  return [
    set('/draft/recipient', contact.name),
    set('/draft/resolvedFor', contact.name),
    set('/draft/phoneNumber', contact.phoneNumber),
    set('/draft/numberLabel', numberLabel(contact.phoneNumber)),
  ];
}

export function buildRealMessageDraftSurface(
  surfaceId: string,
  params: {
    recipient: string;
    phoneNumber?: string;
    notificationKey?: string;
    channel?: string;
    body?: string;
    /** Contacts that also match the name: shown as choices. */
    matches?: Array<{ name: string; phoneNumber: string }>;
  },
): A2UIMessage[] {
  const matches = (params.matches ?? []).filter(m => m.name && m.phoneNumber).slice(0, 4);
  const matchNumbers = Object.fromEntries(matches.map(m => [m.name, m.phoneNumber]));
  // Reading a notification reply has no number to pick.
  const canPick = !params.notificationKey;
  return [
    { createSurface: { surfaceId, rootId: 'root' } },
    {
      updateDataModel: {
        surfaceId,
        path: '/',
        value: {
          status: 'Review Draft',
          draft: {
            recipient: params.recipient,
            // Which name the number was found for: a changed To field means look again.
            resolvedFor: params.recipient,
            phoneNumber: params.phoneNumber ?? '',
            numberLabel: numberLabel(params.phoneNumber ?? ''),
            matchNumbers,
            notificationKey: params.notificationKey ?? '',
            channel: params.channel ?? 'SMS',
            body: params.body ?? '',
          },
        },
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
            tone: 'warning',
            children: [
              'top_row',
              'recipient_field',
              ...(canPick ? ['number_row'] : []),
              ...(matches.length > 1 ? ['match_chips'] : []),
              'channel_chips',
              'body_field',
              'action_row',
            ],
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
            text: 'Send Message',
          },
          {
            id: 'status_badge',
            component: 'Badge',
            label: '@path:/status',
            tone: 'warning',
          },
          {
            id: 'recipient_field',
            component: 'TextField',
            label: 'To',
            placeholder: 'Contact name or phone number',
            bindPath: '/draft/recipient',
          },
          {
            id: 'number_row',
            component: 'Row',
            justify: 'between',
            gap: 8,
            children: ['number_text', 'pick_btn'],
          },
          {
            id: 'number_text',
            component: 'Text',
            variant: 'caption',
            tone: 'secondary',
            text: '@path:/draft/numberLabel',
          },
          {
            id: 'pick_btn',
            component: 'Button',
            label: 'Choose contact',
            variant: 'secondary',
            action: { name: 'pick_contact', payload: {} },
          },
          {
            id: 'match_chips',
            component: 'ChipGroup',
            label: 'Which one?',
            options: matches.map(m => m.name),
            bindPath: '/draft/recipient',
            action: {
              name: 'choose_contact_match',
              payload: { matchNumbers: '@path:/draft/matchNumbers' },
            },
          },
          {
            id: 'channel_chips',
            component: 'ChipGroup',
            label: 'Channel',
            options:
              params.channel === 'Telegram' ? ['SMS', 'WhatsApp', 'Telegram'] : ['SMS', 'WhatsApp'],
            bindPath: '/draft/channel',
          },
          {
            id: 'body_field',
            component: 'TextField',
            label: 'Message',
            placeholder: 'Write your message…',
            multiline: true,
            bindPath: '/draft/body',
          },
          {
            id: 'action_row',
            component: 'Row',
            gap: 8,
            children: ['cancel_btn', 'send_btn'],
          },
          {
            id: 'cancel_btn',
            component: 'Button',
            label: 'Cancel',
            variant: 'ghost',
            flex: true,
            action: {
              name: 'cancel_action',
              payload: { reason: 'user_cancelled' },
            },
          },
          {
            id: 'send_btn',
            component: 'Button',
            label: 'Send Now',
            variant: 'primary',
            flex: true,
            action: {
              name: 'confirm_send_message',
              payload: {
                recipient: '@path:/draft/recipient',
                phoneNumber: '@path:/draft/phoneNumber',
                resolvedFor: '@path:/draft/resolvedFor',
                notificationKey: '@path:/draft/notificationKey',
                channel: '@path:/draft/channel',
                body: '@path:/draft/body',
              },
            },
          },
        ],
      },
    },
  ];
}

export function buildRealDeviceControlSurface(
  surfaceId: string,
  status: NativeDeviceStatus,
): A2UIMessage[] {
  const availGb = (status.availRamBytes / 1024 ** 3).toFixed(1);
  const totalGb = (status.totalRamBytes / 1024 ** 3).toFixed(1);

  return [
    { createSurface: { surfaceId, rootId: 'root' } },
    {
      updateDataModel: {
        surfaceId,
        path: '/',
        value: {
          telemetry: {
            batteryPct: status.batteryPct,
            batteryLabel: `${status.batteryPct}% · ${status.isCharging ? 'Charging' : 'On battery'}`,
            ramFree: `${availGb} GB`,
            ramSub: `of ${totalGb} GB free`,
          },
          controls: {
            mediaVolume: status.mediaVolumePct,
            brightness: status.brightnessPct,
            flashlight: status.flashlightOn,
          },
        },
      },
    },
    {
      updateComponents: {
        surfaceId,
        rootId: 'root',
        components: [
          {
            id: 'root',
            component: 'Column',
            gap: 10,
            children: [
              'header_row',
              'stats_row',
              'battery_bar',
              'div_1',
              'vol_slider',
              'bright_slider',
              'div_2',
              'toggle_torch',
              'apply_btn',
            ],
          },
          {
            id: 'header_row',
            component: 'Row',
            justify: 'between',
            children: ['title', 'badge'],
          },
          {
            id: 'title',
            component: 'Text',
            variant: 'title',
            text: 'Phone Controls',
          },
          {
            id: 'badge',
            component: 'Badge',
            label: status.networkType.toUpperCase(),
            tone: 'success',
          },
          {
            id: 'stats_row',
            component: 'Row',
            gap: 8,
            children: ['stat_bat', 'stat_ram'],
          },
          {
            id: 'stat_bat',
            component: 'Stat',
            label: 'BATTERY',
            value: `${status.batteryPct}%`,
            sublabel: status.isCharging ? 'Charging' : 'Discharging',
          },
          {
            id: 'stat_ram',
            component: 'Stat',
            label: 'MEMORY',
            value: '@path:/telemetry/ramFree',
            sublabel: '@path:/telemetry/ramSub',
          },
          {
            id: 'battery_bar',
            component: 'ProgressBar',
            label: 'Battery level',
            value: '@path:/telemetry/batteryPct',
            valueLabel: '@path:/telemetry/batteryLabel',
            tone: 'success',
          },
          { id: 'div_1', component: 'Divider' },
          {
            id: 'vol_slider',
            component: 'Slider',
            label: 'Media Volume',
            min: 0,
            max: 100,
            step: 5,
            unit: '%',
            bindPath: '/controls/mediaVolume',
          },
          {
            id: 'bright_slider',
            component: 'Slider',
            label: 'Brightness',
            min: 10,
            max: 100,
            step: 5,
            unit: '%',
            bindPath: '/controls/brightness',
          },
          { id: 'div_2', component: 'Divider' },
          {
            id: 'toggle_torch',
            component: 'Toggle',
            label: 'Flashlight',
            subtitle: 'Rear camera torch',
            bindPath: '/controls/flashlight',
          },
          {
            id: 'apply_btn',
            component: 'Button',
            label: 'Apply Settings',
            variant: 'primary',
            action: {
              name: 'apply_device_settings',
              payload: {
                mediaVolume: '@path:/controls/mediaVolume',
                brightness: '@path:/controls/brightness',
                flashlight: '@path:/controls/flashlight',
              },
            },
          },
        ],
      },
    },
  ];
}

export function buildRealScreenSummarySurface(
  surfaceId: string,
  screenInfo: ScreenTextInfo,
  bullets: string[],
): A2UIMessage[] {
  const safeBullets = bullets.slice(0, 4);
  const children: string[] = ['top_row', 'source_txt', 'div_1'];
  const nodes: A2UIComponentNode[] = [
    {
      id: 'top_row',
      component: 'Row',
      justify: 'between',
      children: ['title', 'badge'],
    },
    {
      id: 'title',
      component: 'Text',
      variant: 'title',
      text: 'Screen Summary',
    },
    {
      id: 'badge',
      component: 'Badge',
      label: 'On Screen',
      tone: 'default',
    },
    {
      id: 'source_txt',
      component: 'Text',
      variant: 'caption',
      tone: 'muted',
      text: screenInfo.appName || 'Last open app',
    },
    { id: 'div_1', component: 'Divider' },
  ];

  safeBullets.forEach((line, idx) => {
    const id = `pt_${idx}`;
    children.push(id);
    nodes.push({
      id,
      component: 'Text',
      variant: 'body',
      text: `• ${line}`,
    });
  });

  children.push('btn_row');
  nodes.push(
    {
      id: 'btn_row',
      component: 'Row',
      gap: 8,
      children: ['copy_btn', 'open_btn'],
    },
    {
      id: 'copy_btn',
      component: 'Button',
      label: 'Copy Text',
      variant: 'primary',
      flex: true,
      action: {
        name: 'copy_text',
        payload: {
          label: 'Screen Text',
          text: '@path:/rawText',
        },
      },
    },
    {
      id: 'open_btn',
      component: 'Button',
      label: 'Open App',
      variant: 'secondary',
      flex: true,
      action: {
        name: 'open_source_app',
        payload: { app: screenInfo.appName || screenInfo.packageName },
      },
    },
  );

  nodes.unshift({
    id: 'root',
    component: 'Card',
    tone: 'default',
    children,
  });

  return [
    { createSurface: { surfaceId, rootId: 'root' } },
    {
      updateDataModel: {
        surfaceId,
        path: '/',
        value: {
          rawText: screenInfo.text.slice(0, 2000),
        },
      },
    },
    { updateComponents: { surfaceId, rootId: 'root', components: nodes } },
  ];
}

export function buildRealUiElementsSurface(
  surfaceId: string,
  appName: string,
  elements: UiElementInfo[],
  proposed: { action: string; elementIndex: number; text?: string },
): A2UIMessage[] {
  const children: string[] = ['top_row', 'target_txt'];
  const nodes: A2UIComponentNode[] = [
    {
      id: 'top_row',
      component: 'Row',
      justify: 'between',
      children: ['title', 'badge'],
    },
    {
      id: 'title',
      component: 'Text',
      variant: 'title',
      text: 'Confirm App Action',
    },
    {
      id: 'badge',
      component: 'Badge',
      label: '@path:/status',
      tone: 'warning',
    },
    {
      id: 'target_txt',
      component: 'Text',
      variant: 'caption',
      tone: 'muted',
      text: `${appName || 'Active app'} · Tap Approve to execute`,
    },
  ];

  elements.slice(0, 4).forEach((el, idx) => {
    const id = `el_${idx}`;
    children.push(id);
    nodes.push({
      id,
      component: 'ListItem',
      icon: `#${el.index}`,
      title: el.label,
      subtitle: el.className,
      badge: el.index === proposed.elementIndex ? 'Target' : undefined,
    });
  });

  children.push('btn_row');
  nodes.push(
    {
      id: 'btn_row',
      component: 'Row',
      gap: 8,
      children: ['stop_btn', 'approve_btn'],
    },
    {
      id: 'stop_btn',
      component: 'Button',
      label: 'Cancel',
      variant: 'danger',
      flex: true,
      action: {
        name: 'cancel_action',
        payload: { reason: 'user_cancelled_ui_step' },
      },
    },
    {
      id: 'approve_btn',
      component: 'Button',
      label: `Approve (${proposed.action})`,
      variant: 'primary',
      flex: true,
      action: {
        name: 'approve_ui_step',
        payload: {
          app: appName,
          action: proposed.action,
          elementIndex: proposed.elementIndex,
          text: proposed.text ?? '',
        },
      },
    },
  );

  nodes.unshift({
    id: 'root',
    component: 'Card',
    tone: 'warning',
    children,
  });

  return [
    { createSurface: { surfaceId, rootId: 'root' } },
    {
      updateDataModel: {
        surfaceId,
        path: '/',
        value: { status: 'Pending' },
      },
    },
    { updateComponents: { surfaceId, rootId: 'root', components: nodes } },
  ];
}

export function buildRealCallConfirmationSurface(
  surfaceId: string,
  recipient: string,
  phoneNumber: string,
  matches: Array<{ name: string; phoneNumber: string }> = [],
): A2UIMessage[] {
  const choices = matches.filter(m => m.name && m.phoneNumber).slice(0, 4);
  return [
    { createSurface: { surfaceId, rootId: 'root' } },
    {
      updateDataModel: {
        surfaceId,
        path: '/',
        value: {
          status: 'Review Call',
          // Same shape as the message card, so Choose contact fills both.
          draft: {
            recipient,
            resolvedFor: recipient,
            phoneNumber,
            numberLabel: numberLabel(phoneNumber),
            matchNumbers: Object.fromEntries(choices.map(m => [m.name, m.phoneNumber])),
          },
        },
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
            tone: 'warning',
            children: [
              'top_row',
              'who',
              ...(choices.length > 1 ? ['match_chips'] : []),
              'num_field',
              'pick_btn',
              'btn_row',
            ],
          },
          {
            id: 'top_row',
            component: 'Row',
            justify: 'between',
            children: ['title', 'badge'],
          },
          {
            id: 'title',
            component: 'Text',
            variant: 'title',
            text: 'Call',
          },
          {
            id: 'badge',
            component: 'Badge',
            label: '@path:/status',
            tone: 'warning',
          },
          {
            id: 'who',
            component: 'Text',
            variant: 'title',
            text: '@path:/draft/recipient',
          },
          {
            id: 'match_chips',
            component: 'ChipGroup',
            label: 'Which one?',
            options: choices.map(m => m.name),
            bindPath: '/draft/recipient',
            action: {
              name: 'choose_contact_match',
              payload: { matchNumbers: '@path:/draft/matchNumbers' },
            },
          },
          {
            id: 'num_field',
            component: 'TextField',
            label: 'Phone number',
            placeholder: 'Number, or tap Choose contact',
            keyboardType: 'phone-pad',
            bindPath: '/draft/phoneNumber',
          },
          {
            id: 'pick_btn',
            component: 'Button',
            label: 'Choose contact',
            variant: 'secondary',
            action: { name: 'pick_contact', payload: {} },
          },
          {
            id: 'btn_row',
            component: 'Row',
            gap: 8,
            children: ['cancel_btn', 'call_btn'],
          },
          {
            id: 'cancel_btn',
            component: 'Button',
            label: 'Cancel',
            variant: 'ghost',
            flex: true,
            action: {
              name: 'cancel_action',
              payload: { reason: 'user_cancelled_call' },
            },
          },
          {
            id: 'call_btn',
            component: 'Button',
            label: 'Call Now',
            variant: 'primary',
            flex: true,
            action: {
              name: 'confirm_make_call',
              payload: {
                recipient: '@path:/draft/recipient',
                phoneNumber: '@path:/draft/phoneNumber',
              },
            },
          },
        ],
      },
    },
  ];
}
