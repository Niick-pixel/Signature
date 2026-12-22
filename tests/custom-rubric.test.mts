/** Rubrics of your own (060): grading, the frozen copy on a trade, revisions, and never mixing with Signature Grade. */
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Its own journal, never ./data.
process.env.SIGNATURE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'signature-rubric-'));

const lib = await import('../lib/customRubric');
const { DEFAULT_BANDS, STARTERS, fromFile, gradeCustom, maxPoints, readDefinition, rubricProblems, sameDefinition, toFile } = lib;
const { rubricFamily, onDecisionForm, isRubricV2, sameRubric } = await import('../lib/decision');
const { parseTradeInput } = await import('../lib/validate');
const db = await import('../db/index');
const trades = await import('../db/trades');
const rubrics = await import('../db/rubrics');
const { adherenceOf } = await import('../lib/adherence');
const { decisionStats } = await import('../lib/decisionStats');
type Def = import('../lib/customRubric').RubricDefinition;
type Trade = import('../lib/types').Trade;

const vwap = STARTERS.find((s) => s.id === 'vwap')!.definition;
const full = { vwapside: true, trend: 2, pullback: 2, reaction: 2, room: 2, touch: 'First' } as const;

before(() => { db.getDb(); });

const payload = (definition: Def, answers: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  date: '2026-11-20T10:00', instrument: 'NQ', direction: 'Long', session: 'NY AM', reason: 'Rules-based (A+ setup)', setup_type: 'Other',
  htf_bias: 'No bias defined', premium_discount: 'Equilibrium', target_type: 'Other', account: 'Backtest (FX Replay)', status: 'Live',
  outcome: 'Not taken', explanation: '', lesson: null, mistake_tags: [], worked_tags: [], market_tags: [], planned_rr: '2',
  decision: 'take', decided_at: '2026-11-20T15:00:00.000Z', decision_seconds: 12, decision_limit: 60, grade_override: false,
  rubric_record: { name: 'VWAP', definition, answers, times: { trend: 3 } }, ...extra,
});
const log = (definition: Def, answers: Record<string, unknown>, extra: Record<string, unknown> = {}): Trade => {
  const c = parseTradeInput(payload(definition, answers, extra));
  assert.ok(c.ok, c.ok ? '' : c.error);
  return trades.createTrade(c.value);
};

test('the letters follow the share of the points', () => {
  assert.equal(maxPoints(vwap), 8);
  assert.equal(gradeCustom(vwap, full, '2').letter, 'A+');
  assert.equal(gradeCustom(vwap, { ...full, room: 0 }, '2').letter, 'A', '6 of 8 is 75%');
  assert.equal(gradeCustom(vwap, { ...full, room: 0, pullback: 1 }, '2').letter, 'B', '5 of 8 is 62%');
  assert.equal(gradeCustom(vwap, { ...full, room: 0, pullback: 0 }, '2').letter, 'No trade', '4 of 8 is under the B line');
});

test('a gate, a killing zero, a low planned R and a cap each do what they say', () => {
  assert.equal(gradeCustom(vwap, { ...full, vwapside: false }, '2').letter, 'No trade');
  assert.equal(gradeCustom(vwap, { ...full, trend: 0 }, '2').letter, 'No trade', '0 on a step marked so');
  assert.equal(gradeCustom(vwap, full, '1').letter, 'No trade', 'under the lowest planned R');
  assert.equal(gradeCustom({ ...vwap, minR: null }, full, '1').letter, 'A+', 'no lowest planned R: never graded');
  const capped = gradeCustom(vwap, { ...full, touch: 'Third or later' }, '2');
  assert.equal(capped.letter, 'B');
  assert.match(capped.reason, /caps at B/);
  assert.equal(gradeCustom(vwap, { ...full, touch: 'Third or later', room: 0, pullback: 0 }, '2').letter, 'No trade', 'a cap never lifts a grade');
});

test('weights count, and a rounded share never reaches a band', () => {
  const d: Def = { steps: [{ ...vwap.steps[1], id: 'a', weight: 3 } as never, { ...vwap.steps[2], id: 'b' } as never], bands: { aplus: 100, a: 88, b: 50 }, minR: null };
  assert.equal(maxPoints(d), 8);
  const g = gradeCustom(d, { a: 2, b: 1 });
  assert.equal(g.total, 7); assert.equal(g.pct, 87); assert.equal(g.letter, 'B', '87.5% is not 88%');
});

test('an unanswered step is missing, an optional fact is not', () => {
  assert.deepEqual(gradeCustom(vwap, { trend: 2 }).missing.sort(), ['pullback', 'reaction', 'room', 'touch', 'vwapside']);
  const d = { ...vwap, steps: vwap.steps.map((s) => (s.kind === 'fact' ? { ...s, required: false } : s)) };
  assert.ok(!gradeCustom(d, {}).missing.includes('touch'));
});

test('every starter but the blank one can be saved as it is; the blank one says what it needs', () => {
  for (const s of STARTERS) assert.equal(rubricProblems(s.name, s.definition).length === 0, s.id !== 'blank', s.id);
  assert.ok(rubricProblems('', { steps: [], bands: { aplus: 50, a: 60, b: 70 }, minR: null }).length >= 3);
});

