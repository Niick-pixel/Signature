import 'server-only';
import crypto from 'node:crypto';
import { getDb } from './index';
import { barsBefore, getSession, olderBars, sessionBars } from './barSessions';
import { coldStats, pickItem, rowsComplete, rowsLetter, type ColdChoice, type ColdKind, type ColdStats, type PoolItem, type ReadForStats, type Rows } from '../lib/coldRead';
import { isRubricV2, ROWS } from '../lib/decision';
import { utcToWall, wallToUtc } from '../lib/traderZone';
import { barsTradingDays, readTradingDay } from './marketBars';
import { historyFor, pickDay, sessionWindow } from '../lib/bars/sim';
import { nyWallToUtc, type Bar } from '../lib/bars/bars';
import { closeAt, dayStats, judgePass, judgeTake, type DayResult, type DayStats } from '../lib/coldDay';
import { readsToday } from './coldGoal';

/*
  Cold Read, on the database (lib/coldRead is the pure side).

  The pool: decisions made in the Replay, once their session has ended (so a session in play is never
  spoiled), and trades with a screenshot and an entry line (the line Blind Re-grade already uses). A trade
  taken in the Replay is a 'replay' item even if it also has a screenshot.

  Nothing dated leaves this file before the answer: a replay item is its session's bars and the minute the
  decision was made (the Replay's own chart shows them without a date), a screenshot item its file and line.
*/

const MIN = 60_000;
/** How far the reveal plays past the decision candle. */
const REVEAL_AFTER = 3 * 60 * MIN;

interface TradeRow {
  id: string; date: string; account: string | null; direction: string | null; status: string | null; outcome: string | null;
  r_multiple: number | null; exit_reason: string | null; decision: string | null; rubric_version: number | null; letter_at_entry: string | null;
  row_sweep: number | null; row_inversion: number | null; row_path: number | null; row_target: number | null;
  entry_price: number | null; stop_loss: number | null; take_profit: number | null;
  screenshot_path: string | null; entry_line_x: number | null; bar_session_id: string | null;
}
const TRADE_COLS = 'id, date, account, direction, status, outcome, r_multiple, exit_reason, decision, rubric_version, letter_at_entry, row_sweep, row_inversion, row_path, row_target, entry_price, stop_loss, take_profit, screenshot_path, entry_line_x, bar_session_id';

const trade = (id: string) => {
  const t = getDb().prepare(`SELECT ${TRADE_COLS} FROM trades WHERE id = ? AND deleted_at IS NULL`).get(id);
  return t ? ({ ...t } as unknown as TradeRow) : null;
};

/** The R a read is judged against: a taken trade's R once it is known; null for a pass, a miss or a trade still open.
    A replayed trade is known when the bars closed it (an exit), Step 2 written or not; any other trade once it is Settled. */
const settledR = (t: TradeRow): number | null => {
  if (t.decision === 'pass' || t.decision === 'missed' || typeof t.r_multiple !== 'number') return null;
  if (t.bar_session_id) return t.exit_reason ? t.r_multiple : null;
  return t.status === 'Settled' && t.outcome !== 'Not taken' ? t.r_multiple : null;
};
const loggedRows = (t: TradeRow): Rows | null =>
  isRubricV2(t) ? { row_sweep: t.row_sweep, row_inversion: t.row_inversion, row_path: t.row_path, row_target: t.row_target } : null;

export function coldPool(): PoolItem[] {
  const db = getDb();
  const replay = (db.prepare(`SELECT t.id FROM trades t JOIN bar_sessions s ON s.id = t.bar_session_id
    WHERE t.deleted_at IS NULL AND s.ended_at IS NOT NULL`).all() as Array<{ id: string }>).map((r) => ({ tradeId: String(r.id), kind: 'replay' as const }));
  const shots = (db.prepare(`SELECT id FROM trades WHERE deleted_at IS NULL AND bar_session_id IS NULL
    AND screenshot_path IS NOT NULL AND entry_line_x IS NOT NULL`).all() as Array<{ id: string }>).map((r) => ({ tradeId: String(r.id), kind: 'screenshot' as const }));
  return [...replay, ...shots];
}

