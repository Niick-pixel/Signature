import { onAccounts, recordedAll } from './tradeCopies';
import { signed } from './signed';
/**
 * The Path: ordered steps toward a funded account.
 *
 * Pure: everything here takes trades and stored steps and works out where I
 * stand. The database (db/path.ts) only stores the steps, what I confirmed by
 * hand, and what happened — never a status, so "only one step is active" and
 * "a step unlocks only when the one before it is done" cannot drift out of
 * true. A step is done when completed_at is set; the first step that is not
 * done is active; everything after it is locked.
 */
import { derivedAdherence } from './adherence';
import { isTaken, marketDay } from './domain';
import { RUBRIC_V2, onDecisionForm } from './decision';
import { CURRENT_RUBRIC } from './rubric';
import type { Trade } from './types';

/**
 * count, expectancy, pct_pre_graded: the trading path's three (025).
 * win_rate (%), total_r (sum of R), pnl (dollars), days (distinct market days traded): 056, for paths of my own.
 */
export type Metric = 'count' | 'expectancy' | 'pct_pre_graded' | 'win_rate' | 'total_r' | 'pnl' | 'days';
export const METRICS: readonly Metric[] = ['count', 'expectancy', 'pct_pre_graded', 'win_rate', 'total_r', 'pnl', 'days'];
export const METRIC_LABEL: Record<Metric, string> = {
  count: 'Number of trades', expectancy: 'Expectancy (R)', pct_pre_graded: '% graded before outcome',
  win_rate: 'Win rate (%)', total_r: 'Total R', pnl: 'P&L ($)', days: 'Days traded',
};
/** '<=' and '<' (056): goals that go down — debt to 0, max drawdown under 5%. */
export type Op = '>=' | '>' | '<=' | '<';
export const OPS: readonly Op[] = ['>=', '>', '<=', '<'];
export const OP_LABEL: Record<Op, string> = { '>=': 'at least', '>': 'above', '<=': 'at most', '<': 'below' };

export interface CriterionFilter {
  /** Stored account values. Empty or absent means every account. */
  accounts?: string[];
  /** 'current': the checklist rubric and Signature Grade together (PATH_CURRENT_RUBRICS); a number pins one version. */
  rubric?: 'current' | number;
  /** Only trades graded before the outcome was known. */
  preGraded?: boolean;
  /** Only trades the checklist says followed the rules (lib/adherence). */
  followed?: boolean;
  /** Effective grade (the honest re-grade, when there is one). */
  grades?: string[];
  /** 'step_start' counts only trades logged since the step became active. */
  since?: 'step_start';
}

export interface ChecklistItem { id: string; text: string }

/**
 * What a step is done on.
 *
 * auto:      measured from my trades (metric, op, target, filter).
 * manual:    one thing confirmed by hand, with its proof.
 * number:    a number I keep by hand — savings, hours studied, kilos, books read (056). It starts at `start`
 *            and is met when it compares to `target` by `op`; every change is logged with the date.
 * checklist: several things ticked one by one, met when all are (056).
 */
export type CriterionKind = 'auto' | 'manual' | 'number' | 'checklist';
export const CRITERION_KINDS: readonly CriterionKind[] = ['auto', 'manual', 'number', 'checklist'];
export const CRITERION_KIND_LABEL: Record<CriterionKind, string> = {
  auto: 'From my trades', manual: 'Confirmed by hand', number: 'A number I track', checklist: 'A checklist',
};

export interface Criterion {
  id: string;
  kind: CriterionKind;
  label: string;
  /** A few words for the banner: "14 / 50 graded before outcome". */
  short?: string;
  metric?: Metric;
  op?: Op;
  target?: number;
  filter?: CriterionFilter;
  /** What a manual criterion needs before it can be ticked. */
  proof?: 'note' | 'screenshot_or_note';
  /** number: what it is counted in ("$", "hours", "kg"). A "$" reads before the value. */
  unit?: string;
  /** number: where it starts (the baseline progress is measured from). */
  start?: number;
  /** number: the usual step for the +/- buttons. */
  step?: number;
  /** checklist: the things to tick. */
  items?: ChecklistItem[];
}

