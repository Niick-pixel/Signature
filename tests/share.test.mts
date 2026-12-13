/* Share cards' figures: the ranges (weeks start Monday), money vs R, the curve, the best day. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { shareFigures, shareRange, shiftAnchor, shareLabel } from '../lib/share.ts';
import type { Trade } from '../lib/types.ts';

const T = (id: string, date: string, pnl: number | null, r: number, outcome = r > 0 ? 'Win' : 'Loss', deleted = false) =>
  ({ id, date: `${date}T14:00:00`, pnl_dollars: pnl, risk_dollars: null, r_multiple: r, account: 'Live', outcome,
     instrument: 'EURUSD', direction: 'Long', setup_type: 'Break', deleted_at: deleted ? '2026-12-01' : null, undated: false } as unknown as Trade);

test('ranges: a day; a week from Monday to Sunday (a Sunday anchor stays in its week); a calendar month', () => {
  assert.deepEqual(shareRange('day', '2026-03-20'), { from: '2026-03-20', to: '2026-03-20' });
  assert.deepEqual(shareRange('week', '2026-03-20'), { from: '2026-03-16', to: '2026-03-22' });
  assert.deepEqual(shareRange('week', '2026-03-22'), { from: '2026-03-16', to: '2026-03-22' }, 'Sunday');
  assert.deepEqual(shareRange('week', '2026-03-16'), { from: '2026-03-16', to: '2026-03-22' }, 'Monday');
  assert.deepEqual(shareRange('month', '2026-02-11'), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(shareRange('month', '2024-02-11'), { from: '2024-02-01', to: '2024-02-29' }, 'leap year');
});

test('stepping and labels', () => {
  assert.equal(shiftAnchor('day', '2026-03-01', -1), '2026-02-28');
  assert.equal(shiftAnchor('week', '2026-03-20', 1), '2026-03-27');
  assert.equal(shiftAnchor('month', '2026-12-31', 1), '2027-01-01');
  assert.equal(shareLabel('day', '2026-03-20', '2026-03-20'), 'Friday, 20 March 2026');
  assert.equal(shareLabel('month', '2026-03-01', '2026-03-31'), 'March 2026');
  assert.equal(shareLabel('week', '2026-03-16', '2026-03-22'), '16 – 22 March 2026');
  assert.equal(shareLabel('week', '2026-03-30', '2026-04-05'), '30 Mar – 5 Apr 2026');
});

test('a priced week: money totals, win rate, green and red days, the curve in $, the best day', () => {
  const f = shareFigures([
    T('a', '2026-03-16', 200, 2), T('b', '2026-03-16', -100, -1), T('c', '2026-03-18', -50, -0.5),
    T('d', '2026-03-20', 300, 3), T('x', '2026-03-23', 999, 9), T('z', '2026-03-17', 999, 9, 'Win', true),
    T('m', '2026-03-19', null, 0, 'Not taken'),
  ], 'week', '2026-03-18');
  assert.equal(f.taken, 4, 'outside the week, deleted and not-taken trades are left out');
  assert.equal(f.net, 350);
  assert.equal(f.netR, 3.5);
  assert.equal(f.winRate, 0.5);
  assert.equal(f.greenDays, 2);
  assert.equal(f.redDays, 1);
  assert.equal(f.days.length, 7);
  assert.equal(f.curveMoney, true);
  assert.deepEqual(f.curve, [0, 100, 50, 350]);
  assert.deepEqual(f.best, { day: '2026-03-20', value: 300, money: true });
  assert.equal(f.trades.length, 0, 'trade rows only on a day card');
});

test('no money written: net is null, never zero; the curve falls back to R', () => {
  const f = shareFigures([T('a', '2026-03-02', null, 1.5), T('b', '2026-03-03', 50, -1)], 'month', '2026-03-10');
  assert.equal(f.unpriced, 1);
  assert.equal(f.net, 50, 'summed from the trades that have it');
  assert.equal(f.curveMoney, false, 'one traded day has no money');
  assert.deepEqual(f.curve, [0, 1.5, 0.5]);
  const none = shareFigures([T('a', '2026-03-02', null, -1)], 'month', '2026-03-10');
  assert.equal(none.net, null);
  assert.equal(none.best, null, 'no green day, no best day');
});

test('a day card lists its trades in time order', () => {
  const f = shareFigures([T('b', '2026-03-20', 10, 1), T('a', '2026-03-20', -5, -0.5)], 'day', '2026-03-20');
  assert.equal(f.trades.length, 2);
  assert.equal(f.trades[0].instrument, 'EURUSD');
  assert.equal(f.trades[0].time, '14:00');
});