const shownList = () => (getDb().prepare('SELECT trade_id, shown_at FROM cold_reads').all() as Array<{ trade_id: string; shown_at: string }>)
  .map((r) => ({ trade_id: String(r.trade_id), shown_at: String(r.shown_at) }));

export interface ColdOverview {
  stats: ColdStats;
  /** The loaded days' own figures: practice, never counted with the trades. */
  dayStats: DayStats;
  /** Reads finished today, of the day's goal (0: no ring). */
  today: { done: number; goal: number };
  pool: { replay: number; screenshot: number; available: number };
  /** Screenshots that could join once their entry line is marked on the trade page. */
  needLine: number;
}

export function coldOverview(now = Date.now()): ColdOverview {
  const pool = coldPool();
  const shown = shownList();
  const cutoff = now - 30 * 86_400_000;
  const recent = new Set(shown.filter((s) => Date.parse(s.shown_at) > cutoff).map((s) => s.trade_id));
  const needLine = Number((getDb().prepare(`SELECT COUNT(*) n FROM trades WHERE deleted_at IS NULL AND bar_session_id IS NULL
    AND screenshot_path IS NOT NULL AND entry_line_x IS NULL`).get() as { n: number }).n);
  return {
    stats: coldStats(readsForStats()),
    dayStats: dayStats(dayReadsForStats()),
    today: readsToday(),
    pool: { replay: pool.filter((p) => p.kind === 'replay').length, screenshot: pool.filter((p) => p.kind === 'screenshot').length, available: pool.filter((p) => !recent.has(p.tradeId)).length },
    needLine,
  };
}

/** What the screen gets before the answer: nothing dated. */
export type ColdItem =
  | { readId: string; kind: 'replay'; bars: Bar[]; cursor: number; open: number; end: number }
  | { readId: string; kind: 'day'; bars: Bar[]; cursor: number; open: number; end: number }
  | { readId: string; kind: 'screenshot'; shot: string; x: number };

/** The minute after the decision candle: the Replay's cursor when Decide was pressed. */
const decisionCursor = (t: TradeRow) => wallToUtc(t.date.slice(0, 16)) + MIN;

function itemFor(readId: string, kind: ColdKind, t: TradeRow): ColdItem | null {
  if (kind === 'screenshot') return t.screenshot_path && t.entry_line_x != null ? { readId, kind, shot: t.screenshot_path, x: t.entry_line_x } : null;
  const s = t.bar_session_id ? getSession(t.bar_session_id) : null;
  const bars = t.bar_session_id ? sessionBars(t.bar_session_id) : null;
  if (!s || !bars) return null;
  return { readId, kind, bars, cursor: decisionCursor(t), open: s.open, end: s.end };
}

/** The next item, at random among those not shown in 30 days; recorded as shown now (the clock starts). */
export function nextColdItem(now = Date.now(), rand = Math.random): ColdItem | null {
  const pool = coldPool();
  // A few tries: an item whose bars or screenshot have gone is skipped, not shown broken.
  const shown = shownList();
  for (let i = 0; i < 5; i++) {
    const p = pickItem(pool, shown, now, rand);
    if (!p) return null;
    const t = trade(p.tradeId);
    const id = crypto.randomUUID();
    const item = t ? itemFor(id, p.kind, t) : null;
    if (item) {
      getDb().prepare('INSERT INTO cold_reads (id, trade_id, kind, shown_at) VALUES (?, ?, ?, ?)').run(id, p.tradeId, p.kind, new Date(now).toISOString());
      return item;
    }
    shown.push({ trade_id: p.tradeId, shown_at: new Date(now).toISOString() });
  }
  return null;
}

