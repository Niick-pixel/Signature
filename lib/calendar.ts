import { recordedAll } from './tradeCopies';
import { isTaken } from './domain';
import type { Trade } from './types';

/**
 * One square on the calendar.
 *
 * Money and R are kept apart on purpose. R is what the plan did; dollars are
 * what the account did, and they only agree when every trade that day carries a
 * recorded P&L. `unpriced` says how many did not, so a day can show its R
 * honestly while admitting it cannot show its money.
 */
export interface DayCell {
  /** YYYY-MM-DD. */
  day: string;
  /** Null when no trade that day has a dollar figure. */
  pnl: number | null;
  totalR: number;
  taken: number;
  wins: number;
  losses: number;
  /** Trades taken that day with no P&L recorded. */
  unpriced: number;
  /** Rule breaks that day, by the checklist rather than by self-report. */
  broken: number;
}

export interface MonthSummary {
  net: number | null;
  totalR: number;
  taken: number;
  greenDays: number;
  redDays: number;
  tradedDays: number;
  best: DayCell | null;
  worst: DayCell | null;
  /** Largest single-day loss in dollars, as a positive number. */
  worstDayLoss: number | null;
  unpriced: number;
}

/** Local-date key for a stored trade timestamp. */
export function dayKey(date: string): string {
  return date.slice(0, 10);
}

export function cellsByDay(trades: Trade[], brokenIds: ReadonlySet<string>): Map<string, DayCell> {
  const map = new Map<string, DayCell>();
  for (const t of trades) {
    if (t.deleted_at) continue;
    if (!isTaken(t.outcome)) continue;
    const day = dayKey(t.date);
    const cell = map.get(day) ?? {
      day, pnl: null, totalR: 0, taken: 0, wins: 0, losses: 0, unpriced: 0, broken: 0,
    };
    cell.taken += 1;
    if (t.outcome === 'Win') cell.wins += 1;
    if (t.outcome === 'Loss') cell.losses += 1;
    if (t.r_multiple != null) cell.totalR += t.r_multiple;
    const pnl = recordedAll(t);
    if (pnl == null) cell.unpriced += 1;
    else cell.pnl = (cell.pnl ?? 0) + pnl;
    if (brokenIds.has(t.id)) cell.broken += 1;
    map.set(day, cell);
  }
  return map;
}

