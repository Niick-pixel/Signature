import 'server-only';
import crypto from 'node:crypto';
import { getDb } from './index';
import { createPath, getPath, listPaths, primaryPath, syncAllPaths } from './path';
import { listPayouts, listPropAccounts } from './prop';
import { localDay } from '../lib/day';
import {
  BUFFER, CONDITION_KINDS, ITEM_TYPES, balances, canStart, evaluateItem, fundTarget, inPhaseB, isStale, pendingSplits,
  planValid, projectMonths, pruneDue, sixMonthAverage, payoutStreak, unlocksDue, monthOf,
  type Condition, type ConditionKind, type Context, type Fund, type FundMove, type HorizonSettings, type ItemType,
  type ItemView, type PayoutPlan, type SomedayItem, type Split, type ValueRef, type Withdrawal,
} from '../lib/horizons';
import type { PathMeta, StepView } from '../lib/path';

/*
  Path horizons on the database (lib/horizons is the pure side). Everything here is additive: paths, steps and
  prop_payouts are only read. A payout is logged where it always was (Prop → payouts); here it is split into
  funds the first time it is seen paid, with the plan of that day, and the split is never recalculated.
*/

const now = () => new Date().toISOString();
const row = <T,>(r: unknown) => ({ ...(r as object) }) as T;
const rows = <T,>(rs: unknown[]) => rs.map((r) => row<T>(r));

/* ------------------------------------------------------------------ settings */

const LIVING = 'horizons.living_costs', PARENTS = 'horizons.parents_expenses', PRUNE = 'horizons.prune_month';
function setting(key: string): string | null {
  const r = getDb().prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined;
  return r ? r.value : null;
}
function putSetting(key: string, value: string | null) {
  if (value == null) getDb().prepare('DELETE FROM app_settings WHERE key = ?').run(key);
  else getDb().prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}
const num = (v: string | null) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);

export function horizonSettings(): HorizonSettings {
  return { living: num(setting(LIVING)) ?? 0, parents: num(setting(PARENTS)) };
}
export function setHorizonSettings(s: { living?: number | null; parents?: number | null }) {
  const ok = (v: number | null | undefined) => v == null || (Number.isFinite(v) && v >= 0 && v < 1e9);
  if (s.living !== undefined && ok(s.living)) putSetting(LIVING, s.living == null ? '0' : String(s.living));
  if (s.parents !== undefined && ok(s.parents)) putSetting(PARENTS, s.parents == null ? null : String(s.parents));
}

/* ------------------------------------------------------------------ funds and plans */

export function listFunds(): Fund[] {
  return rows<Fund>(getDb().prepare('SELECT id, name, note, position, target, target_ref FROM funds ORDER BY position, created_at').all());
}
export function listMoves(): FundMove[] {
  return rows<FundMove>(getDb().prepare('SELECT * FROM fund_moves ORDER BY date, created_at').all());
}
const parsePlan = (r: Record<string, unknown>): PayoutPlan => ({
  id: r.id as string, created_at: r.created_at as string,
  phase_a: JSON.parse(String(r.phase_a)) as Split, phase_b: JSON.parse(String(r.phase_b)) as Split,
});
export function listPlans(): PayoutPlan[] {
  return (getDb().prepare('SELECT * FROM payout_plans ORDER BY created_at DESC, id DESC').all() as Record<string, unknown>[]).map((r) => parsePlan({ ...r }));
}
export const currentPlan = (): PayoutPlan => listPlans()[0];

/** A new plan version. It applies to payouts split from now on; earlier splits keep the plan they were made with. */
export function savePlan(phase_a: Split, phase_b: Split): { ok: true; plan: PayoutPlan } | { ok: false; error: string } {
  const ids = new Set(listFunds().map((f) => f.id));
  const clean = (s: Split) => Object.fromEntries(Object.entries(s).filter(([k, v]) => ids.has(k) && Number.isFinite(Number(v))).map(([k, v]) => [k, Math.round(Number(v) * 100) / 100]));
  const a = clean(phase_a), b = clean(phase_b);
  if (!planValid(a) || !planValid(b)) return { ok: false, error: 'Each phase has to add up to 100%.' };
  const id = crypto.randomUUID();
  getDb().prepare('INSERT INTO payout_plans (id, phase_a, phase_b, created_at) VALUES (?, ?, ?, ?)').run(id, JSON.stringify(a), JSON.stringify(b), now());
  return { ok: true, plan: currentPlan() };
}

