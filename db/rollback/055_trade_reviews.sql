-- Rollback of 055_trade_reviews.sql: the daily trade reviews go (only what was answered about past trades, never a trade).
DROP TRIGGER IF EXISTS dv_trade_reviews_insert;
DROP TRIGGER IF EXISTS dv_trade_reviews_update;
DROP TRIGGER IF EXISTS dv_trade_reviews_delete;
DROP INDEX IF EXISTS trade_reviews_trade;
DROP TABLE IF EXISTS trade_reviews;
