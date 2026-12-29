import 'server-only';
import crypto from 'node:crypto';
import { getDb } from './index';
import { barsTradingDays, readTradingDay, rolledDay } from './marketBars';
import { earlierThan, historyFor, pickDay, sessionWindow, type Order } from '../lib/bars/sim';
import { nyWallToUtc, packBars, TIMEFRAMES, type Bar, type Timeframe } from '../lib/bars/bars';
import { getReplayDay, lockReplayDay } from './replay';
type ReplayDayRow = NonNullable<ReturnType<typeof getReplayDay>>;
import { lockMissing, parseContext, parseScenarios, type ReplayContext, type ReplayScenarios } from '../lib/replay';

/*
  Replay sessions (057). A session is a trading day replayed blind: the day is stored, but nothing sent to
  the Replay screen names it until the session has ended — the client gets "Session #37" and the bars.
  (The bars carry their real times; the screen formats them without a date. Hiding it from someone reading
  the network tab of their own app isn't the point: not seeing it while deciding is.)
*/

interface Row { id: string; number: number; day: string; plan: string | null; cursor: number | null; tf: string; drawings: string | null; replay_day_id: string | null; ended_at: string | null; created_at: string }

/** The session's replay day (048) as the Replay may see it while it runs: the plan, never the date. */
export interface BlindDay { id: string; sequence: number; context: ReplayContext; scenarios: ReplayScenarios; closed: boolean }

/** The trade that is on: its id and order. Where it stands follows from the bars (lib/bars/sim positionAt). */
export interface HeldOrder { tradeId: string; order: Order }

export interface SessionView {
  id: string;
  number: number;
  plan: Record<string, unknown> | null;
  cursor: number;
  tf: Timeframe;
  drawings: unknown[];
  ended: boolean;
  /** Only once the session has ended. */
  day: string | null;
  /** The plan, locked with the existing builder as a replay day; null until it is. */
  replayDay: BlindDay | null;
  /** The order placed and not yet closed, so leaving mid-trade loses nothing. */
  held: HeldOrder | null;
  /** When the session opens (07:00 New York) and ends (17:00 New York), UTC ms. */
  open: number;
  end: number;
}

const parse = <T,>(s: string | null, fallback: T): T => { try { return s ? JSON.parse(s) as T : fallback; } catch { return fallback; } };

function view(r: Row): SessionView {
  const w = sessionWindow(r.day);
  const { held, ...plan } = parse<Record<string, unknown>>(r.plan, {});
  return {
    id: r.id, number: r.number, plan: Object.keys(plan).length ? plan : null, held: r.ended_at ? null : heldOf(held), cursor: r.cursor ?? w.open,
    tf: (TIMEFRAMES as readonly string[]).includes(r.tf) ? r.tf as Timeframe : '5m',
    drawings: parse(r.drawings, [] as unknown[]), ended: r.ended_at != null,
    day: r.ended_at ? r.day : null, open: w.open, end: w.end,
    replayDay: blindDay(r.replay_day_id),
  };
}

/** The held order as kept beside the plan, or null when it isn't one. */
function heldOf(v: unknown): HeldOrder | null {
  const h = v as HeldOrder | null | undefined;
  const o = h?.order;
  const ok = typeof h?.tradeId === 'string' && o && (o.side === 'Long' || o.side === 'Short') && (o.type === 'market_close' || o.type === 'limit_click')
    && [o.entry, o.stop, o.target, o.placedAt].every(Number.isFinite);
  return ok ? { tradeId: h!.tradeId, order: { side: o.side, type: o.type, entry: o.entry, stop: o.stop, target: o.target, placedAt: o.placedAt } } : null;
}

function blindDay(id: string | null): BlindDay | null {
  const d = id ? getReplayDay(id) : null;
  return d ? { id: d.id, sequence: d.sequence, context: d.context, scenarios: d.scenarios, closed: d.closed_at != null } : null;
}

/**
 * Before Play: the plan from the existing builder, locked as a normal replay day dated with the session's day
 * (server-side; the screen never sees it). The usual rule holds: an open replay day must be closed first.
 */
