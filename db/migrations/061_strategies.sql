-- Strategies (lib/strategy): one project per strategy. Rollback: db/rollback/061_strategies.sql.
-- Additive: three tables of their own; nothing that existed changes.

-- doc        JSON (StrategyDoc): the idea, where it works, indicators, steps, the trade, mistakes, the test, notes.
-- rubric_id  the rubric it is graded on: a custom_rubrics id, 'signature' for Signature Grade, or null.
CREATE TABLE strategies (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  summary     TEXT NOT NULL DEFAULT '',
  status      TEXT NOT NULL DEFAULT 'idea' CHECK (status IN ('idea', 'testing', 'live', 'retired')),
  doc         TEXT NOT NULL CHECK (json_valid(doc)),
  rubric_id   TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- place  where on the page: 'idea', 'example', 'step:<id>', 'indicator:<id>'.
-- kind   examples only: a textbook one, or one that failed.
CREATE TABLE strategy_shots (
  id          TEXT PRIMARY KEY,
  strategy_id TEXT NOT NULL REFERENCES strategies(id) ON DELETE CASCADE,
  place       TEXT NOT NULL,
  path        TEXT NOT NULL,
  caption     TEXT NOT NULL DEFAULT '',
  kind        TEXT CHECK (kind IN ('textbook', 'failed')),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_strategy_shots ON strategy_shots(strategy_id, created_at);

-- Trades put on a strategy by hand (a trade graded on its rubric joins by itself). One strategy each.
CREATE TABLE strategy_trades (
  trade_id    TEXT PRIMARY KEY REFERENCES trades(id) ON DELETE CASCADE,
  strategy_id TEXT NOT NULL REFERENCES strategies(id) ON DELETE CASCADE,
  linked_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_strategy_trades ON strategy_trades(strategy_id);

CREATE TRIGGER dv_strategies_insert AFTER INSERT ON strategies BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_strategies_update AFTER UPDATE ON strategies BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_strategies_delete AFTER DELETE ON strategies BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_strategy_trades_insert AFTER INSERT ON strategy_trades BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_strategy_trades_delete AFTER DELETE ON strategy_trades BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_strategy_trades_update AFTER UPDATE ON strategy_trades BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_strategy_shots_insert AFTER INSERT ON strategy_shots BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_strategy_shots_update AFTER UPDATE ON strategy_shots BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_strategy_shots_delete AFTER DELETE ON strategy_shots BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
