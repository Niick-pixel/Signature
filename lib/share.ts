import { recordedAll } from './tradeCopies';
import type { Trade } from './types';
import { isTaken } from './domain';
import { dayKey } from './calendar';

/*
  Share cards (components/share): one day, one week or one month, as a picture.

  The figures here are the calendar's, counted the same way (taken trades only,
  deleted ones never), so a card never says something the calendar does not.
  Money is summed only from trades that have it; a period with none is null,
  never zero — the card then leads with R.
*/

export type SharePeriod = 'day' | 'week' | 'month';
export const SHARE_PERIODS: readonly SharePeriod[] = ['day', 'week', 'month'];

export interface ShareDay { day: string; pnl: number | null; r: number; taken: number }
export interface ShareTrade { time: string; instrument: string; direction: string; setup: string; outcome: string; r: number | null; pnl: number | null }

export interface ShareFigures {
  period: SharePeriod;
  /** YYYY-MM-DD, both ends included. */
  from: string;
  to: string;
  /** "Friday, 20 March 2026", "16 – 22 March 2026", "March 2026". */
  label: string;
  taken: number;
  wins: number;
  losses: number;
  /** Wins over decided trades; null when nothing was decided. */
  winRate: number | null;
  /** Null when no trade in the period has a dollar figure. */
  net: number | null;
  netR: number;
  /** Trades taken with no dollar figure. */
  unpriced: number;
  greenDays: number;
  redDays: number;
  /** The best traded day, by money where the day has it, else by R. */
  best: { day: string; value: number; money: boolean } | null;
  /** Every day of the period, traded or not, in order. */
  days: ShareDay[];
  /** The running total at the close of each traded day, from zero: money when every traded day has it, else R. */
  curve: number[];
  curveMoney: boolean;
  /** The day's trades, in time order (a day card only). */
  trades: ShareTrade[];
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const parse = (day: string) => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))));
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (day: string, n: number) => { const d = parse(day); d.setUTCDate(d.getUTCDate() + n); return iso(d); };

/** The days a card covers: the day; its week, Monday to Sunday; its calendar month. */
export function shareRange(period: SharePeriod, anchor: string): { from: string; to: string } {
  if (period === 'day') return { from: anchor, to: anchor };
  if (period === 'week') {
    const lead = (parse(anchor).getUTCDay() + 6) % 7;
    const from = addDays(anchor, -lead);
    return { from, to: addDays(from, 6) };
  }
  const d = parse(anchor);
  const from = iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)));
  const to = iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)));
  return { from, to };
}

/** The anchor of the period before or after this one. */
export function shiftAnchor(period: SharePeriod, anchor: string, by: -1 | 1): string {
  if (period === 'day') return addDays(anchor, by);
  if (period === 'week') return addDays(anchor, 7 * by);
  const d = parse(anchor);
  return iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + by, 1)));
}

export function shareLabel(period: SharePeriod, from: string, to: string): string {
  const a = parse(from); const b = parse(to);
  if (period === 'day') return `${WEEKDAYS[a.getUTCDay()]}, ${a.getUTCDate()} ${MONTHS[a.getUTCMonth()]} ${a.getUTCFullYear()}`;
  if (period === 'month') return `${MONTHS[a.getUTCMonth()]} ${a.getUTCFullYear()}`;
  return a.getUTCMonth() === b.getUTCMonth()
    ? `${a.getUTCDate()} – ${b.getUTCDate()} ${MONTHS[b.getUTCMonth()]} ${b.getUTCFullYear()}`
    : `${a.getUTCDate()} ${MONTHS[a.getUTCMonth()].slice(0, 3)} – ${b.getUTCDate()} ${MONTHS[b.getUTCMonth()].slice(0, 3)} ${b.getUTCFullYear()}`;
}

export function shareFigures(trades: readonly Trade[], period: SharePeriod, anchor: string): ShareFigures {
  const { from, to } = shareRange(period, anchor);
  const inside = trades
    .filter((t) => !t.deleted_at && isTaken(t.outcome))
    .filter((t) => { const d = dayKey(t.date); return d >= from && d <= to; })
    .sort((a, b) => a.date.localeCompare(b.date));

  const byDay = new Map<string, ShareDay>();
  for (let d = from; d <= to; d = addDays(d, 1)) byDay.set(d, { day: d, pnl: null, r: 0, taken: 0 });
  let wins = 0; let losses = 0; let net: number | null = null; let netR = 0; let unpriced = 0;
  for (const t of inside) {
    const cell = byDay.get(dayKey(t.date))!;
    cell.taken += 1;
    if (t.outcome === 'Win') wins += 1;
    if (t.outcome === 'Loss') losses += 1;
    if (t.r_multiple != null) { cell.r += t.r_multiple; netR += t.r_multiple; }
    const pnl = recordedAll(t);
    if (pnl == null) unpriced += 1;
    else { cell.pnl = (cell.pnl ?? 0) + pnl; net = (net ?? 0) + pnl; }
  }
  const days = [...byDay.values()];
  const traded = days.filter((d) => d.taken > 0);
  const val = (d: ShareDay) => d.pnl ?? d.r;
  const greenDays = traded.filter((d) => val(d) > 0).length;
  const redDays = traded.filter((d) => val(d) < 0).length;
  const top = traded.reduce<ShareDay | null>((b, d) => (b == null || val(d) > val(b) ? d : b), null);
  const curveMoney = traded.length > 0 && traded.every((d) => d.pnl != null);
  let run = 0;
  const curve = [0, ...traded.map((d) => (run += curveMoney ? d.pnl! : d.r))];
  return {
    period, from, to, label: shareLabel(period, from, to),
    taken: inside.length, wins, losses,
    winRate: wins + losses ? wins / (wins + losses) : null,
    net, netR, unpriced, greenDays, redDays,
    best: top && val(top) > 0 ? { day: top.day, value: val(top), money: top.pnl != null } : null,
    days, curve, curveMoney,
    trades: period === 'day' ? inside.map((t) => ({
      time: t.date.length > 10 ? t.date.slice(11, 16) : '',
      instrument: String(t.instrument ?? ''), direction: String(t.direction ?? ''), setup: String(t.setup_type ?? ''),
      outcome: t.outcome, r: t.r_multiple ?? null, pnl: recordedAll(t) ?? null,
    })) : [],
  };
}
