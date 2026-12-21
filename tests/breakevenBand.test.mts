/* The breakeven band (lib/edge/metrics, db/breakeven): small profits from a stop moved into profit can count as breakeven; a loss never does. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.SIGNATURE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'signature-be-'));
process.env.SIGNATURE_MIGRATIONS_DIR = path.resolve('db/migrations');

const { resultClass, breakevenUpTo, setBreakevenUpTo, edgeMetrics } = await import('../lib/edge/metrics');
const { aggregate } = await import('../lib/stats');
const { breakevenBand, saveBreakevenBand } = await import('../db/breakeven');
const { dataVersion } = await import('../db/dataVersion');
type Trade = import('../lib/types').Trade;

test('as shipped: ±0.10R is breakeven, an explicit threshold stays symmetric', () => {
  setBreakevenUpTo(0.1);
  assert.equal(resultClass(0.1), 'BE');
  assert.equal(resultClass(0.12), 'W');
  assert.equal(resultClass(-0.1), 'BE');
  assert.equal(resultClass(-0.11), 'L');
  assert.equal(resultClass(0.3, 0.5), 'BE');
  assert.equal(resultClass(-0.3, 0.5), 'BE');
});

test('up to +0.50R: a small profit is breakeven, and out of the win rate; a small loss is still a loss', () => {
  setBreakevenUpTo(0.5);
  try {
    assert.equal(resultClass(0.12), 'BE');
    assert.equal(resultClass(0.5), 'BE');
    assert.equal(resultClass(0.51), 'W');
    assert.equal(resultClass(-0.3), 'L', 'an early cut is never tidied into a breakeven');
    assert.equal(resultClass(-0.05), 'BE', 'slippage around zero stays breakeven');
    const m = edgeMetrics([2, 0.12, 0.3, -1, -0.3].map((r) => ({ r })), { resamples: 50 });
    assert.deepEqual([m.wins, m.losses, m.be], [1, 2, 2]);
    assert.equal(m.winRate, 1 / 3);
    const t = (r: number) => ({ outcome: r > 0 ? 'Win' : 'Loss', r_multiple: r, checklist_score: 0 }) as unknown as Trade;
    const a = aggregate([t(2), t(0.12), t(-1)]);
    assert.deepEqual([a.wins, a.losses, a.breakeven, a.winRate], [1, 1, 1, 0.5]);
  } finally { setBreakevenUpTo(0.1); }
});

test('only the offered bands are taken; the choice is stored, read back and moves the data version', () => {
  assert.equal(setBreakevenUpTo(0.37), 0.1, 'anything else falls back to +0.10R');
  assert.equal(breakevenBand(), 0.1);
  const v = dataVersion();
  assert.equal(saveBreakevenBand(0.25), 0.25);
  assert.ok(dataVersion() > v, 'cached numbers are redrawn');
  setBreakevenUpTo(0.1);
  assert.equal(breakevenBand(), 0.25, 'read back from app_settings');
  assert.equal(breakevenUpTo(), 0.25);
  saveBreakevenBand(0.1);
});
