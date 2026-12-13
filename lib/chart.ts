import type { Bar } from './executions';

/*
  The trade chart's arithmetic (components/trade/TradeChart): bars regrouped
  to a slower timeframe, round price steps for the axis, and the position —
  entry, stop, target and exit as R — the way TradingView's long/short tool
  shows it. No drawing here; kept apart so it can be tested.
*/

export const TIMEFRAMES = [1, 5, 15] as const;
export type Timeframe = (typeof TIMEFRAMES)[number];

/** One-minute bars as `minutes` bars: each starts on a multiple of `minutes` past the hour, open of the first, close of the last. */
export function resample(bars: readonly Bar[], minutes: number): Bar[] {
  if (minutes <= 1) return [...bars];
  const out: Bar[] = [];
  let cur: Bar | null = null; let key = '';
  for (const b of bars) {
    const mi = Number(b.t.slice(14, 16));
    const k = `${b.t.slice(0, 14)}${String(mi - (mi % minutes)).padStart(2, '0')}`;
    if (cur && k === key) { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; continue; }
    if (cur) out.push(cur);
    key = k; cur = { t: `${k}:00`, o: b.o, h: b.h, l: b.l, c: b.c };
  }
  if (cur) out.push(cur);
  return out;
}

/** Round prices between lo and hi for the axis: about `count` of them, on 1, 2, 2.5 or 5 × a power of ten. */
export function niceTicks(lo: number, hi: number, count = 6): number[] {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(raw));
  // The step whose number of ticks comes closest to the count asked for.
  const step = [0.5, 1, 2, 2.5, 5, 10].map((m) => m * mag).reduce((a, b) => (Math.abs((hi - lo) / b - count) < Math.abs((hi - lo) / a - count) ? b : a));
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Number(v.toFixed(10)));
  return out;
}

/** How many decimals a price needs, from the prices themselves (NQ quarters: 2; EURUSD: 5). */
export function priceDecimals(values: readonly number[]): number {
  let d = 0;
  for (const v of values) {
    const s = String(v);
    const i = s.indexOf('.');
    if (i >= 0) d = Math.max(d, Math.min(5, s.length - i - 1));
  }
  return d;
}

export interface Position {
  direction: 1 | -1;
  entry: number;
  stop: number | null;
  target: number | null;
  exit: number | null;
  /** Entry to stop, in price; null without a stop. */
  risk: number | null;
  /** The target as R; null without a stop or a target. */
  targetR: number | null;
  /** The exit as R. */
  exitR: number | null;
}

/** The trade as a position, or null without an entry price. */
export function position(t: { direction: string; entry_price: number | null; stop_loss: number | null; take_profit: number | null; exit_price: number | null }): Position | null {
  if (t.entry_price == null) return null;
  const direction = t.direction === 'Short' ? -1 : 1;
  const risk = t.stop_loss != null && t.stop_loss !== t.entry_price ? Math.abs(t.entry_price - t.stop_loss) : null;
  const asR = (px: number | null) => (px == null || risk == null ? null : (direction * (px - t.entry_price!)) / risk);
  return { direction, entry: t.entry_price, stop: t.stop_loss, target: t.take_profit, exit: t.exit_price, risk, targetR: asR(t.take_profit), exitR: asR(t.exit_price) };
}

/** A zoom about `at` (0–1 across the view): the new first and last bar shown, kept inside the data and at least `min` bars wide. */
export function zoomView(view: { from: number; to: number }, total: number, factor: number, at: number, min = 12): { from: number; to: number } {
  const width = view.to - view.from + 1;
  const next = Math.max(Math.min(min, total), Math.min(total, Math.round(width * factor)));
  const pivot = view.from + at * width;
  let from = Math.round(pivot - at * next);
  from = Math.max(0, Math.min(total - next, from));
  return { from, to: from + next - 1 };
}

/** A pan by `bars` (positive: later), kept inside the data. */
export function panView(view: { from: number; to: number }, total: number, bars: number): { from: number; to: number } {
  const width = view.to - view.from;
  const from = Math.max(0, Math.min(total - 1 - width, view.from + bars));
  return { from, to: from + width };
}

/**
 * Whether one price file serves both trades: the same instrument, with NQ and MNQ the same prices.
 * 'Other' never matches — it can be any market.
 */
export function samePrices(a: string, b: string): boolean {
  if (a === 'Other' || b === 'Other') return false;
  const fam = (s: string) => (s === 'MNQ' ? 'NQ' : s);
  return fam(a) === fam(b);
}
