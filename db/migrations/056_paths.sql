-- Paths (full customisation of the Path). Rollback: db/rollback/056_paths.sql.
--
-- The Path was one list of steps toward a funded account. Now there can be several: the trading one, and
-- bigger goals outside the app (a savings runway, quitting the job, a habit). Each path has its own steps.
--
-- mode         'ordered': one step active at a time, each unlocking the next (the Path as it was).
--              'free':    every step open at once, done in any order (milestones, habits).
-- is_primary   the one the banner, the check-in and the trade form follow. Exactly one is meant to be;
--              db/path.ts keeps it so.
-- target_date  the date the whole goal is aimed at (YYYY-MM-DD), shown as a countdown. Optional.
--
-- Every existing step belongs to the first path, 'main', which keeps the name it had in the app.
CREATE TABLE paths (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  why         TEXT NOT NULL DEFAULT '',
  mode        TEXT NOT NULL DEFAULT 'ordered' CHECK (mode IN ('ordered', 'free')),
  is_primary  INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  target_date TEXT CHECK (target_date IS NULL OR target_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  position    INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO paths (id, name, why, mode, is_primary, position)
  VALUES ('main', 'Funded trader', 'From a proven backtest to a funded account, one step at a time.', 'ordered', 1, 0);

-- Which path a step is on; a step's own date to aim for; the note left when a step was marked done by hand.
ALTER TABLE path_steps ADD COLUMN path_id   TEXT NOT NULL DEFAULT 'main';
ALTER TABLE path_steps ADD COLUMN due_on    TEXT CHECK (due_on IS NULL OR due_on GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]');
ALTER TABLE path_steps ADD COLUMN done_note TEXT;
CREATE INDEX idx_path_steps_path ON path_steps(path_id, position);

CREATE TRIGGER dv_paths_insert AFTER INSERT ON paths BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_paths_update AFTER UPDATE ON paths BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_paths_delete AFTER DELETE ON paths BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
