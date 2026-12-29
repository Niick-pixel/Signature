-- Rollback of 065_cold_day_reads.sql. Only the loaded-day reads of Cold Read go.
DROP TRIGGER IF EXISTS dv_cold_day_reads_insert;
DROP TRIGGER IF EXISTS dv_cold_day_reads_update;
DROP TRIGGER IF EXISTS dv_cold_day_reads_delete;
DROP INDEX IF EXISTS idx_cold_day_reads_answered;
DROP TABLE IF EXISTS cold_day_reads;
