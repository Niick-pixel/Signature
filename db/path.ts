import 'server-only';
import crypto from 'node:crypto';
import type { SQLInputValue } from 'node:sqlite';
import { getDb } from './index';
import { listTrades } from './trades';
import {
  brokenBy, derivePath, MAIN_PATH, type Budget, type Commitment, type Criterion, type EvalPurchase, type HeldCommitment,
  type ManualState, type PathEvent, type PathMeta, type PathMode, type PathStep, type StepView,
} from '../lib/path';
import { MIN_REASON, sanitizeOverrides } from '../lib/overrides';
import { PURCHASE_KINDS, type PurchaseKind } from '../lib/path';
import type { Trade, TradeInput, TradeOverride } from '../lib/types';
import { isTaken, marketDay } from '../lib/domain';
import { dayLimit } from './rules';
import { summarise } from '../lib/pathSummary';

/* ------------------------------------------------------------------ steps */

const json = <T,>(raw: unknown, fallback: T): T => {
  if (typeof raw !== 'string') return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
};

function hydrateStep(r: Record<string, unknown>): PathStep {
  return {
    id: r.id as string,
    position: r.position as number,
    title: r.title as string,
    why: (r.why as string) ?? '',
    next_action: (r.next_action as string | null) ?? null,
    criteria: json<Criterion[]>(r.criteria, []),
    manual_state: json<Record<string, ManualState>>(r.manual_state, {}),
    commitments: json<Commitment[]>(r.commitments, []),
    budget: json<Budget | null>(r.budget, null),
    started_at: (r.started_at as string | null) ?? null,
    completed_at: (r.completed_at as string | null) ?? null,
    created_at: r.created_at as string,
    path_id: (r.path_id as string | undefined) ?? MAIN_PATH,
    due_on: (r.due_on as string | null) ?? null,
    done_note: (r.done_note as string | null) ?? null,
  };
}

/** Every step (no path given: on every path — what the export carries), in order. */
export function listSteps(pathId?: string): PathStep[] {
  const db = getDb();
  const rows = pathId
    ? db.prepare('SELECT * FROM path_steps WHERE path_id = ? ORDER BY position, created_at').all(pathId)
    : db.prepare('SELECT * FROM path_steps ORDER BY path_id = \'main\' DESC, path_id, position, created_at').all();
  return (rows as Record<string, unknown>[]).map(hydrateStep);
}

/* ------------------------------------------------------------------ paths */

const hydratePath = (r: Record<string, unknown>): PathMeta => ({
  id: r.id as string, name: r.name as string, why: (r.why as string) ?? '',
  mode: r.mode === 'free' ? 'free' : 'ordered', is_primary: r.is_primary === 1,
  target_date: (r.target_date as string | null) ?? null, position: Number(r.position) || 0, created_at: r.created_at as string,
});

export function listPaths(): PathMeta[] {
  return (getDb().prepare('SELECT * FROM paths ORDER BY position, created_at').all() as Record<string, unknown>[]).map(hydratePath);
}

