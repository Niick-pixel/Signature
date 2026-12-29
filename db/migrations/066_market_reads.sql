-- Market read: the higher time frames, looked at every two weeks or once a month. Rollback: db/rollback/066_market_reads.sql.
--
-- Investigation only: no trade, grade, rule or statistic reads this table.
--   read_on       the local day it was made
--   answers       the taps and lines, as JSON (lib/marketRead.ts MarketAnswers)
--   outcome       said later by the trader: 'played', 'partly', 'not', 'open'
--   weekly_shot, daily_shot   charts, relative to data/screenshots like every other
CREATE TABLE market_reads (
  id          TEXT PRIMARY KEY,
  read_on     TEXT NOT NULL,
  answers     TEXT NOT NULL,
  outcome     TEXT CHECK (outcome IS NULL OR outcome IN ('played', 'partly', 'not', 'open')),
  weekly_shot TEXT,
  daily_shot  TEXT
);
CREATE INDEX idx_market_reads_read_on ON market_reads(read_on);
CREATE TRIGGER dv_market_reads_insert AFTER INSERT ON market_reads BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_market_reads_update AFTER UPDATE ON market_reads BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_market_reads_delete AFTER DELETE ON market_reads BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
