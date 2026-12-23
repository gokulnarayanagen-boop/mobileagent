/**
 * "Send my resume to Ravi", "share my last 3 photos with Amma on WhatsApp":
 * what to send, to whom and in which app. Dex only gets it ready: the other
 * app opens with it, and the user taps Send there.
 */
import type { A2UIComponentNode, A2UIMessage } from '../a2ui/types';
import { dateLabel, sizeLabel } from './fileCard';
import { EXTENSIONS, parseFindFile, type FileAsk } from './findFile';
import { parsePhotos, type PhotoAsk } from './photos';
import { extOf, placeLabel, type PhoneFile } from './searchFiles';

export const SEND_APPS = ['WhatsApp', 'Telegram', 'Email', 'Another app'] as const;
export type SendApp = (typeof SEND_APPS)[number];

export interface SendFileAsk {
  /** "My resume", as they said it. */
  what: string;
  /** Empty when they did not say. */
  to: string;
  app: SendApp | null;
  file?: FileAsk;
  photos?: PhotoAsk;
  /** "Send it to Ravi": what was just found, or what is attached. */
  back?: 'one' | 'all';
}

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
const VERB = /^(?:send|share|forward|e-?mail|mail|whats\s?app|telegram|attach)\s+/i;
const APP = /[\s,]+(?:on|via|through|by|in|using|over|as)\s+(?:an?\s+|the\s+|my\s+)?(whats\s?app|telegram|e-?mail|g-?mail|mail)(?:\s+(?:message|app|attachment))?(?=\s|$)/i;
const NOBODY = /^(?:me|myself|us|you|yourself|dex|it|this|that|him|her|them|everyone|everybody|all|someone|anyone|(?:the\s+|my\s+)?(?:trash|bin|cloud|drive|google\s+drive|printer|folder|gallery|story|status|wallpaper))$/i;
const LATER = /\b(?:tomorrow|tonight|later|every\s+day|daily|when\s+i|after\s+(?:i|we)|at\s+\d|in\s+\d+\s+(?:min|hour|day)|if\s+)\b/i;
const BACK_ONE = /^(?:it|this|that|(?:this|that|the|same)\s+(?:one|file|pdf|photo|picture|pic|image|screenshot|document|doc|video))$/i;
const BACK_ALL = /^(?:them|these|those|(?:these|those|the|all\s+(?:the|these|those))\s+(?:files|pdfs|photos|pictures|pics|images|screenshots|documents|docs|videos))$/i;
const ONE = /\b(?:photo|photograph|picture|pic|image|snap|selfie|screen\s?shot)$/i;

const appOf = (w: string): SendApp => (/whats/i.test(w) ? 'WhatsApp' : /telegram/i.test(w) ? 'Telegram' : 'Email');

/** Null when it isn't about sending a file: "send hi to Ravi" is a message. */
export function parseSendFile(prompt: string, now = Date.now()): SendFileAsk | null {
  let p = prompt.trim().replace(/[?!.,\s]+$/, '').replace(/\s+/g, ' ');
  const verb = VERB.exec(p);
  if (!verb || p.length > 140 || /https?:|:\s|\b(?:saying|that\s+(?:i|we|he|she|it|the))\b/i.test(p)) return null;
  let app: SendApp | null = /mail/i.test(verb[0]) ? 'Email' : /whats|telegram/i.test(verb[0]) ? appOf(verb[0]) : null;
  p = p.slice(verb[0].length);
  p = p.replace(APP, (_m, w: string) => {
    app = appOf(w);
    return '';
  });

  let what = p;
  let to = '';
  const mail = p.match(EMAIL);
  const last = p.match(/^(.+)\s(?:to|with)\s+(?:my\s+|our\s+|the\s+)?(.+)$/i);
  const first = p.match(/^((?:my\s+)?\S+(?:\s\S+)?)\s+((?:my|the|an?|this|that|these|those|last|latest|yesterday['’]?s|today['’]?s)\s.+)$/i);
  if (last) [, what, to] = last;
  else if (first && !/^(?:my|the|an?|this|that|these|those|last|latest|all|some)$/i.test(first[1])) [, to, what] = first;
  if (mail) {
    to = mail[0];
    app = app ?? 'Email';
  }
  to = to.replace(/^(?:my|our|the)\s+/i, '').replace(/[\s,]+(?:now|quickly|please|pls)$/i, '').trim();
  what = what.replace(EMAIL, ' ').replace(/\s+/g, ' ').trim().replace(/^(?:a|an|one|some)\s+(?=(?:photo|picture|pic|image|screen\s?shot)\b)/i, 'my last ');
  if (NOBODY.test(to) || LATER.test(p) || to.split(' ').length > 4 || !what) return null;

  const base = { what, to, app };
  if (BACK_ONE.test(what)) return { ...base, back: 'one' };
  if (BACK_ALL.test(what)) return { ...base, back: 'all' };
  const photos = parsePhotos(`show ${what}`, now);
  if (photos) {
    const count = photos.count ?? (ONE.test(what) ? 1 : null);
    const asked = { ...photos, count };
    // "My passport photo": a folder of that name, or else a file.
    const file = photos.maybe ? parseFindFile(`find ${what}`, now) : null;
    return { ...base, photos: asked, ...(file ? { file } : null) };
  }
  const file = parseFindFile(`find ${what}`, now);
  return file?.sure ? { ...base, file } : null;
}

/** Different files with one name are told apart by their folder. */
export function choices(files: PhoneFile[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of files.slice(0, 4)) {
    const name = f.name in out ? `${f.name} (${placeLabel(f.path)})` : f.name;
    if (!(name in out)) out[name] = f.path;
  }
  return out;
}

