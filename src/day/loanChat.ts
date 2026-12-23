/** Who owes whom, in the chat: the answer, and a card where a tap says the money is back. */
import type { A2UIComponentNode, A2UIMessage } from '../a2ui/types';
import type { RouteKit } from '../agent/routeKit';
import { ManualExpenses } from '../agent/ExpenseExclusions';
import { DayStore } from './DayStore';
import { kindToSave } from './ownKinds';
import { LoanStore, midName, owed, owedLine, owedWhen, parseLoan, ringAt, whoName, type Loan, type LoanAsk, type LoanDir, type Owed } from './loans';
import { dayWords } from './onDay';
import { midnight, rupees } from './spending';

export interface LoanRow {
  who: string;
  dir: LoanDir;
  left: number;
  when: string;
  /** As they were, for Undo. */
  loans: Loan[];
  done?: boolean;
}

export const loanRow = (o: Owed, now = Date.now()): LoanRow => ({ who: o.who, dir: o.dir, left: o.left, when: owedWhen(o, now), loans: o.loans });

export function buildLoanSurface(surfaceId: string, rows: LoanRow[]): A2UIMessage[] {
  const shown = rows.slice(0, 10);
  const nodes: A2UIComponentNode[] = [
    { id: 'root', component: 'Card', children: [...shown.flatMap((_, i) => (i ? [`div_${i}`, `l_${i}`] : [`l_${i}`])), 'open_btn'] },
    { id: 'open_btn', component: 'Button', label: 'Open Money', variant: 'secondary', action: { name: 'open_sheet', payload: { sheet: 'money' } } },
  ];
  shown.forEach((r, i) => {
    if (i) nodes.push({ id: `div_${i}`, component: 'Divider' });
    nodes.push({
      id: `l_${i}`,
      component: 'ListItem',
      icon: `@${r.who.replace(/^Your /, '')}`,
      title: r.who,
      subtitle: `${r.dir === 'lent' ? 'Owes you' : 'You owe'} ${rupees(r.left)}, ${r.done ? (r.dir === 'lent' ? 'got it back' : 'paid back') : r.when}`,
      subtitleTone: 'muted',
      done: !!r.done,
      actionLabel: r.done ? 'Undo' : r.dir === 'lent' ? 'Got it back' : 'Paid back',
      action: { name: 'loan_flip', payload: { rows: shown, index: i } },
    });
  });
  return [
    { createSurface: { surfaceId, rootId: 'root' } },
    { updateDataModel: { surfaceId, path: '/', value: {} } },
    { updateComponents: { surfaceId, rootId: 'root', components: nodes } },
  ];
}

/** "Got it back" or "Undo" on the card: the rows as they are now. */
export async function flipLoanRow(rows: LoanRow[], index: number): Promise<LoanRow[]> {
  const row = rows[index];
  if (!row) return rows;
  for (const l of row.loans) await (row.done ? LoanStore.putBack(l) : LoanStore.setDone(l.id, true));
  return rows.map((r, i) => (i === index ? { ...r, done: !r.done } : r));
}

/** The Money box: true when it was about money lent, borrowed or given back, and is noted. */
export async function answerTyped(ask: LoanAsk | null): Promise<boolean> {
  if (ask?.kind === 'add' && ask.who && ask.amount) {
    await LoanStore.load();
    const known = LoanStore.named(ask.who, ask.dir);
    await LoanStore.add({ dir: ask.dir, who: known.length === 1 ? known[0] : ask.who, amount: ask.amount, backBy: ask.backBy, ...(ask.yesterday ? { at: Date.now() - 86400000 } : null) });
    return true;
  }
  if (ask?.kind !== 'back') return false;
  await LoanStore.load();
  const known = LoanStore.named(ask.who, ask.dir);
  if (known.length !== 1) return false;
  await LoanStore.back(known[0], ask.dir, ask.amount);
  return true;
}

const capital = (t: string) => t[0].toUpperCase() + t.slice(1);

