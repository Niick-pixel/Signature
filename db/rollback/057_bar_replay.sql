-- Rollback of 057_bar_replay.sql. Trades taken in the Replay stay as the backtests they are; they lose the
-- link to their session and the MFE/MAE measured on the bars.
ALTER TABLE trades DROP COLUMN bar_measure;
ALTER TABLE trades DROP COLUMN bar_max_r;
ALTER TABLE trades DROP COLUMN bar_reached_1r;
ALTER TABLE trades DROP COLUMN bar_mae_r;
ALTER TABLE trades DROP COLUMN bar_mfe_r;
ALTER TABLE trades DROP COLUMN bar_mae_points;
ALTER TABLE trades DROP COLUMN bar_mfe_points;
ALTER TABLE trades DROP COLUMN entry_type;
ALTER TABLE trades DROP COLUMN bar_session_id;
DROP TRIGGER IF EXISTS dv_bar_sessions_insert;
DROP TRIGGER IF EXISTS dv_bar_sessions_update;
DROP TRIGGER IF EXISTS dv_bar_sessions_delete;
DROP TABLE IF EXISTS bar_sessions;