export function lockSessionPlan(id: string, body: { context?: unknown; scenarios?: unknown }): { ok: true; session: SessionView } | { ok: false; why: string } {
  const r = row(id);
  if (!r) return { ok: false, why: 'No such session.' };
  if (r.ended_at) return { ok: false, why: 'The session has ended.' };
  if (r.replay_day_id) return { ok: false, why: 'This session is already planned.' };
  const context = parseContext(body.context);
  const scenarios = parseScenarios(body.scenarios, context);
  const missing = lockMissing(context, scenarios);
  if (missing.length) return { ok: false, why: `Still to tap: ${missing.join(', ')}.` };
  let dayId: string;
  try { dayId = lockReplayDay({ replay_date: r.day, instrument: 'NAS100', context, scenarios }).id; }
  catch (e) { return { ok: false, why: (e as Error).message }; }
  getDb().prepare('UPDATE bar_sessions SET replay_day_id = ?, plan = ? WHERE id = ?').run(dayId, JSON.stringify({ context, scenarios }), id);
  return { ok: true, session: getSession(id)! };
}

const row = (id: string) => {
  const r = getDb().prepare('SELECT * FROM bar_sessions WHERE id = ?').get(id) as Row | undefined;
  return r ? { ...r } : null;
};

/** An ended session as the Replay's own page lists it. */
export interface PastSession { id: string; number: number; day: string; decisions: number; taken: number; r: number; owed: number; dayOpen: boolean }

/** The last sessions played, newest first: what they came to, and what is still to write or close. */
export function pastSessions(limit = 5): PastSession[] {
  const rows = getDb().prepare('SELECT * FROM bar_sessions WHERE ended_at IS NOT NULL ORDER BY number DESC LIMIT ?').all(limit) as unknown as Row[];
  return rows.map((r) => {
    const trades = sessionTrades(r.id);
    const taken = trades.filter((t) => t.decision === 'take');
    const d = r.replay_day_id ? getReplayDay(r.replay_day_id) : null;
    return { id: r.id, number: r.number, day: r.day, decisions: trades.length, taken: taken.length, r: Math.round(taken.reduce((x, t) => x + (t.r ?? 0), 0) * 100) / 100,
      owed: trades.filter((t) => !t.outcomeWritten).length, dayOpen: d != null && d.closed_at == null };
  });
}

/** The session left open, if any, and how many there have been. */
export function sessionsOverview(): { open: SessionView | null; played: number; playable: number; past: PastSession[] } {
  const db = getDb();
  const open = db.prepare('SELECT * FROM bar_sessions WHERE ended_at IS NULL ORDER BY created_at DESC LIMIT 1').get() as Row | undefined;
  const played = (db.prepare('SELECT count(*) AS n FROM bar_sessions').get() as { n: number }).n;
  const days = barsTradingDays();
  return { open: open ? view({ ...open }) : null, played, playable: Math.max(0, days.length - 10), past: pastSessions() };
}

/** Is a day whole enough to play: most of the New York session's minutes there (a feed gap or an early close isn't). */
function wholeDay(day: string): boolean {
  const from = nyWallToUtc(day, 9.5), to = nyWallToUtc(day, 16);
  return readTradingDay(day, '1m').bars.filter((b) => b.t >= from && b.t < to).length >= 350;
}

/** A new blind session on a day not yet played (random among the whole ones). Null when there isn't enough data. */
export function startSession(rand: () => number = Math.random): SessionView | null {
  const db = getDb();
  const played = (db.prepare('SELECT day FROM bar_sessions').all() as Array<{ day: string }>).map((r) => r.day);
  const days = barsTradingDays();
  const dealt = pickDay(days, played, rand);
  if (!dealt) return null;
  // A day with a hole in it is passed over; if a good while finds none whole, the first one dealt is played.
  let day = dealt;
  const skipped = [...played];
  for (let i = 0; i < 12 && !wholeDay(day); i++) {
    skipped.push(day);
    const next = pickDay(days, skipped, rand);
    if (!next || skipped.includes(next)) { day = dealt; break; }
    day = i === 11 ? dealt : next;
  }
  const number = ((db.prepare('SELECT max(number) AS n FROM bar_sessions').get() as { n: number | null }).n ?? 0) + 1;
  const id = crypto.randomUUID();
  db.prepare('INSERT INTO bar_sessions (id, number, day, cursor) VALUES (?, ?, ?, ?)').run(id, number, day, sessionWindow(day).open);
  return view(row(id)!);
}