/*
  A loaded day: a moment of the New York morning (08:30 to 11:30) taken at random from the price data in the
  Replay, never chosen for what it shows (that would be a signal). There was no decision there, so there is no
  logged grade: the read is judged by the bars (lib/coldDay) and kept in a table of its own, never in the
  figures of the trades. Until it is answered it is only in memory.
*/
interface Dealt { day: string; cursor: number; shownAt: number }
const dayReads = ((globalThis as { __coldDays?: Map<string, Dealt> }).__coldDays ??= new Map<string, Dealt>());
const STEP = 5;
const MOMENTS = 180 / STEP + 1;

/** How many loaded days can be dealt (each needs its ten days of history). */
export const coldDays = (): number => Math.max(0, barsTradingDays().length - 10);

export function nextColdDay(now = Date.now(), rand = Math.random): ColdItem | null {
  const days = barsTradingDays();
  // A day read in the last month is remembered: it waits, as a past decision does.
  const skipped = (getDb().prepare('SELECT DISTINCT day FROM cold_day_reads WHERE answered_at > ?').all(new Date(now - 30 * 86_400_000).toISOString()) as Array<{ day: string }>).map((r) => String(r.day));
  for (let i = 0; i < 12; i++) {
    const day = pickDay(days, skipped, rand);
    if (!day) return null;
    const cursor = nyWallToUtc(day, 8.5) + Math.min(MOMENTS - 1, Math.floor(rand() * MOMENTS)) * STEP * MIN;
    const own = readTradingDay(day, '1m').bars;
    const has = (from: number, to: number) => own.filter((b) => b.t >= from && b.t < to).length / ((to - from) / MIN) > 0.9;
    // A day with a hole around the moment (a holiday, a gap in the data) is passed over.
    if (!has(cursor - 60 * MIN, cursor) || !has(cursor, cursor + 60 * MIN)) { skipped.push(day); continue; }
    const bars: Bar[] = [];
    for (const d of historyFor(days, day)) bars.push(...readTradingDay(d, '1m').bars);
    bars.push(...own);
    const w = sessionWindow(day);
    const readId = crypto.randomUUID();
    if (dayReads.size > 50) dayReads.clear();
    dayReads.set(readId, { day, cursor, shownAt: now });
    return { readId, kind: 'day', bars, cursor, open: w.open, end: w.end };
  }
  return null;
}

/** The days before a read's own ten, for scrolling back on the slow timeframes. */
export function coldOlder(readId: string): number[] {
  const day = dayReads.get(readId)?.day ?? (getDb().prepare('SELECT day FROM cold_day_reads WHERE id = ?').get(readId) as { day: string } | undefined)?.day;
  if (day) return barsBefore(day);
  const r = getDb().prepare("SELECT trade_id FROM cold_reads WHERE id = ? AND kind = 'replay'").get(readId) as { trade_id: string } | undefined;
  const session = r ? trade(String(r.trade_id))?.bar_session_id : null;
  return (session && olderBars(session)) || [];
}

/** What price did after the moment, in points from the last close seen. */
export function movedAfter(bars: readonly Bar[], cursor: number, until: number): { up: number; down: number; close: number } | null {
  let from: number | null = null, hi = -Infinity, lo = Infinity, last = 0;
  for (const b of bars) {
    if (b.t < cursor) { from = b.c; continue; }
    if (b.t >= until) break;
    hi = Math.max(hi, b.h); lo = Math.min(lo, b.l); last = b.c;
  }
  if (from == null || hi === -Infinity) return null;
  const r = (x: number) => Math.round(x * 4) / 4;
  return { up: r(Math.max(0, hi - from)), down: r(Math.max(0, from - lo)), close: r(last - from) };
}

