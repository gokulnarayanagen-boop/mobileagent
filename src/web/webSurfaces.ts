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

// ---------------------------------------------------------------------------
// Answers with pictures

type Node = Record<string, unknown> & { id: string; component: string };

function surface(surfaceId: string, components: Node[]): A2UIMessage[] {
  return [
    { createSurface: { surfaceId, rootId: 'root' } },
    { updateDataModel: { surfaceId, path: '/', value: {} } },
    { updateComponents: { surfaceId, rootId: 'root', components } } as A2UIMessage,
  ];
}

export interface WeatherCardData {
  place: string;
  temp: number;
  desc: string;
  emoji: string;
  min?: number;
  max?: number;
  rainChance?: number;
  humidity?: number;
  tomorrow?: { min: number; max: number; desc: string; emoji: string };
}

/** Big temperature with an icon, today's range, and tomorrow. */
export function buildWeatherSurface(surfaceId: string, w: WeatherCardData): A2UIMessage[] {
  const today =
    w.min != null && w.max != null
      ? `Today ${w.min}–${w.max}°C${w.rainChance != null ? ` · ${w.rainChance}% rain` : ''}`
      : '';
  const children = ['head', 'today'];
  const nodes: Node[] = [
    { id: 'head', component: 'Row', gap: 12, children: ['now', 'what'] },
    { id: 'now', component: 'Text', variant: 'h1', text: `${w.emoji} ${w.temp}°` },
    { id: 'what', component: 'Column', gap: 2, children: ['place', 'desc'] },
    { id: 'place', component: 'Text', variant: 'title', text: w.place },
    { id: 'desc', component: 'Text', variant: 'body', tone: 'secondary', text: w.desc[0].toUpperCase() + w.desc.slice(1) },
    { id: 'today', component: 'Text', variant: 'body', text: today },
  ];
  if (w.tomorrow) {
    children.push('tomorrow');
    nodes.push({
      id: 'tomorrow',
      component: 'Text',
      variant: 'body',
      tone: 'secondary',
      text: `Tomorrow ${w.tomorrow.emoji} ${w.tomorrow.min}–${w.tomorrow.max}°C, ${w.tomorrow.desc}`,
    });
  }
  children.push('credit');
  nodes.push({
    id: 'credit',
    component: 'Text',
    variant: 'caption',
    tone: 'muted',
    text: `${w.humidity != null ? `Humidity ${w.humidity}% · ` : ''}Open-Meteo`,
  });
  return surface(surfaceId, [{ id: 'root', component: 'Card', children }, ...nodes]);
}

/** The photo and name of what a fact answer is about. */
export function buildFactSurface(
  surfaceId: string,
  f: { title: string; image?: string; url: string },
): A2UIMessage[] {
  const children: string[] = [];
  const nodes: Node[] = [];
  if (f.image) {
    children.push('photo');
    nodes.push({ id: 'photo', component: 'Image', url: f.image, link: f.url, label: f.title, height: 190 });
  }
  // The words are in the reply itself; the card shows who or what it is.
  children.push('title', 'credit');
  nodes.push(
    { id: 'title', component: 'Text', variant: 'title', text: f.title },
    { id: 'credit', component: 'Text', variant: 'caption', tone: 'muted', text: 'Wikipedia · tap the photo to see it big' },
  );
  return surface(surfaceId, [{ id: 'root', component: 'Card', children }, ...nodes]);
}

/** A row of pictures; tapping one opens its page. */
export function buildPicturesSurface(
  surfaceId: string,
  subject: string,
  pictures: Array<{ thumb: string; title: string; page: string }>,
): A2UIMessage[] {
  return surface(surfaceId, [
    { id: 'root', component: 'Card', children: ['title', 'strip', 'credit'] },
    { id: 'title', component: 'Text', variant: 'title', text: `Pictures of ${subject}` },
    {
      id: 'strip',
      component: 'ImageStrip',
      height: 150,
      images: pictures.map(p => ({ url: p.thumb, caption: p.title, link: p.page })),
    },
    { id: 'credit', component: 'Text', variant: 'caption', tone: 'muted', text: 'Wikimedia Commons · tap a picture to see it big' },
  ]);
}

/** A live price: big number, change since yesterday in green or red, day range. */
export function buildQuoteSurface(
  surfaceId: string,
  q: { name: string; headline: string; change: string; when: string; up: boolean; range?: string },
): A2UIMessage[] {
  const children = ['name', 'price', 'change'];
  const nodes: Node[] = [
    { id: 'name', component: 'Text', variant: 'eyebrow', tone: 'secondary', text: q.name },
    { id: 'price', component: 'Text', variant: 'h1', text: q.headline },
    { id: 'change', component: 'Text', variant: 'title', tone: q.up ? 'success' : 'danger', text: q.change },
  ];
  if (q.range) {
    children.push('range');
    nodes.push({ id: 'range', component: 'Text', variant: 'body', tone: 'secondary', text: q.range });
  }
  children.push('when');
  nodes.push({ id: 'when', component: 'Text', variant: 'caption', tone: 'muted', text: `${q.when} · Yahoo Finance` });
  return surface(surfaceId, [{ id: 'root', component: 'Card', children }, ...nodes]);
}
