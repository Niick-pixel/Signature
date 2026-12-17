-- Path horizons: Now / Next / Someday / Trophies. Rollback: db/rollback/059_path_horizons.sql.
--
-- Additive. Nothing that exists is changed: paths, steps, the Prop panel and prop_payouts keep their rows and
-- columns. Signature never moves money: every fund here is a virtual earmark the trader keeps track of.

-- Next: paths queued to start later. A path with no row here is on Now, as every path is today.
-- supporting  the optional tag that lets a Next path start while the main path is unfinished.
CREATE TABLE path_horizon (
  path_id    TEXT PRIMARY KEY,
  horizon    TEXT NOT NULL DEFAULT 'next' CHECK (horizon IN ('now', 'next')),
  position   INTEGER NOT NULL DEFAULT 0,
  supporting INTEGER NOT NULL DEFAULT 0 CHECK (supporting IN (0, 1)),
  started_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Someday: earned, not bought. An item unlocks when all its conditions are true, and stays unlocked.
-- parent_id   a stage of another item (Support my parents → Retire my parents).
-- touched_at  the last time it was edited, kept or unlocked (stale after 90 days).
CREATE TABLE someday_items (
  id               TEXT PRIMARY KEY,
  title            TEXT NOT NULL,
  type             TEXT NOT NULL CHECK (type IN ('trading', 'gear', 'money', 'skill', 'life', 'family')),
  why              TEXT NOT NULL DEFAULT '',
  cost             REAL CHECK (cost IS NULL OR cost >= 0),
  will_not         TEXT,
  parent_id        TEXT,
  status           TEXT NOT NULL DEFAULT 'locked' CHECK (status IN ('locked', 'unlocked', 'dropped')),
  unlocked_at      TEXT,
  unlocked_by      TEXT,
  promoted_path_id TEXT,
  position         INTEGER NOT NULL DEFAULT 0,
  touched_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- What an item needs. kind:
--   step_done       ref = a path step id
--   fund_at_least   ref = a fund id; value, or value_ref 'cost' (the item's own cost) or 'target' (the fund's target: full)
--   payout_streak   value = consecutive calendar months with at least one payout
--   payout_avg      the 6-month average payout ≥ value, or value_ref 'living' / 'twice_living_and_parents'
--   funded_active   value = funded accounts active at the same time (Prop, read only)
--   item_unlocked   ref = another Someday item
--   manual          confirmed by hand, with a note or a screenshot
CREATE TABLE someday_conditions (
  id            TEXT PRIMARY KEY,
  item_id       TEXT NOT NULL,
  position      INTEGER NOT NULL DEFAULT 0,
  kind          TEXT NOT NULL CHECK (kind IN ('step_done', 'fund_at_least', 'payout_streak', 'payout_avg', 'funded_active', 'item_unlocked', 'manual')),
  ref           TEXT,
  value         REAL,
  value_ref     TEXT CHECK (value_ref IS NULL OR value_ref IN ('cost', 'target', 'living', 'twice_living_and_parents')),
  manual_done   INTEGER NOT NULL DEFAULT 0 CHECK (manual_done IN (0, 1)),
  manual_note   TEXT,
  manual_proof  TEXT,
  manual_at     TEXT
);
CREATE INDEX idx_someday_conditions_item ON someday_conditions(item_id, position);

-- The funds a payout is split into. target_ref 'six_months_living' = 6 × the monthly living costs.
CREATE TABLE funds (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  note       TEXT NOT NULL DEFAULT '',
  position   INTEGER NOT NULL DEFAULT 0,
  target     REAL CHECK (target IS NULL OR target >= 0),
  target_ref TEXT CHECK (target_ref IS NULL OR target_ref IN ('six_months_living')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO funds (id, name, note, position, target_ref) VALUES ('buffer', 'Buffer', '6 × monthly living costs', 0, 'six_months_living');
INSERT INTO funds (id, name, note, position) VALUES
  ('parents', 'Parents', '', 1),
  ('account_budget', 'Account budget', 'The next evaluations', 2),
  ('real_estate', 'Real estate', '', 3),
  ('car', 'Car', '', 4),
  ('fun', 'Fun', 'No questions', 5);

-- Money in and out of a fund, virtual. A payout's split is written once, with the plan and phase of the
-- day, and never recalculated: a plan edited later applies to later payouts only.
CREATE TABLE fund_moves (
  id         TEXT PRIMARY KEY,
  fund_id    TEXT NOT NULL,
  date       TEXT NOT NULL CHECK (date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  amount     REAL NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('split', 'spent', 'adjust')),
  payout_id  TEXT,
  phase      TEXT CHECK (phase IS NULL OR phase IN ('A', 'B')),
  plan_id    TEXT,
  note       TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_fund_moves_fund ON fund_moves(fund_id, date);
CREATE INDEX idx_fund_moves_payout ON fund_moves(payout_id);

-- The payout plan, as versions: the newest is the plan. Percent per fund, phase A until Buffer is full, B after.
CREATE TABLE payout_plans (
  id         TEXT PRIMARY KEY,
  phase_a    TEXT NOT NULL CHECK (json_valid(phase_a)),
  phase_b    TEXT NOT NULL CHECK (json_valid(phase_b)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO payout_plans (id, phase_a, phase_b, created_at) VALUES ('plan-1',
  '{"buffer":60,"parents":10,"account_budget":20,"real_estate":0,"car":0,"fun":10}',
  '{"buffer":0,"parents":10,"account_budget":20,"real_estate":35,"car":25,"fun":10}',
  '2000-01-01T00:00:00.000Z');

INSERT OR IGNORE INTO app_settings (key, value) VALUES ('horizons.living_costs', '900');

-- The three Someday items asked for, with their conditions.
INSERT INTO someday_items (id, title, type, why, position) VALUES
  ('sd-parents', 'Support my parents', 'family', 'They carried me; now some of it goes back to them.', 0);
INSERT INTO someday_conditions (id, item_id, position, kind, value) VALUES
  ('sdc-parents-1', 'sd-parents', 0, 'payout_streak', 1);
INSERT INTO someday_items (id, title, type, why, parent_id, position) VALUES
  ('sd-parents-retire', 'Retire my parents', 'family', 'Stage 2: they stop working because I can cover it, month after month.', 'sd-parents', 1);
INSERT INTO someday_conditions (id, item_id, position, kind, value, value_ref, ref) VALUES
  ('sdc-retire-1', 'sd-parents-retire', 0, 'payout_avg', NULL, 'twice_living_and_parents', NULL),
  ('sdc-retire-2', 'sd-parents-retire', 1, 'payout_streak', 6, NULL, NULL),
  ('sdc-retire-3', 'sd-parents-retire', 2, 'item_unlocked', NULL, NULL, 'sd-parents');

INSERT INTO someday_items (id, title, type, why, position) VALUES
  ('sd-cr-property', 'Learn how property buying works in Costa Rica', 'skill', 'Before any money goes into a property, know the process, the costs and the traps.', 2);
INSERT INTO someday_conditions (id, item_id, position, kind) VALUES
  ('sdc-cr-1', 'sd-cr-property', 0, 'manual');
INSERT INTO someday_items (id, title, type, why, position) VALUES
  ('sd-real-estate', 'Real estate: start passive income', 'money', 'Income that does not depend on the next trade.', 3);
INSERT INTO someday_conditions (id, item_id, position, kind, value, value_ref, ref) VALUES
  ('sdc-re-1', 'sd-real-estate', 0, 'item_unlocked', NULL, NULL, 'sd-cr-property'),
  ('sdc-re-2', 'sd-real-estate', 1, 'funded_active', 3, NULL, NULL),
  ('sdc-re-3', 'sd-real-estate', 2, 'payout_avg', NULL, 'living', NULL),
  ('sdc-re-4', 'sd-real-estate', 3, 'fund_at_least', NULL, 'cost', 'real_estate');

INSERT INTO someday_items (id, title, type, why, cost, will_not, position) VALUES
  ('sd-car', 'Car, paid in cash', 'gear', 'Bought outright, from money the trading made.', 30000, 'No car on installments.', 4);
INSERT INTO someday_conditions (id, item_id, position, kind, value, value_ref, ref) VALUES
  ('sdc-car-1', 'sd-car', 0, 'fund_at_least', 30000, NULL, 'car'),
  ('sdc-car-2', 'sd-car', 1, 'fund_at_least', NULL, 'target', 'buffer'),
  ('sdc-car-3', 'sd-car', 2, 'payout_streak', 6, NULL, NULL);

CREATE TRIGGER dv_path_horizon_insert AFTER INSERT ON path_horizon BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_path_horizon_update AFTER UPDATE ON path_horizon BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_path_horizon_delete AFTER DELETE ON path_horizon BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_someday_items_insert AFTER INSERT ON someday_items BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_someday_items_update AFTER UPDATE ON someday_items BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_someday_items_delete AFTER DELETE ON someday_items BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_fund_moves_insert AFTER INSERT ON fund_moves BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_fund_moves_delete AFTER DELETE ON fund_moves BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_payout_plans_insert AFTER INSERT ON payout_plans BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_someday_conditions_insert AFTER INSERT ON someday_conditions BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_someday_conditions_update AFTER UPDATE ON someday_conditions BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_someday_conditions_delete AFTER DELETE ON someday_conditions BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_funds_update AFTER UPDATE ON funds BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_funds_insert AFTER INSERT ON funds BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_funds_delete AFTER DELETE ON funds BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_fund_moves_update AFTER UPDATE ON fund_moves BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_payout_plans_update AFTER UPDATE ON payout_plans BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_payout_plans_delete AFTER DELETE ON payout_plans BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