test('a definition from outside is cleaned, and an unfinished file refused', () => {
  const d = readDefinition({ steps: [{ kind: 'score', id: '__proto__', label: ' A ', defs: ['x'], weight: 9 }, { kind: 'score', id: 'a', label: 'B', defs: [] }, { kind: 'evil' }, null], bands: { aplus: 900 }, minR: -1 })!;
  assert.equal(d.steps.length, 2);
  assert.notEqual(d.steps[0].id, '__proto__');
  assert.equal((d.steps[0] as { weight: number }).weight, 1);
  assert.deepEqual(d.bands, DEFAULT_BANDS); assert.equal(d.minR, null);
  assert.equal(readDefinition('nope'), null);
  const file = toFile({ name: 'VWAP', description: '', definition: vwap });
  const back = fromFile(JSON.parse(JSON.stringify(file)));
  assert.ok(back.ok && sameDefinition(back.value.definition, vwap));
  assert.equal(fromFile({ ...file, type: 'x' }).ok, false);
  assert.equal(fromFile({ ...file, name: '' }).ok, false);
});

test('a trade on a custom rubric is its own family, with the frozen letter', () => {
  const r = rubrics.createRubric({ name: 'VWAP', description: '', definition: vwap });
  const t = log(vwap, full, { rubric_id: r.id, rubric_rev: r.revision });
  assert.equal(t.rubric_version, 100); assert.equal(t.rubric_id, r.id); assert.equal(t.grade_letter, 'A+'); assert.equal(t.checklist_score, 100);
  assert.equal(rubricFamily(t), 'custom'); assert.equal(isRubricV2(t), false); assert.equal(onDecisionForm(t), true);
  assert.equal(adherenceOf(t), 'followed');
  assert.equal(decisionStats([{ ...t, outcome_at: 'x' }]).n, 0, 'never in the Signature Grade stats');
  assert.equal(sameRubric(t, { rubric_version: 100, rubric_id: 'other' }), false);
  assert.deepEqual(t.rubric_record!.times, { trend: 3 });
  // Changing the rubric afterwards: a new revision, and the trade keeps its copy.
  const changed = rubrics.updateRubric(r.id, { name: 'VWAP 2', description: '', definition: { ...vwap, minR: 3 } })!;
  assert.equal(changed.revision, 2);
  const again = trades.getTrade(t.id)!;
  assert.equal(again.grade_letter, 'A+'); assert.equal(again.rubric_record!.definition.minR, 1.5); assert.equal(again.rubric_record!.name, 'VWAP');
  assert.equal(rubrics.updateRubric(r.id, { name: 'VWAP 3', description: '', definition: changed.definition })!.revision, 2, 'a new name is not a revision');
  assert.equal(rubrics.deleteRubric(r.id).ok, false, 'trades were graded on it');
});

test('a decision with a step unanswered is refused; a miss is not', () => {
  const { trend: _, ...rest } = full;
  const c = parseTradeInput(payload(vwap, rest));
  assert.equal(c.ok, false);
  assert.match(c.ok ? '' : c.error, /Trend/);
  const m = log(vwap, rest, { decision: 'missed', status: 'Settled' });
  assert.equal(m.grade_letter, null, 'an unfinished grade stores no letter');
});

test('the record is locked at the decision and changes once, through the edit', () => {
  const t = log(vwap, full, { rubric_id: 'r1', rubric_rev: 1 });
  assert.throws(() => db.getDb().prepare('UPDATE trades SET rubric_record = NULL WHERE id = ?').run(t.id), /locked/);
  assert.throws(() => db.getDb().prepare("UPDATE trades SET letter_at_entry = 'B' WHERE id = ?").run(t.id), /locked/);
  // A full save cannot slip other answers in.
  const c = parseTradeInput({ ...t, rubric_record: { ...t.rubric_record!, answers: { ...full, trend: 1 } } }, { previous: { explanation: '', lesson: null, quick_log: false, stored: t as unknown as Record<string, unknown> } as never });
  assert.ok(c.ok); assert.equal(c.value.rubric_record!.answers.trend, 2);
  const e = trades.editCustomStep1(t.id, { answers: { ...full, room: 0 }, planned_rr: '3' });
  assert.equal(e.grade_letter, 'A'); assert.equal(e.planned_rr, '3'); assert.equal(e.step1_original!.letter, 'A+'); assert.equal(e.step1_original!.answers.room, 2);
  assert.throws(() => trades.editCustomStep1(t.id, { answers: full }), /already edited/);
  assert.throws(() => trades.editStep1(t.id, { row_sweep: 1 }), /Signature Grade/);
});

test('a backup brings back the rubric version, the record and the grade', () => {
  const t = log(vwap, { ...full, room: 1 }, { rubric_id: 'r9', rubric_rev: 4 });
  db.getDb().prepare('DELETE FROM trades WHERE id = ?').run(t.id);
  const c = parseTradeInput(JSON.parse(JSON.stringify(t)), { restoring: true });
  assert.ok(c.ok);
  const back = trades.importTrade(t.id, c.value, { position_x: null, position_y: null, deleted_at: null, created_at: t.created_at, rubric_version: 100, grade: { score: t.checklist_score, letter: t.grade_letter!, trigger: false } });
  assert.equal(back.rubric_version, 100); assert.equal(back.rubric_rev, 4); assert.equal(back.grade_letter, t.grade_letter);
  assert.deepEqual(back.rubric_record, t.rubric_record);
});

test('the rubric New trade opens with: yours, or Signature Grade once it is gone', () => {
  const r = rubrics.createRubric({ name: 'Mine', description: '', definition: vwap });
  assert.equal(rubrics.activeRubric(), null, 'Signature Grade until you choose');
  assert.equal(rubrics.setActiveRubric(r.id), r.id);
  assert.equal(rubrics.setActiveRubric('nope'), null);
  rubrics.setActiveRubric(r.id); rubrics.archiveRubric(r.id, true);
  assert.equal(rubrics.activeRubric(), null);
  assert.equal(rubrics.deleteRubric(r.id).ok, true);
});
