import type { MarketRead } from '@/lib/marketRead';

/** Opens the Market read window (components/market/MarketReadWindow), on a new read or on one to change. Reminders open it by the bare event. */
export const MARKET_OPEN = 'signature:market-open';
/** A read was saved or deleted. */
export const MARKET_CHANGED = 'signature:market-changed';
export const openMarketRead = (read?: MarketRead) => window.dispatchEvent(new CustomEvent(MARKET_OPEN, { detail: read ?? null }));
export interface MarketState { reads: MarketRead[]; every: 'two-weeks' | 'monthly'; due: string | null; today: string }
export const loadMarket = (): Promise<MarketState | null> => fetch('/api/market-reads').then((r) => (r.ok ? r.json() as Promise<MarketState> : null)).catch(() => null);
export const niceDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