export interface SendCard {
  /** All of these go. */
  send: PhoneFile[];
  /** Or one of these: the first is picked. */
  oneOf?: PhoneFile[];
  to: string;
  number: string;
  numberLabel: string;
  matches?: Array<{ name: string; phoneNumber: string }>;
  app: SendApp;
}

const isPicture = (f: PhoneFile) => EXTENSIONS.image.includes(extOf(f.name));
export const allPictures = (files: PhoneFile[]): boolean => files.length > 1 && files.every(isPicture);

/** Where it is, from when and how big. */
export const aboutFile = (f: PhoneFile, now: number): string =>
  [f.path.includes('/attachments/') ? 'Attached here' : placeLabel(f.path), dateLabel(f.modified, now), f.size ? sizeLabel(f.size) : ''].filter(Boolean).join(' · ');

/** Files on this phone about to be sent, to look at first. */
export function shownFiles(files: PhoneFile[], now: number): A2UIComponentNode[] {
  if (allPictures(files)) return [{ id: 'file_0', component: 'PhotoRow', photos: files.map(f => ({ name: f.name, path: f.path, size: f.size, at: f.modified })) }];
  return files.slice(0, 5).map((f, i) => ({
    id: `file_${i}`,
    component: 'FileItem',
    icon: isPicture(f) ? 'PICTURE' : 'DOC',
    title: f.name,
    subtitle: aboutFile(f, now),
    ...(isPicture(f) ? { photo: { path: f.path, name: f.name, size: f.size, at: f.modified } } : null),
    openLabel: `Open ${f.name}`,
    open: { name: 'file_open', payload: { path: f.path, name: f.name } },
  }));
}

export function buildSendFileSurface(surfaceId: string, card: SendCard, now = Date.now()): A2UIMessage[] {
  const matches = (card.matches ?? []).filter(m => m.name && m.phoneNumber).slice(0, 4);
  const picks = card.oneOf && card.oneOf.length > 1 ? choices(card.oneOf) : null;
  const first = card.send[0];
  const pictures = allPictures(card.send);
  const shown = shownFiles(card.send, now);
  return [
    { createSurface: { surfaceId, rootId: 'root' } },
    {
      updateDataModel: {
        surfaceId,
        path: '/',
        value: {
          draft: {
            recipient: card.to,
            resolvedFor: card.to,
            phoneNumber: card.number,
            numberLabel: card.numberLabel,
            matchNumbers: Object.fromEntries(matches.map(m => [m.name, m.phoneNumber])),
            app: card.app,
            file: first?.name ?? '',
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
            children: ['title', ...(picks ? ['file_chips'] : shown.map(s => s.id)), 'to_field', 'number_row', ...(matches.length > 1 ? ['match_chips'] : []), 'app_chips', 'action_row'],
          },
          { id: 'title', component: 'Text', variant: 'title', text: card.send.length > 1 ? `Send ${card.send.length} ${pictures ? 'photos' : 'files'}` : 'Send this file' },
          ...(picks
            ? [{ id: 'file_chips', component: 'ChipGroup', label: 'Which file?', options: Object.keys(picks), bindPath: '/draft/file' } as A2UIComponentNode]
            : shown),
          { id: 'to_field', component: 'TextField', label: 'To', placeholder: 'Contact name, number or email', bindPath: '/draft/recipient' },
          { id: 'number_row', component: 'Row', justify: 'between', gap: 8, children: ['number_text', 'pick_btn'] },
          { id: 'number_text', component: 'Text', variant: 'caption', tone: 'secondary', text: '@path:/draft/numberLabel' },
          { id: 'pick_btn', component: 'Button', label: 'Choose contact', variant: 'secondary', action: { name: 'pick_contact', payload: {} } },
          {
            id: 'match_chips',
            component: 'ChipGroup',
            label: 'Which one?',
            options: matches.map(m => m.name),
            bindPath: '/draft/recipient',
            action: { name: 'choose_contact_match', payload: { matchNumbers: '@path:/draft/matchNumbers' } },
          },
          { id: 'app_chips', component: 'ChipGroup', label: 'Send with', options: [...SEND_APPS], bindPath: '/draft/app' },
          { id: 'action_row', component: 'Row', gap: 8, children: ['cancel_btn', 'send_btn'] },
          { id: 'cancel_btn', component: 'Button', label: 'Cancel', variant: 'ghost', flex: true, action: { name: 'cancel_action', payload: { reason: 'user_cancelled' } } },
          {
            id: 'send_btn',
            component: 'Button',
            label: 'Open to send',
            variant: 'primary',
            flex: true,
            action: {
              name: 'confirm_send_file',
              payload: {
                recipient: '@path:/draft/recipient',
                phoneNumber: '@path:/draft/phoneNumber',
                resolvedFor: '@path:/draft/resolvedFor',
                app: '@path:/draft/app',
                ...(picks ? { file: '@path:/draft/file', picks } : { paths: card.send.map(f => f.path) }),
              },
            },
          },
        ],
      },
    },
  ];
}

/** The same card after the other app has opened. */
export function buildSendOpenedSurface(surfaceId: string, to: string, app: string, names: string[]): A2UIMessage[] {
  return [
    {
      updateComponents: {
        surfaceId,
        rootId: 'root',
        components: [
          { id: 'root', component: 'Card', tone: 'success', children: ['title', 'text'] },
          { id: 'title', component: 'Text', variant: 'title', text: `${to ? `For ${to} · ` : ''}${app}` },
          { id: 'text', component: 'Text', variant: 'body', tone: 'secondary', text: names.length > 1 ? `${names.length} files` : names[0] ?? '' },
        ],
      },
    },
  ];
}
