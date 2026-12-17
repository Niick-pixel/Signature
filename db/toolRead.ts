/*
  The position-tool reading on the trade page: which snapshots a trade has, what
  the trade says now, and writing the chips that were tapped — each one into
  trade_edits, so the trade's history shows what came from a picture.
*/
import { getDb } from './index';
import { getTrade } from './trades';
import { shotsFor } from './shots';
import { isBacktest } from '@/lib/domain';
import { TOOL_FIELDS, type ToolField, type TradeNow } from '@/lib/ocr/toolChips';

export interface ToolReadView {
  /** Live/Demo/Eval/Funded trades with a snapshot; backtests and missed trades are left out. */
  available: boolean;
  why: string | null;
  shots: string[];
  now: TradeNow | null;
}

export function toolReadView(id: string): ToolReadView | null {
  const t = getTrade(id);
  if (!t) return null;
  const shots = [...new Set([t.screenshot_path, ...shotsFor(id).map((s) => s.path)].filter((p): p is string => !!p))];
  const now = nowOf(id);
  if (isBacktest(t.account) || t.account === 'Missed') return { available: false, why: 'For live and demo snapshots.', shots, now };
  if (!shots.length) return { available: false, why: 'No screenshot on this trade.', shots, now };
  return { available: true, why: null, shots, now };
}

function nowOf(id: string): TradeNow | null {
  const r = getDb().prepare('SELECT direction, entry_price, stop_loss, take_profit, contracts, pnl_dollars FROM trades WHERE id = ? AND deleted_at IS NULL').get(id) as Record<string, unknown> | undefined;
  if (!r) return null;
  const num = (v: unknown) => (typeof v === 'number' ? v : null);
  return { direction: typeof r.direction === 'string' ? r.direction : null, entry_price: num(r.entry_price), stop_loss: num(r.stop_loss), take_profit: num(r.take_profit), contracts: num(r.contracts), pnl_dollars: num(r.pnl_dollars) };
}

/** Writes the tapped values; each change is one trade_edits row. Unchanged values write nothing. */
export function applyToolFields(id: string, fields: Partial<Record<ToolField, number>>): TradeNow {
  const before = nowOf(id);
  if (!before) throw new Error('No such trade.');
  const db = getDb();
  db.exec('BEGIN');
  try {
    for (const f of TOOL_FIELDS) {
      const v = fields[f];
      if (v == null || before[f] === v) continue;
      db.prepare(`UPDATE trades SET ${f} = ? WHERE id = ?`).run(v, id);
      db.prepare('INSERT INTO trade_edits (trade_id, field, old_value, new_value) VALUES (?, ?, ?, ?)')
        .run(id, f, before[f] == null ? null : String(before[f]), `${v} (read from the snapshot)`);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return nowOf(id)!;
}