export interface NumberLog { at: string; value: number; note?: string | null }

export interface ManualState {
  done: boolean;
  note: string | null;
  proof_path: string | null;
  at: string;
  /** number: the value now. */
  value?: number;
  /** number: every change, oldest first (kept to the last 200). */
  log?: NumberLog[];
  /** checklist: the ids of the items ticked. */
  checked?: string[];
}

export interface CommitmentGuard {
  /** Choosing one of these accounts on a trade breaks the promise. */
  accounts?: string[];
  /** Logging any eval purchase breaks it. */
  evalPurchase?: boolean;
  /** Logging a purchase past this step's budget breaks it. */
  overBudget?: boolean;
}

export interface Commitment {
  id: string;
  /** "No paid eval until the demo evaluation is passed." */
  text: string;
  guard: CommitmentGuard;
}

export interface Budget { max_evals: number; max_dollars: number }

/** One path: the trading one, or a goal of my own (056). */
export type PathMode = 'ordered' | 'free';
export interface PathMeta {
  id: string;
  name: string;
  why: string;
  /** ordered: one step at a time, each unlocking the next. free: every step open, done in any order. */
  mode: PathMode;
  /** The one the banner, the check-in and the trade form follow. */
  is_primary: boolean;
  /** YYYY-MM-DD the whole goal is aimed at. */
  target_date: string | null;
  position: number;
  created_at: string;
}

export const MAIN_PATH = 'main';

