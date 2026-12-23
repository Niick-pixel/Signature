/* scripts/fetch-bars: what its arguments mean, and the days a range asks for. */
import test from 'node:test';
import assert from 'node:assert/strict';
const L = await import('../scripts/fetch-bars-lib.mjs');

const NOW = new Date('2026-12-17T15:00:00Z');

test('the days of a range: Saturdays skipped, nothing past yesterday', () => {
  const days = L.daysToFetch(L.parseArgs(['--from', '2026-11-30', '--to', '2026-12-31']), NOW);
  assert.equal(days[0], '2026-11-30');
  assert.equal(days.at(-1), '2026-12-16');
  assert.ok(!days.includes('2026-12-05'), 'a Saturday');
  assert.equal(days.length, 15, '17 days, two of them Saturdays');
});

test('the script takes a range and a folder', () => {
  const a = L.parseArgs(['--from', '2025-01-01', '--to', '2025-12-31', '--data', 'x']);
  assert.equal(a.from, '2025-01-01');
});
