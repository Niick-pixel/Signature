/*
  lib/bars/sim (the Replay): picking a session, what is visible at the cursor (a forming candle stays
  forming), and fills — no spread, gap past the stop at the open, stop first, target never better,
  limits — with MFE/MAE in points and R, and the approximate measure for trades that weren't replayed.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  approxExcursion, checkOrder, closePosition, freshPosition, historyFor, pickDay, playableDays, resultOf,
  sessionWindow, simulate, stepPosition, visible, type Order,
} from '../lib/bars/sim.ts';
import type { Bar } from '../lib/bars/bars.ts';

const M = 60_000;
const T0 = Date.parse('2025-11-05T15:00:00Z');
const bar = (i: number, o: number, h: number, l: number, c: number): Bar => ({ t: T0 + i * M, o, h, l, c });
const days = Array.from({ length: 14 }, (_, i) => `2025-10-${String(10 + i).padStart(2, '0')}`);
const long = (o: Partial<Order> = {}): Order => ({ side: 'Long', type: 'market_close', entry: 100, stop: 90, target: 120, placedAt: T0, ...o });

test('sessions: ten days of history first, played days left out until all are played, random in the rest', () => {
  assert.deepEqual(playableDays(days, []), days.slice(10));
  assert.deepEqual(playableDays(days, [days[10], days[11]]), days.slice(12));
  assert.deepEqual(playableDays(days, days.slice(10)), days.slice(10), 'all played: start over');
  assert.equal(pickDay(days, [], () => 0), days[10]);
  assert.equal(pickDay(days, [], () => 0.999), days[13]);
  assert.equal(pickDay(days.slice(0, 10), []), null, 'not enough history');
  assert.deepEqual(historyFor(days, days[12]), days.slice(2, 12));
  const w = sessionWindow('2025-11-05');
  assert.equal(w.open, Date.parse('2025-11-05T12:00:00Z'), '07:00 New York in winter');
  assert.equal(w.end, Date.parse('2025-11-05T22:00:00Z'));
});

test('visible: nothing at or after the cursor; a 5m candle forms from the minutes seen', () => {
  const bars = [bar(0, 10, 11, 9, 10), bar(1, 10, 15, 10, 14), bar(2, 14, 14, 5, 6), bar(3, 6, 7, 6, 7)];
  assert.equal(visible(bars, T0 + 2 * M, '1m').length, 2);
  assert.deepEqual(visible(bars, T0 + 2 * M, '5m'), [{ t: T0, o: 10, h: 15, l: 9, c: 14 }], 'forming, not the full candle');
  assert.deepEqual(visible(bars, T0 + 4 * M, '5m'), [{ t: T0, o: 10, h: 15, l: 5, c: 7 }]);
  assert.deepEqual(visible(bars, T0, '5m'), []);
});

test('orders: stop and target on the right sides', () => {
  assert.equal(checkOrder(long()), null);
  assert.match(checkOrder(long({ stop: 105 }))!, /below/);
  assert.match(checkOrder(long({ target: 95 }))!, /above/);
  assert.match(checkOrder({ side: 'Short', entry: 100, stop: 95, target: 80 })!, /above/);
  assert.match(checkOrder({ side: 'Long', entry: NaN, stop: 1, target: 2 })!, /Place/);
});

test('market at close: target and stop, stop first when a bar touches both, never a better target', () => {
  const o = long();
  const tp = simulate(o, [bar(1, 100, 110, 95, 108), bar(2, 108, 130, 105, 125)]);
  assert.equal(tp.reason, 'TP');
  assert.equal(tp.exit, 120, 'at the target, not the high');
  const both = simulate(o, [bar(1, 100, 125, 85, 110)]);
  assert.equal(both.reason, 'SL');
  assert.equal(both.exit, 90);
  const r = resultOf(o, tp)!;
  assert.equal(r.r, 2);
  assert.equal(r.maePoints, 5);
  assert.equal(r.mfeR, 2);
  assert.equal(r.reached1R, true);
  // The decision bar itself (placedAt) is not replayed: a market order starts on the next minute.
  assert.equal(simulate(o, [bar(0, 100, 200, 0, 100), bar(1, 100, 101, 99, 100)]).status, 'open');
});

test('a gap past the stop fills at the open', () => {
  const o = long();
  const p = simulate(o, [bar(1, 100, 104, 96, 97), bar(2, 85, 88, 80, 82)]);
  assert.equal(p.reason, 'SL');
  assert.equal(p.exit, 85);
  assert.equal(resultOf(o, p)!.r, -1.5);
  const s = { side: 'Short', type: 'market_close', entry: 100, stop: 110, target: 80, placedAt: T0 } as Order;
  assert.equal(simulate(s, [bar(1, 112, 115, 111, 113)]).exit, 112);
});

test('limits: fill at the price, can stop out on the fill bar, never reach the target there; cancelled when the target trades first', () => {
  const o = long({ type: 'limit_click', entry: 95, stop: 90, target: 105, placedAt: T0 });
  assert.equal(freshPosition(o).status, 'pending');
  const filled = simulate(o, [bar(0, 100, 101, 98, 99), bar(1, 99, 106, 94, 104)]);
  assert.equal(filled.status, 'open', 'the fill bar reached 106 but the target does not count there');
  assert.equal(filled.fill, 95);
  assert.equal(filled.maePoints, 1);
  const out = simulate(o, [bar(0, 100, 101, 89, 99)]);
  assert.equal(out.reason, 'SL');
  assert.equal(out.exit, 90);
  const gone = simulate(o, [bar(0, 100, 106, 98, 104)]);
  assert.equal(gone.status, 'cancelled');
});

test('closing by hand or at the bell; a pending limit is cancelled', () => {
  const o = long();
  let p = stepPosition(o, freshPosition(o), bar(1, 100, 112, 98, 111));
  assert.equal(p.reached1R, true);
  p = closePosition(o, p, T0 + 2 * M, 107, 'Manual');
  const r = resultOf(o, p)!;
  assert.equal(r.reason, 'Manual');
  assert.equal(r.r, 0.7);
  assert.equal(r.maxR, 1.2);
  const lim = long({ type: 'limit_click', entry: 95 });
  assert.equal(closePosition(lim, freshPosition(lim), T0, 100, 'Time').status, 'cancelled');
});

test('approximate MFE/MAE: CFD bars moved onto the trade price, stop first, null when not covered', () => {
  const bars = [bar(0, 200, 201, 199, 200), bar(1, 200, 208, 197, 206), bar(2, 206, 215, 204, 212)];
  // The trade says 100 at minute 0, where the CFD closed at 200: shift −100.
  const x = approxExcursion({ side: 'Long', entry: 100, stop: 90, entryAt: T0 + 20_000, exitAt: T0 + 2 * M }, bars)!;
  assert.equal(x.mfePoints, 15);
  assert.equal(x.maePoints, 3);
  assert.equal(x.reached1R, true);
  assert.equal(approxExcursion({ side: 'Long', entry: 100, stop: 90, entryAt: T0 - 10 * M, exitAt: T0 }, bars), null);
  assert.equal(approxExcursion({ side: 'Long', entry: 100, stop: 90, entryAt: T0, exitAt: T0 + 30 * M }, bars), null, 'the exit is past the data');
});
