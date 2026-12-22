/* db/barSessions: leaving a session with a trade on, the list of past ones, and a day with a hole passed over. */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sig-resume-'));
process.env.SIGNATURE_DATA_DIR = tmp;
process.env.SIGNATURE_MIGRATIONS_DIR = path.resolve('db/migrations');
const { getDb } = await import('../db/index.ts');
const S = await import('../db/barSessions.ts');
const M = 60_000;
const m1 = path.join(tmp, 'bars', 'usatechidxusd', 'm1', '2025');
fs.mkdirSync(m1, { recursive: true });
for (let d = Date.parse('2025-10-05T00:00:00Z'); d <= Date.parse('2025-10-21T00:00:00Z'); d += 24 * 3600_000) {
  if (new Date(d).getUTCDay() === 6) continue;
  const day = new Date(d).toISOString().slice(0, 10);
  const rows = ['t,o,h,l,c'];
  // The first day that could be dealt (20 October) has nothing from 14:00 UTC on.
  for (let i = 0; i < (day === '2025-10-20' ? 840 : 1440); i++) rows.push(`${d + i * M},100,${102 + (i % 3)},99,${100 + (i % 2)}`);
  fs.writeFileSync(path.join(m1, `${day}.csv`), rows.join('\n') + '\n');
}

test('a day with a hole in the New York session is passed over', () => {
  const s = S.startSession(() => 0)!;
  const { day } = getDb().prepare('SELECT day FROM bar_sessions WHERE id = ?').get(s.id) as { day: string };
  assert.equal(day, '2025-10-21');
});

test('the held order survives leaving, beside the plan, and goes when it closes', () => {
  const s = S.sessionsOverview().open!;
  assert.equal(s.held, null);
  const held = { tradeId: 't1', order: { side: 'Long', type: 'limit_click', entry: 100, stop: 95, target: 110, placedAt: s.open } };
  S.saveSession(s.id, { plan: { bias: 'Bull' } });
  S.saveSession(s.id, { held });
  assert.deepEqual(S.getSession(s.id)!.held, held);
  assert.deepEqual(S.getSession(s.id)!.plan, { bias: 'Bull' }, 'the plan reads as it did');
  S.saveSession(s.id, { cursor: s.open + 5 * M });
  assert.deepEqual(S.getSession(s.id)!.held, held, 'other saves leave it');
  S.saveSession(s.id, { held: { tradeId: 't1', order: { side: 'Up' } } });
  assert.equal(S.getSession(s.id)!.held, null, 'not an order: nothing held');
  S.saveSession(s.id, { held });
  S.saveSession(s.id, { held: null });
  assert.equal(S.getSession(s.id)!.held, null);
  assert.deepEqual(S.getSession(s.id)!.plan, { bias: 'Bull' });
});

test('past sessions: what each came to and what it still owes; the open one is not among them', () => {
  const s = S.sessionsOverview().open!;
  assert.deepEqual(S.sessionsOverview().past, []);
  const id = crypto.randomUUID();
  getDb().prepare(`INSERT INTO trades (id, date, instrument, direction, session, reason, setup_type, htf_bias, premium_discount, target_type, outcome, explanation, decision, r_multiple)
    VALUES (?, '2025-10-21T08:00', 'NQ', 'Long', 'NY AM', 'Backtest replay', 'iFVG', 'With bias', 'Discount', 'Other', 'Not taken', '', 'take', 1.5)`).run(id);
  S.linkTrade(id, s.id, 'market_close');
  S.endSession(s.id);
  const [p] = S.sessionsOverview().past;
  assert.deepEqual({ ...p, id: '' }, { id: '', number: 1, day: '2025-10-21', decisions: 1, taken: 1, r: 1.5, owed: 1, dayOpen: false });
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
