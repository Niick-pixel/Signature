import 'server-only';
import { getTrade } from './trades';
import { barsTradingDays, readTradingDay } from './marketBars';
import { barMeasure, storeApprox } from './barSessions';
import { approxExcursion } from '../lib/bars/sim';
import { BAR_INSTRUMENTS, around, moved, shiftFor, tradeInstants, tradingDayOf } from '../lib/bars/tradeBars';
import { wallToUtc } from '../lib/traderZone';
import type { Bar } from '../lib/bars/bars';

/*
  The trade page's "On the bars" section: the trade drawn on the Replay data, and its MFE/MAE measured on
  them in the NEW columns (bar_mfe_r …). Nothing here reads or writes mfe_r / mae_r / reached_1r, and none of
  it reaches the execution checks or the Flaw Deck.
*/

export type BarMeasureView = ReturnType<typeof barMeasure>;

export type TradeBarsView =
  | { ok: false; why: string; noData?: true }
  | {
    ok: true;
    day: string;
    bars: Bar[];
    entryAt: number;
    exitAt: number | null;
    /** Points the CFD was moved by to sit on the trade's prices; 0 for a replayed trade. */
    shift: number;
    replayed: boolean;
    levels: { entry: number | null; stop: number | null; target: number | null; exit: number | null };
    measure: BarMeasureView;
    /** Whether "Measure from the bars" can run (an approximate measure, never over a replay's exact one). */
    canMeasure: boolean;
  };

export function tradeBarsView(id: string): TradeBarsView | null {
  const t = getTrade(id);
  if (!t) return null;
  // No Replay data at all: nothing to say on every trade page.
  if (!barsTradingDays().length) return { ok: false, why: 'No Replay data.', noData: true };
  if (t.undated) return { ok: false, why: 'An undated backtest has no day to find on the bars.' };
  if (!(BAR_INSTRUMENTS as readonly string[]).includes(t.instrument)) {
    return { ok: false, why: `The Replay data is US Tech 100; this trade is on ${t.instrument}.` };
  }
  const when = tradeInstants(t, wallToUtc);
  if (!when) return { ok: false, why: 'The trade has no time to find on the bars.' };
  const day = tradingDayOf(when.entryAt);
  const { bars } = readTradingDay(day, '1m');
  if (!bars.length) return { ok: false, why: `No Replay data for ${day}. Settings → Replay data says how to fetch it.` };

  const m = barMeasure(id);
  const replayed = Boolean(m?.sessionId);
  const shift = replayed || t.entry_price == null ? 0 : shiftFor(bars, when.entryAt, t.entry_price) ?? 0;
  const exitAt = when.exitAt ?? null;
  const canMeasure = !replayed && t.entry_price != null && t.stop_loss != null && exitAt != null
    && approxExcursion({ side: t.direction === 'Short' ? 'Short' : 'Long', entry: t.entry_price, stop: t.stop_loss, entryAt: when.entryAt, exitAt }, bars) != null;

  return {
    ok: true, day, entryAt: when.entryAt, exitAt, shift, replayed,
    bars: moved(around(bars, when.entryAt, exitAt), shift),
    levels: { entry: t.entry_price ?? null, stop: t.stop_loss ?? null, target: t.take_profit ?? null, exit: t.exit_price ?? null },
    measure: m, canMeasure,
  };
}

/** Measures MFE/MAE on the bars for a trade that wasn't replayed, and stores it as approximate. */
export function measureTradeOnBars(id: string): { ok: true; measure: BarMeasureView } | { ok: false; why: string } {
  const v = tradeBarsView(id);
  if (!v) return { ok: false, why: 'No such trade.' };
  if (!v.ok) return v;
  if (v.replayed) return { ok: false, why: 'A replayed trade already has its exact measure.' };
  const t = getTrade(id)!;
  if (t.entry_price == null || t.stop_loss == null || v.exitAt == null) return { ok: false, why: 'It needs an entry, a stop and an exit time.' };
  const { bars } = readTradingDay(v.day, '1m');
  const got = approxExcursion({ side: t.direction === 'Short' ? 'Short' : 'Long', entry: t.entry_price, stop: t.stop_loss, entryAt: v.entryAt, exitAt: v.exitAt }, bars);
  if (!got) return { ok: false, why: 'The bars do not cover the whole trade.' };
  storeApprox(id, got);
  return { ok: true, measure: barMeasure(id) };
}
