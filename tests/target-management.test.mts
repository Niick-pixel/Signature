/*
  Targets and management (021): five optional answers, and a typed max R.
  Unanswered is unknown, never a miss.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.SIGNATURE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'signature-tm-'));
process.env.SIGNATURE_MIGRATIONS_DIR = path.resolve('db/migrations');

const { createTrade, getTrade, updateTrade } = await import('../db/trades');
const { parseTradeInput } = await import('../lib/validate');

const raw = (t: Record<string, unknown> = {}) => ({
  date: '2026-10-01T08:00', instrument: 'NQ', direction: 'Short', session: 'NY AM', reason: 'Rules-based (A+ setup)',
  setup_type: 'iFVG', htf_bias: 'With bias', premium_discount: 'Premium', target_type: 'EQH/EQL',
  outcome: 'Win', r_multiple: 2, account: 'Live', explanation: 'E'.repeat(170), lesson: 'L'.repeat(170),
  screenshot_path: 'x.png', sweep_tier: 'major', singular_gap: true, ...t,
});
const make = (t: Record<string, unknown> = {}) => {
  const r = parseTradeInput(raw(t));
  if (!r.ok) throw new Error(r.error);
  return createTrade(r.value);
};

test('the answers round-trip; never-answered stays null, not "no"', () => {
  const t = make({ target_hit: true, target_fresh: false, opposite_taken: true, mgmt_plan: 'B', partial_at: 'Intraday swing (ITH/ITL)', mfe_r: 2.4 });
  const back = getTrade(t.id)!;
  assert.deepEqual(
    [back.target_hit, back.target_fresh, back.opposite_taken, back.mgmt_plan, back.partial_at, back.mfe_r],
    [true, false, true, 'B', 'Intraday swing (ITH/ITL)', 2.4],
  );
  const blank = make();
  assert.deepEqual([blank.target_hit, blank.target_fresh, blank.opposite_taken, blank.mgmt_plan], [null, null, null, null]);
});

test('a partial level only exists under plan B; junk is dropped, not refused', () => {
  assert.equal(make({ mgmt_plan: 'A', partial_at: 'Intraday swing (ITH/ITL)' }).partial_at, null);
  assert.equal(make({ mgmt_plan: 'Z', partial_at: 'Intraday swing (ITH/ITL)' }).mgmt_plan, null);
  assert.equal(make({ mgmt_plan: 'B', partial_at: 'not a level' }).partial_at, null);
});

test('editing a settled trade can fill the answers in later', () => {
  const t = make();
  const r = parseTradeInput(raw({ target_hit: false, mfe_r: 1.1 }));
  if (!r.ok) throw new Error(r.error);
  const edited = updateTrade(t.id, r.value)!;
  assert.equal(edited.target_hit, false);
  assert.equal(edited.mfe_r, 1.1);
});

