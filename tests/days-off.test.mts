import test from 'node:test';
import assert from 'node:assert/strict';
import { dayRings, fairStreak, weekReport, type DayInput } from '../lib/consistency.ts';
import { breakOn, parseBreaks, quickBreaks } from '../lib/daysOff.ts';

const day = (d: string, x: Partial<DayInput> = {}): DayInput => ({ day: d, checkedIn: false, prepSteps: 0, trades: 0, broke: 0, unfinished: 0, reviewed: false, ...x });
const full = { checkedIn: true, prepSteps: 6, reviewed: true };

test('breaks: only real ranges are kept, in order, and found by day', () => {
  const b = parseBreaks([{ from: '2026-12-21', to: '2026-12-31', name: ' December ' }, { from: '2026-02-30', to: '2026-03-02' }, { from: '2026-05-02', to: '2026-05-01' }, null, { from: '2026-07-06', to: '2026-07-06' }]);
  assert.deepEqual(b, [{ from: '2026-07-06', to: '2026-07-06', name: 'Day off' }, { from: '2026-12-21', to: '2026-12-31', name: 'December' }]);
  assert.equal(breakOn(b, '2026-12-31'), 'December');
  assert.equal(breakOn(b, '2027-01-01'), null);
  assert.deepEqual(parseBreaks('x'), []);
});

test('a day off is no trading day, unless it was traded or every ring was closed', () => {
  const off = dayRings(day('2026-12-22', { off: 'December' }));
  assert.equal(off.tradingDay, false); assert.equal(off.holiday, 'December');
  assert.equal(dayRings(day('2026-12-22', { off: 'December', trades: 1, broke: 1 })).tradingDay, true);
  assert.equal(dayRings(day('2026-12-22', { off: 'December', ...full })).tradingDay, true);
  assert.equal(dayRings(day('2026-12-25', { off: 'December' })).holiday, 'Christmas');
});

test('the streak waits over a break: it neither grows nor breaks, and today off is no break', () => {
  const kept = (d: string) => d <= '2026-12-18' || d >= '2027-01-04';
  const off = (d: string) => d >= '2026-12-21' && d <= '2026-12-31';
  const opts = { tradingOnly: true, restDay: false };
  assert.equal(fairStreak(kept, '2026-12-23', { ...opts, off }, '2026-12-14').current, 5);
  assert.equal(fairStreak(kept, '2027-01-04', { ...opts, off }, '2026-12-14').current, 6);
  assert.equal(fairStreak(kept, '2027-01-04', opts, '2026-12-14').current, 1);
  assert.equal(fairStreak((d) => kept(d) || d === '2026-12-22', '2026-12-23', { ...opts, off }, '2026-12-14').current, 6, 'a day kept inside a break counts');
  assert.deepEqual(fairStreak(kept, '2026-12-23', { ...opts, restDay: true, off }, '2026-12-14').rested, [], 'and a break uses up no rest day');
});

test('the week leaves days off out of its rates', () => {
  const w = weekReport('2026-12-21', [day('2026-12-21', full), day('2026-12-22', { off: 'December' }), day('2026-12-23', { off: 'December' })]);
  assert.equal(w.tradingDays, 1); assert.equal(w.closedDays, 1); assert.equal(w.weakest, null);
});

test('one-tap breaks: December from today in December, its last days before that', () => {
  assert.deepEqual(quickBreaks('2026-12-23').at(-1), { from: '2026-12-23', to: '2026-12-31', name: 'End of December' });
  assert.equal(quickBreaks('2026-12-23')[1].to, '2026-12-25');
  assert.equal(quickBreaks('2026-08-08').length, 2);
  assert.equal(quickBreaks('2026-12-31').some((b) => b.name === 'End of December'), false);
});
