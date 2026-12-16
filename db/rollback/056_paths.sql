-- Rollback of 056_paths.sql: back to one path. Steps on other paths go (they are configuration and the
-- goals typed into them); the trading path's steps, their progress and the record stay.
DROP TRIGGER IF EXISTS dv_paths_insert;
DROP TRIGGER IF EXISTS dv_paths_update;
DROP TRIGGER IF EXISTS dv_paths_delete;
DELETE FROM path_steps WHERE path_id <> 'main';
DROP INDEX IF EXISTS idx_path_steps_path;
ALTER TABLE path_steps DROP COLUMN done_note;
ALTER TABLE path_steps DROP COLUMN due_on;
ALTER TABLE path_steps DROP COLUMN path_id;
DROP TABLE IF EXISTS paths;