export function getSession(id: string): SessionView | null {
  const r = row(id);
  return r ? view(r) : null;
}

/**
 * The 1-minute bars a session plays: its ten history days, then the session day to 17:00 New York.
 * Padding left out.
 */
export function sessionBars(id: string): Bar[] | null {
  const r = row(id);
  if (!r) return null;
  const days = barsTradingDays();
  const out: Bar[] = [];
  for (const d of [...historyFor(days, r.day), r.day]) out.push(...readTradingDay(d, '1m').bars);
  return out;
}

/** The days loaded before those ten, as 5-minute bars, packed: a year is some 68,000 of them. */
export function olderBars(id: string): number[] | null {
  const r = row(id);
  return r ? barsBefore(r.day) : null;
}
export const barsBefore = (day: string): number[] => earlierThan(barsTradingDays(), day).flatMap((d) => packBars(rolledDay(d)));

/** Saves what the screen changes: the plan, the cursor (never backwards), the timeframe, the drawings. */
export function saveSession(id: string, p: { plan?: unknown; cursor?: unknown; tf?: unknown; drawings?: unknown; held?: unknown }): SessionView | null {
  const r = row(id);
  if (!r || r.ended_at) return r ? view(r) : null;
  const db = getDb();
  if (p.plan !== undefined && p.plan !== null && typeof p.plan === 'object') db.prepare('UPDATE bar_sessions SET plan = ? WHERE id = ?').run(JSON.stringify(p.plan), id);
  if (typeof p.cursor === 'number' && Number.isFinite(p.cursor)) {
    const w = sessionWindow(r.day);
    const next = Math.min(w.end, Math.max(r.cursor ?? w.open, Math.round(p.cursor)));
    db.prepare('UPDATE bar_sessions SET cursor = ? WHERE id = ?').run(next, id);
  }
  if (p.held !== undefined) {
    const { plan: now } = db.prepare('SELECT plan FROM bar_sessions WHERE id = ?').get(id) as { plan: string | null };
    const { held: _was, ...plan } = parse<Record<string, unknown>>(now, {});
    const held = heldOf(p.held);
    db.prepare('UPDATE bar_sessions SET plan = ? WHERE id = ?').run(JSON.stringify(held ? { ...plan, held } : plan), id);
  }
  if (typeof p.tf === 'string' && (TIMEFRAMES as readonly string[]).includes(p.tf)) db.prepare('UPDATE bar_sessions SET tf = ? WHERE id = ?').run(p.tf, id);
  if (Array.isArray(p.drawings)) db.prepare('UPDATE bar_sessions SET drawings = ? WHERE id = ?').run(JSON.stringify(p.drawings.slice(0, 200)), id);
  return view(row(id)!);
}

export interface SessionTrade { id: string; decision: string | null; direction: string; r: number | null; exitReason: string | null; outcomeWritten: boolean; date: string; plan_scenario: string | null }

export function sessionTrades(id: string): SessionTrade[] {
  return (getDb().prepare(`SELECT id, decision, direction, r_multiple, exit_reason, outcome_at, date, plan_scenario FROM trades
    WHERE bar_session_id = ? AND deleted_at IS NULL ORDER BY date`).all(id) as Array<Record<string, unknown>>).map((t) => ({
    id: String(t.id), decision: (t.decision as string) ?? null, direction: String(t.direction), r: (t.r_multiple as number) ?? null,
    exitReason: (t.exit_reason as string) ?? null, outcomeWritten: t.outcome_at != null, date: String(t.date),
    plan_scenario: (t.plan_scenario as string) ?? null,
  }));
}

