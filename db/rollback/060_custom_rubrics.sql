-- Rolls back 060_custom_rubrics.sql: the rubrics, the three columns go; the grade lock is 050's again.
-- Run with `npm run migrate:rollback 060`, the app closed, after a backup. Trades graded on a custom rubric stay,
-- with their letter and score, but no longer say which rubric or what was answered.
DROP TRIGGER IF EXISTS dv_custom_rubrics_insert;
DROP TRIGGER IF EXISTS dv_custom_rubrics_update;
DROP TRIGGER IF EXISTS dv_custom_rubrics_delete;
DROP TRIGGER IF EXISTS trades_grade_at_entry_locked;
CREATE TRIGGER trades_grade_at_entry_locked
BEFORE UPDATE OF rubric_version, score_at_entry, letter_at_entry, trigger_fired_at_entry, grade_at_entry
ON trades FOR EACH ROW
WHEN OLD.status <> 'Planned'
  AND NOT (OLD.rubric_version = 5 AND NEW.rubric_version = 5 AND OLD.decided_at IS NOT NULL
    AND OLD.step1_edited_at IS NULL AND NEW.step1_edited_at IS NOT NULL)
  AND (
     NEW.rubric_version         IS NOT OLD.rubric_version
  OR NEW.score_at_entry         IS NOT OLD.score_at_entry
  OR NEW.letter_at_entry        IS NOT OLD.letter_at_entry
  OR NEW.trigger_fired_at_entry IS NOT OLD.trigger_fired_at_entry
  OR NEW.grade_at_entry         IS NOT OLD.grade_at_entry)
BEGIN
  SELECT RAISE(ABORT, 'The grade at entry is locked once a trade leaves Planned.');
END;
ALTER TABLE trades DROP COLUMN rubric_record;
ALTER TABLE trades DROP COLUMN rubric_rev;
ALTER TABLE trades DROP COLUMN rubric_id;
DROP TABLE IF EXISTS custom_rubrics;
DELETE FROM app_settings WHERE key = 'rubric.active';