export function setFundTarget(id: string, target: number | null) {
  if (id === BUFFER) return; // the Buffer's target follows the living costs
  if (target != null && !(Number.isFinite(target) && target >= 0)) return;
  getDb().prepare('UPDATE funds SET target = ? WHERE id = ?').run(target, id);
}

/** Money taken out of a fund (still virtual: a note that it was spent). */
export function spend(fundId: string, amount: number, date: string, note: string | null): { ok: boolean; error?: string } {
  if (!listFunds().some((f) => f.id === fundId)) return { ok: false, error: 'No such fund.' };
  if (!(Number.isFinite(amount) && amount > 0)) return { ok: false, error: 'How much?' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: 'Which day?' };
  getDb().prepare('INSERT INTO fund_moves (id, fund_id, date, amount, kind, note) VALUES (?, ?, ?, ?, \'spent\', ?)')
    .run(crypto.randomUUID(), fundId, date, -Math.round(amount * 100) / 100, note?.slice(0, 300) || null);
  return { ok: true };
}
export function deleteMove(id: string) {
  getDb().prepare('DELETE FROM fund_moves WHERE id = ? AND kind <> \'split\'').run(id);
}

/* ------------------------------------------------------------------ payouts */

/** Every payout that reached the trader: paid, at what was received (else amount × the account's split). */
export function withdrawals(): Withdrawal[] {
  const split = new Map(listPropAccounts().map((a) => [a.id, a.payout_split]));
  return listPayouts().filter((p) => p.status === 'paid').map((p) => ({
    id: p.id, date: p.date, account_id: p.account_id,
    amount: Math.round((p.received ?? p.amount * (split.get(p.account_id) ?? 1)) * 100) / 100,
  })).filter((w) => w.amount > 0);
}

/**
 * Brings the funds up to date with Prop: a paid payout with no split gets one (oldest first, the current plan),
 * a split whose payout is gone or no longer paid is taken back. Then unlocks what is now earned. Idempotent.
 */
export function syncHorizons(today = localDay()) {
  const db = getDb();
  const ws = withdrawals();
  const paid = new Set(ws.map((w) => w.id));
  const settings = horizonSettings();
  const buffer = listFunds().find((f) => f.id === BUFFER);
  db.exec('BEGIN');
  try {
    for (const m of listMoves()) if (m.kind === 'split' && m.payout_id && !paid.has(m.payout_id)) db.prepare('DELETE FROM fund_moves WHERE id = ?').run(m.id);
    const plan = currentPlan();
    const put = db.prepare('INSERT INTO fund_moves (id, fund_id, date, amount, kind, payout_id, phase, plan_id) VALUES (?, ?, ?, ?, \'split\', ?, ?, ?)');
    const fresh = pendingSplits(ws, listMoves(), plan, buffer ? fundTarget(buffer, settings) : null);
    // Unlocks latch: once true, an item stays unlocked whatever the numbers do after. Payouts are replayed one
    // at a time, as of their own day, so each one is credited with exactly what it unlocked.
    const paths = syncAllPaths();
    const mark = db.prepare('UPDATE someday_items SET status = \'unlocked\', unlocked_at = ?, unlocked_by = ?, touched_at = ? WHERE id = ? AND status = \'locked\'');
    const unlock = (asOf: string, upTo: Withdrawal[], by: string | null) => {
      const due = unlocksDue(listItems().filter((i) => i.status === 'locked'), listConditions(), context(asOf, upTo, paths));
      // Unlocked by a payout: dated the payout's day (the moment it was earned), not the day the app saw it.
      for (const id of due) mark.run(by ? `${asOf}T12:00:00.000Z` : now(), by, now(), id);
    };
    for (const { payout, lines } of fresh) {
      for (const l of lines) put.run(crypto.randomUUID(), l.fund_id, payout.date, l.amount, payout.id, l.phase, plan.id);
      unlock(payout.date, ws.filter((w) => w.date <= payout.date), payout.id);
    }
    unlock(today, ws, null);
    db.exec('COMMIT');
  } catch (err) { db.exec('ROLLBACK'); throw err; }
}

/* ------------------------------------------------------------------ someday */

export function listItems(): SomedayItem[] {
  return rows<SomedayItem>(getDb().prepare('SELECT * FROM someday_items ORDER BY position, created_at').all());
}
export function listConditions(): Condition[] {
  return rows<Condition>(getDb().prepare('SELECT * FROM someday_conditions ORDER BY item_id, position').all());
}
const getItem = (id: string) => listItems().find((i) => i.id === id) ?? null;

