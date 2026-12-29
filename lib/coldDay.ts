/**
 * Cold Read on a loaded day, judged by the bars: a taken read is a trade from the last close seen, with the
 * stop and target clicked on the chart, played by the Replay's own rules (stop first, no kindness). A pass is
 * judged both ways, with a stop the size of the usual range just before and a 2R target: a pass was free when
 * neither side got there. Practice, never mixed with the trades. Pure: the database side is db/coldRead.ts.
 */
import { checkOrder, closePosition, nextIndex, resultOf, simulate, type Order, type Side } from './bars/sim';
import { aggregate, type Bar } from './bars/bars';
import { resultClass } from './edge/metrics';
import { rowsLetter, type ColdChoice, type Rows } from './coldRead';

const MIN = 60_000;
/** A pass is measured with this target, in stops. */
export const PASS_R = 2;
/** How many reads a day the ring can ask for; 0 is no ring. */
export const READ_GOALS = [0, 3, 4, 5] as const;
export const DEFAULT_READ_GOAL = 3;

export interface DayResult { entry: number; exit: number; r: number; reason: 'TP' | 'SL' | 'Time'; exitAt: number; bestR: number }

/** The last close before the moment: where a read is taken. */
export function closeAt(bars: readonly Bar[], cursor: number): number | null {
  const i = nextIndex(bars, cursor);
  return i > 0 ? bars[i - 1].c : null;
}

/** Plays an order placed at the moment to its stop, its target or the end of the day. */
function play(side: Side, entry: number, stop: number, target: number, bars: readonly Bar[], cursor: number, end: number): DayResult | null {
  // simulate() skips the minute a market order was placed on; the moment's own next minute has not been seen, so it counts.
  const o: Order = { side, type: 'market_close', entry, stop, target, placedAt: cursor - MIN };
  let p = simulate(o, bars, end);
  if (p.status === 'open') {
    const last = bars[nextIndex(bars, end) - 1];
    if (!last || last.t < cursor) return null;
    p = closePosition(o, p, last.t, last.c, 'Time');
  }
  const x = resultOf(o, p);
  return x ? { entry: x.entry, exit: x.exit, r: x.r, reason: x.reason as DayResult['reason'], exitAt: x.exitAt, bestR: x.maxR } : null;
}

export function judgeTake(d: { side: Side; stop: number; target: number }, bars: readonly Bar[], cursor: number, end: number): { ok: true; result: DayResult } | { ok: false; why: string } {
  const entry = closeAt(bars, cursor);
  if (entry == null) return { ok: false, why: 'The data ends here.' };
  const bad = checkOrder({ side: d.side, entry, stop: d.stop, target: d.target });
  if (bad) return { ok: false, why: bad };
  const result = play(d.side, entry, d.stop, d.target, bars, cursor, end);
  return result ? { ok: true, result } : { ok: false, why: 'The data ends here.' };
}

/** The usual range just before the moment: twice the middle 5-minute candle of the last hour. */
export function usualStop(bars: readonly Bar[], cursor: number): number | null {
  const near = bars.slice(nextIndex(bars, cursor - 60 * MIN), nextIndex(bars, cursor));
  const ranges = aggregate(near, '5m').map((b) => b.h - b.l).sort((a, b) => a - b);
  const mid = ranges[Math.floor(ranges.length / 2)];
  return ranges.length >= 6 && mid > 0 ? Math.max(1, Math.round(mid * 2 * 4) / 4) : null;
}

/** After a pass: whether each side would have reached 2R before its stop. */
export function judgePass(bars: readonly Bar[], cursor: number, end: number): { stop: number; long: boolean; short: boolean } | null {
  const entry = closeAt(bars, cursor), stop = usualStop(bars, cursor);
  if (entry == null || stop == null) return null;
  const long = play('Long', entry, entry - stop, entry + PASS_R * stop, bars, cursor, end);
  const short = play('Short', entry, entry + stop, entry - PASS_R * stop, bars, cursor, end);
  return long && short ? { stop, long: long.reason === 'TP', short: short.reason === 'TP' } : null;
}

export interface DayRead { choice: ColdChoice; rows: Rows; r: number | null; passLong: boolean | null; passShort: boolean | null }
/** W, L and BE by the journal's own breakeven setting. */
export interface Tally { n: number; W: number; L: number; BE: number; r: number }
export interface DayStats {
  /** Answered before the clock ran out. */
  n: number;
  taken: Tally;
  /** Passes the bars could judge, and those where neither side reached 2R. */
  passes: { n: number; free: number };
  /** The taken ones by the letter their four rows gave: does the grade know anything? */
  byLetter: Array<{ letter: string } & Tally>;
}

const LETTERS = ['A+', 'A', 'B', 'No trade'];
const tally = (list: readonly DayRead[]): Tally => {
  const t: Tally = { n: list.length, W: 0, L: 0, BE: 0, r: 0 };
  for (const x of list) { t[resultClass(x.r!)] += 1; t.r += x.r!; }
  t.r = Math.round(t.r * 100) / 100;
  return t;
};

export function dayStats(reads: readonly DayRead[]): DayStats {
  const taken = reads.filter((x) => x.choice === 'take' && x.r != null);
  const passes = reads.filter((x) => x.choice === 'pass' && x.passLong != null && x.passShort != null);
  const letters = new Map<string, DayRead[]>();
  for (const x of taken) { const l = rowsLetter(x.rows); if (l) letters.set(l, [...(letters.get(l) ?? []), x]); }
  return {
    n: reads.filter((x) => x.choice !== 'timeout').length,
    taken: tally(taken),
    passes: { n: passes.length, free: passes.filter((x) => !x.passLong && !x.passShort).length },
    byLetter: [...letters].sort(([a], [b]) => LETTERS.indexOf(a) - LETTERS.indexOf(b)).map(([letter, l]) => ({ letter, ...tally(l) })),
  };
}

/** The goal as it changed: `from` a day on, that many. A day keeps the goal it was read under. */
export interface GoalStep { from: string; goal: number }
export function parseGoals(v: unknown): GoalStep[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is GoalStep => typeof x?.from === 'string' && /^\d{4}-\d\d-\d\d$/.test(x.from) && (READ_GOALS as readonly number[]).includes(x.goal))
    .map((x) => ({ from: x.from, goal: x.goal })).sort((a, b) => a.from.localeCompare(b.from));
}
export const goalOn = (steps: readonly GoalStep[], day: string): number => steps.filter((s) => s.from <= day).at(-1)?.goal ?? DEFAULT_READ_GOAL;
/** A new goal counts from `day` on. */
export const withGoal = (steps: readonly GoalStep[], day: string, goal: number): GoalStep[] => [...steps.filter((s) => s.from < day), { from: day, goal }];
