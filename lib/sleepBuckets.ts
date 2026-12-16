/*
  "R by sleep" (a Stats widget): real trades grouped by the sleep logged in that morning's check-in, using
  the existing sleep_hours as it is. Pure; tested in tests/sleepBuckets.test.mts.

  Real trades only. A backtest is dated on the day it replays, not the morning it was played, so the night
  before it says nothing about it. A trade on a day with no sleep logged is counted apart, never guessed.
*/
import { bootstrapMean } from './edge/bootstrap';
import { isBacktest } from './domain';

export const SLEEP_BUCKETS = [
  { key: 'lt5', label: 'Under 5 h', test: (h: number) => h < 5 },
  { key: '5-6', label: '5–6 h', test: (h: number) => h >= 5 && h < 6 },
  { key: '6-7', label: '6–7 h', test: (h: number) => h >= 6 && h < 7 },
  { key: '7-8', label: '7–8 h', test: (h: number) => h >= 7 && h < 8 },
  { key: '8+', label: '8 h or more', test: (h: number) => h >= 8 },
] as const;

export interface SleepRow { key: string; label: string; n: number; mean: number | null; lo80: number | null; hi80: number | null }

export function rBySleep(
  trades: readonly { date: string; account: string; r_multiple: number | null; outcome: string; undated?: boolean | null }[],
  sleepByDay: Readonly<Record<string, number>>,
): { rows: SleepRow[]; n: number; noSleep: number } {
  const real = trades.filter((t) => !isBacktest(t.account) && !t.undated && t.outcome !== 'Not taken' && t.r_multiple != null);
  const groups = new Map<string, number[]>(SLEEP_BUCKETS.map((b) => [b.key, []]));
  let noSleep = 0;
  for (const t of real) {
    const h = sleepByDay[t.date.slice(0, 10)];
    const b = h == null || !Number.isFinite(h) ? null : SLEEP_BUCKETS.find((x) => x.test(h));
    if (!b) { noSleep++; continue; }
    groups.get(b.key)!.push(t.r_multiple as number);
  }
  const rows = SLEEP_BUCKETS.map((b): SleepRow => {
    const rs = groups.get(b.key)!;
    if (!rs.length) return { key: b.key, label: b.label, n: 0, mean: null, lo80: null, hi80: null };
    const ci = bootstrapMean(rs);
    const mean = ci?.mean ?? rs.reduce((a, x) => a + x, 0) / rs.length;
    return { key: b.key, label: b.label, n: rs.length, mean, lo80: ci?.lo80 ?? null, hi80: ci?.hi80 ?? null };
  });
  return { rows, n: rows.reduce((a, r) => a + r.n, 0), noSleep };
}
