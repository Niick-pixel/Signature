-- Rollback of 058_cold_read.sql. The trades are untouched; only the Cold Read history goes.
DROP TRIGGER IF EXISTS dv_cold_reads_insert;
DROP TRIGGER IF EXISTS dv_cold_reads_update;
DROP TRIGGER IF EXISTS dv_cold_reads_delete;
DROP INDEX IF EXISTS idx_cold_reads_trade;
DROP TABLE IF EXISTS cold_reads;
