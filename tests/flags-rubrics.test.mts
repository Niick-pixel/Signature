/* The standard belongs to the rubric a trade was graded with: 70 is the old checklist's line, and only its. */
import test from 'node:test';
import assert from 'node:assert/strict';
const { belowTheStandard, flagsFor, gradeInWords } = await import('../lib/flags');
const { RUBRIC_V2 } = await import('../lib/decision');

const trade = (o: Record<string, unknown>) => ({
  outcome: 'Win', status: 'Settled', account: 'Demo', r_multiple: 2, followed_rules: null, trigger_fired: null, checklist_score: 0,
  grade_letter: null, target_check_passed: true, target_type: 'PDH/PDL', direction: 'Long', premium_discount: 'Discount',
  mistake_tags: [], rubric_version: RUBRIC_V2, ...o,
}) as never;
const keys = (o: Record<string, unknown>) => flagsFor(trade(o)).map((f) => f.key);

test('an A or a B on the newer rubrics is not below the standard, whatever its percentage', () => {
  for (const rubric_version of [RUBRIC_V2, 100]) {
    assert.deepEqual(keys({ rubric_version, grade_letter: 'A', checklist_score: 75 }), []);
    assert.deepEqual(keys({ rubric_version, grade_letter: 'B', checklist_score: 63 }), []);
  }
});

test('a No trade that was taken is', () => {
  assert.deepEqual(keys({ grade_letter: 'F', checklist_score: 50 }), ['took_a_bad_setup']);
  assert.match(flagsFor(trade({ grade_letter: 'F' }))[0].detail, /said no trade/);
});

test('a grade left unfinished never reads as a score of 0', () => {
  assert.deepEqual(keys({}), []);
  assert.equal(belowTheStandard(trade({})), false);
  assert.equal(gradeInWords(trade({})), 'Not graded');
  assert.equal(gradeInWords(trade({ grade_letter: 'F' })), 'No trade');
});

test('the old checklist keeps its line at 70', () => {
  assert.deepEqual(keys({ rubric_version: 3, checklist_score: 69 }), ['took_a_bad_setup']);
  assert.deepEqual(keys({ rubric_version: 3, checklist_score: 70 }), []);
  assert.equal(gradeInWords(trade({ rubric_version: 3, checklist_score: 69 })), '69/100');
});
