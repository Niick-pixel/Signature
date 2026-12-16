/*
  scripts/fetch-bars (Replay data): the arguments, the days asked for, where each day is kept, how a
  response is read (only a 404 is an empty day: a refusal never is), and how a day is written.
*/
import test from 'node:test';
import assert from 'node:assert/strict';

const F = await import('../scripts/fetch-bars-lib.mjs');

test('arguments: one way to say which days, sane values only', () => {
  assert.equal(F.parseArgs(['--year', '2023']).year, 2023);
  assert.equal(F.parseArgs(['--week', '2025-11-03'], {}).data, './data');
  assert.equal(F.parseArgs(['--year', '2023'], { SIGNATURE_DATA_DIR: '/j' }).data, '/j');
  assert.equal(F.parseArgs(['--year', '2023', '--data', '/x', '--pause', '4000']).pause, 4000);
  assert.ok(F.parseArgs(['--help']).help);
  for (const bad of [[], ['--year', '23'], ['--year', '2023', '--week', '2025-11-03'], ['--week', '3 Nov'], ['--from', '2025-02-01', '--to', '2025-01-01'], ['--year', '2023', '--pause', '10'], ['--nope']]) {
    assert.throws(() => F.parseArgs(bad), undefined, JSON.stringify(bad));
  }
});

test('days: Saturdays skipped, never today or later, a week is five days from its Monday', () => {
  const today = new Date('2026-12-16T12:00:00Z');
  const week = F.daysToFetch(F.parseArgs(['--week', '2025-11-03']), today);
  assert.deepEqual(week, ['2025-11-03', '2025-11-04', '2025-11-05', '2025-11-06', '2025-11-07']);
  const year = F.daysToFetch(F.parseArgs(['--year', '2023']), today);
  assert.equal(year[0], '2023-01-01'); assert.equal(year.at(-1), '2023-12-31');
  assert.ok(year.every((d) => new Date(`${d}T00:00:00Z`).getUTCDay() !== 6));
  assert.equal(year.length, 365 - 52);
  const now = F.daysToFetch(F.parseArgs(['--from', '2026-12-10', '--to', '2026-12-31']), today);
  assert.equal(now.at(-1), '2026-12-15', 'stops before today');
});

test('a response: only a 404 is an empty day; refusals retry; anything else fails', () => {
  assert.equal(F.classify(200), 'data');
  assert.equal(F.classify(404), 'empty');
  for (const s of [429, 500, 503, 0]) assert.equal(F.classify(s), 'retry', String(s));
  assert.equal(F.classify(403), 'fail');
});

test('a day: kept inside its UTC day, sorted, one row a minute, without volume', () => {
  const t = Date.parse('2025-11-03T00:00:00Z');
  const rows = [[t + 120000, 3, 4, 2, 3.5, 9], [t, 1, 2, 0.5, 1.5, 9], [t, 9, 9, 9, 9, 9], [t - 60000, 0, 0, 0, 0, 0], [t + 86_400_000, 0, 0, 0, 0, 0]];
  const kept = F.keepDay(rows, '2025-11-03');
  assert.deepEqual(kept.map((r) => r[0]), [t, t + 120000]);
  assert.equal(F.toCsv(kept), `t,o,h,l,c\n${t},1,2,0.5,1.5\n${t + 120000},3,4,2,3.5\n`);
  assert.equal(F.toCsv([{ timestamp: t, open: 1, high: 2, low: 0, close: 1, volume: 5 }, [t, NaN, 1, 1, 1]]), `t,o,h,l,c\n${t},1,2,0,1\n`);
  assert.equal(F.dayPath('2025-11-03'), 'bars/usatechidxusd/m1/2025/2025-11-03.csv');
  assert.match(F.LABEL, /CFD/); assert.match(F.LABEL, /not NQ/);
});
