/*
  db/marketBars (Settings → Replay data): importing the folder a fetch wrote, the summary, and reading a
  trading day with the padding left out. Runs in its own data folder.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sig-bars-'));
process.env.SIGNATURE_DATA_DIR = path.join(tmp, 'journal');
const B = await import('../db/marketBars.ts');

const M = 60_000;
/** A UTC day file: real bars until `closeAt` (UTC ms), then padding at the last close. */
function dayCsv(day: string, closeAt?: number) {
  const start = Date.parse(`${day}T00:00:00Z`);
  const rows = ['t,o,h,l,c'];
  let p = 100, last = p;
  for (let t = start; t < start + 1440 * M; t += M) {
    if (closeAt != null && t >= closeAt) { rows.push(`${t},${last},${last},${last},${last}`); continue; }
    const c = p + ((t / M) % 7) - 3;
    rows.push(`${t},${p},${Math.max(p, c) + 1},${Math.min(p, c) - 1},${c}`);
    p = c; last = c;
  }
  return rows.join('\n') + '\n';
}
function fetchFolder(name: string, days: Record<string, string>, empty: string[] = []) {
  const inst = path.join(tmp, name, 'bars', 'usatechidxusd');
  for (const [d, csv] of Object.entries(days)) {
    fs.mkdirSync(path.join(inst, 'm1', d.slice(0, 4)), { recursive: true });
    fs.writeFileSync(path.join(inst, 'm1', d.slice(0, 4), `${d}.csv`), csv);
  }
  fs.writeFileSync(path.join(inst, 'manifest.json'), JSON.stringify({ instrument: 'usatechidxusd', fetchedWith: 'dukascopy-node 1.46.4', days: {}, empty }));
  return path.join(tmp, name);
}

test('an empty Replay data folder', () => {
  const s = B.barsSummary();
  assert.equal(s.files, 0);
  assert.equal(s.first, null);
  assert.deepEqual(B.barsTradingDays(), []);
});

test('import: copies the fetched days, keeps the holidays, refuses folders without bars', () => {
  assert.equal(B.importBars(path.join(tmp, 'nowhere')).ok, false);
  fs.mkdirSync(path.join(tmp, 'plain'));
  const none = B.importBars(path.join(tmp, 'plain'));
  assert.ok(!none.ok && /--data/.test(none.error));

  const friday = Date.parse('2025-11-07T21:15:00Z');
  const src = fetchFolder('fetch1', {
    '2025-11-06': dayCsv('2025-11-06'),
    '2025-11-07': dayCsv('2025-11-07', friday),
    '2025-11-08': 'not bars',
  }, ['2025-11-27']);
  const r = B.importBars(src);
  assert.ok(r.ok);
  assert.equal(r.copied, 2);
  assert.deepEqual(r.invalid, ['2025-11-08']);
  assert.equal(r.holidays, 1);

  const s = B.barsSummary();
  assert.equal(s.files, 2);
  assert.equal(s.first, '2025-11-06');
  assert.equal(s.last, '2025-11-07');
  assert.deepEqual(s.years, [{ year: '2025', files: 2 }]);
  assert.equal(s.padding, 165, 'Friday after 21:15 UTC');
  assert.equal(s.holidays, 1);
  assert.equal(s.fetchedWith, 'dukascopy-node 1.46.4');
  assert.deepEqual(B.barsTradingDays(), ['2025-11-07']);

  // The same folder again: nothing new. The bars folder itself, or its m1: refused or found.
  const again = B.importBars(src);
  assert.ok(again.ok && again.copied === 0 && again.same === 2);
  assert.ok(B.importBars(path.join(src, 'bars')).ok, 'the bars folder works too');
  assert.equal(B.importBars(path.join(tmp, 'journal')).ok, false, 'the Replay data folder itself');
  // The summary's cache follows the files.
  assert.ok(fs.existsSync(path.join(tmp, 'journal', 'bars', 'usatechidxusd', 'index.json')));
  assert.equal(B.barsSummary().bars, s.bars);
});

test('a trading day: 18:00 to 17:00 New York, padding out, on any timeframe', () => {
  const one = B.readTradingDay('2025-11-07', '1m');
  assert.deepEqual(one.missing, []);
  assert.equal(one.bars[0].t, Date.parse('2025-11-06T23:00:00Z'));
  assert.equal(one.bars.at(-1)!.t, Date.parse('2025-11-07T21:14:00Z'), 'the last real minute');
  assert.equal(one.padding, 45, 'only the padding inside the trading day');
  const four = B.readTradingDay('2025-11-07', '4h');
  assert.equal(four.bars.length, 6);
  assert.equal(four.bars[0].o, one.bars[0].o);
  assert.equal(four.bars.at(-1)!.c, one.bars.at(-1)!.c);
  assert.deepEqual(B.readTradingDay('2025-11-03', '5m').missing, ['2025-11-02', '2025-11-03']);
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
