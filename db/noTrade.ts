import 'server-only';
import { getDb } from './index';
import type { NoTradeDay } from '@/lib/noTrade';

/** No-trade days (062). */
export function listNoTradeDays(): NoTradeDay[] {
  return (getDb().prepare('SELECT * FROM no_trade_days ORDER BY day DESC').all() as Record<string, unknown>[]).map((r) => ({ ...r }) as unknown as NoTradeDay);
}
export function getNoTradeDay(day: string): NoTradeDay | null {
  const r = getDb().prepare('SELECT * FROM no_trade_days WHERE day = ?').get(day) as Record<string, unknown> | undefined;
  return r ? { ...r } as unknown as NoTradeDay : null;
}
export function saveNoTradeDay(day: string, reason: string, note: string | null): NoTradeDay {
  getDb().prepare(`INSERT INTO no_trade_days (day, reason, note) VALUES (?, ?, ?)
    ON CONFLICT(day) DO UPDATE SET reason = excluded.reason, note = excluded.note, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`).run(day, reason, note);
  return getNoTradeDay(day)!;
}
export function deleteNoTradeDay(day: string): void { getDb().prepare('DELETE FROM no_trade_days WHERE day = ?').run(day); }
