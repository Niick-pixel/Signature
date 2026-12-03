-- The daily trade review (Study): one past trade a day, looked at again. Additive only: one table.
-- Rollback: db/rollback/055_trade_reviews.sql.
--
-- Which trade the day put up, and what was answered about it — before the result was shown (would I take
-- it again, the grade now, the question on its weakest point) and after (what decided it, does the lesson
-- hold). The trade itself is never touched.
CREATE TABLE trade_reviews (
  day          TEXT PRIMARY KEY CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  trade_id     TEXT NOT NULL,
  answers      TEXT NOT NULL DEFAULT '{}',
  grade_then   TEXT,
  grade_now    TEXT,
  note         TEXT,
  reviewed_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX trade_reviews_trade ON trade_reviews (trade_id);
CREATE TRIGGER dv_trade_reviews_insert AFTER INSERT ON trade_reviews BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_trade_reviews_update AFTER UPDATE ON trade_reviews BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_trade_reviews_delete AFTER DELETE ON trade_reviews BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
