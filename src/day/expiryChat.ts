/** Expiry dates in the chat: told, asked about, or read from a photo and checked first. */
import type { A2UIComponentNode, A2UIMessage } from '../a2ui/types';
import type { RouteKit } from '../agent/routeKit';
import type { Attachment } from '../types/ui';
import { expiryLine, expiryName, ExpiryStore, readExpiryOn, type Expiry, type ExpiryAsk } from './expiries';
import { dayWords, howFar, longDate, saidDay } from './onDay';
import { midnight } from './spending';

const lower = (name: string) => (/^[A-Z]{2}/.test(name) ? name : name[0].toLowerCase() + name.slice(1));
/** "Your passport", "Amma's passport". */
const yours = (name: string) => (/['’]s\b/.test(name) ? name : `Your ${lower(name)}`);
/** Papers run out in years; milk is not "your milk". */
const sayName = (name: string) => (/^(?:milk|medicine|bread|curd|eggs?)\b/i.test(name) ? `The ${lower(name)}` : yours(name));

const listed = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}` : items[0] ?? '');

export function buildExpirySurface(surfaceId: string, list: Expiry[], now = Date.now()): A2UIMessage[] {
  const shown = list.slice(0, 12);
  const nodes: A2UIComponentNode[] = [
    { id: 'root', component: 'Card', children: [...shown.flatMap((_, i) => (i ? [`div_${i}`, `e_${i}`] : [`e_${i}`])), 'open_btn'] },
    { id: 'open_btn', component: 'Button', label: 'Open expiry dates', variant: 'secondary', action: { name: 'open_page', payload: { page: 'expiries' } } },
  ];
  shown.forEach((x, i) => {
    if (i) nodes.push({ id: `div_${i}`, component: 'Divider' });
    const near = x.day < midnight(now, 31);
    nodes.push({ id: `e_${i}`, component: 'ListItem', icon: 'EXPIRY', title: x.name, subtitle: expiryLine(x, now), subtitleTone: near ? 'warning' : 'muted' });
  });
  return [
    { createSurface: { surfaceId, rootId: 'root' } },
    { updateDataModel: { surfaceId, path: '/', value: {} } },
    { updateComponents: { surfaceId, rootId: 'root', components: nodes } },
  ];
}

/** What was read from the photo, in boxes to put right. */
export function buildExpiryDraft(surfaceId: string, read: { name: string; day: number | null }): A2UIMessage[] {
  const typed = read.day === null ? '' : longDate(read.day);
  return [
    { createSurface: { surfaceId, rootId: 'root' } },
    { updateDataModel: { surfaceId, path: '/', value: { x: { name: read.name, date: typed } } } },
    {
      updateComponents: {
        surfaceId,
        rootId: 'root',
        components: [
          { id: 'root', component: 'Card', tone: 'warning', children: ['title', 'name', 'date', 'btns'] },
          { id: 'title', component: 'Text', variant: 'title', text: 'Save this expiry date' },
          { id: 'name', component: 'TextField', label: 'What is it?', placeholder: 'Passport, car insurance…', bindPath: '/x/name' },
          { id: 'date', component: 'TextField', label: 'Expires on', placeholder: '12 March 2027', bindPath: '/x/date' },
          { id: 'btns', component: 'Row', gap: 8, children: ['no', 'yes'] },
          { id: 'no', component: 'Button', label: 'Don’t save', variant: 'ghost', flex: true, action: { name: 'expiry_drop', payload: {} } },
          { id: 'yes', component: 'Button', label: 'Save', variant: 'primary', flex: true, action: { name: 'expiry_save', payload: { name: '@path:/x/name', date: '@path:/x/date' } } },
        ],
      },
    },
  ];
}

const note = (surfaceId: string, title: string, subtitle: string): A2UIMessage[] => [
  { createSurface: { surfaceId, rootId: 'root' } },
  { updateDataModel: { surfaceId, path: '/', value: {} } },
  { updateComponents: { surfaceId, rootId: 'root', components: [{ id: 'root', component: 'Card', children: ['row'] }, { id: 'row', component: 'ListItem', icon: 'EXPIRY', title, subtitle, subtitleTone: 'muted' }] } },
];

/** The buttons of the draft; a text when something has to be put right first. */
export async function expiryAction(name: string, context: Record<string, unknown>, surfaceId: string, now = Date.now()): Promise<A2UIMessage[] | string> {
  if (name === 'expiry_drop') return note(surfaceId, 'Not saved', 'Nothing was changed');
  const what = expiryName(String(context.name ?? ''));
  const said = saidDay(String(context.date ?? ''), now);
  if (!what) return 'Write what it is, like “passport”.';
  if (!said) return 'Write the date like “12 March 2027”.';
  if (said.day < midnight(now)) return `${dayWords(said.day, now)} has gone already. Check the date.`;
  const { item, rings } = await ExpiryStore.save(what, said.day, now);
  return note(surfaceId, item.name, `${expiryLine(item, now)}. ${sayRings(rings, now)}`);
}

export function sayRings(rings: number[], now = Date.now()): string {
  if (!rings.length) return 'I couldn’t set a reminder for it.';
  const days = [...new Set(rings.map(r => dayWords(midnight(r), now)))].map(d => (/^(?:today|tomorrow)$/.test(d) ? d : `on ${d}`));
  return `I’ll remind you ${listed(days)}.`;
}

export async function answerExpiry(ask: ExpiryAsk, kit: RouteKit, scan: (() => Promise<string | null>) | null, now = Date.now()): Promise<boolean> {
  await ExpiryStore.load();
  switch (ask.kind) {
    case 'add': {
      if (ask.day === null) {
        const known = ExpiryStore.named(ask.name);
        // "My passport is expiring", and the date is known: that is the answer.
        if (known.length === 1 && !ask.renewed) {
          kit.say(`${sayName(known[0].name)}: ${lower(expiryLine(known[0], now))}.`);
          return true;
        }
        const name = known.length === 1 ? known[0].name : ask.name;
        kit.ask(ask.renewed ? `Until when is ${lower(yours(name))} good now?` : `When does ${lower(yours(name))} expire?`, [], a => {
          const d = saidDay(a, now);
          return d && d.day >= midnight(now) ? async k => void (await answerExpiry({ ...ask, name, day: d.day, ...(d.month ? { month: true as const } : null) }, k, scan)) : null;
        });
        return true;
      }
      const like = ask.renewed ? ExpiryStore.named(ask.name) : [];
      const { item, before, rings } = await ExpiryStore.save(like.length === 1 ? like[0].name : ask.name, ask.day, now);
      const until = dayWords(item.day, now);
      const near = /^(?:today|tomorrow)$/.test(until);
      kit.say(
        `✓ ${before && before.day !== item.day ? 'Changed' : 'Saved'}: ${lower(sayName(item.name))} ${/warranty|guarantee/i.test(item.name) ? 'ends' : 'expires'} ${near ? until : `on **${until}**`}${ask.month ? ' (you said only the month, so I took its last day)' : ''}. ${sayRings(rings, now)}`,
      );
      kit.card(id => buildExpirySurface(id, [item], now));
      return true;
    }
    case 'when': {
      const hits = ExpiryStore.named(ask.name);
      if (!hits.length) {
        kit.say(`I don’t have a date for ${lower(yours(ask.name))}. Tell me “${lower(ask.name)} expires on 12 March 2027”, or attach a photo of it and say “save the expiry date”.`);
        return true;
      }
      kit.say(hits.length === 1 ? `${sayName(hits[0].name)}: **${dayWords(hits[0].day, now)}**, ${howFar(hits[0].day, now)}.` : `I have ${hits.length} like that.`);
      kit.card(id => buildExpirySurface(id, hits, now));
      return true;
    }
    case 'list': {
      const all = ExpiryStore.all();
      if (!all.length) {
        kit.say('No dates yet. Tell me “my licence expires on 12 March 2027” or “fridge warranty is for 2 years”, and I’ll remind you before the day.');
        return true;
      }
      const next = all.find(x => x.day >= midnight(now)) ?? all[0];
      kit.say(`${next.day >= midnight(now) ? 'Next' : 'Gone already'}: ${lower(next.name)}, ${lower(expiryLine(next, now))}.`);
      kit.card(id => buildExpirySurface(id, all, now));
      return true;
    }
    case 'remove': {
      const hits = ExpiryStore.named(ask.name);
      if (!hits.length) {
        kit.say(`I have no date for ${lower(yours(ask.name))}.`);
        return true;
      }
      if (hits.length > 1) {
        kit.ask(`Which one: ${listed(hits.map(h => h.name))}?`.replace(' and ', ' or '), hits.map(h => h.name), a => {
          const one = hits.find(h => h.name.toLowerCase() === a.trim().toLowerCase().replace(/[.!]+$/, ''));
          return one ? async k => void (await answerExpiry({ kind: 'remove', name: one.name }, k, scan)) : null;
        });
        return true;
      }
      await ExpiryStore.remove(hits[0].id);
      kit.say(`Removed: ${lower(hits[0].name)}, and its reminders.`);
      return true;
    }
    case 'scan': {
      if (!scan) return false;
      const rows = await scan().catch(() => undefined);
      if (rows === undefined) kit.say('I couldn’t open the camera. You can attach a photo of it with the + button and say “save the expiry date”.');
      else if (rows === null) kit.say('Okay, no photo taken.');
      else offer(readExpiryOn(rows, now), ask.name, kit, now);
      return true;
    }
  }
}

function offer(read: ReturnType<typeof readExpiryOn>, name: string, kit: RouteKit, now: number): void {
  const what = name || read.name;
  kit.say(
    read.day === null
      ? 'I couldn’t find an expiry date in it. Write it on the card, then tap **Save**.'
      : `${what || 'It'} ${read.day < midnight(now) ? 'expired on' : 'expires on'} **${dayWords(read.day, now)}**${read.sure ? '' : ', if I read it right'}. ${read.day < midnight(now) ? 'That day has gone already.' : 'Check it, then tap **Save** and I’ll remind you before.'}`,
  );
  if (read.day === null || read.day >= midnight(now)) kit.card(id => buildExpiryDraft(id, { name: what, day: read.day }));
}

/** "Remind me before this expires", with a photo or PDF of it. */
export async function answerExpiryPhoto(atts: Attachment[], readRows: (path: string) => Promise<string>, kit: RouteKit, now = Date.now()): Promise<boolean> {
  const paper = atts.find(a => a.kind !== 'text');
  if (!paper) return false;
  const rows = await readRows(paper.path).catch(() => paper.text ?? '');
  if (kit.cancelled()) return true;
  offer(readExpiryOn(rows || paper.text || '', now), '', kit, now);
  return true;
}
