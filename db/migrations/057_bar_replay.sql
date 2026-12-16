-- The Replay (blind sessions on the bars fetched with npm run fetch-bars). Rollback: db/rollback/057_bar_replay.sql.
--
-- bar_sessions: one blind session. `day` is the trading day replayed — kept, never shown in the Replay until
-- the session ends. `number` is what the screen calls it ("Session #37"). `plan` is the plan written before
-- Play (JSON), `cursor` the last minute seen (UTC ms), `drawings` the boxes and lines (JSON). `replay_day_id`: the
-- replay day (048) its plan was locked as, with the existing builder; a normal replay day, dated server-side.
CREATE TABLE bar_sessions (
  id         TEXT PRIMARY KEY,
  number     INTEGER NOT NULL,
  day        TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  plan       TEXT,
  cursor     INTEGER,
  tf         TEXT NOT NULL DEFAULT '5m' CHECK (tf IN ('1m', '5m', '15m', '1h', '4h')),
  drawings   TEXT,
  replay_day_id TEXT,
  ended_at   TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_bar_sessions_day ON bar_sessions(day);
CREATE TRIGGER dv_bar_sessions_insert AFTER INSERT ON bar_sessions BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_bar_sessions_update AFTER UPDATE ON bar_sessions BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_bar_sessions_delete AFTER DELETE ON bar_sessions BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;

-- On a trade: the session it was taken in, how it entered, and MFE/MAE measured on the bars. These are NEW
-- columns, shown in their own section of the trade page only. They do not feed mfe_r / mae_r / reached_1r,
-- the execution checks or the Flaw Deck.
--   bar_measure  'replay': exact, from the replay's own fills.  'approx': measured afterwards on the CFD bars
--                around a trade that wasn't replayed, moved onto its prices.
ALTER TABLE trades ADD COLUMN bar_session_id TEXT;
ALTER TABLE trades ADD COLUMN entry_type TEXT CHECK (entry_type IS NULL OR entry_type IN ('market_close', 'limit_click'));
ALTER TABLE trades ADD COLUMN bar_mfe_points REAL;
ALTER TABLE trades ADD COLUMN bar_mae_points REAL;
ALTER TABLE trades ADD COLUMN bar_mfe_r REAL;
ALTER TABLE trades ADD COLUMN bar_mae_r REAL;
ALTER TABLE trades ADD COLUMN bar_reached_1r INTEGER CHECK (bar_reached_1r IS NULL OR bar_reached_1r IN (0, 1));
ALTER TABLE trades ADD COLUMN bar_max_r REAL;
ALTER TABLE trades ADD COLUMN bar_measure TEXT CHECK (bar_measure IS NULL OR bar_measure IN ('replay', 'approx'));
