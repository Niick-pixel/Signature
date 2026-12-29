-- Rollback of 066_market_reads.sql. Only the market reads go; their chart files stay in data/screenshots.
DROP TRIGGER IF EXISTS dv_market_reads_insert;
DROP TRIGGER IF EXISTS dv_market_reads_update;
DROP TRIGGER IF EXISTS dv_market_reads_delete;
DROP INDEX IF EXISTS idx_market_reads_read_on;
DROP TABLE IF EXISTS market_reads;
