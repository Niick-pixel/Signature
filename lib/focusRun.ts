/**
 * One focus at a time: the mistake that costs most, worked on for 20 trades, then before against after.
 *
 * It sits on the drills already kept (db/flaws): starting a focus starts that flaw's drill, so the trade form
 * asks about it and Analytics measures it. This file only turns the trades logged since into something to read.
 * Counts are shown as they come; what they mean is said only once the 20 trades are in. Never a gate.
 */
export const FOCUS_TRADES = 20;

export interface FocusSide { hits: number; of: number }
export type FocusVerdict = 'less' | 'more' | 'close' | 'no-before';
export interface FocusRun {
  /** The first 20 trades logged since it started, oldest first: did the mistake show? */
  squares: boolean[];
  left: number;
  before: FocusSide | null;
  after: FocusSide;
  /** Only when the 20 trades are in. */
  verdict: FocusVerdict | null;
}

/**
 * Whether two shares differ by more than chance would often give: the gap against its own standard error, at the
 * same 80% the rest of the app reads. With 20 trades only a clear change passes, and "too close" is a real answer.
 */
export function compareShares(before: FocusSide, after: FocusSide): 'less' | 'more' | 'close' {
  if (!before.of || !after.of) return 'close';
  const p = (before.hits + after.hits) / (before.of + after.of);
  const se = Math.sqrt(p * (1 - p) * (1 / before.of + 1 / after.of));
  if (!se) return 'close';
  const z = (after.hits / after.of - before.hits / before.of) / se;
  return z <= -1.28 ? 'less' : z >= 1.28 ? 'more' : 'close';
}

export function focusRun(hits: readonly boolean[], baseline: { rate: number | null; n: number | null }): FocusRun {
  const squares = hits.slice(0, FOCUS_TRADES);
  const n = baseline.n ?? 0;
  const before = baseline.rate == null || !n ? null : { hits: Math.round(baseline.rate * n), of: n };
  const after = { hits: squares.filter(Boolean).length, of: squares.length };
  const left = FOCUS_TRADES - squares.length;
  return { squares, left, before, after, verdict: left > 0 ? null : before ? compareShares(before, after) : 'no-before' };
}

/** What Home's focus card is told (GET /api/focus). */
export interface FocusCard {
  active: { id: string; key: string; title: string; drill: string; run: FocusRun } | null;
  /** The next most expensive mistake, for you to start. */
  next: { key: string; title: string; drill: string; costPer: number | null; n: number; recent: number; sure: boolean } | null;
  /** The last one that graduated. */
  last: { title: string; before: number | null; after: number | null } | null;
  settled: number;
}
