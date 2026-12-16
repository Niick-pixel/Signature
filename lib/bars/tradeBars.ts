/*
  A logged trade on the Replay data (the trade page's new "On the bars" section). Pure; tested in
  tests/tradeBars.test.mts.

  The bars are a CFD of US Tech 100, not the contract traded. So for a trade that wasn't replayed the bars
  are moved onto the trade's own prices — by the gap between its entry and the CFD's close in the entry
  minute — and everything read from them is labelled approximate. A trade taken in the Replay was filled on
  these very bars: nothing is moved, and its MFE/MAE is exact.
*/
import { nyOffsetMinutes, type Bar } from './bars';

/** Instruments the US Tech 100 bars can stand in for. */
export const BAR_INSTRUMENTS = ['NQ', 'MNQ', 'NAS100'] as const;

const MIN = 60_000;
const HOUR = 3_600_000;

/** The trading day (18:00 New York the evening before to 17:00) a UTC instant falls in. */
export function tradingDayOf(utc: number): string {
  const ny = new Date(utc + nyOffsetMinutes(utc) * MIN);
  const day = ny.getUTCHours() >= 18 ? new Date(ny.getTime() + 24 * HOUR) : ny;
  return day.toISOString().slice(0, 10);
}

/**
 * When the trade was in, as UTC instants. The entry is the day plus entry_time (or the logged time when
 * there is none); the exit is exit_time on that day, or the next if it reads earlier than the entry.
 */
export function tradeInstants(
  t: { date: string; entry_time?: string | null; exit_time?: string | null },
  wallToUtc: (wall: string) => number,
): { entryAt: number; exitAt: number | null } | null {
  const day = t.date.slice(0, 10);
  const hhmm = (s: string | null | undefined) => (s && /^\d{2}:\d{2}(:\d{2})?$/.test(s) ? s : null);
  const entryWall = hhmm(t.entry_time) ? `${day}T${t.entry_time}` : /T\d{2}:\d{2}/.test(t.date) ? t.date : null;
  if (!entryWall) return null;
  const entryAt = wallToUtc(entryWall);
  if (!Number.isFinite(entryAt)) return null;
  const ex = hhmm(t.exit_time);
  let exitAt = ex ? wallToUtc(`${day}T${ex}`) : null;
  if (exitAt != null && !Number.isFinite(exitAt)) exitAt = null;
  if (exitAt != null && exitAt < entryAt) exitAt += 24 * HOUR;
  return { entryAt, exitAt };
}

/** The bars from `before` ahead of the entry to `after` past the exit (or the entry). */
export function around(bars: readonly Bar[], entryAt: number, exitAt: number | null, before = 3 * HOUR, after = 2 * HOUR): Bar[] {
  const from = entryAt - before, to = (exitAt ?? entryAt) + after;
  return bars.filter((b) => b.t >= from && b.t <= to);
}

/** How far to move the CFD onto the trade's prices: its entry less the CFD's close in the entry minute. */
export function shiftFor(bars: readonly Bar[], entryAt: number, entry: number): number | null {
  const minute = entryAt - (entryAt % MIN);
  const b = bars.find((x) => x.t === minute);
  return b ? Math.round((entry - b.c) * 100) / 100 : null;
}

export function moved(bars: readonly Bar[], by: number): Bar[] {
  if (!by) return bars.slice();
  const r = (x: number) => Math.round((x + by) * 100) / 100;
  return bars.map((b) => ({ t: b.t, o: r(b.o), h: r(b.h), l: r(b.l), c: r(b.c) }));
}
