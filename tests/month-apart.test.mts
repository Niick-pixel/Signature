/* The calendar's "taken apart" row: R by weekday, session and grade, and the streaks of green and red days. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { monthApart, type DayCell } from '../lib/calendar.ts';
import type { Trade } from '../lib/types.ts';

const T = (id: string, date: string, r: number, session: string, grade: string, outcome = r > 0 ? 'Win' : 'Loss') =>
  ({ id, date: `${date}T14:00:00`, r_multiple: r, session, grade_letter: grade, outcome, deleted_at: null } as unknown as Trade);
const C = (day: string, totalR: number, broken = 0): DayCell => ({ day, pnl: null, totalR, taken: 1, wins: totalR > 0 ? 1 : 0, losses: totalR < 0 ? 1 : 0, unpriced: 1, broken });

test('by weekday, session and grade; streaks in day order; rule breaks; R a traded day', () => {
  const trades = [T('a', '2026-12-01', 2, 'NY AM', 'A'), T('b', '2026-12-02', 1, 'NY AM', 'A+'), T('c', '2026-12-03', -1, 'London', 'B'), T('d', '2026-12-04', -1, 'NY AM', 'B'), T('e', '2026-12-07', 1.5, 'NY AM', 'A')];
  const cells = [C('2026-12-01', 2), C('2026-12-02', 1, 1), C('2026-12-03', -1), C('2026-12-04', -1), C('2026-12-07', 1.5)];
  const m = monthApart(trades, cells, (t) => t.grade_letter, ['Asia', 'London', 'NY AM']);
  assert.deepEqual(m.weekday.map((b) => [b.label, b.n, b.r]), [['Mon', 1, 1.5], ['Tue', 1, 2], ['Wed', 1, 1], ['Thu', 1, -1], ['Fri', 1, -1]]);
  assert.deepEqual(m.session.map((b) => b.label), ['London', 'NY AM'], 'only sessions traded');
  assert.deepEqual(m.grade.map((b) => [b.label, b.n]), [['A+', 1], ['A', 2], ['B', 2]]);
  assert.deepEqual(m.streak, { current: { kind: 'green', days: 1 }, longestGreen: 2, longestRed: 2 });
  assert.equal(m.ruleBreaks, 1);
  assert.equal(m.avgPerDay, 2.5 / 5);
});
