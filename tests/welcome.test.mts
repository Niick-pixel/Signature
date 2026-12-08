/* The daily welcome's figures: real accounts only, taken trades, the month, the week, the streak, the curve. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { welcomeFigures } from '../lib/welcome.ts';
import type { Trade } from '../lib/types.ts';

const T = (id: string, date: string, pnl: number | null, r: number, account = 'Live', outcome = r > 0 ? 'Win' : 'Loss') =>
  ({ id, date: `${date}T14:00:00`, pnl_dollars: pnl, risk_dollars: null, r_multiple: r, account, outcome, deleted_at: null, undated: false } as unknown as Trade);

test('real accounts only; all-time, month and week; win rate; green days in a row; the curve in $ when every day has money', () => {
  const trades = [
    T('a', '2026-11-20', -100, -1), T('b', '2026-12-01', 200, 2), T('c', '2026-12-07', 50, 0.5), T('d', '2026-12-08', 120, 1.2),
    T('x', '2026-12-08', 999, 9, 'Backtest (FX Replay)'),
  ];
  const f = welcomeFigures(trades, '2026-12-08');
  assert.equal(f.total, 270, 'the backtest is left out');
  assert.equal(f.month, 370);
  assert.equal(f.week, 170, 'Monday 7th and Tuesday 8th');
  assert.equal(f.tradesMonth, 3);
  assert.equal(f.winRate, 0.75);
  assert.equal(f.greenStreak, 3, 'the last three trading days were green');
  assert.deepEqual(f.curve, [-100, 100, 150, 270]);
  assert.equal(f.curveUnit, '$');
  assert.equal(f.lastDay?.day, '2026-12-08');
  assert.ok(Math.abs(f.totalR - 2.7) < 1e-9);
});

test('no money written: totals stay null, the curve is in R', () => {
  const f = welcomeFigures([T('a', '2026-12-01', null, 1), T('b', '2026-12-02', null, -0.5)], '2026-12-08');
  assert.equal(f.total, null);
  assert.equal(f.curveUnit, 'R');
  assert.deepEqual(f.curve, [1, 0.5]);
  assert.equal(f.greenStreak, 0);
});