/** Ends a session: from now on its day is shown. */
export function endSession(id: string): { session: SessionView; trades: SessionTrade[]; replayDay: ReplayDayRow | null } | null {
  const r = row(id);
  if (!r) return null;
  if (!r.ended_at) getDb().prepare("UPDATE bar_sessions SET ended_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(id);
  // Only now may the screen see the replay day whole (its date), for the existing "close the day" step.
  return { session: view(row(id)!), trades: sessionTrades(id), replayDay: endedReplayDay(id) };
}

/** The session's replay day in full (with its date), only once the session has ended. */
export function endedReplayDay(id: string): ReplayDayRow | null {
  const r = row(id);
  return r?.ended_at && r.replay_day_id ? getReplayDay(r.replay_day_id) : null;
}

/** Links a trade saved by Step 1 to its session, with how it entered. */
export function linkTrade(tradeId: string, sessionId: string, entryType: string | null): boolean {
  const ok = entryType == null || entryType === 'market_close' || entryType === 'limit_click';
  if (!ok || !row(sessionId)) return false;
  const res = getDb().prepare('UPDATE trades SET bar_session_id = ?, entry_type = ? WHERE id = ? AND bar_session_id IS NULL').run(sessionId, entryType, tradeId);
  return res.changes === 1;
}

export interface Fill {
  entry: number; stop: number; target: number;
  /** Wall-clock times on the trader's clock, 'HH:mm:ss'. */
  entryTime: string; exitTime: string;
  exit: number; r: number;
  exitReason: 'TP' | 'SL' | 'Time' | null;
  mfePoints: number; maePoints: number; mfeR: number; maeR: number; reached1R: boolean; maxR: number;
}

/**
 * What the replay saw happen to a trade taken in it: the prices placed by clicks (rule 2 allows them — they
 * aren't typed), the fill, the exit, the R, and MFE/MAE in the new columns. Step 2 then reads the R and the
 * exit from the trade as it would from any other; the outcome itself is still Step 2's to write.
 */
export function recordFill(tradeId: string, sessionId: string, f: Fill): boolean {
  const nums = [f.entry, f.stop, f.target, f.exit, f.r, f.mfePoints, f.maePoints, f.mfeR, f.maeR, f.maxR];
  if (!nums.every(Number.isFinite)) return false;
  const time = /^\d{2}:\d{2}(:\d{2})?$/;
  if (!time.test(f.entryTime) || !time.test(f.exitTime)) return false;
  const res = getDb().prepare(`UPDATE trades SET
      entry_price = ?, stop_loss = ?, take_profit = ?, exit_price = ?, entry_time = ?, exit_time = ?,
      r_multiple = ?, exit_reason = COALESCE(?, exit_reason),
      bar_mfe_points = ?, bar_mae_points = ?, bar_mfe_r = ?, bar_mae_r = ?, bar_reached_1r = ?, bar_max_r = ?, bar_measure = 'replay'
    WHERE id = ? AND bar_session_id = ? AND deleted_at IS NULL`).run(
    f.entry, f.stop, f.target, f.exit, f.entryTime, f.exitTime, f.r, f.exitReason,
    f.mfePoints, f.maePoints, f.mfeR, f.maeR, f.reached1R ? 1 : 0, f.maxR, tradeId, sessionId);
  return res.changes === 1;
}

/** The bar-measured MFE/MAE of a trade (the new columns), or null. */
export function barMeasure(tradeId: string) {
  const r = getDb().prepare(`SELECT bar_session_id, entry_type, bar_mfe_points, bar_mae_points, bar_mfe_r, bar_mae_r, bar_reached_1r, bar_max_r, bar_measure
    FROM trades WHERE id = ?`).get(tradeId) as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    sessionId: (r.bar_session_id as string) ?? null, entryType: (r.entry_type as string) ?? null,
    measure: (r.bar_measure as 'replay' | 'approx' | null) ?? null,
    mfePoints: (r.bar_mfe_points as number) ?? null, maePoints: (r.bar_mae_points as number) ?? null,
    mfeR: (r.bar_mfe_r as number) ?? null, maeR: (r.bar_mae_r as number) ?? null,
    reached1R: r.bar_reached_1r == null ? null : r.bar_reached_1r === 1, maxR: (r.bar_max_r as number) ?? null,
  };
}