export interface PathStep {
  id: string;
  /** The path it is on (056). Steps from before then are on 'main'. */
  path_id?: string;
  /** A date to aim for, YYYY-MM-DD (056). Never enforced: an overdue step only says so. */
  due_on?: string | null;
  /** The note left when the step was marked done by hand (056). */
  done_note?: string | null;
  position: number;
  title: string;
  why: string;
  next_action: string | null;
  criteria: Criterion[];
  manual_state: Record<string, ManualState>;
  /** Held while THIS step is not done. */
  commitments: Commitment[];
  budget: Budget | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface EvalPurchase {
  id: string;
  date: string;
  provider: string;
  size: string;
  cost: number;
  note: string | null;
  created_at: string;
  /** What was bought (031). Older purchases are evals. */
  kind?: PurchaseKind;
  /** The prop account it was for, if any (031). */
  prop_account_id?: string | null;
}

export const PURCHASE_KINDS = ['eval', 'reset', 'activation', 'data', 'other'] as const;
export type PurchaseKind = (typeof PURCHASE_KINDS)[number];
export const PURCHASE_KIND_LABEL: Record<PurchaseKind, string> = { eval: 'Evaluation', reset: 'Reset', activation: 'Activation', data: 'Data fee', other: 'Other' };

export interface PathEvent {
  id: string;
  at: string;
  kind: 'commitment_break' | 'daily_limit' | 'step_done';
  step_id: string | null;
  step_title: string | null;
  commitment_id: string | null;
  commitment_text: string | null;
  reason: string | null;
  trade_id: string | null;
  eval_purchase_id: string | null;
}

export type StepStatus = 'locked' | 'active' | 'done';

export interface CriterionProgress {
  criterion: Criterion;
  /** Count, R or percent; null when there is nothing to measure yet. */
  value: number | null;
  /** How many trades the value was measured over. */
  n: number;
  met: boolean;
  /** How far along, 0..1, when that means something (a count, a number, a checklist). */
  fraction?: number | null;
  /** "14 / 50", "+0.42R over 12", "Not yet" */
  display: string;
}

export interface StepView extends PathStep {
  status: StepStatus;
  progress: CriterionProgress[];
  /** Every criterion met (or ticked). */
  complete: boolean;
  /** What to do next, in one line. */
  nextAction: string;
  /** "14 / 50 graded before outcome" — the banner's last part. */
  headline: string;
}

const signedR = (v: number) => `${signed(v, 2)}R`;

/** The grade a trade is held to: the honest re-grade wins when there is one (it can only be harsher). */
export const effectiveGrade = (t: Pick<Trade, 'grade_letter' | 'regrade' | 'rubric_version'>): string => (onDecisionForm(t) ? t.grade_letter : t.regrade ?? t.grade_letter);

/**
 * The rubrics "current" counts on the Path: the checklist rubric the Path was started on (3) and Signature Grade (5),
 * which replaced it. Progress toward a step is a running total — a new rubric adds to it, never starts it over.
 * (The Path is the one place the two families meet: a count and an R expectancy, never a grade comparison —
 * CLAUDE.md rule 11.) A pinned version number still means that version alone.
 */
export const PATH_CURRENT_RUBRICS: readonly number[] = [CURRENT_RUBRIC, RUBRIC_V2];

/** The trades a criterion is measured over. Taken trades only: a pass is graded, but never priced. */
export function criterionTrades(c: Criterion, trades: readonly Trade[], step: Pick<PathStep, 'started_at'>): Trade[] {
  const f = c.filter ?? {};
  const rubrics = f.rubric === 'current' ? PATH_CURRENT_RUBRICS : f.rubric != null ? [f.rubric] : null;
  // Named accounts: a trade on several of them counts once, with those accounts' money.
  const pool = f.accounts?.length ? onAccounts(trades, (t) => f.accounts!.includes(t.account)) : trades;
  return pool.filter((t) => {
    if (t.deleted_at) return false;
    if (!isTaken(t.outcome)) return false;
    if (rubrics && !rubrics.includes(t.rubric_version)) return false;
    if (f.preGraded && t.graded_post_hoc) return false;
    if (f.followed && !derivedAdherence(t)) return false;
    if (f.grades?.length && !f.grades.includes(effectiveGrade(t))) return false;
    if (f.since === 'step_start' && (!step.started_at || t.created_at < step.started_at)) return false;
    return true;
  });
}

export function compare(value: number, op: Op = '>=', target = 0): boolean {
  return op === '>' ? value > target : op === '<=' ? value <= target : op === '<' ? value < target : value >= target;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** A number with its unit: "$1,200", "12 hours", "3.5 kg". */
export function withUnit(v: number, unit?: string): string {
  const n = Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-US') : String(Math.round(v * 100) / 100);
  const u = unit?.trim();
  if (!u) return n;
  if (u === '$' || u === '€' || u === '£') return `${v < 0 ? '-' : ''}${u}${n.replace('-', '')}`;
  if (u === '%') return `${n}%`;
  return `${n} ${u}`;
}

/** "$500 / $18,000" keeps its sign on both; "4 / 12 hours" says the unit once. */
const unitFirst = (unit?: string) => ['$', '€', '£', '%'].includes(unit?.trim() ?? '');

/** How far a value has come from where it started toward its target, 0..1 (either direction). */
export function towards(value: number, start: number, target: number): number {
  if (target === start) return value === target ? 1 : 0;
  return clamp01((value - start) / (target - start));
}

const isWin = (t: Trade) => t.outcome === 'Win';

export function measure(c: Criterion, trades: readonly Trade[], step: PathStep): CriterionProgress {
  if (c.kind === 'manual') {
    const s = step.manual_state[c.id];
    const met = Boolean(s?.done);
    return { criterion: c, value: null, n: 0, met, display: met ? 'Confirmed' : 'Not yet' };
  }
  if (c.kind === 'number') {
    const s = step.manual_state[c.id];
    const start = c.start ?? 0;
    const v = typeof s?.value === 'number' ? s.value : start;
    const target = c.target ?? 0;
    const met = compare(v, c.op, target);
    return { criterion: c, value: v, n: s?.log?.length ?? 0, met, fraction: met ? 1 : towards(v, start, target), display: unitFirst(c.unit) ? `${withUnit(v, c.unit)} / ${withUnit(target, c.unit)}` : `${withUnit(v)} / ${withUnit(target, c.unit)}` };
  }
  if (c.kind === 'checklist') {
    const items = c.items ?? [];
    const checked = new Set(step.manual_state[c.id]?.checked ?? []);
    const done = items.filter((i) => checked.has(i.id)).length;
    const met = items.length > 0 && done === items.length;
    return { criterion: c, value: done, n: items.length, met, fraction: items.length ? done / items.length : 0, display: `${done} / ${items.length}` };
  }
  const pool = criterionTrades(c, trades, step);
  const target = c.target ?? 0;
  // Nothing left after "kept every rule" is not "no trades": say which filter emptied it.
  const empty = (): string => {
    if (!c.filter?.followed) return 'No trades yet';
    const base = criterionTrades({ ...c, filter: { ...c.filter, followed: false } }, trades, step).length;
    return base ? `None of ${base} kept every rule` : 'No trades yet';
  };
  if (c.metric === 'expectancy') {
    const rs = pool.map((t) => t.r_multiple).filter((r): r is number => r != null);
    if (!rs.length) return { criterion: c, value: null, n: 0, met: false, display: empty() };
    const v = rs.reduce((s, r) => s + r, 0) / rs.length;
    return { criterion: c, value: v, n: rs.length, met: compare(v, c.op, target), display: `${signedR(v)} over ${rs.length}` };
  }
  if (c.metric === 'pct_pre_graded') {
    if (!pool.length) return { criterion: c, value: null, n: 0, met: false, display: empty() };
    const v = (pool.filter((t) => !t.graded_post_hoc).length / pool.length) * 100;
    return { criterion: c, value: v, n: pool.length, met: compare(v, c.op, target), display: `${Math.round(v)}% of ${pool.length}` };
  }
  if (c.metric === 'win_rate') {
    if (!pool.length) return { criterion: c, value: null, n: 0, met: false, display: empty() };
    const v = (pool.filter(isWin).length / pool.length) * 100;
    return { criterion: c, value: v, n: pool.length, met: compare(v, c.op, target), display: `${Math.round(v)}% of ${pool.length}` };
  }
  if (c.metric === 'total_r') {
    const rs = pool.map((t) => t.r_multiple).filter((r): r is number => r != null);
    const v = rs.reduce((s, r) => s + r, 0);
    const met = rs.length > 0 && compare(v, c.op, target);
    return { criterion: c, value: rs.length ? v : null, n: rs.length, met, fraction: target > 0 ? clamp01(v / target) : null, display: rs.length ? `${signedR(v)} / ${target}R` : empty() };
  }
  if (c.metric === 'pnl') {
    const ps = pool.map(recordedAll).filter((r): r is number => r != null);
    const v = ps.reduce((s, r) => s + r, 0);
    const met = ps.length > 0 && compare(v, c.op, target);
    return { criterion: c, value: ps.length ? v : null, n: ps.length, met, fraction: target > 0 ? clamp01(v / target) : null, display: ps.length ? `${withUnit(v, '$')} / ${withUnit(target, '$')}` : empty() };
  }
  if (c.metric === 'days') {
    const v = new Set(pool.map((t) => marketDay(t) ?? t.date.slice(0, 10))).size;
    return { criterion: c, value: v, n: pool.length, met: compare(v, c.op, target), fraction: target > 0 ? clamp01(v / target) : null, display: `${v} / ${target} days` };
  }
  const v = pool.length;
  return { criterion: c, value: v, n: v, met: compare(v, c.op, target), fraction: target > 0 ? clamp01(v / target) : null, display: `${v} / ${target}` };
}

function nextActionFor(step: PathStep, progress: CriterionProgress[]): string {
  if (step.next_action?.trim()) return step.next_action.trim();
  const open = progress.find((p) => !p.met);
  if (!open) return 'Every criterion is met.';
  const c = open.criterion;
  if (c.kind === 'number') {
    const v = open.value ?? 0;
    const gap = Math.abs((c.target ?? 0) - v);
    const down = c.op === '<=' || c.op === '<';
    return `${c.label} — ${withUnit(gap, c.unit)} ${down ? 'to go down' : 'to go'}.`;
  }
  if (c.kind === 'checklist') {
    const checked = new Set(step.manual_state[c.id]?.checked ?? []);
    const next = (c.items ?? []).find((i) => !checked.has(i.id));
    return next ? `${c.label}: ${next.text}` : c.label;
  }
  if (c.kind === 'manual') {
    return c.proof === 'screenshot_or_note' ? `${c.label} — confirm it with a screenshot or a note.`
      : c.proof === 'note' ? `${c.label} — confirm it with a note.` : c.label;
  }
  if (c.metric === 'count') {
    const left = Math.max(0, (c.target ?? 0) - (open.value ?? 0) + (c.op === '>' ? 1 : 0));
    // "FX Replay trades…" keeps its capitals; "Demo trades…" reads "demo trades…".
    const label = /^[A-Z][a-z]/.test(c.label) ? c.label.charAt(0).toLowerCase() + c.label.slice(1) : c.label;
    return `${left} more: ${label}.`;
  }
  if (c.metric === 'expectancy') {
    return open.value == null ? `${c.label} — ${open.display === 'No trades yet' ? 'no trades to measure yet' : open.display.charAt(0).toLowerCase() + open.display.slice(1)}.`
      : `${c.label} — now ${signedR(open.value)} over ${open.n}.`;
  }
  return c.label;
}

function headlineFor(progress: CriterionProgress[]): string {
  const p = progress.find((x) => !x.met) ?? progress[0];
  if (!p) return '';
  const short = p.criterion.short ?? p.criterion.label;
  // A number reads before its label ("14 / 50 graded before outcome"); a sentence after it ("…expectancy: none of 80 kept every rule").
  return p.criterion.kind === 'manual' ? `${short}: ${p.display.toLowerCase()}`
    : p.criterion.kind === 'number' || p.criterion.kind === 'checklist' ? `${p.display} ${short}`
    : p.value == null ? `${short}: ${p.display.charAt(0).toLowerCase()}${p.display.slice(1)}` : `${p.display} ${short}`;
}

/**
 * Every step with its status and progress, in order.
 *
 * ordered (the default): the first step not done is active, everything after it locked.
 * free: every step not done is active — done in any order.
 */
export function derivePath(steps: readonly PathStep[], trades: readonly Trade[], mode: PathMode = 'ordered'): StepView[] {
  const ordered = [...steps].sort((a, b) => a.position - b.position);
  let activeFound = false;
  return ordered.map((step) => {
    const progress = step.criteria.map((c) => measure(c, trades, step));
    const complete = progress.length > 0 && progress.every((p) => p.met);
    let status: StepStatus;
    if (step.completed_at) status = 'done';
    else if (mode === 'free') status = 'active';
    else if (!activeFound) { status = 'active'; activeFound = true; }
    else status = 'locked';
    return { ...step, status, progress, complete, nextAction: nextActionFor(step, progress), headline: headlineFor(progress) };
  });
}

export const activeStep = (views: readonly StepView[]): StepView | null => views.find((v) => v.status === 'active') ?? null;

/** "Step 1 of 6 · Backtest sample · 14 / 50 graded before outcome"; a free path: "2 of 6 done · …" */
export function bannerText(views: readonly StepView[], mode: PathMode = 'ordered'): string {
  const a = activeStep(views);
  if (!a) return views.length ? 'Path complete' : '';
  if (mode === 'free') {
    const done = views.filter((v) => v.status === 'done').length;
    return [`${done} of ${views.length} done`, a.title, a.headline].filter(Boolean).join(' · ');
  }
  const i = views.indexOf(a) + 1;
  return [`Step ${i} of ${views.length}`, a.title, a.headline].filter(Boolean).join(' · ');
}

export interface HeldCommitment { commitment: Commitment; step: Pick<StepView, 'id' | 'title' | 'position'> & { path_id?: string; path_name?: string } }

/** Promises in force: those on every step not yet done. */
export function heldCommitments(views: readonly StepView[]): HeldCommitment[] {
  return views.filter((v) => v.status !== 'done').flatMap((v) =>
    v.commitments.map((commitment) => ({ commitment, step: { id: v.id, title: v.title, position: v.position, ...(v.path_id && v.path_id !== MAIN_PATH ? { path_id: v.path_id } : {}) } })));
}

export interface BudgetUse { evals: number; dollars: number }

/** Evals and resets are attempts; activations, data and the rest count only as dollars. */
export const budgetUse = (purchases: readonly EvalPurchase[]): BudgetUse =>
  ({ evals: purchases.filter((p) => (p.kind ?? 'eval') === 'eval' || p.kind === 'reset').length, dollars: purchases.reduce((s, p) => s + p.cost, 0) });

/**
 * Which promises an action would break.
 *
 * `account`: a trade filed under it. `purchase`: an eval about to be bought,
 * measured against the budget of the step holding the promise.
 */
export function brokenBy(
  action: { account?: string; purchase?: { cost: number; attempt?: boolean } },
  views: readonly StepView[],
  purchases: readonly EvalPurchase[] = [],
): HeldCommitment[] {
  const used = budgetUse(purchases);
  return heldCommitments(views).filter(({ commitment: { guard }, step }) => {
    if (action.account && guard.accounts?.includes(action.account)) return true;
    // An activation or a data fee is not a new attempt: only evals and resets break "no evals" or the eval count.
    const attempt = action.purchase?.attempt !== false;
    if (action.purchase && guard.evalPurchase && attempt) return true;
    if (action.purchase && guard.overBudget) {
      const budget = views.find((v) => v.id === step.id)?.budget;
      if (!budget) return false;
      return (attempt && used.evals + 1 > budget.max_evals) || used.dollars + action.purchase.cost > budget.max_dollars;
    }
    return false;
  });
}

/** The week a date falls in, as its Monday (YYYY-MM-DD), in local time. */
export function weekStart(d: Date): string {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
}

/** Saturday or Sunday, local. */
export const isWeekend = (d: Date): boolean => d.getDay() === 0 || d.getDay() === 6;

/** Days from `today` to a YYYY-MM-DD date: negative when it has passed. */
export function daysUntil(date: string, today: string): number {
  const a = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
  const b = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

/** "in 12 days", "today", "3 days ago" — never a warning, only where it stands. */
export function dueText(date: string, today: string): string {
  const d = daysUntil(date, today);
  if (d === 0) return 'due today';
  if (d === 1) return 'due tomorrow';
  if (d > 0) return d > 60 ? `due in ${Math.round(d / 30)} months` : `due in ${d} days`;
  return d === -1 ? 'was due yesterday' : `was due ${-d} days ago`;
}

/** Overall progress of a path, 0..1: done steps count whole, open ones by how far their criteria are. */
export function pathProgress(views: readonly StepView[]): number {
  if (!views.length) return 0;
  const per = views.map((v) => {
    if (v.status === 'done') return 1;
    if (!v.progress.length) return 0;
    return v.progress.reduce((s, p) => s + (p.met ? 1 : p.fraction ?? 0), 0) / v.progress.length;
  });
  return per.reduce((s, x) => s + x, 0) / per.length;
}
