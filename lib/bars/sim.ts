/**
 * The Replay's engine, pure: which session to play, what is visible at the cursor, how an order
 * fills, and how far price went for and against a position (MFE/MAE).
 *
 * Fills follow the rules agreed for the Replay, and nothing kinder:
 *   - no spread (the source is bid only), said in the Replay's footer;
 *   - a stop is a stop: a bar that opens past it fills at that open (the gap), otherwise at the stop;
 *   - stop first: a bar that touches both the stop and the target is a stop — a 1-minute bar doesn't say
 *     which came first, so the replay assumes the worse;
 *   - a target fills at the target, never better;
 *   - a limit entry fills at its price when a bar trades through it, and its own bar can stop it out
 *     (but not reach its target: the order inside the bar is unknown);
 *   - "Market at close" enters at the close of the last bar seen.
 */
import { aggregate, tradingDayRange, nyWallToUtc, type Bar, type Timeframe } from './bars';

const MIN = 60_000;

/* ---------- Picking a session ---------- */

/** History before a session: this many trading days. */
export const HISTORY_DAYS = 10;
/** A session opens at 07:00 New York. */
export const SESSION_OPEN_NY_HOUR = 7;

/**
 * The trading days that can be played: each needs HISTORY_DAYS trading days before it in the data.
 * Days already played are left out until every playable day has been played once.
 */
export function playableDays(tradingDays: readonly string[], played: readonly string[]): string[] {
  const all = tradingDays.slice(HISTORY_DAYS);
  const seen = new Set(played);
  const fresh = all.filter((d) => !seen.has(d));
  return fresh.length ? fresh : all;
}

/** One playable day at random (`rand` in [0, 1), injectable for tests). */
export function pickDay(tradingDays: readonly string[], played: readonly string[], rand: () => number = Math.random): string | null {
  const pool = playableDays(tradingDays, played);
  if (!pool.length) return null;
  return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
}

/** The history days shown before a session. */
export function historyFor(tradingDays: readonly string[], day: string): string[] {
  const i = tradingDays.indexOf(day);
  return i < 0 ? [] : tradingDays.slice(Math.max(0, i - HISTORY_DAYS), i);
}

/** Every loaded day before those: the rest of the history, which the chart reads as it is scrolled back. */
export function earlierThan(tradingDays: readonly string[], day: string): string[] {
  return tradingDays.slice(0, Math.max(0, tradingDays.indexOf(day) - HISTORY_DAYS));
}

/** Where a session starts (07:00 New York on its day) and ends (17:00 New York), UTC ms. */
export function sessionWindow(day: string): { open: number; end: number; from: number } {
  const { from, to } = tradingDayRange(day);
  return { open: nyWallToUtc(day, SESSION_OPEN_NY_HOUR), end: to, from };
}

/**
 * What the chart shows with the cursor at `cursor`: every 1-minute bar that started before it, rolled up
 * to the timeframe. The last candle of a higher timeframe is still forming — built only from the minutes
 * seen so far — exactly as it would have looked live.
 */
export function visible(bars: readonly Bar[], cursor: number, tf: Timeframe): Bar[] {
  let hi = bars.length;
  // Bars are sorted: find the first one at or after the cursor.
  let lo = 0;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (bars[mid].t < cursor) lo = mid + 1; else hi = mid; }
  return aggregate(bars.slice(0, lo), tf);
}

/** The index of the next 1-minute bar at or after `cursor` (bars.length when none is left). */
export function nextIndex(bars: readonly Bar[], cursor: number): number {
  let lo = 0, hi = bars.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (bars[mid].t < cursor) lo = mid + 1; else hi = mid; }
  return lo;
}

/* ---------- Orders and fills ---------- */

export type Side = 'Long' | 'Short';
export type EntryType = 'market_close' | 'limit_click';
export const ENTRY_TYPE_LABEL: Record<EntryType, string> = { market_close: 'Market at close', limit_click: 'Limit at click' };

export interface Order {
  side: Side;
  type: EntryType;
  /** The entry: the close for a market order, the clicked level for a limit. */
  entry: number;
  stop: number;
  target: number;
  /** When it was placed (UTC ms): the cursor. Bars from here on can fill it. */
  placedAt: number;
}

