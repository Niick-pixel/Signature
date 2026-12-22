-- Rollback of 062_no_trade_days.sql. Trades and reviews are untouched; only the no-trade days go.
DROP TRIGGER IF EXISTS dv_no_trade_days_insert;
DROP TRIGGER IF EXISTS dv_no_trade_days_update;
DROP TRIGGER IF EXISTS dv_no_trade_days_delete;
DROP TABLE IF EXISTS no_trade_days;
