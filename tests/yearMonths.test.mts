import test from 'node:test';
import assert from 'node:assert/strict';
import { yearMonths, type DayCell } from '../lib/calendar';

const cell = (day: string, totalR: number, pnl: number | null): DayCell => ({ day, pnl, totalR, taken: 1, wins: totalR > 0 ? 1 : 0, losses: totalR < 0 ? 1 : 0, unpriced: pnl == null ? 1 : 0, broken: 0 });
const map = (...c: DayCell[]) => new Map(c.map((x) => [x.day, x]));

test('the year: twelve months, whole weeks from Monday, each day with its own result', () => {
  const y = yearMonths(map(cell('2026-02-03', 1.5, null)), 2026);
  assert.equal(y.length, 12);
  assert.ok(y.every((m) => m.days.length % 7 === 0));
  assert.equal(y[0].month, '2026-01');
  assert.equal(y[0].days.findIndex((d) => d?.day === '2026-01-01'), 3, 'Jan 1 2026 is a Thursday');
  assert.equal(y[1].days.find((d) => d?.day === '2026-02-03')?.value, 1.5);
  assert.equal(y[1].days.find((d) => d?.day === '2026-02-04')?.value, null, 'a day without trades is not a zero');
});

test('the year: a month is in dollars only when every traded day has them, never a mix', () => {
  const [jan, feb] = yearMonths(map(cell('2026-01-05', 1, 100), cell('2026-01-06', -1, -40), cell('2026-02-03', 1, 100), cell('2026-02-04', 2, null), cell('2025-01-05', 9, 900)), 2026);
  assert.equal(jan.pnl, 60); assert.equal(jan.taken, 2); assert.equal(jan.tradedDays, 2);
  assert.equal(feb.pnl, null); assert.equal(feb.r, 3);
});