/** Screenshots that could join the pool once their entry is marked, newest first. */
export function coldUnmarked(limit = 40): Array<{ id: string; shot: string }> {
  return (getDb().prepare(`SELECT id, screenshot_path AS shot FROM trades WHERE deleted_at IS NULL AND bar_session_id IS NULL
    AND screenshot_path IS NOT NULL AND entry_line_x IS NULL ORDER BY date DESC LIMIT ?`).all(limit) as Array<{ id: string; shot: string }>).map((r) => ({ id: String(r.id), shot: String(r.shot) }));
}

export interface ColdReveal {
  date: string; account: string | null; direction: string | null;
  decision: string | null; outcome: string | null; r: number | null; exitReason: string | null;
  levels: { entry: number | null; stop: number | null; target: number | null };
  family: 'v2' | 'legacy';
  cold: { rows: Rows; letter: string | null; choice: ColdChoice; target: string | null; seconds: number };
  logged: { rows: Rows | null; rowsLetter: string | null; letter: string | null };
  /** A loaded day: what came of your trade, or of a pass both ways. */
  day?: { side: 'Long' | 'Short' | null; result: DayResult | null; pass: { stop: number; long: boolean; short: boolean } | null };
  /** Reads finished today, this one included. */
  today: { done: number; goal: number };
  /** A loaded day: what price did in the next three hours. Null for a past decision. */
  moved?: { up: number; down: number; close: number } | null;
  /** Replay items and loaded days: how far the chart now plays. */
  revealTo: number | null;
}

/** What was answered, and how long it took: the same rules for every kind of item. */
function readAnswer(body: { rows?: unknown; choice?: unknown; target?: unknown; limit?: unknown }, shownAt: number, now: number):
  { ok: true; rows: Rows; choice: ColdChoice; target: string | null; seconds: number } | { ok: false; why: string } {
  const raw = (body.rows && typeof body.rows === 'object' ? body.rows : {}) as Record<string, unknown>;
  const rows: Rows = Object.fromEntries(ROWS.map((x) => [x.key, [0, 1, 2].includes(raw[x.key] as number) ? raw[x.key] as number : null])) as Rows;
  const limit = typeof body.limit === 'number' && body.limit >= 10 && body.limit <= 300 ? body.limit : 40;
  const seconds = Math.max(0, (now - shownAt) / 1000);
  let choice: ColdChoice = body.choice === 'take' || body.choice === 'pass' ? body.choice : 'timeout';
  if (seconds > limit + 3) choice = 'timeout';
  const target = typeof body.target === 'string' && body.target.length <= 40 ? body.target : null;
  if (choice !== 'timeout' && !rowsComplete(rows)) return { ok: false, why: 'Grade the four rows first.' };
  return { ok: true, rows, choice, target, seconds };
}

/**
 * The answer: rows, Take / Pass (or the clock ran out) and a target. The time is the server's, from when the
 * item was shown; an answer that comes after the clock (and a little for the round trip) counts as time out.
 */
