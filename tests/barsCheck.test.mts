/*
  lib/bars/check (Settings → Replay data → Check): missing market days, short days, holidays.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkBars } from '../lib/bars/check.ts';

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
/** Day files from..to as a whole export leaves them: Friday shorter, a little on Sunday, none on Saturday. */
function files(from: string, to: string, change: Record<string, number | null> = {}) {
  const out: { day: string; bars: number }[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    const day = iso(t), wd = new Date(t).getUTCDay();
    if (wd === 6) continue;
    const bars = day in change ? change[day] : wd === 0 ? 60 : wd === 5 ? 1275 : 1335;
    if (bars != null) out.push({ day, bars });
  }
  return out;
}

test('a whole month: nothing missing, Fridays and Sundays are not short', () => {
  const c = checkBars(files('2024-03-01', '2024-03-28'));
  assert.deepEqual([c.first, c.last, c.expected, c.whole], ['2024-03-01', '2024-03-28', 20, 20]);
  assert.deepEqual([c.missing, c.short, c.holidays], [[], [], []]);
});

test('missing days join across a weekend; a separate gap is its own run', () => {
  const c = checkBars(files('2024-03-01', '2024-03-28', { '2024-03-07': null, '2024-03-08': null, '2024-03-11': null, '2024-03-20': null }));
  assert.deepEqual(c.missing, [{ from: '2024-03-07', to: '2024-03-11', days: 3 }, { from: '2024-03-20', to: '2024-03-20', days: 1 }]);
  assert.equal(c.expected - c.whole, 4);
});

test('a half day is short; an early close is not', () => {
  const c = checkBars(files('2024-03-01', '2024-03-28', { '2024-03-12': 600, '2024-03-13': 1155 }));
  assert.deepEqual(c.short, [{ day: '2024-03-12', bars: 600, usual: 1335 }]);
});

test('a folder of nothing but half days is still called short', () => {
  const c = checkBars(files('2024-03-04', '2024-03-07', { '2024-03-04': 500, '2024-03-05': 500, '2024-03-06': 500, '2024-03-07': 500 }));
  assert.equal(c.short.length, 4);
});

test('Christmas and Good Friday are never called missing or short', () => {
  const xmas = checkBars(files('2024-12-16', '2024-12-31', { '2024-12-25': 60 }));
  assert.deepEqual([xmas.missing, xmas.short], [[], []]);
  assert.equal(xmas.holidays[0].day, '2024-12-25');
  const easter = checkBars(files('2024-03-25', '2024-04-03', { '2024-03-29': null }));
  assert.deepEqual([easter.missing, easter.holidays.map((h) => h.name)], [[], ['Good Friday']]);
});

test('no files: nothing to say', () => {
  assert.deepEqual(checkBars([]), { first: null, last: null, expected: 0, whole: 0, missing: [], short: [], holidays: [] });
});
