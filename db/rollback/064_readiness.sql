-- Rollback of 064_readiness.sql. The rest of each morning stays as it was; only the readiness ratings go.
ALTER TABLE daily_reviews DROP COLUMN readiness;
