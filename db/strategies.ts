import 'server-only';
import crypto from 'node:crypto';
import { getDb } from './index';
import { getRubric, listRubrics } from './rubrics';
import { deleteScreenshot } from './screenshots';
import { listTrades, screenshotStillUsed } from './trades';
import { setupName } from '../lib/decision';
import { isTaken } from '../lib/domain';
import {
  SIGNATURE, progress, readDoc, readStatus, strategyResults, strategyTrades,
  type ExampleKind, type Strategy, type StrategyDoc, type StrategyShot, type StrategyStatus, type WorldResult,
} from '../lib/strategy';
import type { RubricDefinition } from '../lib/customRubric';
import type { Trade } from '../lib/types';

/** Strategies (061): the page, its charts, and which trades are its own. The reading is lib/strategy. */

type Row = Omit<Strategy, 'doc'> & { doc: string };
const hydrate = (r: Row): Strategy => {
  let raw: unknown = null;
  try { raw = JSON.parse(r.doc); } catch { /* an unreadable page opens empty */ }
  return { ...r, status: readStatus(r.status), doc: readDoc(raw) };
};
const text = (v: unknown, n: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');

export function getStrategy(id: string): Strategy | null {
  const r = getDb().prepare('SELECT * FROM strategies WHERE id = ?').get(id) as unknown as Row | undefined;
  return r ? hydrate(r) : null;
}
const allStrategies = (): Strategy[] => (getDb().prepare('SELECT * FROM strategies ORDER BY created_at, id').all() as unknown as Row[]).map(hydrate);
const shotsOf = (id: string): StrategyShot[] => (getDb().prepare('SELECT * FROM strategy_shots WHERE strategy_id = ? ORDER BY created_at, rowid').all(id) as unknown as StrategyShot[]).map((s) => ({ ...s }));
const links = (): Map<string, string> => new Map((getDb().prepare('SELECT trade_id, strategy_id FROM strategy_trades').all() as Array<{ trade_id: string; strategy_id: string }>).map((r) => [r.trade_id, r.strategy_id]));

/** The rubric it names, if it still exists. Its latest revision is the one its results are read at. */
export interface StrategyRubric { id: string; name: string; revision: number | null; description: string; trades: number;
  /** What it asks. Null: Signature Grade, which is not made of steps you edit. */
  definition: RubricDefinition | null; archived: boolean }
function rubricOf(s: Strategy): StrategyRubric | null {
  if (!s.rubric_id) return null;
  if (s.rubric_id === SIGNATURE) return { id: SIGNATURE, name: 'Signature Grade', revision: null, description: '', trades: 0, definition: null, archived: false };
  const r = getRubric(s.rubric_id);
  return r ? { id: r.id, name: r.name, revision: r.revision, description: r.description, trades: r.trades ?? 0, definition: r.definition, archived: r.archived_at != null } : null;
}

export interface StrategyCard { color: string | null; id: string; name: string; summary: string; status: StrategyStatus; cover: string | null; progress: { done: number; of: number }; rubric: string | null; sample: number | null; results: { backtest: WorldResult; real: WorldResult } }
export function strategyCards(): StrategyCard[] {
  const trades = listTrades(); const byHand = links();
  return allStrategies().map((s) => {
    const shots = shotsOf(s.id); const rubric = rubricOf(s);
    return {
      id: s.id, name: s.name, summary: s.summary, status: s.status,
      color: s.doc.look.color,
      cover: (shots.find((x) => x.id === s.doc.look.cover) ?? shots.find((x) => x.place === 'idea') ?? shots.find((x) => x.kind === 'textbook') ?? shots[0])?.path ?? null,
      progress: progress(s.doc, shots), rubric: rubric?.name ?? null, sample: s.doc.test.sample,
      results: strategyResults(strategyTrades(trades, { id: s.id, rubric_id: rubric?.id ?? null }, byHand, rubric?.revision ?? null).trades),
    };
  });
}

/** One trade in a list on the page. */
export interface StrategyTradeRow { id: string; date: string; label: string; account: string; outcome: string; r: number | null; grade: string | null; shot: string | null; byHand: boolean }
const row = (t: Trade, byHand: boolean): StrategyTradeRow => ({
  id: t.id, date: t.date, label: `${setupName(t)} ${t.direction}`, account: t.account, outcome: t.status === 'Settled' || !isTaken(t.outcome) ? t.outcome : t.status, r: t.r_multiple ?? null,
  grade: t.grade_letter ?? null, shot: t.screenshot_path || null, byHand,
});
export interface StrategyPage {
  strategy: Strategy; shots: StrategyShot[]; rubric: StrategyRubric | null; older: number;
  /** Rubrics it can be graded on: yours not taken by another strategy, and Signature Grade when free. */
  rubrics: Array<{ id: string; name: string }>;
  results: { backtest: WorldResult; real: WorldResult }; trades: StrategyTradeRow[];
  /** Recent trades on no strategy, to put here by hand. */
  loose: StrategyTradeRow[];
}
export function strategyPage(id: string): StrategyPage | null {
  const s = getStrategy(id);
  if (!s) return null;
  const trades = listTrades(); const byHand = links(); const rubric = rubricOf(s);
  const mine = strategyTrades(trades, { id: s.id, rubric_id: rubric?.id ?? null }, byHand, rubric?.revision ?? null);
  const others = allStrategies().filter((x) => x.id !== s.id);
  const taken = new Set(others.map((x) => x.rubric_id).filter(Boolean));
  const here = new Set(mine.trades.map((t) => t.id));
  const newest = (a: Trade, b: Trade) => b.date.localeCompare(a.date);
  return {
    strategy: s, shots: shotsOf(id), rubric, older: mine.older,
    rubrics: [{ id: SIGNATURE, name: 'Signature Grade' }, ...listRubrics({ archived: true }).filter((r) => !r.archived_at || r.id === rubric?.id).map((r) => ({ id: r.id, name: r.name }))].filter((r) => !taken.has(r.id)),
    results: strategyResults(mine.trades),
    trades: [...mine.trades].sort(newest).map((t) => row(t, byHand.get(t.id) === s.id)),
    loose: trades.filter((t) => !t.deleted_at && !here.has(t.id) && !byHand.has(t.id) && isTaken(t.outcome) && !(t.rubric_id && taken.has(t.rubric_id))).sort(newest).slice(0, 60).map((t) => row(t, false)),
  };
}

type Out<T> = { ok: true; value: T } | { ok: false; error: string };
const touch = (id: string) => getDb().prepare(`UPDATE strategies SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).run(id);

export function createStrategy(raw: { name?: unknown; summary?: unknown; doc?: unknown }): Strategy {
  const id = crypto.randomUUID();
  getDb().prepare('INSERT INTO strategies (id, name, summary, doc) VALUES (?, ?, ?, ?)').run(id, text(raw.name, 80) || 'New strategy', text(raw.summary, 300), JSON.stringify(readDoc(raw.doc)));
  return getStrategy(id)!;
}

/** The same page to change: its words, layout and charts. Not its trades, its rubric (one strategy each) or its status. */
export function duplicateStrategy(id: string): Strategy | null {
  const s = getStrategy(id);
  if (!s) return null;
  const db = getDb(); const copy = crypto.randomUUID();
  let cover: string | null = null;
  db.exec('SAVEPOINT copy_strategy');
  try {
    db.prepare('INSERT INTO strategies (id, name, summary, doc) VALUES (?, ?, ?, ?)').run(copy, `${s.name.slice(0, 75)} copy`, s.summary, JSON.stringify(s.doc));
    // The files are shared: one is deleted with the last page or trade that shows it.
    for (const x of shotsOf(id)) { const made = addStrategyShot(copy, x.place, x.path, x.kind, x.caption); if (x.id === s.doc.look.cover) cover = made.id; }
    db.prepare('UPDATE strategies SET doc = ? WHERE id = ?').run(JSON.stringify({ ...s.doc, look: { ...s.doc.look, cover } }), copy);
    db.exec('RELEASE copy_strategy');
  } catch (e) { db.exec('ROLLBACK TO copy_strategy; RELEASE copy_strategy'); throw e; }
  return getStrategy(copy);
}

/** Only what was sent changes: the page saves its words, the header its status and rubric. */
export function updateStrategy(id: string, raw: Record<string, unknown>): Out<Strategy> {
  const s = getStrategy(id);
  if (!s) return { ok: false, error: 'No such strategy.' };
  let rubric = s.rubric_id;
  if ('rubric_id' in raw) {
    rubric = typeof raw.rubric_id === 'string' && raw.rubric_id ? raw.rubric_id : null;
    if (rubric && rubric !== SIGNATURE && !getRubric(rubric)) return { ok: false, error: 'No such rubric.' };
    // One strategy per rubric: a trade graded on it has to belong to one of them.
    const other = rubric ? allStrategies().find((x) => x.id !== id && x.rubric_id === rubric) : null;
    if (other) return { ok: false, error: `${other.name} is already graded on that rubric. A trade belongs to one strategy.` };
  }
  const next: { name: string; summary: string; status: StrategyStatus; doc: StrategyDoc } = {
    name: 'name' in raw ? text(raw.name, 80) || s.name : s.name, summary: 'summary' in raw ? text(raw.summary, 300) : s.summary,
    status: 'status' in raw ? readStatus(raw.status) : s.status, doc: 'doc' in raw ? readDoc(raw.doc) : s.doc,
  };
  getDb().prepare('UPDATE strategies SET name = ?, summary = ?, status = ?, doc = ?, rubric_id = ? WHERE id = ?').run(next.name, next.summary, next.status, JSON.stringify(next.doc), rubric, id);
  touch(id);
  return { ok: true, value: getStrategy(id)! };
}

/** The page and its charts go; its trades stay in the journal. A chart a trade also shows is kept. */
export function deleteStrategy(id: string): boolean {
  const files = [...new Set(shotsOf(id).map((s) => s.path))];
  const gone = getDb().prepare('DELETE FROM strategies WHERE id = ?').run(id).changes > 0;
  if (gone) for (const f of files) if (!screenshotStillUsed(f)) deleteScreenshot(f);
  return gone;
}

export function addStrategyShot(id: string, place: string, path: string, kind: ExampleKind | null = null, caption = ''): StrategyShot {
  const shot = crypto.randomUUID();
  getDb().prepare('INSERT INTO strategy_shots (id, strategy_id, place, path, caption, kind) VALUES (?, ?, ?, ?, ?, ?)').run(shot, id, place, path, caption.slice(0, 300), kind);
  touch(id);
  return shotsOf(id).find((s) => s.id === shot)!;
}
export function editStrategyShot(id: string, shot: string, p: { caption?: unknown; kind?: unknown }): StrategyShot | null {
  const s = shotsOf(id).find((x) => x.id === shot);
  if (!s) return null;
  const kind = p.kind === undefined ? s.kind : p.kind === 'textbook' || p.kind === 'failed' ? p.kind : null;
  getDb().prepare('UPDATE strategy_shots SET caption = ?, kind = ? WHERE id = ?').run(typeof p.caption === 'string' ? p.caption.slice(0, 300) : s.caption, kind, shot);
  return shotsOf(id).find((x) => x.id === shot) ?? null;
}
export function removeStrategyShot(id: string, shot: string): boolean {
  const s = shotsOf(id).find((x) => x.id === shot);
  if (!s) return false;
  getDb().prepare('DELETE FROM strategy_shots WHERE id = ?').run(shot);
  if (!screenshotStillUsed(s.path)) deleteScreenshot(s.path);
  return true;
}

/** By hand: a trade is put on this strategy (moving it from another), or taken off. */
export function linkTrade(id: string, tradeId: string, on: boolean): Out<true> {
  if (!getStrategy(id)) return { ok: false, error: 'No such strategy.' };
  if (!on) { getDb().prepare('DELETE FROM strategy_trades WHERE trade_id = ? AND strategy_id = ?').run(tradeId, id); return { ok: true, value: true }; }
  if (getDb().prepare('SELECT 1 FROM trades WHERE id = ? AND deleted_at IS NULL').get(tradeId) === undefined) return { ok: false, error: 'No such trade.' };
  getDb().prepare('INSERT INTO strategy_trades (trade_id, strategy_id) VALUES (?, ?) ON CONFLICT(trade_id) DO UPDATE SET strategy_id = excluded.strategy_id').run(tradeId, id);
  return { ok: true, value: true };
}
