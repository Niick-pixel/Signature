/*
  lib/bars (Replay data): reading a day file, leaving out the closed-market padding, the futures
  trading day, and rolling 1-minute bars up to 5m/15m/1H/4H with 4H anchored to 18:00 New York.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregate, BARS_INSTRUMENT, BARS_LABEL, bucketStart, dayOfFile, dropPadding, filesForTradingDay,
  nyOffsetMinutes, parseDayCsv, tradingDayRange, tradingDaysFrom, type Bar,
} from '../lib/bars/bars.ts';

const F = await import('../scripts/fetch-bars-lib.mjs');
const M = 60_000;
const at = (iso: string) => Date.parse(iso);
const bar = (t: number, o: number, h: number, l: number, c: number): Bar => ({ t, o, h, l, c });
/** n flat bars at one price, a minute apart. */
const flatRun = (from: number, n: number, p: number) => Array.from({ length: n }, (_, i) => bar(from + i * M, p, p, p, p));

test('the app and the fetch script name the same instrument and label', () => {
  assert.equal(BARS_INSTRUMENT, F.INSTRUMENT);
  assert.equal(BARS_LABEL, F.LABEL);
});

test('a day file: header required, bad lines counted not guessed, sorted and one per minute', () => {
  const t = at('2025-11-07T14:30:00Z');
  const csv = ['t,o,h,l,c', `${t + M},2,3,1,2`, `${t},1,2,0.5,1.5`, `${t},1,2,0.5,1.75`, 'x,1,2,3', `${t + 2 * M},5,4,1,2`, `${t + 30_000},1,1,1,1`, ''].join('\r\n');
  const r = parseDayCsv(csv);
  assert.equal(r.ok, true);
  assert.deepEqual(r.bars.map((b) => b.t), [t, t + M]);
  assert.equal(r.bars[0].c, 1.75, 'a repeated minute keeps the later line');
  assert.equal(r.bad, 3, 'not five numbers, high below the open, a time off the minute');
  assert.equal(parseDayCsv('time,open\n1,2').ok, false);
  assert.equal(dayOfFile('2025-11-07.csv'), '2025-11-07');
  assert.equal(dayOfFile('2025-11-07.csv.tmp'), null);
  assert.equal(dayOfFile('notes.csv'), null);
});

test('padding: the Friday close and the weekend go, a lone quiet minute stays', () => {
  // Friday 7 Nov 2025: the last real bar at 21:14 UTC, then padding at its close to midnight.
  const real = [bar(at('2025-11-07T21:12:00Z'), 10, 11, 9, 10.5), bar(at('2025-11-07T21:13:00Z'), 10.5, 10.5, 10.5, 10.5), bar(at('2025-11-07T21:14:00Z'), 10.5, 12, 10, 11)];
  const pad = flatRun(at('2025-11-07T21:15:00Z'), 165, 11);
  const r = dropPadding([...real, ...pad]);
  assert.equal(r.dropped, 165);
  assert.deepEqual(r.bars, real, 'the quiet 21:13 minute is a run of one, so it stays');
});

test('padding: a flat run at a new price is a market, not padding; short runs stay; a run at the start is judged alone', () => {
  const t = at('2025-11-05T15:00:00Z');
  const lead = bar(t, 10, 11, 9, 10);
  // Five flat bars at 12, after a close of 10: a price that traded, kept.
  assert.equal(dropPadding([lead, ...flatRun(t + M, 5, 12)]).dropped, 0);
  // Four flat bars at the carried close: shorter than a run, kept.
  assert.equal(dropPadding([lead, ...flatRun(t + M, 4, 10)]).dropped, 0);
  // A Sunday file opens with padding: nothing before it.
  assert.equal(dropPadding([...flatRun(t, 6, 10), bar(t + 6 * M, 10, 12, 9, 11)]).dropped, 6);
  // A gap in the minutes ends a run.
  assert.equal(dropPadding([lead, ...flatRun(t + M, 3, 10), ...flatRun(t + 10 * M, 3, 10)]).dropped, 0);
  assert.equal(dropPadding([lead, ...flatRun(t + M, 3, 10)], 3).dropped, 3, 'the run length can be set');
});

