/** The card with the files that were found, and the one that asks for access. */
import type { A2UIComponentNode, A2UIMessage } from '../a2ui/types';
import { EXTENSIONS } from './findFile';
import { extOf, fileKind, placeLabel, type FileResult, type PhoneFile } from './searchFiles';

const FIRST = 5;
const STEP = 10;

export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1000) return `${Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1000) return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
  return `${(mb / 1024).toFixed(1)} GB`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function dateLabel(at: number, now = Date.now()): string {
  const d = new Date(at);
  const today = new Date(now);
  const days = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === today.getFullYear() ? '' : ` ${d.getFullYear()}`}`;
}

/** Dex can answer about these: words can be read from them on the phone. */
export const canAsk = (name: string): boolean => {
  const ext = extOf(name);
  return ext === 'pdf' || ext === 'docx' || ['txt', 'md', 'csv'].includes(ext) || EXTENSIONS.image.includes(ext);
};

const iconOf = (name: string): string => {
  const ext = extOf(name);
  return EXTENSIONS.image.includes(ext) ? 'PICTURE' : EXTENSIONS.audio.includes(ext) ? 'AUDIO' : EXTENSIONS.video.includes(ext) ? 'VIDEO' : 'DOC';
};

export function buildFilesSurface(surfaceId: string, files: PhoneFile[], shown = FIRST, now = Date.now()): A2UIMessage[] {
  const list = files.slice(0, shown);
  const components: A2UIComponentNode[] = list.map((f, i) => ({
    id: `file_${i}`,
    component: 'FileItem',
    icon: iconOf(f.name),
    title: f.name,
    subtitle: `${placeLabel(f.path)} · ${dateLabel(f.modified, now)} · ${sizeLabel(f.size)}`,
    ...(EXTENSIONS.image.includes(extOf(f.name)) ? { photo: { path: f.path, name: f.name, size: f.size, at: f.modified } } : null),
    openLabel: `Open ${fileKind(f.name)} ${f.name}`,
    open: { name: 'file_open', payload: { path: f.path, name: f.name } },
    share: { name: 'file_share', payload: { path: f.path, name: f.name } },
    ...(canAsk(f.name) ? { ask: { name: 'file_ask', payload: { path: f.path, name: f.name } } } : null),
  }));
  const children = components.map(c => c.id);
  if (files.length > list.length) {
    children.push('more');
    components.push({
      id: 'more',
      component: 'Button',
      label: `Show ${Math.min(STEP, files.length - list.length)} more`,
      variant: 'secondary',
      action: { name: 'files_more', payload: { files, shown: shown + STEP } },
    });
  }
  components.unshift({ id: 'root', component: 'Card', tone: 'default', children });
  return [{ createSurface: { surfaceId, rootId: 'root' } }, { updateComponents: { surfaceId, rootId: 'root', components } }];
}

/** Shown with sayNeedsAccess(): one button, which goes on with the search once access is on. */
export function buildFileAccessSurface(surfaceId: string, args: Record<string, unknown>): A2UIMessage[] {
  return [
    { createSurface: { surfaceId, rootId: 'root' } },
    {
      updateComponents: {
        surfaceId,
        rootId: 'root',
        components: [
          { id: 'root', component: 'Card', tone: 'default', children: ['title', 'text', 'allow'] },
          { id: 'title', component: 'Text', variant: 'title', text: args.photos ? 'Let Dex show your photos' : 'Let Dex look for files' },
          {
            id: 'text',
            component: 'Text',
            variant: 'body',
            tone: 'secondary',
            text: 'On the next page, turn on “Allow access to manage all files” for Dex, then come back. Dex looks at names and dates only, opens a file when you tap it, and a picture to show it to you. Nothing leaves this phone unless you share it.',
          },
          { id: 'allow', component: 'Button', label: 'Turn on file access', variant: 'primary', action: { name: 'files_allow', payload: { args } } },
        ],
      },
    },
  ];
}

/** The same card, once access is on. */
export function buildFileAccessOnSurface(surfaceId: string): A2UIMessage[] {
  return [
    {
      updateComponents: {
        surfaceId,
        rootId: 'root',
        components: [
          { id: 'root', component: 'Card', tone: 'default', children: ['title', 'text'] },
          { id: 'title', component: 'Text', variant: 'title', text: 'File access is on' },
          { id: 'text', component: 'Text', variant: 'body', tone: 'secondary', text: 'You can turn it off any time in Phone access & safety.' },
        ],
      },
    },
  ];
}

export const PHOTOS_NEED_ACCESS = 'To show your photos here, Dex needs Android’s **All files access**. It is off now.';

export const sayNeedsAccess = (label: string): string =>
  `To find ${label ? `“${label}”` : 'your files'}, Dex needs Android’s **All files access**. It is off now.`;

export type FileToolResult = (FileResult & { needsAccess?: false }) | { needsAccess: true; label: string };