/** Stores an approximate measure for a trade that wasn't replayed (never overwrites a replay's exact one). */
export function storeApprox(tradeId: string, m: { mfePoints: number; maePoints: number; mfeR: number; maeR: number; reached1R: boolean; maxR: number }): boolean {
  const res = getDb().prepare(`UPDATE trades SET bar_mfe_points = ?, bar_mae_points = ?, bar_mfe_r = ?, bar_mae_r = ?, bar_reached_1r = ?, bar_max_r = ?, bar_measure = 'approx'
    WHERE id = ? AND (bar_measure IS NULL OR bar_measure = 'approx')`).run(m.mfePoints, m.maePoints, m.mfeR, m.maeR, m.reached1R ? 1 : 0, m.maxR, tradeId);
  return res.changes === 1;
}

/* ---------- backup ---------- */

const FILL_COLUMNS = ['bar_session_id', 'entry_type', 'bar_mfe_points', 'bar_mae_points', 'bar_mfe_r', 'bar_mae_r', 'bar_reached_1r', 'bar_max_r', 'bar_measure'] as const;
const SESSION_COLUMNS = ['id', 'number', 'day', 'plan', 'cursor', 'tf', 'drawings', 'replay_day_id', 'ended_at', 'created_at'] as const;

/** Export (version 37): the Replay's sessions, and each trade's replay columns keyed by trade id. */
export function exportBarReplay(): { bar_sessions: Record<string, unknown>[]; bar_fills: Record<string, unknown>[] } {
  const db = getDb();
  return {
    bar_sessions: (db.prepare(`SELECT ${SESSION_COLUMNS.join(', ')} FROM bar_sessions ORDER BY number`).all() as Record<string, unknown>[]).map((r) => ({ ...r })),
    bar_fills: (db.prepare(`SELECT id, ${FILL_COLUMNS.join(', ')} FROM trades
      WHERE bar_session_id IS NOT NULL OR bar_measure IS NOT NULL`).all() as Record<string, unknown>[]).map((r) => ({ ...r })),
  };
}

/**
 * Restore, after the trades. Sessions already here are kept; a trade's replay columns are written only where it
 * has none yet, so importing the same backup twice changes nothing.
 */
export function restoreBarReplay(body: { bar_sessions?: unknown; bar_fills?: unknown }): { sessions: number; fills: number } {
  const db = getDb();
  const val = (v: unknown) => (v == null || typeof v === 'number' || typeof v === 'string' ? v ?? null : null);
  let sessions = 0, fills = 0;
  if (Array.isArray(body.bar_sessions)) {
    const ins = db.prepare(`INSERT OR IGNORE INTO bar_sessions (${SESSION_COLUMNS.join(', ')}) VALUES (${SESSION_COLUMNS.map(() => '?').join(', ')})`);
    for (const r of body.bar_sessions) {
      if (!r || typeof r !== 'object') continue;
      const o = r as Record<string, unknown>;
      if (typeof o.id !== 'string' || typeof o.day !== 'string' || typeof o.number !== 'number') continue;
      try { sessions += Number(ins.run(...SESSION_COLUMNS.map((c) => (c === 'tf' ? (typeof o.tf === 'string' ? o.tf : '5m') : c === 'created_at' ? (typeof o.created_at === 'string' ? o.created_at : new Date().toISOString()) : val(o[c])))).changes); }
      catch { /* a row the checks refuse is skipped */ }
    }
  }
  if (Array.isArray(body.bar_fills)) {
    const upd = db.prepare(`UPDATE trades SET ${FILL_COLUMNS.map((c) => `${c} = ?`).join(', ')}
      WHERE id = ? AND bar_session_id IS NULL AND bar_measure IS NULL`);
    for (const r of body.bar_fills) {
      if (!r || typeof r !== 'object') continue;
      const o = r as Record<string, unknown>;
      if (typeof o.id !== 'string') continue;
      try { fills += Number(upd.run(...FILL_COLUMNS.map((c) => val(o[c])), o.id).changes); }
      catch { /* skipped */ }
    }
  }
  return { sessions, fills };
}
