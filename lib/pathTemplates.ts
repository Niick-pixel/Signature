/**
 * Ready-made paths to start from (056). Pure: each returns a name, a mode and its steps, with fresh ids, for
 * createPath. Every one is a starting point — the editor changes anything in it.
 */
import type { Commitment, Criterion, PathMode, PathStep, StepView } from './path';

export interface TemplateStep {
  id?: string;
  title: string;
  why: string;
  next_action: string | null;
  criteria: Criterion[];
  commitments: Commitment[];
  budget: PathStep['budget'];
  due_on?: string | null;
}

export interface PathTemplate {
  id: TemplateId;
  name: string;
  /** One line on the card. */
  blurb: string;
  mode: PathMode;
  why: string;
  steps: () => TemplateStep[];
}

export type TemplateId = 'blank' | 'life_goal' | 'habit' | 'setup' | 'challenge';

let n = 0;
const cid = () => `c${Date.now().toString(36)}${(n++).toString(36)}`;
const step = (title: string, why: string, criteria: Criterion[], extra: Partial<TemplateStep> = {}): TemplateStep =>
  ({ title, why, next_action: null, criteria, commitments: [], budget: null, ...extra });
const num = (label: string, short: string, target: number, unit: string, o: Partial<Criterion> = {}): Criterion =>
  ({ id: cid(), kind: 'number', label, short, target, unit, op: '>=', start: 0, step: 1, ...o });
const list = (label: string, short: string, items: string[]): Criterion =>
  ({ id: cid(), kind: 'checklist', label, short, items: items.map((text, i) => ({ id: `i${i + 1}`, text })) });
const manual = (label: string, proof: Criterion['proof'] = 'note'): Criterion => ({ id: cid(), kind: 'manual', label, proof });

export const PATH_TEMPLATES: readonly PathTemplate[] = [
  {
    id: 'blank', name: 'Blank', blurb: 'One empty step. Build it your way.', mode: 'ordered', why: '',
    steps: () => [step('First step', '', [manual('Done when…', undefined)])],
  },
  {
    id: 'life_goal', name: 'A goal outside the app', blurb: 'Savings, paperwork, a date to aim for: trading full-time, a move, a degree.',
    mode: 'ordered', why: 'Trading full-time, on my terms: money set aside, the numbers proven, the paperwork done.',
    steps: () => [
      step('Runway saved', 'Six months of living costs put aside, so a red month is a red month and not a crisis.',
        [num('Saved for the runway', 'saved', 18000, '$', { step: 500 })]),
      step('Consistent months', 'Three green months in a row on the real account, before anything changes.',
        [num('Green months in a row', 'green months', 3, 'months')]),
      step('Paperwork', 'The boring part, done before it is urgent.',
        [list('Everything in order', 'done', ['Talk to an accountant', 'Business account opened', 'Health insurance sorted', 'Tell the people who depend on me'])]),
      step('The day', 'Hand in the notice — with a note of how it felt.', [manual('Notice handed in')]),
    ],
  },
  {
    id: 'habit', name: 'Habits and routine', blurb: 'Steps open together, counted up one at a time.',
    mode: 'free', why: 'The things done every day that the trading rests on.',
    steps: () => [
      step('Pre-market prep', 'Bias, levels and news, written before the open.', [num('Sessions prepared', 'sessions', 40, 'sessions')]),
      step('Journal', 'A page after every session, win or lose.', [num('Days journaled', 'days', 30, 'days')]),
      step('Body', 'Sleep and exercise are part of the edge.', [num('Workouts', 'workouts', 24, 'workouts')]),
      step('Reading', 'One book a month.', [num('Books read', 'books', 6, 'books')]),
    ],
  },
  {
    id: 'setup', name: 'Master a setup', blurb: 'Write it, backtest it, forward-test it: measured from your trades.',
    mode: 'ordered', why: 'One setup, proven on my own numbers before real money goes near it.',
    steps: () => [
      step('Write the playbook', 'Entry, stop, target and what invalidates it, in plain words.', [manual('Playbook written', 'screenshot_or_note')]),
      step('Backtest it', 'A hundred replayed trades, each graded before the outcome.', [
        { id: cid(), kind: 'auto', label: 'Replayed trades graded before the outcome', short: 'backtested', metric: 'count', op: '>=', target: 100, filter: { accounts: ['Backtest (FX Replay)'], preGraded: true, since: 'step_start' } },
        { id: cid(), kind: 'auto', label: 'Expectancy on those trades', short: 'expectancy', metric: 'expectancy', op: '>', target: 0.2, filter: { accounts: ['Backtest (FX Replay)'], preGraded: true, since: 'step_start' } },
      ]),
      step('Forward test', 'Thirty trades on demo, every rule kept.', [
        { id: cid(), kind: 'auto', label: 'Demo trades that kept every rule', short: 'forward-tested', metric: 'count', op: '>=', target: 30, filter: { accounts: ['Demo'], followed: true, since: 'step_start' } },
        { id: cid(), kind: 'auto', label: 'Win rate on demo', short: 'win rate', metric: 'win_rate', op: '>=', target: 40, filter: { accounts: ['Demo'], since: 'step_start' } },
      ]),
    ],
  },
  {
    id: 'challenge', name: 'A challenge', blurb: 'A target with a deadline: total R, days traded, a drawdown kept small.',
    mode: 'free', why: 'A month to prove the process, not the P&L.',
    steps: () => [
      step('Show up', 'Trade on most market days, and only on them.', [
        { id: cid(), kind: 'auto', label: 'Days traded', short: 'days', metric: 'days', op: '>=', target: 15, filter: { since: 'step_start' } },
      ]),
      step('Keep the rules', 'Every trade by the book.', [
        { id: cid(), kind: 'auto', label: 'Trades that kept every rule', short: 'by the book', metric: 'count', op: '>=', target: 20, filter: { followed: true, since: 'step_start' } },
      ]),
      step('The result', 'The R follows the process.', [
        { id: cid(), kind: 'auto', label: 'Total R', short: 'total', metric: 'total_r', op: '>=', target: 10, filter: { since: 'step_start' } },
      ]),
    ],
  },
];

export const templateById = (id: string): PathTemplate | undefined => PATH_TEMPLATES.find((t) => t.id === id);

/** A copy of a path's steps: the same plan, none of its progress. */
export function duplicateSteps(steps: readonly Pick<StepView, 'title' | 'why' | 'next_action' | 'criteria' | 'commitments' | 'budget' | 'due_on'>[]): TemplateStep[] {
  return steps.map((s) => ({
    title: s.title, why: s.why, next_action: s.next_action, due_on: s.due_on ?? null, budget: s.budget ? { ...s.budget } : null,
    criteria: s.criteria.map((c) => ({ ...c, id: cid(), filter: c.filter ? { ...c.filter } : undefined, items: c.items?.map((i) => ({ ...i })) })),
    commitments: s.commitments.map((c) => ({ ...c, id: cid(), guard: { ...c.guard } })),
  }));
}