export function answerColdRead(readId: string, body: { rows?: unknown; choice?: unknown; target?: unknown; limit?: unknown; side?: unknown; stopAt?: unknown; targetAt?: unknown }, now = Date.now()):
  { ok: true; reveal: ColdReveal } | { ok: false; why: string } {
  const db = getDb();
  const dealt = dayReads.get(readId);
  if (dealt) {
    const a = readAnswer(body, dealt.shownAt, now);
    if (!a.ok) return a;
    const { rows, choice } = a;
    const seconds = Math.round(a.seconds * 10) / 10;
    const end = sessionWindow(dealt.day).end;
    const bars = readTradingDay(dealt.day, '1m').bars;
    const side = choice === 'take' && (body.side === 'Long' || body.side === 'Short') ? body.side : null;
    let result: DayResult | null = null;
    if (choice === 'take') {
      if (!side || typeof body.stopAt !== 'number' || typeof body.targetAt !== 'number') return { ok: false, why: 'Place the stop and the target on the chart to take it.' };
      const j = judgeTake({ side, stop: body.stopAt, target: body.targetAt }, bars, dealt.cursor, end);
      if (!j.ok) return j;
      result = j.result;
    }
    const pass = choice === 'pass' ? judgePass(bars, dealt.cursor, end) : null;
    dayReads.delete(readId);
    const levels = result ? { entry: result.entry, stop: body.stopAt as number, target: body.targetAt as number } : { entry: closeAt(bars, dealt.cursor), stop: null, target: null };
    const bit = (x: boolean | undefined) => (x == null ? null : x ? 1 : 0);
    db.prepare(`INSERT INTO cold_day_reads (id, day, cursor, answered_at, seconds, row_sweep, row_inversion, row_path, row_target, choice, side, entry, stop, target, r, exit_reason, pass_long, pass_short, stop_ref)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(readId, dealt.day, dealt.cursor, new Date(now).toISOString(), seconds,
      rows.row_sweep ?? null, rows.row_inversion ?? null, rows.row_path ?? null, rows.row_target ?? null, choice, side, levels.entry, levels.stop, levels.target,
      result?.r ?? null, result?.reason ?? null, bit(pass?.long), bit(pass?.short), pass?.stop ?? null);
    // As far as three hours, or a little past the exit when that came later.
    const revealTo = Math.min(end, Math.max(dealt.cursor + REVEAL_AFTER, result ? result.exitAt + 15 * MIN : 0));
    return { ok: true, reveal: {
      date: utcToWall(dealt.cursor).toISOString().slice(0, 16), account: null, direction: null, decision: null, outcome: null, r: result?.r ?? null, exitReason: result?.reason ?? null,
      levels, family: 'v2', day: { side, result, pass }, today: readsToday(),
      cold: { rows, letter: rowsComplete(rows) ? rowsLetter(rows) : null, choice, target: null, seconds },
      logged: { rows: null, rowsLetter: null, letter: null },
      moved: movedAfter(bars, dealt.cursor, Math.min(end, dealt.cursor + REVEAL_AFTER)), revealTo,
    } };
  }
  const r = db.prepare('SELECT id, trade_id, kind, shown_at, answered_at FROM cold_reads WHERE id = ?').get(readId) as
    { id: string; trade_id: string; kind: ColdKind; shown_at: string; answered_at: string | null } | undefined;
  if (!r) return { ok: false, why: 'No such item.' };
  if (r.answered_at) return { ok: false, why: 'Already answered.' };
  const t = trade(String(r.trade_id));
  if (!t) return { ok: false, why: 'The trade is gone.' };
  const a = readAnswer(body, Date.parse(r.shown_at), now);
  if (!a.ok) return a;
  const { rows, choice, target, seconds } = a;
  if (choice === 'take' && !target) return { ok: false, why: 'Pick a target to take it.' };
  db.prepare(`UPDATE cold_reads SET answered_at = ?, seconds = ?, row_sweep = ?, row_inversion = ?, row_path = ?, row_target = ?, choice = ?, target = ?
    WHERE id = ?`).run(new Date(now).toISOString(), Math.round(seconds * 10) / 10, rows.row_sweep ?? null, rows.row_inversion ?? null,
    rows.row_path ?? null, rows.row_target ?? null, choice, choice === 'take' ? target : null, readId);
  const logged = loggedRows(t);
  return {
    ok: true,
    reveal: {
      date: t.date, account: t.account, direction: t.direction, decision: t.decision, outcome: t.outcome, r: settledR(t), exitReason: t.exit_reason,
      levels: { entry: t.entry_price, stop: t.stop_loss, target: t.take_profit }, today: readsToday(),
      family: logged ? 'v2' : 'legacy',
      cold: { rows, letter: rowsComplete(rows) ? rowsLetter(rows) : null, choice, target: choice === 'take' ? target : null, seconds: Math.round(seconds * 10) / 10 },
      logged: { rows: logged, rowsLetter: logged && rowsComplete(logged) ? rowsLetter(logged) : null, letter: t.letter_at_entry },
      revealTo: r.kind === 'replay' ? (() => { const s = t.bar_session_id ? getSession(t.bar_session_id) : null; const c = decisionCursor(t); return s ? Math.min(s.end, c + REVEAL_AFTER) : c + REVEAL_AFTER; })() : null,
    },
  };
}

function readsForStats(): ReadForStats[] {
  const rows = getDb().prepare(`SELECT c.choice, c.seconds, c.row_sweep AS c_sweep, c.row_inversion AS c_inversion, c.row_path AS c_path, c.row_target AS c_target,
      ${TRADE_COLS.split(', ').map((x) => `t.${x}`).join(', ')}
    FROM cold_reads c JOIN trades t ON t.id = c.trade_id
    WHERE c.answered_at IS NOT NULL AND t.deleted_at IS NULL`).all() as Array<Record<string, unknown>>;
  return rows.map((x) => {
    const t = { ...x } as unknown as TradeRow;
    const cold: Rows = { row_sweep: x.c_sweep as number | null, row_inversion: x.c_inversion as number | null, row_path: x.c_path as number | null, row_target: x.c_target as number | null };
    return { choice: x.choice as ColdChoice, seconds: (x.seconds as number | null) ?? null, cold, logged: loggedRows(t), r: settledR(t) };
  });
}

function dayReadsForStats(): Parameters<typeof dayStats>[0] {
  const flag = (x: unknown) => (x == null ? null : Number(x) === 1);
  return (getDb().prepare('SELECT * FROM cold_day_reads').all() as Array<Record<string, unknown>>).map((x) => ({
    choice: x.choice as ColdChoice, r: (x.r as number | null) ?? null, passLong: flag(x.pass_long), passShort: flag(x.pass_short),
    rows: { row_sweep: x.row_sweep as number | null, row_inversion: x.row_inversion as number | null, row_path: x.row_path as number | null, row_target: x.row_target as number | null },
  }));
}

/* ---------- backup ---------- */

const COLUMNS = ['id', 'trade_id', 'kind', 'shown_at', 'answered_at', 'seconds', 'row_sweep', 'row_inversion', 'row_path', 'row_target', 'choice', 'target', 'created_at'] as const;

const DAY_COLUMNS = ['id', 'day', 'cursor', 'answered_at', 'seconds', 'row_sweep', 'row_inversion', 'row_path', 'row_target', 'choice', 'side', 'entry', 'stop', 'target', 'r', 'exit_reason', 'pass_long', 'pass_short', 'stop_ref', 'created_at'] as const;

export function exportColdReads(): { cold_reads: Record<string, unknown>[]; cold_day_reads: Record<string, unknown>[] } {
  const all = (table: string, cols: readonly string[], by: string) => (getDb().prepare(`SELECT ${cols.join(', ')} FROM ${table} ORDER BY ${by}`).all() as Record<string, unknown>[]).map((r) => ({ ...r }));
  return { cold_reads: all('cold_reads', COLUMNS, 'shown_at'), cold_day_reads: all('cold_day_reads', DAY_COLUMNS, 'answered_at') };
}

/** Idempotent: a read already in the journal is kept as it is. */
export function restoreColdReads(body: { cold_reads?: unknown; cold_day_reads?: unknown }): number {
  return restore('cold_reads', COLUMNS, body.cold_reads) + restore('cold_day_reads', DAY_COLUMNS, body.cold_day_reads);
}
function restore(table: string, cols: readonly string[], rows: unknown): number {
  if (!Array.isArray(rows)) return 0;
  const ins = getDb().prepare(`INSERT OR IGNORE INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`);
  let n = 0;
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const v = cols.map((c) => { const x = (r as Record<string, unknown>)[c]; return typeof x === 'number' || typeof x === 'string' ? x : null; });
    try { n += Number(ins.run(...v).changes); } catch { /* a row this journal cannot hold is skipped */ }
  }
  return n;
}

