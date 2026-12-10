import type { A2UIMessage } from '../a2ui/types';

export type A2UIPresetId =
  | 'unread_digest'
  | 'message_approval'
  | 'device_controls'
  | 'screen_brief'
  | 'ui_automation'
  | 'timer_setup';

export interface A2UIPresetMeta {
  id: A2UIPresetId;
  label: string;
  description: string;
}

export const A2UI_PRESETS: A2UIPresetMeta[] = [
  {
    id: 'unread_digest',
    label: 'Unread Messages',
    description: 'Messages across WhatsApp, SMS, and email with quick replies',
  },
  {
    id: 'message_approval',
    label: 'Review Draft',
    description: 'Editable outgoing message before sending',
  },
  {
    id: 'device_controls',
    label: 'Phone Controls',
    description: 'Live volume, brightness, flashlight, and battery view',
  },
  {
    id: 'screen_brief',
    label: 'On Screen',
    description: 'Summary of the app or article currently on screen',
  },
  {
    id: 'ui_automation',
    label: 'App Action',
    description: 'Step-by-step confirmation before tapping inside another app',
  },
  {
    id: 'timer_setup',
    label: 'Timer',
    description: 'Quick duration presets and label',
  },
];

export function unreadDigestSurface(surfaceId: string): A2UIMessage[] {
  return [
    {
      createSurface: {
        surfaceId,
        rootId: 'root',
      },
    },
    {
      updateDataModel: {
        surfaceId,
        path: '/',
        value: {
          mode: 'all',
          unreadCount: 4,
          badgeLabel: '4 unread',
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
              'sub_text',
              'msg_mom',
              'msg_alex',
              'msg_bank',
              'msg_gmail',
              'footer_row',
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
            text: 'Unread Messages',
          },
          {
            id: 'badge',
            component: 'Badge',
            label: '@path:/badgeLabel',
            tone: 'default',
          },
          {
            id: 'sub_text',
            component: 'Text',
            variant: 'caption',
            tone: 'muted',
            text: 'Tap any message to draft a quick reply.',
          },
          {
            id: 'msg_mom',
            component: 'ListItem',
            icon: 'WA',
            title: 'Mom · WhatsApp',
            subtitle: '"Are you coming home for dinner tonight? Let me know by 7."',
            badge: 'Priority',
            actionLabel: 'Reply',
            action: {
              name: 'draft_reply',
              payload: {
                recipient: 'Mom',
                channel: 'WhatsApp',
                suggestedBody: 'Hey Mom! Yes, I will be home around 7:15 PM.',
              },
            },
          },
          {
            id: 'msg_alex',
            component: 'ListItem',
            icon: 'WA',
            title: 'Alex Chen · WhatsApp',
            subtitle: '"Pushed the latest build to Drive. Can you check?"',
            badge: '12m',
            actionLabel: 'Reply',
            action: {
              name: 'draft_reply',
              payload: {
                recipient: 'Alex Chen',
                channel: 'WhatsApp',
                suggestedBody: 'Got it, checking the build now and will update you.',
              },
            },
          },
          {
            id: 'msg_bank',
            component: 'ListItem',
            icon: 'SM',
            title: 'Delivery Alert · SMS',
            subtitle: '"Your parcel is out for delivery. PIN: 4829."',
            badge: 'PIN',
            actionLabel: 'Copy',
            action: {
              name: 'copy_text',
              payload: {
                label: 'Delivery PIN',
                text: '4829',
              },
            },
          },
          {
            id: 'msg_gmail',
            component: 'ListItem',
            icon: 'GM',
            title: 'Design Review · Gmail',
            subtitle: '"Updated product notes and rollout schedule attached."',
            badge: '1h',
            actionLabel: 'Reply',
            action: {
              name: 'draft_reply',
              payload: {
                recipient: 'Design Team',
                channel: 'Telegram',
                suggestedBody: 'Reviewed the notes — looks great, approved.',
              },
            },
          },
          {
            id: 'footer_row',
            component: 'Row',
            gap: 8,
            children: ['urgent_btn', 'mark_read_btn'],
          },
          {
            id: 'urgent_btn',
            component: 'Button',
            label: 'Priority Only',
            variant: 'secondary',
            flex: true,
            action: {
              name: 'filter_urgent_messages',
              payload: { filter: 'urgent' },
            },
          },
          {
            id: 'mark_read_btn',
            component: 'Button',
            label: 'Reply to Mom',
            variant: 'primary',
            flex: true,
            action: {
              name: 'draft_reply',
              payload: {
                recipient: 'Mom',
                channel: 'WhatsApp',
                suggestedBody: 'On my way home for dinner! See you soon.',
              },
            },
          },
        ],
      },
    },
  ];
}

