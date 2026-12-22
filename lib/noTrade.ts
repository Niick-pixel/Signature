import { isBacktest, isHypothetical, isTaken } from './domain';
import type { Trade } from './types';

/*
  A no-trade day: a day you were there and took nothing, logged on purpose with one tap. It is not a trade: no
  result, no R, in no figure. A trade really taken that day wins over it, and a backtest or a missed trade does
  not (you can study on a day you sat out).
*/

/** Why nothing was taken. In no order of merit, and none is chosen for you. */
export const NO_TRADE_REASONS = [
  'No setup', 'Not clear enough', 'News', 'Planned day off', 'Not in the right state', 'Hit a limit', 'Away', 'Another reason',
] as const;
export type NoTradeReason = typeof NO_TRADE_REASONS[number];

export interface NoTradeDay { day: string; reason: string; note: string | null; created_at: string; updated_at: string }

export const isNoTradeReason = (v: unknown): v is NoTradeReason => (NO_TRADE_REASONS as readonly unknown[]).includes(v);

type T = Pick<Trade, 'account' | 'outcome' | 'status' | 'date' | 'deleted_at'>;
/** A trade really taken: the kind that makes a day a traded day. */
export const wasTraded = (t: T) => !t.deleted_at && t.status !== 'Planned' && !isBacktest(t.account) && !isHypothetical(t.account) && isTaken(t.outcome);
export const tradedDays = (trades: readonly T[]) => new Set(trades.filter(wasTraded).map((t) => t.date.slice(0, 10)));

/** The entries that still stand: those on days with no trade taken. */
export function standing<E extends { day: string }>(entries: readonly E[], trades: readonly T[]): E[] {
  const traded = tradedDays(trades);
  return entries.filter((e) => !traded.has(e.day));
}

export const noTradeLine = (e: Pick<NoTradeDay, 'reason' | 'note'>) => `No trade: ${e.reason.toLowerCase()}${e.note ? `. ${e.note}` : ''}`;