export function getPath(id: string): PathMeta | null {
  const r = getDb().prepare('SELECT * FROM paths WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return r ? hydratePath(r) : null;
}

/** The path the banner follows: the one marked primary, else the first. */
export function primaryPath(): PathMeta {
  const all = listPaths();
  return all.find((p) => p.is_primary) ?? all[0] ?? { id: MAIN_PATH, name: 'Path', why: '', mode: 'ordered', is_primary: true, target_date: null, position: 0, created_at: '' };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const cleanDate = (v: unknown): string | null => (typeof v === 'string' && DATE.test(v) ? v : null);

export interface PathInput { name: string; why?: string; mode?: PathMode; target_date?: string | null }

export function createPath(input: PathInput, steps: StepEdit[] = []): PathMeta {
  const db = getDb();
  const id = crypto.randomUUID();
  const position = (db.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM paths').get() as { p: number }).p;
  db.prepare('INSERT INTO paths (id, name, why, mode, is_primary, target_date, position) VALUES (?, ?, ?, ?, 0, ?, ?)')
    .run(id, input.name.trim().slice(0, 80) || 'New path', (input.why ?? '').slice(0, 2000), input.mode === 'free' ? 'free' : 'ordered', cleanDate(input.target_date), position);
  if (steps.length) saveSteps(steps, id);
  return getPath(id)!;
}

export function updatePath(id: string, input: Partial<PathInput>): void {
  const p = getPath(id);
  if (!p) return;
  getDb().prepare('UPDATE paths SET name = ?, why = ?, mode = ?, target_date = ? WHERE id = ?').run(
    input.name != null ? (input.name.trim().slice(0, 80) || p.name) : p.name,
    input.why != null ? input.why.slice(0, 2000) : p.why,
    input.mode === 'free' || input.mode === 'ordered' ? input.mode : p.mode,
    input.target_date !== undefined ? cleanDate(input.target_date) : p.target_date,
    id,
  );
}

/** The one the banner follows. Exactly one is primary. */
export function setPrimaryPath(id: string): void {
  if (!getPath(id)) return;
  const db = getDb();
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE paths SET is_primary = 0 WHERE is_primary = 1 AND id <> ?').run(id);
    db.prepare('UPDATE paths SET is_primary = 1 WHERE id = ?').run(id);
    db.exec('COMMIT');
  } catch (err) { db.exec('ROLLBACK'); throw err; }
}

/** A path goes with its steps. The primary one stays: another is made primary first. The record (events) stays. */
export function deletePath(id: string): { ok: true } | { ok: false; error: string } {
  const p = getPath(id);
  if (!p) return { ok: false, error: 'No such path.' };
  if (p.is_primary) return { ok: false, error: 'Make another path the main one first.' };
  const db = getDb();
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM path_steps WHERE path_id = ?').run(id);
    db.prepare('DELETE FROM paths WHERE id = ?').run(id);
    db.exec('COMMIT');
  } catch (err) { db.exec('ROLLBACK'); throw err; }
  return { ok: true };
}

export function reorderPaths(ids: string[]): void {
  const db = getDb();
  ids.forEach((id, i) => db.prepare('UPDATE paths SET position = ? WHERE id = ?').run(i, id));
}

/**
 * The path as it stands, settled first.
 *
 * A step whose every criterion is met is completed here, on read, and the
 * next one started — so the Path never shows a finished step as still active,
 * and "since the step started" filters begin the moment it actually did.
 */
export function syncPath(pathId?: string, trades: Trade[] = listTrades()): StepView[] {
  const db = getDb();
  const meta = pathId ? getPath(pathId) : primaryPath();
  const id = meta?.id ?? pathId ?? MAIN_PATH;
  const mode = meta?.mode ?? 'ordered';
  for (let guard = 0; guard < 60; guard++) {
    const views = derivePath(listSteps(id), trades, mode);
    const active = views.filter((v) => v.status === 'active');
    if (!active.length) return views;
    const now = new Date().toISOString();
    // Free paths: every open step starts at once. Ordered: only the one.
    const unstarted = active.filter((v) => !v.started_at);
    if (unstarted.length) {
      for (const v of unstarted) db.prepare('UPDATE path_steps SET started_at = ? WHERE id = ?').run(now, v.id);
      continue;
    }
    const finished = active.filter((v) => v.complete);
    if (!finished.length) return views;
    for (const v of finished) {
      db.prepare('UPDATE path_steps SET completed_at = ? WHERE id = ?').run(now, v.id);
      addEvent({ kind: 'step_done', step_id: v.id, step_title: v.title });
    }
  }
  return derivePath(listSteps(id), trades, mode);
}

/** Every path settled: for the promises, which hold from whichever path they are on. */
export function syncAllPaths(trades: Trade[] = listTrades()): { path: PathMeta; steps: StepView[] }[] {
  return listPaths().map((path) => ({ path, steps: syncPath(path.id, trades) }));
}

/** Every step on every path, settled — what the guards check a trade or a purchase against. */
export const allStepViews = (): StepView[] => syncAllPaths().flatMap((p) => p.steps);

/** Everything the edit form may change. Status is never written directly. */
export interface StepEdit {
  id?: string;
  title: string;
  why: string;
  next_action: string | null;
  criteria: Criterion[];
  commitments: Commitment[];
  budget: Budget | null;
  due_on?: string | null;
}

/**
 * Replace the path with an edited one, in the order given. Steps that keep
 * their id keep their progress (what was confirmed by hand, when they started
 * and finished); a step left out is removed.
 */
export function saveSteps(edits: StepEdit[], pathId: string = primaryPath().id): void {
  const db = getDb();
  const existing = new Map(listSteps(pathId).map((s) => [s.id, s]));
  // An id from another path is not this one's to move: it gets a fresh one.
  const taken = new Set(listSteps().filter((s) => s.path_id !== pathId).map((s) => s.id));
  db.exec('BEGIN');
  try {
    const keep = new Set<string>();
    edits.forEach((e, i) => {
      const id = e.id && existing.has(e.id) ? e.id : e.id && !taken.has(e.id) && !keep.has(e.id) && /^[\w-]{1,64}$/.test(e.id) ? e.id : crypto.randomUUID();
      keep.add(id);
      const values: Record<string, SQLInputValue> = {
        id, position: i + 1, title: e.title.trim() || `Step ${i + 1}`, why: e.why ?? '',
        next_action: e.next_action?.trim() || null,
        criteria: JSON.stringify(e.criteria ?? []), commitments: JSON.stringify(e.commitments ?? []),
        budget: e.budget ? JSON.stringify(e.budget) : null, path_id: pathId, due_on: cleanDate(e.due_on),
      };
      if (existing.has(id)) {
        db.prepare(`UPDATE path_steps SET position=@position, title=@title, why=@why, next_action=@next_action,
                    criteria=@criteria, commitments=@commitments, budget=@budget, due_on=@due_on WHERE id=@id AND path_id=@path_id`).run(values);
      } else {
        db.prepare(`INSERT INTO path_steps (id, position, title, why, next_action, criteria, commitments, budget, path_id, due_on)
                    VALUES (@id, @position, @title, @why, @next_action, @criteria, @commitments, @budget, @path_id, @due_on)`).run(values);
      }
    });
    for (const id of existing.keys()) if (!keep.has(id)) db.prepare('DELETE FROM path_steps WHERE id = ?').run(id);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/**
 * Reopen a step: it and every step after it are no longer done, so the
 * order holds — nothing after an unfinished step can stay finished.
 */
export function reopenStep(id: string): void {
  const step = listSteps().find((s) => s.id === id);
  if (!step) return;
  const pathId = step.path_id ?? MAIN_PATH;
  // A free path has no order to keep: only this step reopens.
  if (getPath(pathId)?.mode === 'free') {
    getDb().prepare('UPDATE path_steps SET completed_at = NULL, done_note = NULL WHERE id = ?').run(id);
    return;
  }
  getDb().prepare('UPDATE path_steps SET completed_at = NULL, done_note = NULL WHERE path_id = ? AND position >= ?').run(pathId, step.position);
  getDb().prepare('UPDATE path_steps SET started_at = NULL WHERE path_id = ? AND position > ?').run(pathId, step.position);
}

/**
 * Mark a step done by hand, whatever its criteria say — my call, with a note of why if I want one.
 * On an ordered path the step must be the active one (the order still holds); the next one starts.
 */
export function completeStep(id: string, note: string | null): { ok: true } | { ok: false; error: string } {
  const step = listSteps().find((s) => s.id === id);
  if (!step) return { ok: false, error: 'No such step.' };
  if (step.completed_at) return { ok: true };
  const pathId = step.path_id ?? MAIN_PATH;
  const view = syncPath(pathId).find((v) => v.id === id);
  if (view?.status === 'locked') return { ok: false, error: 'Finish the steps before it first.' };
  const now = new Date().toISOString();
  getDb().prepare('UPDATE path_steps SET completed_at = ?, started_at = COALESCE(started_at, ?), done_note = ? WHERE id = ?')
    .run(now, now, note?.trim().slice(0, 1000) || null, id);
  addEvent({ kind: 'step_done', step_id: id, step_title: step.title, reason: note?.trim() || null });
  return { ok: true };
}

/**
 * Move a number I track (set it, or add to it) or tick a checklist item.
 * Any step not locked takes it: a done step's number can still be corrected.
 */
export function setProgress(stepId: string, criterionId: string, change: { value?: number; delta?: number; item?: string; checked?: boolean; note?: string | null }):
  { ok: true } | { ok: false; error: string } {
  const step = listSteps().find((s) => s.id === stepId);
  const c = step?.criteria.find((x) => x.id === criterionId);
  if (!step || !c) return { ok: false, error: 'No such criterion.' };
  const prev: ManualState = step.manual_state[criterionId] ?? { done: false, note: null, proof_path: null, at: new Date().toISOString() };
  const at = new Date().toISOString();
  let next: ManualState;
  if (c.kind === 'number') {
    const now = typeof prev.value === 'number' ? prev.value : (c.start ?? 0);
    const raw = change.value != null ? Number(change.value) : now + Number(change.delta ?? 0);
    if (!Number.isFinite(raw)) return { ok: false, error: 'Not a number.' };
    const value = Math.round(raw * 10000) / 10000;
    const log = [...(prev.log ?? []), { at, value, ...(change.note?.trim() ? { note: change.note.trim().slice(0, 300) } : {}) }].slice(-200);
    next = { ...prev, value, log, at };
  } else if (c.kind === 'checklist') {
    if (!change.item || !(c.items ?? []).some((i) => i.id === change.item)) return { ok: false, error: 'No such item.' };
    const set = new Set(prev.checked ?? []);
    if (change.checked ?? !set.has(change.item)) set.add(change.item); else set.delete(change.item);
    next = { ...prev, checked: [...set], at };
  } else {
    return { ok: false, error: 'That criterion is not tracked by hand this way.' };
  }
  getDb().prepare('UPDATE path_steps SET manual_state = ? WHERE id = ?').run(JSON.stringify({ ...step.manual_state, [criterionId]: next }), stepId);
  return { ok: true };
}

/** Tick (or untick) a manual criterion. A tick needs its proof. */
export function setManual(stepId: string, criterionId: string, state: { done: boolean; note: string | null; proof_path: string | null }):
  { ok: true } | { ok: false; error: string } {
  const step = listSteps().find((s) => s.id === stepId);
  const c = step?.criteria.find((x) => x.id === criterionId && x.kind === 'manual');
  if (!step || !c) return { ok: false, error: 'No such criterion.' };
  if (state.done) {
    const note = state.note?.trim() ?? '';
    if (c.proof === 'note' && !note) return { ok: false, error: 'This needs a note.' };
    if (c.proof === 'screenshot_or_note' && !note && !state.proof_path) return { ok: false, error: 'This needs a screenshot or a note.' };
  }
  const next = { ...step.manual_state, [criterionId]: { ...state, at: new Date().toISOString() } };
  getDb().prepare('UPDATE path_steps SET manual_state = ? WHERE id = ?').run(JSON.stringify(next), stepId);
  return { ok: true };
}

/* ----------------------------------------------------------------- events */

export function listEvents(): PathEvent[] {
  // Spread into plain objects: node:sqlite rows have a null prototype, which
  // React will not pass from a server component to a client one.
  return (getDb().prepare('SELECT * FROM path_events ORDER BY at DESC').all() as Record<string, unknown>[])
    .map((r) => ({ ...r }) as unknown as PathEvent);
}

export function addEvent(e: Partial<PathEvent> & Pick<PathEvent, 'kind'>): PathEvent {
  const row = {
    id: e.id ?? crypto.randomUUID(), at: e.at ?? new Date().toISOString(), kind: e.kind,
    step_id: e.step_id ?? null, step_title: e.step_title ?? null,
    commitment_id: e.commitment_id ?? null, commitment_text: e.commitment_text ?? null,
    reason: e.reason ?? null, trade_id: e.trade_id ?? null, eval_purchase_id: e.eval_purchase_id ?? null,
  };
  getDb().prepare(`INSERT OR IGNORE INTO path_events (id, at, kind, step_id, step_title, commitment_id, commitment_text, reason, trade_id, eval_purchase_id)
                   VALUES (@id, @at, @kind, @step_id, @step_title, @commitment_id, @commitment_text, @reason, @trade_id, @eval_purchase_id)`).run(row);
  return row;
}

/* -------------------------------------------------------------- purchases */

export function listPurchases(): EvalPurchase[] {
  return (getDb().prepare('SELECT * FROM eval_purchases ORDER BY date DESC, created_at DESC').all() as Record<string, unknown>[])
    .map((r) => ({ ...r }) as unknown as EvalPurchase);
}

export function deletePurchase(id: string): void {
  getDb().prepare('DELETE FROM eval_purchases WHERE id = ?').run(id);
}

/**
 * Log an eval bought. If it breaks a promise, a reason of at least
 * MIN_REASON characters is required, and each broken promise is recorded with it.
 */
export function addPurchase(
  input: { date: string; provider: string; size: string; cost: number; note: string | null; kind?: PurchaseKind; prop_account_id?: string | null },
  reason: string | null,
): { ok: true; purchase: EvalPurchase } | { ok: false; broken: HeldCommitment[] } {
  const views = allStepViews();
  // Only attempts (evals, resets) can break an eval-count promise; any cost can break a dollar one.
  const attempt = (input.kind ?? 'eval') === 'eval' || input.kind === 'reset';
  const broken = brokenBy({ purchase: { cost: input.cost, attempt } }, views, listPurchases());
  if (broken.length && (reason?.trim().length ?? 0) < MIN_REASON) return { ok: false, broken };
  const purchase: EvalPurchase = {
    id: crypto.randomUUID(), date: input.date, provider: input.provider, size: input.size,
    cost: Math.max(0, input.cost), note: input.note, created_at: new Date().toISOString(),
    kind: input.kind ?? 'eval', prop_account_id: input.prop_account_id ?? null,
  };
  getDb().prepare(`INSERT INTO eval_purchases (id, date, provider, size, cost, note, created_at, kind, prop_account_id)
                   VALUES (@id, @date, @provider, @size, @cost, @note, @created_at, @kind, @prop_account_id)`).run({ ...purchase });
  for (const b of broken) {
    addEvent({
      kind: 'commitment_break', step_id: b.step.id, step_title: b.step.title,
      commitment_id: b.commitment.id, commitment_text: b.commitment.text, reason: reason!.trim(), eval_purchase_id: purchase.id,
    });
  }
  return { ok: true, purchase };
}

/* ----------------------------------------------------------------- trades */

/**
 * The promises a trade breaks, settled before it is written.
 *
 * The form asks for the reason (the commitment sheet) and sends it in
 * `overrides`. Anything it broke that arrives without one — an old client, a
 * bulk path — is still recorded, with no reason: nothing is ever silently
 * allowed, and nothing is ever refused. Only a change of account checks: a
 * trade already filed under Eval is not asked again on every edit.
 */
export function guardTrade(input: TradeInput, before: Pick<Trade, 'id' | 'account' | 'overrides' | 'outcome' | 'status' | 'date' | 'undated' | 'chart_date'> | null): {
  overrides: TradeOverride[]; added: TradeOverride[];
} {
  const sent = input.overrides ?? [];
  const had = before?.overrides ?? [];
  const known = (o: TradeOverride) => had.some((h) => h.kind === o.kind && h.commitment_id === o.commitment_id && h.at === o.at);
  const added = sent.filter((o) => !known(o));
  if (!before || before.account !== input.account) {
    for (const b of brokenBy({ account: input.account }, allStepViews())) {
      const covered = sent.some((o) => o.kind === 'commitment_break' && o.commitment_id === b.commitment.id);
      if (covered) continue;
      const o: TradeOverride = {
        kind: 'commitment_break', step_id: b.step.id, step_title: b.step.title,
        commitment_id: b.commitment.id, commitment_text: b.commitment.text, reason: null, at: new Date().toISOString(),
      };
      added.push(o);
    }
  }
  /*
    The day's loss limit: a taken trade on a day (its market day — a
    backtest's chart date) whose losses already reached "stop after".
    Checked when the trade becomes taken, or moves to another account or day.
  */
  const day = marketDay(input);
  const becameTaken = isTaken(input.outcome) && input.status !== 'Planned'
    && (!before || !isTaken(before.outcome) || before.status === 'Planned' || before.account !== input.account || marketDay(before) !== day);
  if (becameTaken && day) {
    const limit = dayLimit(input.account, day, before?.id ?? null);
    const key = `day:${day}`;
    const covered = sent.some((o) => o.kind === 'daily_limit' && o.commitment_id === key);
    if (limit.reached && !covered) {
      added.push({
        kind: 'daily_limit', step_id: null, step_title: null, commitment_id: key,
        commitment_text: `Stop after ${limit.stopAfter} loss${limit.stopAfter === 1 ? '' : 'es'} (${day})`,
        reason: null, at: new Date().toISOString(),
      });
    }
  }
  const overrides = [...sent, ...added.filter((o) => !sent.includes(o))];
  return { overrides, added };
}

/** Write each new override to the Path's record, against the trade it was logged on. */
export function recordTradeOverrides(tradeId: string, added: TradeOverride[]): void {
  for (const o of added) {
    addEvent({
      kind: o.kind, step_id: o.step_id, step_title: o.step_title, commitment_id: o.commitment_id,
      commitment_text: o.commitment_text, reason: o.reason, trade_id: tradeId, at: o.at,
    });
  }
}

/* ---------------------------------------------------------------- restore */

/** A file that carries a path replaces this one's: the path is configuration, the file is mine. */
export function restorePath(data: { paths?: unknown; steps?: unknown; events?: unknown; purchases?: unknown }): void {
  const db = getDb();
  // Paths first (an older file has none: its steps all land on the main path).
  // Only a file that carries steps replaces anything: paths alone are not a path to swap in.
  const hasSteps = Array.isArray(data.steps) && data.steps.length > 0;
  const paths = (hasSteps && Array.isArray(data.paths) ? data.paths : []).filter((p): p is PathMeta => Boolean(p) && typeof (p as PathMeta).id === 'string' && typeof (p as PathMeta).name === 'string');
  if (paths.length) {
    db.prepare('DELETE FROM path_steps').run();
    db.prepare('DELETE FROM paths').run();
    const primary = paths.find((p) => p.is_primary)?.id ?? paths[0].id;
    paths.forEach((p, i) => {
      db.prepare('INSERT OR IGNORE INTO paths (id, name, why, mode, is_primary, target_date, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(p.id, p.name.slice(0, 80), String(p.why ?? ''), p.mode === 'free' ? 'free' : 'ordered', p.id === primary ? 1 : 0,
          cleanDate(p.target_date), Number(p.position) || i, typeof p.created_at === 'string' ? p.created_at : new Date().toISOString());
    });
  }
  const known = new Set(listPaths().map((p) => p.id));
  if (Array.isArray(data.steps) && data.steps.length) {
    // An older file has one path: it replaces that one (the main path), and leaves paths of my own made since.
    const oldTarget = known.has(MAIN_PATH) ? MAIN_PATH : primaryPath().id;
    if (!paths.length) db.prepare('DELETE FROM path_steps WHERE path_id = ?').run(oldTarget);
    for (const s of data.steps as PathStep[]) {
      if (!s || typeof s.id !== 'string') continue;
      const pathId = paths.length && typeof s.path_id === 'string' && known.has(s.path_id) ? s.path_id : oldTarget;
      db.prepare(`INSERT OR REPLACE INTO path_steps (id, position, title, why, next_action, criteria, manual_state, commitments, budget, started_at, completed_at, created_at, path_id, due_on, done_note)
                  VALUES (@id, @position, @title, @why, @next_action, @criteria, @manual_state, @commitments, @budget, @started_at, @completed_at, @created_at, @path_id, @due_on, @done_note)`).run({
        path_id: pathId, due_on: cleanDate(s.due_on), done_note: typeof s.done_note === 'string' ? s.done_note : null,
        id: s.id, position: Number(s.position) || 0, title: String(s.title ?? ''), why: String(s.why ?? ''),
        next_action: s.next_action ?? null, criteria: JSON.stringify(s.criteria ?? []),
        manual_state: JSON.stringify(s.manual_state ?? {}), commitments: JSON.stringify(s.commitments ?? []),
        budget: s.budget ? JSON.stringify(s.budget) : null, started_at: s.started_at ?? null,
        completed_at: s.completed_at ?? null, created_at: s.created_at ?? new Date().toISOString(),
      });
    }
  }
  if (Array.isArray(data.events)) for (const e of data.events as PathEvent[]) if (e?.id && e.kind) addEvent(e);
  if (Array.isArray(data.purchases)) {
    for (const p of data.purchases as EvalPurchase[]) {
      if (!p?.id) continue;
      const kind = (PURCHASE_KINDS as readonly string[]).includes(String(p.kind)) ? p.kind : 'eval';
      // The account must exist (prop accounts restore first); a dangling link is dropped, not the purchase.
      const acct = typeof p.prop_account_id === 'string' && db.prepare('SELECT 1 FROM prop_accounts WHERE id = ?').get(p.prop_account_id) ? p.prop_account_id : null;
      db.prepare(`INSERT OR IGNORE INTO eval_purchases (id, date, provider, size, cost, note, created_at, kind, prop_account_id)
                  VALUES (@id, @date, @provider, @size, @cost, @note, @created_at, @kind, @prop_account_id)`).run({
        id: p.id, date: p.date, provider: p.provider ?? '', size: p.size ?? '', cost: Number(p.cost) || 0,
        note: p.note ?? null, created_at: p.created_at ?? new Date().toISOString(), kind: kind!, prop_account_id: acct,
      });
    }
  }
}

/* ---------------------------------------------------------- weekend review */

const WEEKEND_KEY = 'weekend_review_done';

export function weekendReviewDone(week: string): boolean {
  const row = getDb().prepare('SELECT value FROM app_settings WHERE key = ?').get(WEEKEND_KEY) as { value: string } | undefined;
  return row?.value === week;
}

/** A weekend review written for this week or a later one: an older week's reminder has nothing left to ask. */
export function weekendReviewedSince(week: string): boolean {
  const row = getDb().prepare('SELECT value FROM app_settings WHERE key = ?').get(WEEKEND_KEY) as { value: string } | undefined;
  return row?.value != null && row.value >= week;
}

export function markWeekendReview(week: string): void {
  getDb().prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(WEEKEND_KEY, week);
}

/**
 * A bulk edit that moves trades into a guarded account. There is no form to
 * ask for a reason in, so each break is recorded without one — visible on the
 * Path as unexplained — rather than allowed silently.
 */
export function guardBulkAccount(ids: string[], account: string, opts: { newTrade?: boolean } = {}): void {
  const broken = brokenBy({ account }, allStepViews());
  if (!broken.length) return;
  const db = getDb();
  for (const id of ids) {
    const row = db.prepare('SELECT account, overrides FROM trades WHERE id = ?').get(id) as { account: string; overrides: string | null } | undefined;
    if (!row || (!opts.newTrade && row.account === account)) continue;
    const list = sanitizeOverrides(row.overrides);
    const at = new Date().toISOString();
    const added: TradeOverride[] = broken.map((b) => ({
      kind: 'commitment_break', step_id: b.step.id, step_title: b.step.title,
      commitment_id: b.commitment.id, commitment_text: b.commitment.text, reason: null, at,
    }));
    db.prepare('UPDATE trades SET overrides = ? WHERE id = ?').run(JSON.stringify([...list, ...added]), id);
    recordTradeOverrides(id, added);
  }
}

/* ---------------------------------------------------------------- summary */

/** The banner's few fields: the main path's progress, and the promises held on every path. */
export function pathSummaryNow(v2?: Parameters<typeof summarise>[1]): ReturnType<typeof summarise> {
  const all = syncAllPaths();
  const main = all.find((p) => p.path.is_primary) ?? all[0];
  const views = main?.steps ?? [];
  const names = new Map(all.map((p) => [p.path.id, p.path.name]));
  const out = summarise(views, v2, {
    heldFrom: all.flatMap((p) => p.steps), mode: main?.path.mode,
    ...(main && main.path.id !== MAIN_PATH ? { name: main.path.name } : {}),
  });
  // A promise from a path of my own says which path it is on, wherever it is shown.
  for (const h of out.held) if (h.step.path_id && names.has(h.step.path_id)) h.step.path_name = names.get(h.step.path_id);
  return out;
}
