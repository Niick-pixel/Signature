/* The trade chart's arithmetic: regrouping bars, round axis prices, the position in R, zoom and pan, which trades share a price file. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { niceTicks, panView, position, priceDecimals, resample, samePrices, zoomView } from '../lib/chart.ts';

const bar = (t: string, o: number, h: number, l: number, c: number) => ({ t: `2026-02-06T${t}:00`, o, h, l, c });

test('resample: five one-minute bars become one five-minute bar on the five-minute mark', () => {
  const bars = [bar('09:30', 10, 12, 9, 11), bar('09:31', 11, 15, 10, 14), bar('09:32', 14, 14, 8, 9), bar('09:33', 9, 10, 9, 10), bar('09:34', 10, 11, 10, 11), bar('09:35', 11, 11, 11, 11)];
  const five = resample(bars, 5);
  assert.equal(five.length, 2);
  assert.deepEqual(five[0], { t: '2026-02-06T09:30:00', o: 10, h: 15, l: 8, c: 11 });
  assert.equal(five[1].t, '2026-02-06T09:35:00');
  assert.equal(resample(bars, 1).length, 6, '1 minute is the bars as they are');
  assert.equal(resample([bar('09:44', 1, 2, 0, 1), bar('09:45', 1, 2, 0, 1)], 15).length, 2, '09:44 and 09:45 sit in different quarters');
});

test('niceTicks: round steps inside the range', () => {
  assert.deepEqual(niceTicks(20181, 20249, 6), [20190, 20200, 20210, 20220, 20230, 20240]);
  const fx = niceTicks(1.0812, 1.0861, 5);
  assert.ok(fx.length >= 4 && fx.every((v) => v >= 1.0812 && v <= 1.0861), JSON.stringify(fx));
  assert.deepEqual(niceTicks(5, 5), [5], 'a flat range is one price');
});

test('priceDecimals: from the prices themselves', () => {
  assert.equal(priceDecimals([20200, 20200.25, 20199.5]), 2);
  assert.equal(priceDecimals([1.08123, 1.0815]), 5);
  assert.equal(priceDecimals([4500]), 0);
});

test('position: the stop is 1R, the target and the exit in R, short or long', () => {
  const long = position({ direction: 'Long', entry_price: 20200, stop_loss: 20180, take_profit: 20250, exit_price: 20226.25 })!;
  assert.equal(long.risk, 20);
  assert.equal(long.targetR, 2.5);
  assert.ok(Math.abs(long.exitR! - 1.3125) < 1e-9);
  const short = position({ direction: 'Short', entry_price: 20200, stop_loss: 20220, take_profit: 20150, exit_price: 20220 })!;
  assert.equal(short.targetR, 2.5);
  assert.equal(short.exitR, -1);
  const noStop = position({ direction: 'Long', entry_price: 100, stop_loss: null, take_profit: 110, exit_price: 105 })!;
  assert.equal(noStop.risk, null); assert.equal(noStop.targetR, null);
  assert.equal(position({ direction: 'Long', entry_price: null, stop_loss: 1, take_profit: 2, exit_price: 3 }), null);
});

test('zoom keeps the bar under the pointer where it was; pan stays inside the data', () => {
  const z = zoomView({ from: 0, to: 99 }, 100, 0.5, 0.5);
  assert.deepEqual(z, { from: 25, to: 74 });
  assert.deepEqual(zoomView({ from: 0, to: 99 }, 100, 0.5, 0), { from: 0, to: 49 }, 'pinned at the left edge');
  assert.deepEqual(zoomView({ from: 40, to: 59 }, 100, 0.1, 0.5), { from: 44, to: 55 }, 'never narrower than twelve bars');
  assert.deepEqual(zoomView({ from: 10, to: 20 }, 100, 50, 0.5), { from: 0, to: 99 }, 'never wider than the data');
  assert.deepEqual(panView({ from: 25, to: 74 }, 100, 40), { from: 50, to: 99 });
  assert.deepEqual(panView({ from: 25, to: 74 }, 100, -40), { from: 0, to: 49 });
});

test('samePrices: NQ and MNQ share a file; Other never does', () => {
  assert.ok(samePrices('NQ', 'MNQ'));
  assert.ok(samePrices('NQ', 'NQ'));
  assert.ok(!samePrices('Other', 'Other'));
  assert.ok(!samePrices('NQ', 'Other'));
});
