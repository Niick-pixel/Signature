-- A no-trade day as its own entry: a day you were there and took nothing, and why. Rollback: db/rollback/062_no_trade_days.sql.
--
-- Never a trade: it has no result and no R, and no figure counts it. Its own table and not a daily review, because
-- a review row says the day was written about. A trade logged on the same day later wins: the day counts as traded,
-- and the entry stays to be read (lib/noTrade).
CREATE TABLE no_trade_days (
  day        TEXT PRIMARY KEY,
  reason     TEXT NOT NULL,
  note       TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TRIGGER dv_no_trade_days_insert AFTER INSERT ON no_trade_days BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_no_trade_days_update AFTER UPDATE ON no_trade_days BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_no_trade_days_delete AFTER DELETE ON no_trade_days BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
