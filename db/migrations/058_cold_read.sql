-- Cold Read (Study → Cold Read): one row per item shown. Rollback: db/rollback/058_cold_read.sql.
--
-- An item is a past decision seen cold: a Replay decision frozen at its decision candle ('replay'), or a
-- screenshot masked right of its entry line ('screenshot'). No date is shown until the reveal. The four
-- Rubric v2 rows are graded on a clock, then Take / Pass and a target. What the trade logged (its rows,
-- grade, decision and R) is read from the trade itself at reveal and in the stats, never copied here.
--   shown_at     when the item appeared (the clock starts here, on the server's time)
--   answered_at  when it was answered; null if it was left
--   seconds      the time taken to answer
--   choice       'take', 'pass', or 'timeout' (the clock ran out)
-- An item is not shown again within 30 days of being shown (lib/coldRead).
CREATE TABLE cold_reads (
  id            TEXT PRIMARY KEY,
  trade_id      TEXT NOT NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('replay', 'screenshot')),
  shown_at      TEXT NOT NULL,
  answered_at   TEXT,
  seconds       REAL,
  row_sweep     INTEGER CHECK (row_sweep IS NULL OR row_sweep IN (0, 1, 2)),
  row_inversion INTEGER CHECK (row_inversion IS NULL OR row_inversion IN (0, 1, 2)),
  row_path      INTEGER CHECK (row_path IS NULL OR row_path IN (0, 1, 2)),
  row_target    INTEGER CHECK (row_target IS NULL OR row_target IN (0, 1, 2)),
  choice        TEXT CHECK (choice IS NULL OR choice IN ('take', 'pass', 'timeout')),
  target        TEXT,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_cold_reads_trade ON cold_reads(trade_id, shown_at);
CREATE TRIGGER dv_cold_reads_insert AFTER INSERT ON cold_reads BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_cold_reads_update AFTER UPDATE ON cold_reads BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_cold_reads_delete AFTER DELETE ON cold_reads BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
