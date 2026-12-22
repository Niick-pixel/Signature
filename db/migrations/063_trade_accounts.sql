-- One trade on several accounts: the other accounts the same trade was taken on. Rollback: db/rollback/063_trade_accounts.sql.
--
-- The trade keeps its own account, size and P&L in `trades`, exactly as before; each row here is one more account it
-- was copied to. The trade is still one trade: one R, one grade, one win or loss. Only money adds up over accounts
-- (lib/tradeCopies).
--   contracts    its size there; null: the same size as the trade
--   pnl_dollars  what it made there; null: the trade's own P&L, scaled by the size
CREATE TABLE trade_accounts (
  trade_id      TEXT NOT NULL,
  account       TEXT NOT NULL,
  account_label TEXT NOT NULL DEFAULT '' COLLATE NOCASE,
  contracts     REAL CHECK (contracts IS NULL OR contracts > 0),
  pnl_dollars   REAL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (trade_id, account, account_label)
);
CREATE TRIGGER dv_trade_accounts_insert AFTER INSERT ON trade_accounts BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_trade_accounts_update AFTER UPDATE ON trade_accounts BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_trade_accounts_delete AFTER DELETE ON trade_accounts BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
