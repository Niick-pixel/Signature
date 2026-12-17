/*
  The Path editor's words (lib/pathEditor): each measure said back as a sentence, a name suggested for one
  left unnamed, and hints for what a step still lacks — never a block.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { KIND_HELP, KIND_ORDER, criterionSentence, filterWords, stepHints, stepSummary, suggestLabel } from '../lib/pathEditor.ts';
import type { Criterion } from '../lib/path.ts';

const auto = (p: Partial<Criterion> = {}): Criterion => ({ id: 'a', kind: 'auto', label: '', metric: 'count', op: '>=', target: 50, ...p });

test('every kind is offered once, each explained with an example', () => {
  assert.deepEqual([...KIND_ORDER].sort(), ['auto', 'checklist', 'manual', 'number']);
  for (const k of KIND_ORDER) assert.ok(KIND_HELP[k].title && KIND_HELP[k].blurb && KIND_HELP[k].example);
});

test('a measure from trades reads as a sentence, with what it counts', () => {
  assert.equal(criterionSentence(auto()), 'Number of trades at least 50, counting every trade');
  const c = auto({ filter: { accounts: ['Backtest'], preGraded: true, rubric: 'current' } });
  assert.equal(filterWords(c), 'Backtest · current rubric · graded before outcome');
  assert.match(criterionSentence(c), /counting Backtest · current rubric · graded before outcome$/);
  assert.match(criterionSentence(auto({ metric: 'win_rate', op: '<', target: 40 })), /^Win rate \(%\) below 40/);
});

test('a number, a checklist and a tick read plainly', () => {
  assert.equal(criterionSentence({ id: 'n', kind: 'number', label: '', start: 0, target: 18000, op: '>=', unit: '$', step: 500 }), 'From $0 to at least $18,000, $500 a tap');
  assert.equal(criterionSentence({ id: 'c', kind: 'checklist', label: '', items: [{ id: 'i1', text: 'A' }, { id: 'i2', text: ' ' }] }), 'All 1 item ticked');
  assert.equal(criterionSentence({ id: 'c', kind: 'checklist', label: '', items: [] }), 'No items yet');
  assert.equal(criterionSentence({ id: 'm', kind: 'manual', label: '', proof: 'screenshot_or_note' }), 'You tick it, with a screenshot or a note');
  assert.equal(criterionSentence({ id: 'm', kind: 'manual', label: '' }), 'You tick it');
});

test('an unnamed measure is named from what it counts', () => {
  assert.equal(suggestLabel(auto({ filter: { accounts: ['Backtest'], preGraded: true } })), '50 Backtest trades graded before the outcome');
  assert.equal(suggestLabel(auto({ target: 1 })), '1 trade');
  assert.equal(suggestLabel(auto({ metric: 'expectancy', op: '>', target: 0.3 })), 'Expectancy (R) above 0.3');
  assert.equal(suggestLabel({ id: 'n', kind: 'number', label: '', target: 100, unit: 'hours' }), '100 hours');
  assert.equal(suggestLabel({ id: 'n', kind: 'number', label: '', target: 5 }), 'Reach 5');
});

test('hints say what a step lacks; a complete step has none', () => {
  assert.deepEqual(stepHints({ title: '', criteria: [] }), ['No name yet', 'Nothing measures it: only “Mark done” finishes it']);
  assert.deepEqual(stepHints({ title: 'Save', criteria: [{ id: 'n', kind: 'number', label: '', start: 10, target: 10 }] }), ['A number that starts at its target']);
  assert.deepEqual(stepHints({ title: 'List', criteria: [{ id: 'c', kind: 'checklist', label: '', items: [{ id: 'i', text: '' }] }] }), ['A checklist with no items']);
  assert.deepEqual(stepHints({ title: 'Sample', criteria: [auto()] }), []);
});

test('the outline sums a step up by its measures', () => {
  assert.equal(stepSummary({ title: 'x', criteria: [] }), 'Marked done by hand');
  assert.equal(stepSummary({ title: 'x', criteria: [auto({ label: 'Fifty graded' }), { id: 'c', kind: 'checklist', label: '' }] }), 'Fifty graded · Checklist');
});
