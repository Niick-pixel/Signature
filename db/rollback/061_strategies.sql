-- Rolls back 061_strategies.sql: every strategy, its page and its links go. The chart files stay in the screenshots folder.
-- Run with `npm run migrate:rollback 061`, the app closed, after a backup. Trades are not touched.
DROP TABLE IF EXISTS strategy_trades;
DROP TABLE IF EXISTS strategy_shots;
DROP TABLE IF EXISTS strategies;
