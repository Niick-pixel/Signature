import 'server-only';
import { getDb } from './index';
import { placeTrade, type AccountOption, type TradeCopy } from '@/lib/tradeCopies';

/** The other accounts a trade was taken on (063). */
type Row = TradeCopy & { trade_id: string };

export function copiesFor(id?: string): Map<string, TradeCopy[]> {
  const db = getDb();
  // A journal rolled back to before 063 still opens: every trade on its own account.
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'trade_accounts'").get()) return new Map();
  const cols = 'SELECT trade_id, account, account_label, contracts, pnl_dollars FROM trade_accounts';
  const rows = (id ? db.prepare(`${cols} WHERE trade_id = ? ORDER BY created_at, rowid`).all(id) : db.prepare(`${cols} ORDER BY created_at, rowid`).all()) as unknown as Row[];
  const out = new Map<string, TradeCopy[]>();
  for (const { trade_id, ...c } of rows) out.set(trade_id, [...(out.get(trade_id) ?? []), { ...c }]);
  return out;
}

/** The whole set for one trade, replaced. A trade on "Funded" takes the name of the first Funded account picked (placeTrade). */
export function saveCopies(tradeId: string, own: { account: string; account_label: string | null }, picked: readonly TradeCopy[], options: readonly AccountOption[]): void {
  const db = getDb();
  const { account_label, copies } = placeTrade(own, picked, options);
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM trade_accounts WHERE trade_id = ?').run(tradeId);
    if (account_label !== own.account_label) db.prepare('UPDATE trades SET account_label = ? WHERE id = ?').run(account_label, tradeId);
    const put = db.prepare('INSERT INTO trade_accounts (trade_id, account, account_label, contracts, pnl_dollars) VALUES (?, ?, ?, ?, ?)');
    for (const c of copies) put.run(tradeId, c.account, c.account_label.trim(), c.contracts, c.pnl_dollars);
    db.exec('COMMIT');
  } catch (err) { db.exec('ROLLBACK'); throw err; }
}