/** Funded accounts active right now. */
const fundedActive = () => listPropAccounts().filter((a) => a.phase === 'funded' && a.status === 'active').length;

function context(today: string, ws: Withdrawal[] = withdrawals(), paths = syncAllPaths()): Context {
  const steps = new Map<string, { title: string; done: boolean }>();
  for (const p of paths) for (const s of p.steps) steps.set(s.id, { title: `${p.path.name} · ${s.title}`, done: s.status === 'done' });
  return {
    today, settings: horizonSettings(), withdrawals: ws, balances: balances(listMoves()), funds: listFunds(),
    fundedActive: fundedActive(), steps, plan: currentPlan(),
    items: new Map(listItems().map((i) => [i.id, i])),
  };
}

export interface ItemInput {
  title?: string; type?: string; why?: string; cost?: number | null; will_not?: string | null; parent_id?: string | null;
}
export interface ConditionInput { kind: string; ref?: string | null; value?: number | null; value_ref?: string | null }

const VALUE_REFS: ValueRef[] = ['cost', 'target', 'living', 'twice_living_and_parents'];
function cleanConditions(cs: unknown): ConditionInput[] {
  if (!Array.isArray(cs)) return [];
  return cs.filter((c): c is ConditionInput => !!c && CONDITION_KINDS.includes((c as ConditionInput).kind as ConditionKind)).slice(0, 12).map((c) => ({
    kind: c.kind,
    ref: typeof c.ref === 'string' && c.ref ? c.ref.slice(0, 80) : null,
    value: c.value != null && Number.isFinite(Number(c.value)) && Number(c.value) >= 0 ? Number(c.value) : null,
    value_ref: VALUE_REFS.includes(c.value_ref as ValueRef) ? c.value_ref! : null,
  }));
}

function writeConditions(itemId: string, cs: ConditionInput[]) {
  const db = getDb();
  const old = new Map(listConditions().filter((c) => c.item_id === itemId && c.kind === 'manual').map((c) => [c.position, c]));
  db.prepare('DELETE FROM someday_conditions WHERE item_id = ?').run(itemId);
  const put = db.prepare('INSERT INTO someday_conditions (id, item_id, position, kind, ref, value, value_ref, manual_done, manual_note, manual_proof, manual_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  cs.forEach((c, i) => {
    const keep = c.kind === 'manual' ? old.get(i) : undefined; // a manual tick survives an edit of the other conditions
    put.run(crypto.randomUUID(), itemId, i, c.kind, c.ref ?? null, c.value ?? null, c.value_ref ?? null,
      keep?.manual_done ?? 0, keep?.manual_note ?? null, keep?.manual_proof ?? null, keep?.manual_at ?? null);
  });
}

