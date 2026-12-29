/**
 * Consistency: did you do the process, day by day — not did you make money.
 *
 * Four rings for each trading day:
 *   Prep     the morning check-in and the chart prep (4+ steps)
 *   Rules    no written rule broken (a day with no trades breaks nothing)
 *   Trades   every trade finished (backtests too): settled, not a quick log, a lesson
 *   Journal  a journal page or the day's review — once a day, traded or not
 * And a fifth, Reads, from the day you finish your first Cold Read, while its daily goal is on:
 *   Reads    as many Cold Reads as the goal asks (lib/coldDay)
 * A ring that does not apply (no trades → nothing to journal) is "na" and
 * counts neither way. Pure — db/consistency gathers the days.
 *
 * Streaks are fair: only trading days count (weekends and US market holidays
 * are skipped, never broken), and with the rest-day option one open day a
 * week is forgiven. Days off you mark yourself (lib/daysOff) are skipped too,
 * unless you traded or closed every ring.
 */
import { isTradingDay, marketHoliday } from './marketHolidays';

export type CoreRing = 'prep' | 'rules' | 'journal' | 'review';
export type RingId = CoreRing | 'reads';
export interface RingInfo { id: RingId; label: string; hint: string }
const CORE: readonly RingInfo[] = [
  { id: 'prep', label: 'Prep', hint: 'The morning check-in and the session plan.' },
  { id: 'rules', label: 'Rules', hint: 'No written rule broken. A day you sat out breaks nothing.' },
  { id: 'journal', label: 'Trades', hint: 'Every trade finished — backtests included: settled, not a quick log, with a lesson.' },
  { id: 'review', label: 'Journal', hint: 'Journal once a day: a journal page or the day review, every trading day — traded or not.' },
];
const READS: RingInfo = { id: 'reads', label: 'Reads', hint: 'Your Cold Reads for the day: a chart stopped in time, graded and decided. The goal is set on Study → Cold Read.' };
export type RingStates = Record<CoreRing, RingState> & { reads?: RingState };
/** The rings these days have: Reads joins only once one of them asks for it. */
export const ringsFor = (days: ReadonlyArray<{ rings: RingStates }>): readonly RingInfo[] => (days.some((d) => d.rings.reads) ? [...CORE, READS] : CORE);
export type RingState = 'done' | 'open' | 'na';

export interface DayInput {
  day: string;
  checkedIn: boolean;
  prepSteps: number;
  /** The prep counts as done (lib/prep prepProgress().complete); without it, the old rule: 4 steps. */
  prepComplete?: boolean;
  /** Trades taken that day: real accounts and dated backtests. */
  trades: number;
  /** Of those, backtests. */
  backtests?: number;
  /** Of those, how many broke a rule (trade, day or self-reported). */
  broke: number;
  /** Of those, how many are unfinished (quick log, still Live, or no lesson). */
  unfinished: number;
  reviewed: boolean;
  /** Cold Reads answered against the day's goal; absent while the ring is off or has not begun. */
  reads?: { done: number; goal: number };
  /** The break you marked for this day (lib/daysOff), by name. */
  off?: string | null;
}

export interface DayRings {
  day: string;
  rings: RingStates;
  /** How far the Reads ring is. */
  reads?: { done: number; goal: number };
  done: number;
  of: number;
  /** Every ring that applies is done. */
  closed: boolean;
  tradingDay: boolean;
  holiday: string | null;
  /** Trades taken that day, and how many were backtests. */
  trades: number;
  backtests: number;
}

export function dayRings(d: DayInput): DayRings {
  const rings: RingStates = {
    prep: d.checkedIn && (d.prepComplete ?? d.prepSteps >= 4) ? 'done' : 'open',
    rules: d.broke > 0 ? 'open' : 'done',
    journal: d.trades === 0 ? 'na' : d.unfinished === 0 ? 'done' : 'open',
    // Journal once a day: every day, traded or not.
    review: d.reviewed ? 'done' : 'open',
    ...(d.reads ? { reads: d.reads.done >= d.reads.goal ? 'done' as const : 'open' as const } : {}),
  };
  const applied = Object.values(rings).filter((s) => s !== 'na');
  const done = applied.filter((s) => s === 'done').length;
  const closed = done === applied.length;
  // Traded, or every ring closed anyway: a day like any other.
  const off = d.off && !d.trades && !closed ? d.off : null;
  return { day: d.day, rings, done, of: applied.length, closed, tradingDay: isTradingDay(d.day) && !off, holiday: marketHoliday(d.day) ?? off, trades: d.trades, backtests: d.backtests ?? 0, ...(d.reads ? { reads: d.reads } : {}) };
}

export const addDays = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const mondayOf = (day: string) => addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));

