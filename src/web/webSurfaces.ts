import type { A2UIMessage } from '../a2ui/types';

/**
 * "Ask before searching" card: shows the exact words that would leave the
 * phone (editable), what was kept private, and Search / Not now.
 */
export function buildWebSearchConfirmSurface(
  surfaceId: string,
  opts: { query: string; removed: string[]; prompt: string; provider: string },
): A2UIMessage[] {
  const children = ['top_row', 'about', 'query_field'];
  if (opts.removed.length > 0) children.push('kept');
  children.push('btn_row');
  return [
    { createSurface: { surfaceId, rootId: 'root' } },
    {
      updateDataModel: {
        surfaceId,
        path: '/',
        value: {
          status: 'Needs OK',
          query: opts.query,
          prompt: opts.prompt,
        },
      },
    },
    {
      updateComponents: {
        surfaceId,
        rootId: 'root',
        components: [
          { id: 'root', component: 'Card', children },
          { id: 'top_row', component: 'Row', justify: 'between', children: ['title', 'badge'] },
          { id: 'title', component: 'Text', variant: 'title', text: 'Search the web?' },
          { id: 'badge', component: 'Badge', label: '@path:/status', tone: 'accent' },
          {
            id: 'about',
            component: 'Text',
            variant: 'caption',
            text: `Only these words leave your phone, sent to ${opts.provider} with no cookies or account. You can change them.`,
          },
          { id: 'query_field', component: 'TextField', label: 'Search words', bindPath: '/query' },
          {
            id: 'kept',
            component: 'Text',
            variant: 'caption',
            text: `Kept private: ${opts.removed.join(', ')}`,
          },
          { id: 'btn_row', component: 'Row', gap: 8, children: ['cancel_btn', 'go_btn'] },
          {
            id: 'cancel_btn',
            component: 'Button',
            label: 'Not now',
            variant: 'ghost',
            flex: true,
            action: { name: 'cancel_web_search', payload: {} },
          },
          {
            id: 'go_btn',
            component: 'Button',
            label: 'Search',
            variant: 'primary',
            flex: true,
            action: {
              name: 'confirm_web_search',
              payload: { query: '@path:/query', prompt: '@path:/prompt' },
            },
          },
        ],
      },
    },
  ];
}

export function providerLabel(provider: string): string {
  return provider === 'brave'
    ? 'Brave Search'
    : provider === 'searxng'
    ? 'your SearXNG server'
    : 'Wikipedia and DuckDuckGo';
}
