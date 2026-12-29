-- Cold Read on a loaded day: one row per moment answered. Rollback: db/rollback/065_cold_day_reads.sql.
--
-- A moment is a random minute of the New York morning in the Replay's price data (never chosen for what it
-- shows). There is no trade behind it, so it lives here and not in cold_reads, and it is never counted with
-- the trades. Entry, stop and target are clicks on the chart; the bars say what came of them.
--   day, cursor    the moment: its trading day and minute (UTC ms)
--   choice         'take', 'pass', or 'timeout' (the clock ran out)
--   r, exit_reason what a taken read came to: 'TP', 'SL', or 'Time' (still open at 17:00 New York)
--   pass_long, pass_short   after a pass: whether 2R came before the stop on each side, the stop being
--                  stop_ref points (the usual range just before the moment). 1 it did, 0 it did not.
CREATE TABLE cold_day_reads (
  id            TEXT PRIMARY KEY,
  day           TEXT NOT NULL,
  cursor        INTEGER NOT NULL,
  answered_at   TEXT NOT NULL,
  seconds       REAL,
  row_sweep     INTEGER CHECK (row_sweep IS NULL OR row_sweep IN (0, 1, 2)),
  row_inversion INTEGER CHECK (row_inversion IS NULL OR row_inversion IN (0, 1, 2)),
  row_path      INTEGER CHECK (row_path IS NULL OR row_path IN (0, 1, 2)),
  row_target    INTEGER CHECK (row_target IS NULL OR row_target IN (0, 1, 2)),
  choice        TEXT NOT NULL CHECK (choice IN ('take', 'pass', 'timeout')),
  side          TEXT CHECK (side IS NULL OR side IN ('Long', 'Short')),
  entry         REAL,
  stop          REAL,
  target        REAL,
  r             REAL,
  exit_reason   TEXT CHECK (exit_reason IS NULL OR exit_reason IN ('TP', 'SL', 'Time')),
  pass_long     INTEGER CHECK (pass_long IS NULL OR pass_long IN (0, 1)),
  pass_short    INTEGER CHECK (pass_short IS NULL OR pass_short IN (0, 1)),
  stop_ref      REAL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_cold_day_reads_answered ON cold_day_reads(answered_at);
CREATE TRIGGER dv_cold_day_reads_insert AFTER INSERT ON cold_day_reads BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_cold_day_reads_update AFTER UPDATE ON cold_day_reads BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_cold_day_reads_delete AFTER DELETE ON cold_day_reads BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