export interface StreakOptions {
  /** Count only trading days (skip weekends and holidays). */
  tradingOnly: boolean;
  /** Forgive one open day in each Monday–Sunday week. */
  restDay: boolean;
  /** A day you took off: skipped unless it was kept. */
  off?: (day: string) => boolean;
}

export interface Streak { current: number; best: number; rested: string[] }

/**
 * Days in a row that were kept, ending today — or yesterday while today is
 * still open, so a morning never shows a broken streak. Days that do not
 * count (weekends, holidays when tradingOnly) are skipped. With restDay, the
 * first open day of a week is a rest day: it does not add, it does not break.
 * `kept(day)` is null for a day with no record at all (before the journal began).
 */
export function fairStreak(kept: (day: string) => boolean | null, today: string, opts: StreakOptions, earliest: string): Streak {
  const counts = (d: string) => !opts.tradingOnly || isTradingDay(d);
  // Walk forward from the start so "best" and the rest-day rule see the same history.
  let run = 0; let best = 0; const restedWeeks = new Set<string>(); let rested: string[] = [];
  for (let d = earliest; d <= today; d = addDays(d, 1)) {
    if (!counts(d)) continue;
    const k = kept(d);
    if (!k && opts.off?.(d)) continue;
    if (d === today && !k) break; // today still open: not a break yet
    if (k) { run += 1; best = Math.max(best, run); continue; }
    const week = mondayOf(d);
    if (opts.restDay && !restedWeeks.has(week)) { restedWeeks.add(week); rested.push(d); continue; }
    run = 0; rested = [];
  }
  return { current: run, best: Math.max(best, run), rested };
}

export type RingRates = Record<CoreRing, { done: number; of: number }> & { reads?: { done: number; of: number } };
export interface WeekReport {
  monday: string;
  days: DayRings[];
  closedDays: number;
  tradingDays: number;
  ringRates: RingRates;
  lastWeek: RingRates;
  /** The ring most often left open this week — the one to work on. Null when every ring was closed. */
  weakest: RingId | null;
  tradesTaken: number;
  tradesBroke: number;
}

function rates(days: readonly DayRings[]): RingRates {
  const rings = ringsFor(days);
  const out = Object.fromEntries(rings.map((r) => [r.id, { done: 0, of: 0 }])) as RingRates;
  for (const d of days) for (const r of rings) {
    const s = d.rings[r.id];
    if (!s || s === 'na') continue;
    out[r.id]!.of += 1;
    if (s === 'done') out[r.id]!.done += 1;
  }
  return out;
}

/** The Sunday report: this week's trading days against last week's. `inputs` covers both weeks. */
export function weekReport(monday: string, inputs: readonly DayInput[]): WeekReport {
  const inWeek = (m: string) => (d: DayInput) => d.day >= m && d.day < addDays(m, 7) && dayRings(d).tradingDay;
  const days = inputs.filter(inWeek(monday)).map(dayRings).sort((a, b) => a.day.localeCompare(b.day));
  const prev = inputs.filter(inWeek(addDays(monday, -7))).map(dayRings);
  const ringRates = rates(days);
  let weakest: RingId | null = null; let worst = 0;
  for (const r of ringsFor(days)) {
    const { done, of } = ringRates[r.id]!;
    const missed = of - done;
    if (missed > worst) { worst = missed; weakest = r.id; }
  }
  const week = inputs.filter(inWeek(monday));
  return {
    monday, days, closedDays: days.filter((d) => d.closed).length, tradingDays: days.length,
    ringRates, lastWeek: rates(prev), weakest,
    tradesTaken: week.reduce((s, d) => s + d.trades, 0), tradesBroke: week.reduce((s, d) => s + d.broke, 0),
  };
}

export interface RoutineRing { id: RingId; label: string; done: number; of: number; share: number | null }
export interface RoutineSummary { days: number; rings: RoutineRing[]; closed: number }

/**
 * The routine over the last `n` market days before today (today is still open):
 * for each ring, on how many of the days it applied it was done. Days before the
 * journal began (`earliest`) are left out rather than counted as missed.
 */
export function routineSummary(all: readonly DayRings[], today: string, earliest: string, n = 20): RoutineSummary {
  const days = all.filter((d) => d.tradingDay && d.day < today && d.day >= earliest).slice(-n);
  const rings = ringsFor(days).map(({ id, label }) => {
    const applied = days.filter((d) => (d.rings[id] ?? 'na') !== 'na');
    const done = applied.filter((d) => d.rings[id] === 'done').length;
    return { id, label, done, of: applied.length, share: applied.length ? done / applied.length : null };
  });
  return { days: days.length, rings, closed: days.filter((d) => d.closed).length };
}