test('New York clock: winter and summer offsets; the trading day runs 18:00 to 17:00 New York', () => {
  assert.equal(nyOffsetMinutes(at('2025-11-07T12:00:00Z')), -300);
  assert.equal(nyOffsetMinutes(at('2025-07-07T12:00:00Z')), -240);
  // Winter: Thursday 23:00 UTC to Friday 22:00 UTC.
  assert.deepEqual(tradingDayRange('2025-11-07'), { from: at('2025-11-06T23:00:00Z'), to: at('2025-11-07T22:00:00Z') });
  // Summer: an hour earlier in UTC.
  assert.deepEqual(tradingDayRange('2025-07-08'), { from: at('2025-07-07T22:00:00Z'), to: at('2025-07-08T21:00:00Z') });
  // Monday opens on Sunday evening.
  assert.deepEqual(filesForTradingDay('2025-11-03'), ['2025-11-02', '2025-11-03']);
  assert.throws(() => tradingDayRange('7 Nov'));
});

test('trading days: a weekday is listed only when every file its window needs is there', () => {
  assert.deepEqual(tradingDaysFrom(['2025-11-02', '2025-11-03', '2025-11-04']), ['2025-11-03', '2025-11-04']);
  assert.deepEqual(tradingDaysFrom(['2025-11-03', '2025-11-04']), ['2025-11-04'], 'Monday needs Sunday evening');
  assert.deepEqual(tradingDaysFrom(['2025-11-07']), [], 'Friday needs Thursday evening');
});

test('candle starts: minutes and hours on the clock, 4H on 18:00 New York in winter and summer', () => {
  const t = at('2025-11-05T14:37:00Z');
  assert.equal(bucketStart(t, '1m'), t);
  assert.equal(bucketStart(t, '5m'), at('2025-11-05T14:35:00Z'));
  assert.equal(bucketStart(t, '15m'), at('2025-11-05T14:30:00Z'));
  assert.equal(bucketStart(t, '1h'), at('2025-11-05T14:00:00Z'));
  // Winter (UTC−5): 09:37 NY is in the 06:00 NY candle = 11:00 UTC.
  assert.equal(bucketStart(t, '4h'), at('2025-11-05T11:00:00Z'));
  // 18:00 NY opens a candle: 23:00 UTC in winter.
  assert.equal(bucketStart(at('2025-11-05T23:00:00Z'), '4h'), at('2025-11-05T23:00:00Z'));
  assert.equal(bucketStart(at('2025-11-05T22:59:00Z'), '4h'), at('2025-11-05T19:00:00Z'), '17:59 NY is in the 14:00 candle');
  // Summer (UTC−4): 18:00 NY is 22:00 UTC; 02:30 NY is in the 02:00 candle = 06:00 UTC.
  assert.equal(bucketStart(at('2025-07-07T22:00:00Z'), '4h'), at('2025-07-07T22:00:00Z'));
  assert.equal(bucketStart(at('2025-07-08T06:30:00Z'), '4h'), at('2025-07-08T06:00:00Z'));
});

test('aggregate: open first, high max, low min, close last; a short candle stays short', () => {
  const t = at('2025-11-05T14:30:00Z');
  const ones = [bar(t, 10, 12, 9, 11), bar(t + M, 11, 15, 10, 14), bar(t + 4 * M, 14, 14, 7, 8), bar(t + 5 * M, 8, 9, 8, 9)];
  assert.deepEqual(aggregate(ones, '5m'), [bar(t, 10, 15, 7, 8), bar(t + 5 * M, 8, 9, 8, 9)]);
  assert.deepEqual(aggregate(ones, '1m'), ones);
  assert.notEqual(aggregate(ones, '1m'), ones, 'a copy, so the caller can change it');
  // A full winter trading day of minutes makes six 4H candles, the last one three hours long.
  const { from, to } = tradingDayRange('2025-11-05');
  const day: Bar[] = [];
  for (let x = from; x < to; x += M) day.push(bar(x, 1, 2, 0, 1));
  const four = aggregate(day, '4h');
  assert.equal(four.length, 6);
  assert.equal(four[0].t, from);
  assert.equal(aggregate(day, '1h').length, 23);
});
