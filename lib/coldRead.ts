/**
 * Cold Read (Study → Cold Read): a past decision seen cold, on a clock.
 *
 * Items are Replay decisions frozen at their decision candle and screenshots masked right of their entry
 * line. One at a time, at random, never one shown in the last 30 days. Grade the four Rubric v2 rows, then
 * Take or Pass and a target; the reveal shows what happened and the grade you logged at the time.
 *
 * Only the four rows are asked, so the comparison is rows against rows: the letter the rows alone give
 * (their total band and the zero gate, lib/decision gradeV2 with nothing else answered) — never the stored
 * letter, which also carries the scenario and leg caps Cold Read does not ask. Trades graded under the
 * Legacy rubric show their logged letter but are never compared (rule 11: rubric families are not mixed).
 *
 * Pure: the database side is db/coldRead.ts.
 */
import { gradeV2, ROWS, type RowKey, type V2Letter } from './decision';

export const COLD_REPEAT_DAYS = 30;
/** Never less than two minutes to read a moment, whatever the New trade clock is set to: here the point is the read. */
export const COLD_MIN_SECONDS = 120;
export const coldLimit = (decisionSeconds: number | null | undefined): number => Math.max(COLD_MIN_SECONDS, decisionSeconds ?? 0);
const DAY = 86_400_000;

export type ColdKind = 'replay' | 'screenshot';
export type ColdChoice = 'take' | 'pass' | 'timeout';
export type Rows = Partial<Record<RowKey, number | null>>;

export interface PoolItem { tradeId: string; kind: ColdKind }

/** Items not shown in the last 30 days. `shown`: every time an item was put on screen (ISO). */
export function eligible(pool: readonly PoolItem[], shown: ReadonlyArray<{ trade_id: string; shown_at: string }>, now: number): PoolItem[] {
  const cutoff = now - COLD_REPEAT_DAYS * DAY;
  const recent = new Set(shown.filter((s) => Date.parse(s.shown_at) > cutoff).map((s) => s.trade_id));
  return pool.filter((p) => !recent.has(p.tradeId));
}

/** One item at random (`rand` in [0, 1)), or null when none is eligible. */
export function pickItem(pool: readonly PoolItem[], shown: ReadonlyArray<{ trade_id: string; shown_at: string }>, now: number, rand: () => number): PoolItem | null {
  const left = eligible(pool, shown, now);
  return left.length ? left[Math.min(left.length - 1, Math.floor(rand() * left.length))] : null;
}

/** The letter the four rows alone give; null until all four are scored. */
export function rowsLetter(rows: Rows): V2Letter | null {
  const g = gradeV2({ row_sweep: rows.row_sweep, row_inversion: rows.row_inversion, row_path: rows.row_path, row_target: rows.row_target });
  return g.missing.length ? null : g.letter;
}

export const rowsComplete = (rows: Rows): boolean => ROWS.every((r) => rows[r.key] === 0 || rows[r.key] === 1 || rows[r.key] === 2);

/** One answered read, joined with what its trade logged. */
export interface ReadForStats {
  choice: ColdChoice;
  seconds: number | null;
  cold: Rows;
  /** The trade's own rows, when it was graded under Rubric v2; null for Legacy. */
  logged: Rows | null;
  /** The trade's R when it was taken and settled; null otherwise (a pass, a miss, still open). */
  r: number | null;
}

export interface ColdStats {
  /** Answered reads. */
  n: number;
  medianSeconds: { n: number; value: number | null };
  /** Same rows-only letter, cold vs logged, over reads of v2 trades whose logged rows are complete. */
  agreement: { n: number; same: number };
  /** Winners shown (logged R > 0) that you passed on, or let time out. */
  skippedWinners: { n: number; count: number };
  /** Losers shown (logged R < 0) that you took. */
  takenLosers: { n: number; count: number };
}

export function median(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function coldStats(reads: readonly ReadForStats[]): ColdStats {
  const timed = reads.filter((r) => r.choice !== 'timeout' && r.seconds != null).map((r) => r.seconds!);
  const compared = reads.filter((r) => r.logged && rowsComplete(r.logged) && rowsComplete(r.cold));
  const winners = reads.filter((r) => r.r != null && r.r > 0);
  const losers = reads.filter((r) => r.r != null && r.r < 0);
  return {
    n: reads.length,
    medianSeconds: { n: timed.length, value: median(timed) },
    agreement: { n: compared.length, same: compared.filter((r) => rowsLetter(r.cold) === rowsLetter(r.logged!)).length },
    skippedWinners: { n: winners.length, count: winners.filter((r) => r.choice !== 'take').length },
    takenLosers: { n: losers.length, count: losers.filter((r) => r.choice === 'take').length },
  };
}