/** Stop and target on the right sides of the entry; why not, if not. */
export function checkOrder(o: Pick<Order, 'side' | 'entry' | 'stop' | 'target'>): string | null {
  if (![o.entry, o.stop, o.target].every(Number.isFinite)) return 'Place the entry, stop and target.';
  const long = o.side === 'Long';
  if (long ? o.stop >= o.entry : o.stop <= o.entry) return `The stop goes ${long ? 'below' : 'above'} the entry on a ${o.side.toLowerCase()}.`;
  if (long ? o.target <= o.entry : o.target >= o.entry) return `The target goes ${long ? 'above' : 'below'} the entry on a ${o.side.toLowerCase()}.`;
  return null;
}

export type ExitReason = 'TP' | 'SL' | 'Manual' | 'Time';

export interface PositionState {
  status: 'pending' | 'open' | 'closed' | 'cancelled';
  /** When it filled, and at what (UTC ms, price). */
  filledAt: number | null;
  fill: number | null;
  exitAt: number | null;
  exit: number | null;
  reason: ExitReason | null;
  /** Best and worst price seen while open, in points from the fill (both ≥ 0). */
  mfePoints: number;
  maePoints: number;
  /** Price reached +1R before the exit. */
  reached1R: boolean;
  /** Why a pending limit was cancelled. */
  cancelled: string | null;
}

export const freshPosition = (o: Order): PositionState => ({
  status: o.type === 'market_close' ? 'open' : 'pending',
  filledAt: o.type === 'market_close' ? o.placedAt : null,
  fill: o.type === 'market_close' ? o.entry : null,
  exitAt: null, exit: null, reason: null, mfePoints: 0, maePoints: 0, reached1R: false, cancelled: null,
});

const risk = (o: Order, fill: number) => Math.abs(fill - o.stop);

/**
 * One 1-minute bar's effect on a position. Pure: returns the next state. Feed bars in order, each once,
 * starting with the first bar at or after `placedAt`.
 */
export function stepPosition(o: Order, p: PositionState, b: Bar): PositionState {
  if (p.status === 'closed' || p.status === 'cancelled') return p;
  const long = o.side === 'Long';
  const fav = (price: number, fill: number) => (long ? price - fill : fill - price);
  let s = { ...p };

  if (s.status === 'pending') {
    // The target trading first means the move left without us: cancelled, not filled.
    const targetFirst = long ? b.h >= o.target && b.l > o.entry : b.l <= o.target && b.h < o.entry;
    if (targetFirst) return { ...s, status: 'cancelled', cancelled: 'Price reached the target before the limit filled.' };
    const touches = long ? b.l <= o.entry : b.h >= o.entry;
    if (!touches) return s;
    s = { ...s, status: 'open', filledAt: b.t, fill: o.entry };
    // The fill bar: what happened after the fill inside it is unknown. It can stop out (stop first);
    // its adverse extreme counts; its favourable one doesn't.
    const fill = o.entry;
    const adverse = long ? fill - b.l : b.h - fill;
    s.maePoints = Math.max(s.maePoints, adverse);
    const stopHit = long ? b.l <= o.stop : b.h >= o.stop;
    if (stopHit) return { ...s, status: 'closed', exitAt: b.t, exit: o.stop, reason: 'SL', maePoints: Math.max(s.maePoints, risk(o, fill)) };
    return s;
  }

  const fill = s.fill!;
  const r1 = risk(o, fill);
  // A gap past the stop: out at the open.
  const gapStop = long ? b.o <= o.stop : b.o >= o.stop;
  if (gapStop) return { ...s, status: 'closed', exitAt: b.t, exit: b.o, reason: 'SL', maePoints: Math.max(s.maePoints, -fav(b.o, fill)) };
  // Stop first.
  const stopHit = long ? b.l <= o.stop : b.h >= o.stop;
  if (stopHit) return { ...s, status: 'closed', exitAt: b.t, exit: o.stop, reason: 'SL', maePoints: Math.max(s.maePoints, r1) };
  const best = long ? b.h : b.l;
  const worst = long ? b.l : b.h;
  s.maePoints = Math.max(s.maePoints, -fav(worst, fill));
  const targetHit = long ? b.h >= o.target : b.l <= o.target;
  if (targetHit) {
    const mfe = Math.max(s.mfePoints, Math.abs(o.target - fill));
    return { ...s, status: 'closed', exitAt: b.t, exit: o.target, reason: 'TP', mfePoints: mfe, reached1R: s.reached1R || mfe >= r1 };
  }
  s.mfePoints = Math.max(s.mfePoints, fav(best, fill));
  if (s.mfePoints >= r1) s.reached1R = true;
  return s;
}

