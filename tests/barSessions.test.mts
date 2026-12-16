/*
  db/barSessions (the Replay): a session is blind until it ends, its cursor only moves forward, it plays
  ten days of history before its day, and a trade taken in it gets its fills and MFE/MAE in the new
  columns — never in mfe_r / mae_r / reached_1r.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sig-sessions-'));
process.env.SIGNATURE_DATA_DIR = tmp;
process.env.SIGNATURE_MIGRATIONS_DIR = path.resolve('db/migrations');
const { getDb } = await import('../db/index.ts');
const S = await import('../db/barSessions.ts');

// Three weeks of weekday files (and the Sundays), a flat-ish walk: enough for 11+ trading days.
const M = 60_000;
const m1 = path.join(tmp, 'bars', 'usatechidxusd', 'm1', '2025');
fs.mkdirSync(m1, { recursive: true });
let p = 100;
for (let d = Date.parse('2025-10-05T00:00:00Z'); d <= Date.parse('2025-10-24T00:00:00Z'); d += 24 * 3600_000) {
  if (new Date(d).getUTCDay() === 6) continue;
  const rows = ['t,o,h,l,c'];
  for (let i = 0; i < 1440; i++) { const c = p + ((i % 5) - 2) * 0.5; rows.push(`${d + i * M},${p},${Math.max(p, c) + 1},${Math.min(p, c) - 1},${c}`); p = c; }
  fs.writeFileSync(path.join(m1, `${new Date(d).toISOString().slice(0, 10)}.csv`), rows.join('\n') + '\n');
}

test('a session: blind, numbered, opens at 07:00 New York, plays its history first', () => {
  assert.equal(S.sessionsOverview().open, null);
  const s = S.startSession(() => 0)!;
  assert.equal(s.number, 1);
  assert.equal(s.day, null, 'no date while it runs');
  assert.equal(s.cursor, s.open);
  assert.equal(new Date(s.open).getUTCHours(), 11, '07:00 New York in October is 11:00 UTC');
  const bars = S.sessionBars(s.id)!;
  assert.ok(bars.length > 10 * 1300, `history and the day: ${bars.length}`);
  assert.ok(bars[0].t < s.open - 10 * 20 * 3600_000);
  assert.equal(S.sessionsOverview().open?.id, s.id);
  assert.equal(JSON.stringify(S.getSession(s.id)).includes('2025-'), false, 'nothing in the view names the day');
});

test('saving: the cursor never goes back nor past the close; plan, timeframe and drawings kept', () => {
  const s = S.sessionsOverview().open!;
  S.saveSession(s.id, { cursor: s.open + 30 * M, tf: '15m', plan: { bias: 'Bull' }, drawings: [{ kind: 'hline', v: 101 }] });
  const back = S.saveSession(s.id, { cursor: s.open, tf: 'weird' })!;
  assert.equal(back.cursor, s.open + 30 * M);
  assert.equal(back.tf, '15m');
  assert.deepEqual(back.plan, { bias: 'Bull' });
  assert.equal(back.drawings.length, 1);
  assert.equal(S.saveSession(s.id, { cursor: s.end + 999 * M })!.cursor, s.end);
});

test('the plan: the existing builder\'s plan, locked as a replay day on the session\'s day, without showing it', async () => {
  const D = await import('../db/replay.ts');
  const s = S.sessionsOverview().open!;
  const context = { h4: 'Bull', h1Agrees: true, taken: [], news: ['None'], open: 'Discount', drawSide: 'Above', drawLevel: 'PDH/PDL' };
  const sc = (zone: string) => ({ zones: [zone], confirm: [], targets: ['PDH/PDL'], kills: ['Opposing HTF gap forms'] });
  const missing = S.lockSessionPlan(s.id, { context: {}, scenarios: {} });
  assert.ok(!missing.ok && /^Still to tap/.test(missing.why));
  const open = D.lockReplayDay({ replay_date: '2026-03-03', instrument: 'NQ', context: context as never, scenarios: { a: sc('PDL'), b: sc('PDH') } as never });
  const busy = S.lockSessionPlan(s.id, { context, scenarios: { a: sc('PDL'), b: sc('PDH') } });
  assert.ok(!busy.ok && /Close the current replay day/.test(busy.why), 'an open replay day is closed first, as anywhere');
  D.closeReplayDay(open.id, { outcome: 'C', took_a: null, took_b: null, ends_sitting: true });
  const r = S.lockSessionPlan(s.id, { context, scenarios: { a: sc('PDL'), b: sc('PDH') } });
  assert.ok(r.ok);
  assert.equal(r.session.replayDay?.context.h4, 'Bull');
  assert.equal(JSON.stringify(r.session).includes('2025-'), false, 'the plan comes back without its date');
  assert.equal(D.getReplayDay(r.session.replayDay!.id)?.replay_date.slice(0, 8), '2025-10-', 'stored on the session\'s day');
  assert.equal(S.endedReplayDay(s.id), null, 'not before the end');
  const again = S.lockSessionPlan(s.id, { context, scenarios: { a: sc('PDL'), b: sc('PDH') } });
  assert.ok(!again.ok, 'locked once');
});

test('a trade taken in it: linked once, fills and MFE/MAE in the new columns only, then the day is shown', () => {
  const s = S.sessionsOverview().open!;
  const id = crypto.randomUUID();
  getDb().prepare(`INSERT INTO trades (id, date, instrument, direction, session, reason, setup_type, htf_bias, premium_discount, target_type, outcome, explanation, mfe_r)
    VALUES (?, '2025-10-20T08:00', 'NQ', 'Long', 'NY AM', 'Backtest replay', 'iFVG', 'With bias', 'Discount', 'Other', 'Not taken', '', 0.4)`).run(id);
  assert.equal(S.linkTrade(id, s.id, 'limit_click'), true);
  assert.equal(S.linkTrade(id, s.id, 'market_close'), false, 'once');
  assert.equal(S.linkTrade(crypto.randomUUID(), s.id, 'nope'), false);
  const fill = { entry: 100, stop: 95, target: 110, entryTime: '08:01:00', exitTime: '08:20:00', exit: 110, r: 2, exitReason: 'TP' as const, mfePoints: 10, maePoints: 2, mfeR: 2, maeR: 0.4, reached1R: true, maxR: 2 };
  assert.equal(S.recordFill(id, 'another-session', fill), false);
  assert.equal(S.recordFill(id, s.id, { ...fill, r: NaN }), false);
  assert.equal(S.recordFill(id, s.id, fill), true);
  const t = { ...getDb().prepare('SELECT * FROM trades WHERE id = ?').get(id) as Record<string, unknown> };
  assert.equal(t.entry_price, 100);
  assert.equal(t.r_multiple, 2);
  assert.equal(t.exit_reason, 'TP');
  assert.equal(t.mfe_r, 0.4, 'the existing MFE is untouched');
  assert.equal(t.reached_1r, null);
  assert.equal(t.outcome_at, null, 'the outcome stays Step 2\'s');
  assert.deepEqual(S.barMeasure(id), { sessionId: s.id, entryType: 'limit_click', measure: 'replay', mfePoints: 10, maePoints: 2, mfeR: 2, maeR: 0.4, reached1R: true, maxR: 2 });
  assert.equal(S.storeApprox(id, { mfePoints: 1, maePoints: 1, mfeR: 1, maeR: 1, reached1R: false, maxR: 1 }), false, 'an approximation never replaces the replay');

  const ended = S.endSession(s.id)!;
  assert.equal(ended.replayDay?.replay_date, ended.session.day, 'after the end, the replay day whole, for closing it');
  assert.match(ended.session.day!, /^2025-10-\d\d$/);
  assert.equal(ended.trades.length, 1);
  assert.equal(ended.trades[0].r, 2);
  assert.equal(S.sessionsOverview().open, null);
  const next = S.startSession(() => 0)!;
  assert.equal(next.number, 2);
  assert.notEqual(S.endSession(next.id)!.session.day, ended.session.day, 'a played day is not dealt again');
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('backup: sessions and the replay columns go out and come back once, never over what is there', () => {
  const out = S.exportBarReplay();
  assert.ok(out.bar_sessions.length >= 1);
  assert.ok(out.bar_fills.length >= 1);
  const fill = out.bar_fills[0] as Record<string, unknown>;
  // A fresh row with the same id, as a restore into an empty journal would have it.
  getDb().prepare(`UPDATE trades SET bar_session_id = NULL, entry_type = NULL, bar_mfe_points = NULL, bar_mae_points = NULL,
    bar_mfe_r = NULL, bar_mae_r = NULL, bar_reached_1r = NULL, bar_max_r = NULL, bar_measure = NULL WHERE id = ?`).run(fill.id as string);
  getDb().prepare('DELETE FROM bar_sessions').run();
  assert.deepEqual(S.restoreBarReplay(out), { sessions: out.bar_sessions.length, fills: out.bar_fills.length });
  assert.deepEqual(S.exportBarReplay(), out);
  assert.deepEqual(S.restoreBarReplay(out), { sessions: 0, fills: 0 }, 'twice changes nothing');
  assert.deepEqual(S.restoreBarReplay({ bar_sessions: [{ id: 'x' }, null, 3], bar_fills: 'nope' }), { sessions: 0, fills: 0 });
});
