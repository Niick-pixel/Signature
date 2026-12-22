import { recordedAll } from './tradeCopies';
import type { Trade } from './types';
import { accountLabel, isTaken, outcomeLabel } from './domain';
import { plannedRNumber, setupName } from './decision';
import { shareLabel } from './share';

/*
  One trade as a share card (lib/shareTradeCard draws it): what was traded, what it made, and the price it
  moved through. The price is only ever what this computer already has: the trade's own price file, or the
  Replay data. With neither, the card shows the result against its risk and draws no price at all.
*/

const MIN = 60_000;
/** Inside a minute, where a fill is put: the journal knows the minute, not the second. */
const MID = MIN / 2;

export interface PathPoint { t: number; p: number }
export interface TradePath {
  points: PathPoint[];
  /** The two marks. `p` is where they sit on the line; the price is written beside them only when the trade has it. */
  entry: PathPoint;
  exit: PathPoint | null;
  source: 'file' | 'replay' | 'cfd';
}

export interface ShareTradeFigures {
  id: string;
  /** "Friday, 20 March 2026", or "Backtest" for one with no day. */
  label: string;
  /** For the file's name; null for an undated backtest. */
  day: string | null;
  instrument: string;
  direction: 'Long' | 'Short';
  setup: string;
  account: string;
  outcome: string;
  r: number | null;
  pnl: number | null;
  entryTime: string | null;
  exitTime: string | null;
  heldMinutes: number | null;
  prices: { entry: number | null; stop: number | null; target: number | null; exit: number | null };
  plannedR: number | null;
  path: TradePath | null;
}

/** A minute bar as the card needs it: when it opened (ms, any clock, as long as the marks share it) and its close. */
export interface CloseBar { t: number; c: number }

/**
 * The line between a little before the entry and a little after the exit, passing through both fills. Null when
 * the bars do not cover the trade: a line with a hole in it would be a guess.
 */
export function tradePath(bars: readonly CloseBar[], at: { entryAt: number; exitAt: number | null }, px: { entry: number | null; exit: number | null }, source: TradePath['source']): TradePath | null {
  const inAt = at.entryAt - (at.entryAt % MIN) + MID;
  const outMin = at.exitAt == null ? null : at.exitAt - (at.exitAt % MIN) + MID;
  // In and out within one minute: the exit still comes after the entry.
  const outAt = outMin == null ? null : Math.max(outMin, inAt + MIN / 3);
  const held = (outAt ?? inAt + 30 * MIN) - inAt;
  const before = Math.min(90 * MIN, Math.max(10 * MIN, held * 0.5));
  const after = outAt == null ? 30 * MIN : Math.min(45 * MIN, Math.max(5 * MIN, held * 0.25));
  const from = inAt - before; const to = (outAt ?? inAt) + after;
  // A bar's close is known at the end of its minute.
  const line = [...bars].sort((a, b) => a.t - b.t).map((b) => ({ t: b.t + MIN, p: b.c })).filter((x) => x.t >= from && x.t <= to && Number.isFinite(x.p));
  const last = line[line.length - 1];
  if (line.length < 4 || line[0].t > inAt || last.t < (outAt ?? inAt)) return null;
  const inside = [...line.filter((x) => x.t <= inAt).slice(-1), ...line.filter((x) => x.t > inAt && x.t < (outAt ?? inAt)), ...line.filter((x) => x.t >= (outAt ?? inAt)).slice(0, 1)];
  // The Replay data has quiet minutes; a gap past ten is missing price.
  if (inside.some((x, i) => i > 0 && x.t - inside[i - 1].t > 10 * MIN)) return null;

  const priceAt = (t: number) => {
    const i = line.findIndex((x) => x.t >= t);
    if (i <= 0) return line[Math.max(0, i)].p;
    const a = line[i - 1]; const b = line[i];
    return a.p + ((b.p - a.p) * (t - a.t)) / (b.t - a.t);
  };
  const entry = { t: inAt, p: px.entry ?? priceAt(inAt) };
  const exit = outAt == null ? null : { t: outAt, p: px.exit ?? priceAt(outAt) };
  const points = [...line.filter((x) => x.t !== entry.t && x.t !== exit?.t), entry, ...(exit ? [exit] : [])].sort((a, b) => a.t - b.t);
  // Fills far off the bars mean the wrong bars (another contract, another clock): drawn, they would be a false spike.
  const lo = Math.min(...line.map((x) => x.p)); const hi = Math.max(...line.map((x) => x.p)); const slack = Math.max(hi - lo, Math.abs(hi) * 0.0005);
  if ([entry, exit].some((m) => m && (m.p < lo - slack || m.p > hi + slack))) return null;
  return { points, entry, exit, source };
}