export function saveItem(id: string | null, input: ItemInput, conditions?: unknown): { ok: true; id: string } | { ok: false; error: string } {
  const db = getDb();
  const before = id ? getItem(id) : null;
  if (id && !before) return { ok: false, error: 'No such item.' };
  const title = (input.title ?? before?.title ?? '').trim().slice(0, 120);
  if (!title) return { ok: false, error: 'Give it a title.' };
  const type = (ITEM_TYPES as readonly string[]).includes(input.type ?? '') ? input.type as ItemType : before?.type ?? 'life';
  const cost = input.cost === undefined ? before?.cost ?? null : input.cost != null && Number.isFinite(input.cost) && input.cost >= 0 ? input.cost : null;
  const why = (input.why ?? before?.why ?? '').slice(0, 200);
  const will_not = input.will_not === undefined ? before?.will_not ?? null : (input.will_not ?? '').trim().slice(0, 200) || null;
  const parent = input.parent_id === undefined ? before?.parent_id ?? null : input.parent_id && input.parent_id !== id && getItem(input.parent_id) ? input.parent_id : null;
  db.exec('BEGIN');
  try {
    const itemId = id ?? crypto.randomUUID();
    if (before) {
      db.prepare('UPDATE someday_items SET title = ?, type = ?, why = ?, cost = ?, will_not = ?, parent_id = ?, touched_at = ? WHERE id = ?')
        .run(title, type, why, cost, will_not, parent, now(), itemId);
    } else {
      const position = (db.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM someday_items').get() as { p: number }).p;
      db.prepare('INSERT INTO someday_items (id, title, type, why, cost, will_not, parent_id, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(itemId, title, type, why, cost, will_not, parent, position);
    }
    if (conditions !== undefined) writeConditions(itemId, cleanConditions(conditions));
    db.exec('COMMIT');
    return { ok: true, id: itemId };
  } catch (err) { db.exec('ROLLBACK'); throw err; }
}

/** Ticks or unticks a manual condition, with a note and a screenshot as evidence. */
export function setManualCondition(id: string, done: boolean, note: string | null, proof: string | null): { ok: boolean; error?: string } {
  const c = listConditions().find((x) => x.id === id);
  if (!c || c.kind !== 'manual') return { ok: false, error: 'No such condition.' };
  const item = getItem(c.item_id);
  if (item?.status === 'unlocked' && !done) return { ok: false, error: 'It is already unlocked; unlocks stay.' };
  getDb().prepare('UPDATE someday_conditions SET manual_done = ?, manual_note = ?, manual_proof = ?, manual_at = ? WHERE id = ?')
    .run(done ? 1 : 0, note?.slice(0, 500) || null, proof ?? (done ? c.manual_proof : null), done ? now() : null, id);
  getDb().prepare('UPDATE someday_items SET touched_at = ? WHERE id = ?').run(now(), c.item_id);
  return { ok: true };
}

/** Keep (touch), drop (to the archive) or bring back from the archive. */
export function setItemState(id: string, action: 'keep' | 'drop' | 'restore'): void {
  const db = getDb();
  if (action === 'keep') db.prepare('UPDATE someday_items SET touched_at = ? WHERE id = ?').run(now(), id);
  else if (action === 'drop') db.prepare('UPDATE someday_items SET status = \'dropped\', touched_at = ? WHERE id = ? AND status <> \'dropped\'').run(now(), id);
  else db.prepare('UPDATE someday_items SET status = CASE WHEN unlocked_at IS NOT NULL THEN \'unlocked\' ELSE \'locked\' END, touched_at = ? WHERE id = ? AND status = \'dropped\'').run(now(), id);
}

export function reorderItems(ids: string[]) {
  const db = getDb();
  const put = db.prepare('UPDATE someday_items SET position = ? WHERE id = ?');
  db.exec('BEGIN');
  try { ids.forEach((id, i) => put.run(i, id)); db.exec('COMMIT'); } catch (err) { db.exec('ROLLBACK'); throw err; }
}

/** Promote: the item becomes a Next path (empty steps, its why carried over). The item stays where it is. */
export function promote(id: string): { ok: true; path: PathMeta } | { ok: false; error: string } {
  const item = getItem(id);
  if (!item) return { ok: false, error: 'No such item.' };
  if (item.promoted_path_id && getPath(item.promoted_path_id)) return { ok: true, path: getPath(item.promoted_path_id)! };
  const path = createPath({ name: item.title, why: item.why });
  queueNext(path.id);
  getDb().prepare('UPDATE someday_items SET promoted_path_id = ?, touched_at = ? WHERE id = ?').run(path.id, now(), id);
  return { ok: true, path };
}

/* ------------------------------------------------------------------ next */

export interface NextRow { path_id: string; horizon: 'now' | 'next'; position: number; supporting: number; started_at: string | null; created_at: string }
export function horizonRows(): NextRow[] {
  return rows<NextRow>(getDb().prepare('SELECT * FROM path_horizon ORDER BY position, created_at').all());
}
/** Paths waiting on Next. Every other path is on Now, as before. */
export const nextPathIds = (): Set<string> => new Set(horizonRows().filter((r) => r.horizon === 'next').map((r) => r.path_id));

export function queueNext(pathId: string) {
  const p = getPath(pathId);
  if (!p || p.is_primary) return;
  const db = getDb();
  const position = (db.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM path_horizon').get() as { p: number }).p;
  db.prepare(`INSERT INTO path_horizon (path_id, horizon, position) VALUES (?, 'next', ?)
              ON CONFLICT(path_id) DO UPDATE SET horizon = 'next', started_at = NULL, position = excluded.position`).run(pathId, position);
}

/** Whether the main path is finished: it has steps and every one is done. */
export function mainDone(paths = syncAllPaths()): boolean {
  const main = paths.find((p) => p.path.id === primaryPath().id);
  return !!main && main.steps.length > 0 && main.steps.every((s) => s.status === 'done');
}

export function startNext(pathId: string): { ok: boolean; error?: string } {
  const r = horizonRows().find((x) => x.path_id === pathId && x.horizon === 'next');
  if (!r) return { ok: false, error: 'That path is not on Next.' };
  if (!canStart(!!r.supporting, mainDone())) return { ok: false, error: 'The main path comes first. Tag this one Supporting to run it alongside.' };
  getDb().prepare('UPDATE path_horizon SET horizon = \'now\', started_at = ? WHERE path_id = ?').run(now(), pathId);
  return { ok: true };
}
export function setSupporting(pathId: string, on: boolean) {
  getDb().prepare('UPDATE path_horizon SET supporting = ? WHERE path_id = ?').run(on ? 1 : 0, pathId);
}
export function reorderNext(ids: string[]) {
  const db = getDb();
  const put = db.prepare('UPDATE path_horizon SET position = ? WHERE path_id = ?');
  db.exec('BEGIN');
  try { ids.forEach((id, i) => put.run(i, id)); db.exec('COMMIT'); } catch (err) { db.exec('ROLLBACK'); throw err; }
}
/** Back to Now without starting: the row goes, so the path is exactly as it was before it was queued. */
export function unqueue(pathId: string) {
  getDb().prepare('DELETE FROM path_horizon WHERE path_id = ? AND horizon = \'next\'').run(pathId);
}

/* ------------------------------------------------------------------ prune */

export const pruneIsDue = (today = localDay()) => pruneDue(setting(PRUNE), today);
export const markPruned = (today = localDay()) => putSetting(PRUNE, monthOf(today));

/* ------------------------------------------------------------------ the page */

export interface FundView extends Fund { balance: number; target_now: number | null; share: number; monthsToGo: number | null }
export interface PayoutView { id: string; date: string; amount: number; account: string; note: string | null; lines: { fund_id: string; amount: number; phase: 'A' | 'B' | null }[]; unlocked: string[] }
export interface ItemCard extends SomedayItem { view: ItemView; raw: Condition[]; stale: boolean; promoted_name: string | null }
export interface Trophy { at: string; kind: 'step' | 'item' | 'payout'; title: string; detail: string | null; quote: string | null; proof: string | null }

export function horizonsSummary(today = localDay()) {
  syncHorizons(today);
  const paths = syncAllPaths();
  const ws = withdrawals();
  const ctx = context(today, ws, paths);
  const funds = listFunds();
  const moves = listMoves();
  const bufferTarget = fundTarget(funds.find((f) => f.id === BUFFER) ?? { target: null, target_ref: null }, ctx.settings);
  const phaseB = inPhaseB(ctx.balances[BUFFER] ?? 0, bufferTarget);
  const plan = currentPlan();
  const fundViews: FundView[] = funds.map((f) => {
    const t = fundTarget(f, ctx.settings);
    const bal = ctx.balances[f.id] ?? 0;
    return { ...f, balance: bal, target_now: t, share: (phaseB ? plan.phase_b : plan.phase_a)[f.id] ?? 0, monthsToGo: t != null ? projectMonths(t - bal, f.id, ctx) : null };
  });

  const items = listItems();
  const conds = listConditions();
  const pathName = new Map(listPaths().map((p) => [p.id, p.name]));
  const cards: ItemCard[] = items.map((i) => ({
    ...i, view: evaluateItem(i, conds.filter((c) => c.item_id === i.id), ctx), raw: conds.filter((c) => c.item_id === i.id), stale: isStale(i, today),
    promoted_name: i.promoted_path_id ? pathName.get(i.promoted_path_id) ?? null : null,
  }));

  const accounts = new Map(listPropAccounts().map((a) => [a.id, a.label || `${a.firm} ${a.plan}`.trim()]));
  const notes = new Map(listPayouts().map((p) => [p.id, p.note]));
  const payouts: PayoutView[] = [...ws].sort((a, b) => b.date.localeCompare(a.date)).map((w) => ({
    id: w.id, date: w.date, amount: w.amount, account: accounts.get(w.account_id) ?? '', note: notes.get(w.id) ?? null,
    lines: moves.filter((m) => m.payout_id === w.id).map((m) => ({ fund_id: m.fund_id, amount: m.amount, phase: m.phase })),
    unlocked: items.filter((i) => i.unlocked_by === w.id).map((i) => i.title),
  }));

  const hRows = horizonRows();
  const next = hRows.filter((r) => r.horizon === 'next').map((r) => {
    const p = paths.find((x) => x.path.id === r.path_id);
    return p ? { ...r, name: p.path.name, why: p.path.why, steps: p.steps.length } : null;
  }).filter((x): x is NonNullable<typeof x> => !!x);

  return {
    today,
    settings: ctx.settings,
    plan, plans: listPlans().length,
    phase: phaseB ? 'B' as const : 'A' as const,
    bufferTarget,
    funds: fundViews,
    moves: moves.filter((m) => m.kind !== 'split').reverse(),
    payouts,
    payoutCount: ws.length,
    average: sixMonthAverage(ws, today),
    streak: payoutStreak(ws, today),
    fundedActive: ctx.fundedActive,
    items: cards,
    next,
    mainDone: mainDone(paths),
    pruneDue: pruneIsDue(today) && cards.some((c) => c.status === 'locked'),
    trophies: trophies(paths, cards, payouts),
    steps: paths.flatMap((p) => p.steps.map((s) => ({ id: s.id, title: `${p.path.name} · ${s.title}` }))),
    /** Paths on Now that could be queued (never the main one). */
    queueable: paths.filter((p) => !p.path.is_primary && !hRows.some((r) => r.path_id === p.path.id && r.horizon === 'next')).map((p) => ({ id: p.path.id, name: p.path.name })),
    /** Accounts a payout can be logged on (Prop, read-only here): funded ones first. */
    accounts: listPropAccounts().filter((a) => a.status === 'active' || a.phase === 'funded')
      .sort((a, b) => Number(b.phase === 'funded') - Number(a.phase === 'funded'))
      .map((a) => ({ id: a.id, name: accounts.get(a.id) ?? a.id, funded: a.phase === 'funded', split: a.payout_split })),
  };
}
export type HorizonsSummary = ReturnType<typeof horizonsSummary>;

/** Everything earned, newest first: steps done, items unlocked, payouts received. Read-only. */
function trophies(paths: { path: PathMeta; steps: StepView[] }[], items: ItemCard[], payouts: PayoutView[]): Trophy[] {
  const out: Trophy[] = [];
  for (const p of paths) for (const s of p.steps) if (s.status === 'done' && s.completed_at) {
    out.push({ at: s.completed_at, kind: 'step', title: s.title, detail: p.path.name, quote: s.done_note ?? null, proof: null });
  }
  for (const i of items) if (i.unlocked_at) {
    const manual = i.view.conditions.length ? listConditions().find((c) => c.item_id === i.id && c.kind === 'manual' && c.manual_done) : undefined;
    out.push({ at: i.unlocked_at, kind: 'item', title: i.title, detail: i.view.conditions.map((c) => c.label).join(' · ') || null, quote: manual?.manual_note || i.why || null, proof: manual?.manual_proof ?? null });
  }
  for (const p of payouts) out.push({ at: p.date, kind: 'payout', title: `Payout · $${p.amount.toLocaleString('en-US')}`, detail: p.account || null, quote: p.note, proof: null });
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

/* ------------------------------------------------------------------ export */

const TABLES = ['path_horizon', 'someday_items', 'someday_conditions', 'funds', 'fund_moves', 'payout_plans'] as const;
const SEEDED = new Set<string>(['someday_items', 'someday_conditions', 'funds', 'payout_plans']);

export function exportHorizons() {
  const db = getDb();
  const out: Record<string, unknown> = {};
  for (const t of TABLES) out[t] = rows(db.prepare(`SELECT * FROM ${t}`).all());
  return out;
}

/** Settings (living costs, parents' expenses) travel with app_settings in the raw tables. Adds the backup's rows; seeded rows are replaced by the backup's own; bad rows are skipped. */
export function restoreHorizons(body: Record<string, unknown>): number {
  const db = getDb();
  let n = 0;
  for (const t of TABLES) {
    const list = body[t];
    if (!Array.isArray(list)) continue;
    const cols = (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
    // The seeded rows (funds, the first plan, the three items) take the backup's version; the rest only add.
    const verb = SEEDED.has(t) ? 'INSERT OR REPLACE' : 'INSERT OR IGNORE';
    const put = db.prepare(`${verb} INTO ${t} (${cols.join(', ')}) VALUES (${cols.map((c) => `@${c}`).join(', ')})`);
    const split = t === 'fund_moves' ? new Set(listMoves().filter((m) => m.kind === 'split').map((m) => m.payout_id)) : null;
    for (const r of list as Record<string, unknown>[]) {
      if (!r || typeof r !== 'object') continue;
      if (split && r.kind === 'split' && split.has(r.payout_id as string)) continue; // that payout is split here already
      try { n += Number(put.run(Object.fromEntries(cols.map((c) => [c, (r[c] ?? null) as never]))).changes); } catch { /* a bad row is skipped */ }
    }
  }
  return n;
}
