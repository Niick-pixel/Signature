/* The date picker's reading and writing, and which steps of a path fold away. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dayAllowed, pickWeeks, readPick, shiftMonth, writePick } from '../lib/datePick';
import { foldedSteps } from '../lib/pathFold';

const S = (...s: string[]) => s.map((status) => ({ status })) as never;

test('path: a finished step waits for the one beside it', () => {
  const no = (n: number) => Array(n).fill(false);
  assert.deepEqual(foldedSteps(S('done', 'active', 'locked', 'locked'), no(4), 2), [false, false, false, false]);
  assert.deepEqual(foldedSteps(S('done', 'done', 'done', 'active'), no(4), 2), [true, true, false, false]);
});
test('path: a step with its row to itself, or in one column, folds as soon as it is done', () => {
  assert.deepEqual(foldedSteps(S('done', 'active', 'locked'), [true, true, false], 2), [true, false, false]);
  assert.deepEqual(foldedSteps(S('done', 'active'), [false, false], 1), [true, false]);
  assert.deepEqual(foldedSteps([], [], 2), []);
});
test('path: a wide step breaks the row before it', () => {
  assert.deepEqual(foldedSteps(S('done', 'active', 'done', 'done'), [false, true, false, false], 2), [true, false, true, true]);
});
test('date picker: reads and writes each kind of field as the browser keeps it', () => {
  assert.deepEqual(readPick('date', '2026-12-23'), { day: '2026-12-23', hour: null, minute: null });
  assert.deepEqual(readPick('datetime-local', '2026-12-23T08:05'), { day: '2026-12-23', hour: 8, minute: 5 });
  assert.deepEqual(readPick('time', '14:30'), { day: null, hour: 14, minute: 30 });
  assert.deepEqual(readPick('date', ''), { day: null, hour: null, minute: null });
  for (const [k, v] of [['date', '2026-02-01'], ['datetime-local', '2026-02-01T00:00'], ['time', '00:00']] as const) assert.equal(writePick(k, readPick(k, v)), v);
  assert.equal(writePick('datetime-local', { day: null, hour: 9, minute: 0 }), '');
});
test('date picker: six whole weeks from Monday, every day once, through a leap February', () => {
  for (const [y, m] of [[2026, 11], [2028, 1], [2027, 1]]) {
    const w = pickWeeks(y, m);
    assert.equal(w.length, 42);
    assert.equal(new Date(`${w[0].day}T00:00Z`).getUTCDay(), 1);
    assert.equal(new Set(w.map((d) => d.day)).size, 42);
    assert.equal(w.filter((d) => d.inMonth).length, new Date(Date.UTC(y, m + 1, 0)).getUTCDate());
  }
});
test('date picker: limits and months across a year', () => {
  assert.ok(dayAllowed('2026-12-23', '2026-12-23T09:00', '') && !dayAllowed('2026-12-22', '2026-12-23', '') && !dayAllowed('2026-12-24', '', '2026-12-23'));
  assert.deepEqual(shiftMonth({ year: 2026, month: 11 }, 1), { year: 2027, month: 0 });
  assert.deepEqual(shiftMonth({ year: 2026, month: 0 }, -1), { year: 2025, month: 11 });
});
test('the tab pill keeps one fill: nothing animates it on the way', () => {
  assert.ok(!/'--lg-fill':/.test(readFileSync('components/shell/TitleBar.tsx', 'utf8')));
});
