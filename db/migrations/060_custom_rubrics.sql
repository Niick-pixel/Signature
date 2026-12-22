-- Rubrics of your own (lib/customRubric). Rollback: db/rollback/060_custom_rubrics.sql.
--
-- Additive: one table, three nullable columns on trades, and the grade lock recreated to
-- cover them and to let a custom rubric's Step 1 be corrected once, as Signature Grade's can. Signature Grade and every trade
-- already logged are untouched: their rubric_id is NULL.

-- definition  JSON (lib/customRubric RubricDefinition): the ordered steps, the letter bands, the lowest planned R.
-- revision    grows when a rubric that already graded a trade is changed; results are read one revision at a time.
CREATE TABLE custom_rubrics (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  definition  TEXT NOT NULL CHECK (json_valid(definition)),
  revision    INTEGER NOT NULL DEFAULT 1,
  archived_at TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- rubric_version is 100 (its own range: 6 and up stay free for Signature Grade) on a trade graded on a custom rubric; these say which one.
-- rubric_record  JSON (RubricRecord): a copy of the rubric as it was, the answers and when each was given.
--                Editing, archiving or deleting the rubric never reaches it.
ALTER TABLE trades ADD COLUMN rubric_id TEXT;
ALTER TABLE trades ADD COLUMN rubric_rev INTEGER;
ALTER TABLE trades ADD COLUMN rubric_record TEXT;

-- As 050 made it, with 100 beside 5 in the one way through (which never changes which rubric it was), and the
-- rubric's copy and answers locked with the grade.
DROP TRIGGER IF EXISTS trades_grade_at_entry_locked;
CREATE TRIGGER trades_grade_at_entry_locked
BEFORE UPDATE OF rubric_version, score_at_entry, letter_at_entry, trigger_fired_at_entry, grade_at_entry,
  rubric_id, rubric_rev, rubric_record
ON trades FOR EACH ROW
WHEN OLD.status <> 'Planned'
  AND NOT (OLD.rubric_version IN (5, 100) AND NEW.rubric_version = OLD.rubric_version
    AND NEW.rubric_id IS OLD.rubric_id AND NEW.rubric_rev IS OLD.rubric_rev AND OLD.decided_at IS NOT NULL
    AND OLD.step1_edited_at IS NULL AND NEW.step1_edited_at IS NOT NULL)
  AND (
     NEW.rubric_version         IS NOT OLD.rubric_version
  OR NEW.score_at_entry         IS NOT OLD.score_at_entry
  OR NEW.letter_at_entry        IS NOT OLD.letter_at_entry
  OR NEW.trigger_fired_at_entry IS NOT OLD.trigger_fired_at_entry
  OR NEW.grade_at_entry         IS NOT OLD.grade_at_entry
  OR NEW.rubric_id              IS NOT OLD.rubric_id
  OR NEW.rubric_rev             IS NOT OLD.rubric_rev
  OR NEW.rubric_record          IS NOT OLD.rubric_record)
BEGIN
  SELECT RAISE(ABORT, 'The grade at entry is locked once a trade leaves Planned.');
END;

CREATE TRIGGER dv_custom_rubrics_insert AFTER INSERT ON custom_rubrics BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_custom_rubrics_update AFTER UPDATE ON custom_rubrics BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
CREATE TRIGGER dv_custom_rubrics_delete AFTER DELETE ON custom_rubrics BEGIN UPDATE data_version SET v = v + 1 WHERE id = 1; END;