/** False when it turned out to be about something else ("Ravi gave me 500", and Ravi owes nothing). */
export async function answerLoan(ask: LoanAsk, kit: RouteKit, now = Date.now()): Promise<boolean> {
  await LoanStore.load();
  switch (ask.kind) {
    case 'add': {
      const { dir, amount, backBy } = ask;
      if (!ask.who) {
        kit.ask(dir === 'lent' ? 'Who did you give it to?' : 'Who did you borrow it from?', [], a => {
          const who = whoName(a.replace(/^(?:it\s+(?:was|is)\s+|to\s+|from\s+)+/i, ''));
          return who && a.trim().split(/\s+/).length <= 4 ? async k => void (await answerLoan({ ...ask, who }, k)) : null;
        });
        return true;
      }
      const who = ask.who;
      if (amount === null) {
        kit.ask(`How much ${dir === 'lent' ? `does ${midName(who)} owe you` : `do you owe ${midName(who)}`}?`, [], a => {
          const said = parseLoan(dir === 'lent' ? `Someone owes me ${a}` : `I owe someone ${a}`, now);
          return said?.kind === 'add' && said.amount ? async k => void (await answerLoan({ ...ask, amount: said.amount, backBy: said.backBy ?? backBy }, k)) : null;
        });
        return true;
      }
      // "Ravi" is the Ravi Kumar who owes already, when there is only one.
      const known = LoanStore.named(who, dir);
      const name = known.length === 1 ? known[0] : who;
      const loan = await LoanStore.add({ dir, who: name, amount, backBy, ...(ask.yesterday ? { at: now - 86400000 } : null) }, now);
      const all = owed(LoanStore.open(dir)).find(o => o.who === name);
      const ring = ringAt(backBy, now);
      const day = dayWords(midnight(ring), now);
      const remind = loan.reminderId
        ? backBy === null
          ? `You didn’t say when it comes back, so I’ll remind you in a week, on ${day}.`
          : `I’ll remind you ${/^(?:today|tomorrow)$/.test(day) ? day : `on ${day}`}.`
        : 'I couldn’t set a reminder for it.';
      kit.say(
        `✓ Noted: ${owedLine({ who: name, dir, left: amount }, true).replace(/^You /, 'you ')}${backBy !== null ? `, back ${/^(?:today|tomorrow)$/.test(dayWords(backBy, now)) ? '' : 'by '}${dayWords(backBy, now)}` : ''}.${
          all && all.left > amount ? ` That makes ${rupees(all.left)} in all.` : ''
        } ${remind}${dir === 'lent' ? ' It is not counted as spending.' : ''}`,
      );
      if (all) kit.card(id => buildLoanSurface(id, [loanRow(all, now)]));
      return true;
    }

    case 'which': {
      const { who, amount, what } = ask;
      const from = midName(who);
      kit.ask(`Will ${from} give the ${rupees(amount)} back?`, ['Yes, it will come back', 'No, count it as spending'], a => {
        const said = a.trim();
        if (/^(?:no|nope|nah|not|count|spending|expense|gift|it(?:['’]s|\s+(?:is|was))\s+(?:a\s+)?(?:gift|spending))\b/i.test(said)) {
          return async k => {
            const note = what ? `${capital(what)}, ${who}` : who;
            await ManualExpenses.add({ amount, note, category: kindToSave(what ?? who, true) }, Date.now());
            DayStore.refresh().catch(() => undefined);
            k.say(`✓ Added ${rupees(amount)} for ${from}${what ? `, ${what},` : ''} to your spending.`);
          };
        }
        const yes = /^(?:yes|yeah|yep|ya|sure|ok|haan?|he|she|they|will|loan|lent|it\s+will)\b/i.test(said) || /\b(?:return|back|loan)\b/i.test(said);
        const day = parseLoan(`Someone owes me ${amount}, ${said}`, now);
        const backBy = day?.kind === 'add' ? day.backBy : null;
        return yes || backBy !== null ? async k => void (await answerLoan({ kind: 'add', dir: 'lent', who, amount, backBy }, k)) : null;
      });
      return true;
    }

    case 'back': {
      const { dir, amount, sure } = ask;
      const known = LoanStore.named(ask.who, dir);
      if (!known.length) {
        if (!sure) return false;
        // Nothing noted at all: "Ravi returned it" can be about anything.
        if (amount === null && !LoanStore.all().length) return false;
        kit.say(dir === 'lent' ? `I don’t have anything noted that ${midName(ask.who)} owes you.` : `I don’t have anything noted that you owe ${midName(ask.who)}.`);
        return true;
      }
      if (known.length > 1) {
        kit.ask(`Which one: ${known.slice(0, -1).join(', ')} or ${known[known.length - 1]}?`, known, a => {
          const one = known.find(k => k.toLowerCase() === a.trim().toLowerCase().replace(/[.!]+$/, ''));
          return one ? async k => void (await answerLoan({ ...ask, who: one, sure: true }, k)) : null;
        });
        return true;
      }
      const who = known[0];
      const before = owed(LoanStore.open(dir)).find(o => o.who === who);
      const { paid, left, extra } = await LoanStore.back(who, dir, amount);
      const mid = midName(who);
      const first = dir === 'lent' ? `✓ ${who} gave back **${rupees(paid)}**.` : `✓ You gave ${mid} back **${rupees(paid)}**.`;
      const then = left > 0 ? `${dir === 'lent' ? `${who} still owes you` : `You still owe ${mid}`} ${rupees(left)}.` : 'Nothing is left.';
      kit.say(`${first} ${then}${extra > 0 ? ` That was ${rupees(extra)} more than I had noted.` : ''}`);
      const after = owed(LoanStore.open(dir)).find(o => o.who === who);
      if (after) kit.card(id => buildLoanSurface(id, [loanRow(after, now)]));
      else if (before) kit.card(id => buildLoanSurface(id, [{ ...loanRow(before, now), done: true }]));
      return true;
    }

    case 'list': {
      const names = ask.who ? LoanStore.named(ask.who, ask.dir ?? undefined) : null;
      const rows = owed(LoanStore.all(), ask.dir).filter(o => !names || names.includes(o.who));
      if (!rows.length) {
        const mid = ask.who ? midName(ask.who) : '';
        kit.say(
          ask.who
            ? ask.dir === 'borrowed' ? `Nothing noted: as far as I know, you don’t owe ${mid} anything.` : `Nothing noted: as far as I know, ${mid} doesn’t owe you anything.`
            : ask.dir === 'borrowed' ? 'Nothing noted. When you borrow, tell me “I owe Ravi 200” and I’ll remind you.'
            : 'Nobody, as far as I know. Tell me “I gave Ravi 500, back on Friday” and I’ll keep it here and remind you.',
        );
        return true;
      }
      const total = (dir: LoanDir) => rows.filter(o => o.dir === dir).reduce((s, o) => s + o.left, 0);
      if (rows.length === 1) kit.say(`${owedLine(rows[0], true)}, ${owedWhen(rows[0], now)}.`);
      else {
        const people = (dir: LoanDir) => rows.filter(o => o.dir === dir).length;
        const parts = [
          people('lent') ? `${people('lent') === 1 ? 'one person owes' : `${people('lent')} people owe`} you **${rupees(total('lent'))}**` : '',
          people('borrowed') ? `you owe ${people('borrowed') === 1 ? 'one person' : `${people('borrowed')} people`} **${rupees(total('borrowed'))}**` : '',
        ].filter(Boolean);
        kit.say(`${capital(parts.join(', and '))}.`);
      }
      kit.card(id => buildLoanSurface(id, rows.map(o => loanRow(o, now))));
      const late = rows.find(o => o.dir === 'lent' && !o.who.startsWith('Your ') && (o.backBy ?? Infinity) <= now);
      if (late) kit.chips([`Message ${late.who}: Hi, can you send me the ${rupees(late.left)} when you can?`]);
      return true;
    }

    case 'remove': {
      const names = ask.who ? LoanStore.named(ask.who) : [...new Set(LoanStore.open().map(l => l.who))];
      const gone = LoanStore.open().filter(l => names.includes(l.who));
      if (!gone.length) {
        kit.say(ask.who ? `I have nothing noted for ${midName(ask.who)}.` : 'There is nothing noted to remove.');
        return true;
      }
      const drop = async (k: RouteKit) => {
        await LoanStore.remove(gone.map(l => l.id));
        k.say(`Removed: ${gone.map(l => owedLine(l)).join('; ')}.`);
      };
      if (gone.length > 1) {
        kit.ask(`Remove all ${gone.length}: ${owed(gone).map(o => owedLine(o)).join(', ')}?`, ['Yes, remove them', 'No'], a => (/^(?:yes|yeah|yep|sure|ok|okay|remove|do\s+it)\b/i.test(a.trim()) ? drop : null));
        return true;
      }
      await drop(kit);
      return true;
    }
  }
}