export function messageComposerSurface(
  surfaceId: string,
  recipient = 'Mom',
  channel = 'SMS',
  draftBody = 'Running 10 minutes late, be right there!',
): A2UIMessage[] {
  return [
    {
      createSurface: {
        surfaceId,
        rootId: 'root',
      },
    },
    {
      updateDataModel: {
        surfaceId,
        path: '/',
        value: {
          status: 'Review Draft',
          draft: {
            recipient,
            channel,
            body: draftBody,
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
            placeholder: 'Name or phone number',
            bindPath: '/draft/recipient',
          },
          {
            id: 'channel_chips',
            component: 'ChipGroup',
            label: 'App',
            options: ['SMS', 'WhatsApp', 'Telegram'],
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

export function deviceControlSurface(surfaceId: string): A2UIMessage[] {
  return [
    {
      createSurface: {
        surfaceId,
        rootId: 'root',
      },
    },
    {
      updateDataModel: {
        surfaceId,
        path: '/',
        value: {
          telemetry: {
            batteryPct: 84,
            batteryLabel: '84% · ~7h left',
            ramFree: '4.2 GB',
            ramSub: 'of 8.0 GB free',
          },
          controls: {
            mediaVolume: 45,
            brightness: 65,
            flashlight: false,
            dnd: false,
            wifi: true,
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
              'toggle_dnd',
              'toggle_wifi',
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
            label: 'Live',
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
            value: '84%',
            sublabel: '~7h 20m left',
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
            id: 'toggle_dnd',
            component: 'Toggle',
            label: 'Do Not Disturb',
            subtitle: 'Silence incoming alerts',
            bindPath: '/controls/dnd',
          },
          {
            id: 'toggle_wifi',
            component: 'Toggle',
            label: 'Wi-Fi',
            subtitle: 'Connected to Home_5G',
            bindPath: '/controls/wifi',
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
                dnd: '@path:/controls/dnd',
                wifi: '@path:/controls/wifi',
              },
            },
          },
        ],
      },
    },
  ];
}

export function screenBriefSurface(surfaceId: string): A2UIMessage[] {
  return [
    {
      createSurface: {
        surfaceId,
        rootId: 'root',
      },
    },
    {
      updateDataModel: {
        surfaceId,
        path: '/',
        value: {
          sourceApp: 'Chrome · Local AI Article',
          summaryText:
            'Compact 3B on-device models run smoothly on 8 GB phones while keeping responses private.',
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
            tone: 'default',
            children: [
              'top_row',
              'source_txt',
              'div_1',
              'pt1',
              'pt2',
              'pt3',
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
            text: '@path:/sourceApp',
          },
          { id: 'div_1', component: 'Divider' },
          {
            id: 'pt1',
            component: 'Text',
            variant: 'body',
            text: '• Qwen 2.5 (3B) takes about 2.0 GB storage and runs privately offline.',
          },
          {
            id: 'pt2',
            component: 'Text',
            variant: 'body',
            text: '• Keeping prompts concise keeps response speed fast on mobile.',
          },
          {
            id: 'pt3',
            component: 'Text',
            variant: 'body',
            text: '• Recommended memory window for multi-step tasks: 4K tokens.',
          },
          {
            id: 'btn_row',
            component: 'Row',
            gap: 8,
            children: ['copy_btn', 'remind_btn', 'open_btn'],
          },
          {
            id: 'copy_btn',
            component: 'Button',
            label: 'Copy',
            variant: 'secondary',
            flex: true,
            action: {
              name: 'copy_text',
              payload: {
                label: 'Screen Summary',
                text: '@path:/summaryText',
              },
            },
          },
          {
            id: 'remind_btn',
            component: 'Button',
            label: 'Save Note',
            variant: 'primary',
            flex: true,
            action: {
              name: 'create_reminder',
              payload: {
                title: 'Try Qwen 2.5 3B offline',
              },
            },
          },
          {
            id: 'open_btn',
            component: 'Button',
            label: 'Open',
            variant: 'ghost',
            action: {
              name: 'open_source_app',
              payload: { app: 'Chrome' },
            },
          },
        ],
      },
    },
  ];
}

export function timerSurface(
  surfaceId: string,
  duration = '10m',
  label = 'Focus sprint',
): A2UIMessage[] {
  return [
    {
      createSurface: {
        surfaceId,
        rootId: 'root',
      },
    },
    {
      updateDataModel: {
        surfaceId,
        path: '/',
        value: {
          status: 'Ready',
          duration,
          label,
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
            tone: 'default',
            children: ['top_row', 'dur_chips', 'label_input', 'start_btn'],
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
            text: 'Countdown Timer',
          },
          {
            id: 'badge',
            component: 'Badge',
            label: '@path:/status',
            tone: 'default',
          },
          {
            id: 'dur_chips',
            component: 'ChipGroup',
            label: 'Duration',
            options: ['5m', '10m', '15m', '25m', '45m'],
            bindPath: '/duration',
          },
          {
            id: 'label_input',
            component: 'TextField',
            label: 'Label',
            placeholder: 'e.g. Tea, Workout, Laundry',
            bindPath: '/label',
          },
          {
            id: 'start_btn',
            component: 'Button',
            label: 'Start Timer',
            variant: 'primary',
            action: {
              name: 'start_timer',
              payload: {
                duration: '@path:/duration',
                label: '@path:/label',
              },
            },
          },
        ],
      },
    },
  ];
}

export function appAutomationSurface(surfaceId: string): A2UIMessage[] {
  return [
    {
      createSurface: {
        surfaceId,
        rootId: 'root',
      },
    },
    {
      updateDataModel: {
        surfaceId,
        path: '/',
        value: {
          step: 'Step 2 of 4',
          targetApp: 'WhatsApp',
          proposedAction: 'Next: Tap Send in Mom’s chat',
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
              'target_txt',
              'el_1',
              'el_2',
              'el_3',
              'proposed_txt',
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
            text: 'Next App Action',
          },
          {
            id: 'badge',
            component: 'Badge',
            label: '@path:/step',
            tone: 'warning',
          },
          {
            id: 'target_txt',
            component: 'Text',
            variant: 'caption',
            tone: 'muted',
            text: 'WhatsApp · Confirm before sending',
          },
          {
            id: 'el_1',
            component: 'ListItem',
            icon: '#1',
            title: 'Opened Mom’s chat',
            subtitle: 'Completed',
            badge: 'Done',
          },
          {
            id: 'el_2',
            component: 'ListItem',
            icon: '#2',
            title: 'Typed "On my way home!"',
            subtitle: 'Ready to send',
            badge: 'Done',
          },
          {
            id: 'el_3',
            component: 'ListItem',
            icon: '#3',
            title: 'Tap Send Button',
            subtitle: 'Waiting for your confirmation',
            badge: 'Next',
          },
          {
            id: 'proposed_txt',
            component: 'Text',
            variant: 'caption',
            tone: 'warning',
            text: '@path:/proposedAction',
          },
          {
            id: 'btn_row',
            component: 'Row',
            gap: 8,
            children: ['stop_btn', 'approve_btn'],
          },
          {
            id: 'stop_btn',
            component: 'Button',
            label: 'Stop',
            variant: 'danger',
            flex: true,
            action: {
              name: 'cancel_action',
              payload: { reason: 'user_stopped_ui_loop' },
            },
          },
          {
            id: 'approve_btn',
            component: 'Button',
            label: 'Approve & Tap',
            variant: 'primary',
            flex: true,
            action: {
              name: 'approve_ui_step',
              payload: {
                app: '@path:/targetApp',
                elementIndex: 3,
              },
            },
          },
        ],
      },
    },
  ];
}

export function createPresetMessages(
  presetId: A2UIPresetId,
  surfaceId: string,
): A2UIMessage[] {
  switch (presetId) {
    case 'unread_digest':
      return unreadDigestSurface(surfaceId);
    case 'message_approval':
      return messageComposerSurface(surfaceId);
    case 'device_controls':
      return deviceControlSurface(surfaceId);
    case 'screen_brief':
      return screenBriefSurface(surfaceId);
    case 'ui_automation':
      return appAutomationSurface(surfaceId);
    case 'timer_setup':
      return timerSurface(surfaceId);
  }
}