/** The days of a month, Monday-first, padded to whole weeks. */
export function monthGrid(year: number, month: number): Array<string | null> {
  const first = new Date(Date.UTC(year, month, 1));
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  // getUTCDay is Sunday-0; the week starts on Monday here.
  const lead = (first.getUTCDay() + 6) % 7;

  const cells: Array<string | null> = Array(lead).fill(null);
  for (let d = 1; d <= days; d += 1) {
    cells.push(`${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export function summarise(cells: DayCell[]): MonthSummary {
  let net: number | null = null;
  let totalR = 0;
  let taken = 0;
  let greenDays = 0;
  let redDays = 0;
  let unpriced = 0;
  let best: DayCell | null = null;
  let worst: DayCell | null = null;

  for (const c of cells) {
    taken += c.taken;
    totalR += c.totalR;
    unpriced += c.unpriced;
    if (c.pnl != null) {
      net = (net ?? 0) + c.pnl;
      if (c.pnl > 0) greenDays += 1;
      if (c.pnl < 0) redDays += 1;
      if (best == null || c.pnl > (best.pnl as number)) best = c;
      if (worst == null || c.pnl < (worst.pnl as number)) worst = c;
    } else {
      // No money on the day, so fall back to R for the colour count.
      if (c.totalR > 0) greenDays += 1;
      if (c.totalR < 0) redDays += 1;
    }
  }

  return {
    net, totalR, taken, greenDays, redDays,
    tradedDays: cells.length,
    best, worst,
    worstDayLoss: worst && worst.pnl != null && worst.pnl < 0 ? -worst.pnl : null,
    unpriced,
  };
}

/* ───────────────────────── the year, month by month ───────────────────────── */

export interface YearDay { day: string; /** What the day made or lost, in money when it has it, else R; null: not traded. */ value: number | null; r: number; pnl: number | null }
export interface YearMonth {
  /** YYYY-MM. */
  month: string;
  /** Monday first, padded to whole weeks. */
  days: Array<YearDay | null>;
  taken: number; tradedDays: number; r: number;
  /** Only when every traded day of the month has money: dollars and R are never added together. */
  pnl: number | null;
}

/** The twelve months of a year, each day with its result, each month with its own total. */
export function yearMonths(cells: ReadonlyMap<string, DayCell>, year: number): YearMonth[] {
  return Array.from({ length: 12 }, (_, m) => {
    const days = monthGrid(year, m).map((day): YearDay | null => {
      if (!day) return null;
      const c = cells.get(day);
      return { day, value: c ? c.pnl ?? c.totalR : null, r: c?.totalR ?? 0, pnl: c?.pnl ?? null };
    });
    const traded = days.flatMap((d) => { const c = d ? cells.get(d.day) : undefined; return c ? [c] : []; });
    return {
      month: `${year}-${String(m + 1).padStart(2, '0')}`, days,
      taken: traded.reduce((a, c) => a + c.taken, 0), tradedDays: traded.length,
      r: traded.reduce((a, c) => a + c.totalR, 0),
      pnl: traded.length && traded.every((c) => c.pnl != null) ? traded.reduce((a, c) => a + (c.pnl ?? 0), 0) : null,
    };
  });
}

/* ───────────────────────── the month, taken apart ───────────────────────── */

export interface Bucket { label: string; r: number; n: number; wins: number }
export interface MonthApart {
  weekday: Bucket[];
  session: Bucket[];
  grade: Bucket[];
  /** Consecutive green or red trading days, in the month's order. */
  streak: { current: { kind: 'green' | 'red' | null; days: number }; longestGreen: number; longestRed: number };
  ruleBreaks: number;
  avgPerDay: number | null;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;

/**
 * The month's taken trades by weekday, session and grade (each with its R, count and wins), and its
 * streaks of green and red days. Grades: the letter the trade was given (or its regrade on the old scale).
 */
export function monthApart(trades: Trade[], cells: DayCell[], gradeOf: (t: Trade) => string | null, sessions: readonly string[]): MonthApart {
  const taken = trades.filter((t) => !t.deleted_at && isTaken(t.outcome));
  const fold = (labels: readonly string[], key: (t: Trade) => string | null): Bucket[] => labels.map((label) => {
    const ts = taken.filter((t) => key(t) === label);
    return { label, n: ts.length, wins: ts.filter((t) => t.outcome === 'Win').length, r: ts.reduce((a, t) => a + (t.r_multiple ?? 0), 0) };
  });
  const dow = (t: Trade) => { const d = new Date(`${dayKey(t.date)}T12:00:00`).getDay(); return d >= 1 && d <= 5 ? WEEKDAYS[d - 1] : null; };
  const grades = ['A+', 'A', 'B', 'C', 'No trade', 'F'].filter((g) => taken.some((t) => gradeOf(t) === g));
  const days = [...cells].sort((a, b) => a.day.localeCompare(b.day)).map((c) => ((c.pnl ?? c.totalR) > 0 ? 'green' : (c.pnl ?? c.totalR) < 0 ? 'red' : null));
  let longestGreen = 0; let longestRed = 0; let run = 0; let kind: 'green' | 'red' | null = null;
  for (const d of days) {
    if (d && d === kind) run += 1; else { kind = d; run = d ? 1 : 0; }
    if (kind === 'green') longestGreen = Math.max(longestGreen, run);
    if (kind === 'red') longestRed = Math.max(longestRed, run);
  }
  return {
    weekday: fold(WEEKDAYS, dow),
    session: fold(sessions, (t) => t.session ?? null).filter((b) => b.n > 0),
    grade: fold(grades, gradeOf),
    streak: { current: { kind, days: run }, longestGreen, longestRed },
    ruleBreaks: cells.reduce((a, c) => a + c.broken, 0),
    avgPerDay: cells.length ? cells.reduce((a, c) => a + c.totalR, 0) / cells.length : null,
  };
}
