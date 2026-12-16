/*
  Cold Read: an item is never shown again within 30 days, the comparison is rows-only letter against
  rows-only letter (Signature Grade trades only), the stats carry their n, and the database keeps the
  clock on its own time and never sends a date before the answer.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const L = await import('../lib/coldRead.ts');

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-16T15:00:00Z');

test('30 days: an item shown 29 days ago waits; one shown 31 days ago is back', () => {
  const pool = [{ tradeId: 'a', kind: 'screenshot' as const }, { tradeId: 'b', kind: 'replay' as const }];
  const shown = [{ trade_id: 'a', shown_at: new Date(NOW - 29 * DAY).toISOString() }, { trade_id: 'b', shown_at: new Date(NOW - 31 * DAY).toISOString() }];
  assert.deepEqual(L.eligible(pool, shown, NOW).map((p) => p.tradeId), ['b']);
  assert.equal(L.pickItem(pool, shown, NOW, () => 0.99)?.tradeId, 'b');
  assert.equal(L.pickItem(pool.slice(0, 1), shown, NOW, () => 0), null, 'nothing eligible');
});

test('the letter from the four rows alone: the band and the zero gate, nothing else', () => {
  assert.equal(L.rowsLetter({ row_sweep: 2, row_inversion: 2, row_path: 2, row_target: 2 }), 'A+');
  assert.equal(L.rowsLetter({ row_sweep: 2, row_inversion: 2, row_path: 1, row_target: 1 }), 'A');
  assert.equal(L.rowsLetter({ row_sweep: 2, row_inversion: 1, row_path: 1, row_target: 1 }), 'B');
  assert.equal(L.rowsLetter({ row_sweep: 2, row_inversion: 2, row_path: 2, row_target: 0 }), 'No trade', 'a 0 fails the gate');
  assert.equal(L.rowsLetter({ row_sweep: 2, row_inversion: 2, row_path: 2 }), null, 'not until all four are graded');
});

test('stats: median time, agreement over v2 only, skipped winners and taken losers, each with its n', () => {
  const all2 = { row_sweep: 2, row_inversion: 2, row_path: 2, row_target: 2 };
  const b = { row_sweep: 2, row_inversion: 1, row_path: 1, row_target: 1 };
  const s = L.coldStats([
    { choice: 'take', seconds: 10, cold: all2, logged: all2, r: -1 },
    { choice: 'pass', seconds: 20, cold: b, logged: all2, r: 2 },
    { choice: 'timeout', seconds: 41, cold: {}, logged: null, r: 1.5 },
    { choice: 'take', seconds: 30, cold: b, logged: null, r: 0.5 },
  ]);
  assert.equal(s.n, 4);
  assert.deepEqual(s.medianSeconds, { n: 3, value: 20 }, 'timeouts are not decision times');
  assert.deepEqual(s.agreement, { n: 2, same: 1 }, 'Legacy trades (logged: null) are never compared');
  assert.deepEqual(s.skippedWinners, { n: 3, count: 2 }, 'a pass and a timeout on winners');
  assert.deepEqual(s.takenLosers, { n: 1, count: 1 });
});

/* ---------- the database ---------- */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sig-cold-'));
process.env.SIGNATURE_DATA_DIR = tmp;
process.env.SIGNATURE_MIGRATIONS_DIR = path.resolve('db/migrations');
const { getDb } = await import('../db/index.ts');
const C = await import('../db/coldRead.ts');

const add = (id: string, x: { line?: number | null; r?: number; outcome?: string; v2?: boolean }) => getDb().prepare(`INSERT INTO trades
  (id, date, instrument, direction, session, reason, setup_type, htf_bias, premium_discount, target_type, outcome, explanation, status, r_multiple,
   screenshot_path, entry_line_x, rubric_version, row_sweep, row_inversion, row_path, row_target)
  VALUES (?, '2025-10-21T08:00', 'NQ', 'Long', 'NY AM', 'Rules-based (A+ setup)', 'iFVG', 'With bias', 'Discount', 'Other', ?, '', 'Settled', ?, ?, ?, ?, ?, ?, ?, ?)`)
  .run(id, x.outcome ?? 'Win', x.r ?? 1, `${id}.png`, x.line === undefined ? 0.6 : x.line,
    x.v2 ? 5 : 1, x.v2 ? 2 : null, x.v2 ? 2 : null, x.v2 ? 2 : null, x.v2 ? 2 : null);

test('the pool: screenshots with an entry line; the others are counted as waiting for one', () => {
  add('w1', { v2: true, r: 2 });
  add('l1', { v2: true, r: -1, outcome: 'Loss' });
  add('noline', { line: null });
  const o = C.coldOverview(NOW);
  assert.deepEqual(o.pool, { replay: 0, screenshot: 2, available: 2 });
  assert.equal(o.needLine, 1);
  assert.equal(o.stats.n, 0);
});

test('an item: nothing dated before the answer, the clock on the server, then the reveal and the stats', () => {
  const item = C.nextColdItem(NOW, () => 0)!;
  assert.equal(item.kind, 'screenshot');
  assert.equal(JSON.stringify(item).includes('2025'), false, 'no date in the item');
  const rows = { row_sweep: 2, row_inversion: 2, row_path: 2, row_target: 2 };
  assert.ok(!C.answerColdRead(item.readId, { rows: {}, choice: 'take', target: 'PDH/PDL' }, NOW + 5000).ok, 'rows first');
  assert.ok(!C.answerColdRead(item.readId, { rows, choice: 'take' }, NOW + 5000).ok, 'a target to take it');
  const a = C.answerColdRead(item.readId, { rows, choice: 'take', target: 'PDH/PDL', limit: 40 }, NOW + 12_000);
  assert.ok(a.ok);
  assert.equal(a.reveal.date, '2025-10-21T08:00', 'the date only now');
  assert.equal(a.reveal.cold.seconds, 12);
  assert.equal(a.reveal.cold.letter, 'A+');
  assert.equal(a.reveal.logged.rowsLetter, 'A+');
  assert.ok(!C.answerColdRead(item.readId, { rows, choice: 'pass' }, NOW + 13_000).ok, 'answered once');

  const second = C.nextColdItem(NOW + 20_000, () => 0)!;
  assert.ok(second, 'the other item');
  const late = C.answerColdRead(second.readId, { rows, choice: 'take', target: 'PDH/PDL', limit: 40 }, NOW + 20_000 + 60_000);
  assert.ok(late.ok);
  assert.equal(late.reveal.cold.choice, 'timeout', 'after the clock, a take counts as time out');
  assert.equal(C.nextColdItem(NOW + 30_000, () => 0), null, 'both shown: nothing for 30 days');

  const s = C.coldOverview(NOW + 40_000).stats;
  assert.equal(s.n, 2);
  assert.equal(s.agreement.n, 2);
  assert.equal(s.medianSeconds.n, 1);
  assert.equal(s.skippedWinners.n + s.takenLosers.n, 2);
});

test('backup: the reads go out and come back once', () => {
  const out = C.exportColdReads();
  assert.equal(out.cold_reads.length, 2);
  getDb().prepare('DELETE FROM cold_reads').run();
  assert.equal(C.restoreColdReads(out), 2);
  assert.equal(C.restoreColdReads(out), 0, 'idempotent');
});
