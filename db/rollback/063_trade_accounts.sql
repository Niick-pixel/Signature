-- Rollback of 063_trade_accounts.sql. Every trade keeps its own account and P&L; only the other accounts go.
DROP TRIGGER IF EXISTS dv_trade_accounts_insert;
DROP TRIGGER IF EXISTS dv_trade_accounts_update;
DROP TRIGGER IF EXISTS dv_trade_accounts_delete;
DROP TABLE IF EXISTS trade_accounts;