const hhmm = (s: string | null | undefined) => (s && /^\d{2}:\d{2}/.test(s) ? s.slice(0, 5) : null);

export function shareTrade(t: Trade, path: TradePath | null): ShareTradeFigures {
  const taken = isTaken(t.outcome);
  const entryTime = hhmm(t.entry_time) ?? (!t.undated && t.date.length > 10 ? t.date.slice(11, 16) : null);
  const exitTime = hhmm(t.exit_time);
  const mins = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  const { entry_price: e, stop_loss: s, take_profit: tp } = t;
  const fromPrices = e != null && s != null && tp != null && e !== s ? Math.abs(tp - e) / Math.abs(e - s) : null;
  const day = t.undated ? null : t.date.slice(0, 10);
  return {
    id: t.id,
    label: day ? shareLabel('day', day, day) : 'Undated backtest',
    day,
    instrument: String(t.instrument ?? ''), direction: t.direction === 'Short' ? 'Short' : 'Long',
    setup: setupName(t), account: t.copies?.length ? `${accountLabel(t.account)} + ${t.copies.length} more` : accountLabel(t.account),
    outcome: outcomeLabel(t),
    r: taken ? t.r_multiple ?? null : null, pnl: taken ? recordedAll(t) ?? null : null,
    entryTime, exitTime,
    heldMinutes: entryTime && exitTime ? (mins(exitTime) - mins(entryTime) + 1440) % 1440 : null,
    prices: { entry: e ?? null, stop: s ?? null, target: tp ?? null, exit: t.exit_price ?? null },
    plannedR: fromPrices ?? plannedRNumber(t.planned_rr),
    path: taken ? path : null,
  };
}

/* ── the replay's clock ───────────────────────────────────────── */

export const REPLAY_MS = 6500;
/** The share of the replay before the entry, and where the exit falls: the trade itself gets most of the time. */
const ENTRY_AT = 0.2; const EXIT_AT = 0.84;

/** Where the line's head is, `u` (0–1) of the way through the replay. */
export function headAt(path: TradePath, u: number): number {
  const a = path.points[0].t; const z = path.points[path.points.length - 1].t;
  const lerp = (x: number, y: number, k: number) => x + (y - x) * Math.min(1, Math.max(0, k));
  if (u < ENTRY_AT) return lerp(a, path.entry.t, u / ENTRY_AT);
  if (!path.exit) return lerp(path.entry.t, z, (u - ENTRY_AT) / (1 - ENTRY_AT));
  if (u < EXIT_AT) return lerp(path.entry.t, path.exit.t, (u - ENTRY_AT) / (EXIT_AT - ENTRY_AT));
  return lerp(path.exit.t, z, (u - EXIT_AT) / (1 - EXIT_AT));
}

/** The line up to `t`, its last point worked out between two bars. */
export function pathUntil(points: readonly PathPoint[], t: number): PathPoint[] {
  const out: PathPoint[] = [];
  for (const p of points) {
    if (p.t <= t) { out.push(p); continue; }
    const a = out[out.length - 1];
    if (a && a.t < t) out.push({ t, p: a.p + ((p.p - a.p) * (t - a.t)) / (p.t - a.t) });
    break;
  }
  return out;
}

/** The trade's R at a price, from its own entry and stop; null without them. */
export function liveR(f: Pick<ShareTradeFigures, 'prices' | 'direction'>, price: number): number | null {
  const { entry, stop } = f.prices;
  if (entry == null || stop == null || entry === stop) return null;
  return ((price - entry) * (f.direction === 'Short' ? -1 : 1)) / Math.abs(entry - stop);
}

export function tradeFileName(f: Pick<ShareTradeFigures, 'day' | 'instrument'>, ext: string): string {
  const what = f.instrument.replace(/[^A-Za-z0-9]+/g, '') || 'trade';
  return `Signature-${f.day ? `${f.day}-` : ''}${what}.${ext}`;
}
