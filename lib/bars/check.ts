/**
 * Settings → Replay data → Check: is the data all there? Pure: UTC day files with their bar counts in,
 * what is missing or short out. tests/barsCheck.test.mts pins it.
 *
 * It only reports. A gap or a short day never stops the Replay: those days are left to the trader.
 */

import { marketHoliday } from '../marketHolidays';

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);

export interface BarsCheck {
  first: string | null;
  last: string | null;
  /** Weekdays from the first file to the last, market holidays left out. */
  expected: number;
  /** Of those, the ones here with a normal number of bars. */
  whole: number;
  /** Weekdays with no file at all, as runs. */
  missing: { from: string; to: string; days: number }[];
  /** Weekdays with well under the usual number of bars for that weekday and year. */
  short: { day: string; bars: number; usual: number }[];
  /** US market holidays in the range (lib/marketHolidays): no bars, or a short day, is right. */
  holidays: { day: string; name: string }[];
}

/** Bars in a whole UTC weekday file (the evening open included; Friday has none). */
const FULL = { week: 1335, friday: 1275 };
/** An early close (13:00 or 13:15 New York) keeps over four fifths of a day, so it is not called short. */
const SHORT = 0.75;

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[s.length >> 1]; };

export function checkBars(files: readonly { day: string; bars: number }[]): BarsCheck {
  const have = new Map(files.map((f) => [f.day, f.bars]));
  const days = [...have.keys()].sort();
  const out: BarsCheck = { first: days[0] ?? null, last: days.at(-1) ?? null, expected: 0, whole: 0, missing: [], short: [], holidays: [] };
  if (!out.first || !out.last) return out;

  const kind = (d: string) => (new Date(at(d)).getUTCDay() === 5 ? 'friday' as const : 'week' as const);
  // The usual count is the data's own, by year (quiet minutes were commoner years ago), but never so low
  // that a whole folder of half days looks normal.
  const groups = new Map<string, number[]>();
  for (const d of days) {
    const wd = new Date(at(d)).getUTCDay();
    if (wd === 0 || wd === 6 || marketHoliday(d)) continue;
    const k = `${d.slice(0, 4)}-${kind(d)}`;
    groups.set(k, [...(groups.get(k) ?? []), have.get(d)!]);
  }
  const usual = (d: string) => Math.max(median(groups.get(`${d.slice(0, 4)}-${kind(d)}`) ?? [0]), Math.round(FULL[kind(d)] * 0.7));

  let lastMissing = -1; // counted in weekdays, so a run carries across a weekend
  let n = 0;
  for (let t = at(out.first); t <= at(out.last); t += DAY) {
    const d = iso(t), wd = new Date(t).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const hol = marketHoliday(d);
    if (hol) { out.holidays.push({ day: d, name: hol }); continue; }
    n++; out.expected++;
    const bars = have.get(d);
    if (bars == null) {
      const run = out.missing.at(-1);
      if (run && lastMissing === n - 1) { run.to = d; run.days++; } else out.missing.push({ from: d, to: d, days: 1 });
      lastMissing = n;
    } else if (bars < usual(d) * SHORT) out.short.push({ day: d, bars, usual: usual(d) });
    else out.whole++;
  }
  return out;
}