/** Closing by hand (or at the end of the session) at a bar's close. */
export function closePosition(o: Order, p: PositionState, at: number, price: number, reason: 'Manual' | 'Time'): PositionState {
  if (p.status === 'pending') return { ...p, status: 'cancelled', cancelled: reason === 'Time' ? 'The session ended before the limit filled.' : 'Cancelled before it filled.' };
  if (p.status !== 'open') return p;
  return { ...p, status: 'closed', exitAt: at, exit: price, reason };
}

/** The numbers a closed position is logged with: points and R, both ways. */
export function resultOf(o: Order, p: PositionState) {
  if (p.status !== 'closed' || p.fill == null || p.exit == null) return null;
  const long = o.side === 'Long';
  const r1 = risk(o, p.fill);
  const points = long ? p.exit - p.fill : p.fill - p.exit;
  const round = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
  return {
    entry: p.fill, exit: p.exit, entryAt: p.filledAt!, exitAt: p.exitAt!, reason: p.reason!,
    points: round(points), r: round(points / r1),
    mfePoints: round(p.mfePoints), maePoints: round(p.maePoints),
    mfeR: round(p.mfePoints / r1), maeR: round(p.maePoints / r1),
    reached1R: p.reached1R,
    /** The furthest it went in your favour, in R (the same as MFE in R). */
    maxR: round(p.mfePoints / r1),
  };
}

/**
 * Where an order stands with the cursor at `cursor`: the same bars, stepped the same way, as the session did
 * live. For picking a session up again with a trade on: nothing about the fill has to be remembered.
 */
export function positionAt(o: Order, bars: readonly Bar[], cursor: number): PositionState {
  let p = freshPosition(o);
  for (let i = nextIndex(bars, o.placedAt); i < bars.length && bars[i].t < cursor; i++) p = stepPosition(o, p, bars[i]);
  return p;
}

/** Runs an order over bars from its placement to `until` (or the last bar): for MFE/MAE after the fact. */
export function simulate(o: Order, bars: readonly Bar[], until = Infinity): PositionState {
  let p = freshPosition(o);
  for (let i = nextIndex(bars, o.placedAt + (o.type === 'market_close' ? MIN : 0)); i < bars.length && bars[i].t < until; i++) {
    p = stepPosition(o, p, bars[i]);
    if (p.status === 'closed' || p.status === 'cancelled') break;
  }
  return p;
}

/**
 * MFE/MAE of a trade that wasn't replayed (live, demo, an older backtest): measured on the CFD bars
 * between its entry and exit times, and only approximately — the CFD isn't the futures contract, so its
 * prices are moved onto the trade's by the difference at the entry minute. Null when the bars don't
 * cover the trade or a price is missing.
 */
export function approxExcursion(t: { side: Side; entry: number; stop: number; entryAt: number; exitAt: number }, bars: readonly Bar[]) {
  if (![t.entry, t.stop, t.entryAt, t.exitAt].every(Number.isFinite) || t.exitAt <= t.entryAt) return null;
  const r1 = Math.abs(t.entry - t.stop);
  if (r1 <= 0) return null;
  const startMinute = t.entryAt - (t.entryAt % MIN);
  const i0 = nextIndex(bars, startMinute);
  if (i0 >= bars.length || bars[i0].t !== startMinute) return null;
  const covered = nextIndex(bars, t.exitAt - (t.exitAt % MIN));
  if (covered >= bars.length || bars[covered].t !== t.exitAt - (t.exitAt % MIN)) return null;
  const shift = t.entry - bars[i0].c;
  const long = t.side === 'Long';
  let mfe = 0, mae = 0, reached = false;
  for (let i = i0 + 1; i < bars.length && bars[i].t <= t.exitAt; i++) {
    const b = bars[i];
    const hi = b.h + shift, lo = b.l + shift;
    const f = long ? hi - t.entry : t.entry - lo;
    const a = long ? t.entry - lo : hi - t.entry;
    // Stop first, as in the replay: a bar that reaches the stop ends the count.
    if (a >= r1) { mae = Math.max(mae, r1); break; }
    mae = Math.max(mae, a);
    mfe = Math.max(mfe, f);
    if (mfe >= r1) reached = true;
  }
  const round = (x: number) => Math.round(x * 100) / 100;
  return { mfePoints: round(mfe), maePoints: round(mae), mfeR: round(mfe / r1), maeR: round(mae / r1), reached1R: reached, maxR: round(mfe / r1) };
}
