/* The bug hunt after 3.3: each fix, pinned down so it stays fixed. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.SIGNATURE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'signature-bughunt-'));
process.env.SIGNATURE_MIGRATIONS_DIR = path.resolve('db/migrations');

const { tooFewText } = await import('../db/statsBoard');
const { registry } = await import('../lib/dashboard/catalog');

test('too early, one rubric at a time: no "1 more trade" to someone with a hundred under the other rubric', () => {
  assert.deepEqual(tooFewText(8, 3, 'all', () => 0, false), { text: 'Needs 5 more settled trades.', href: '/new', hrefLabel: 'Log a trade' });
  const none = tooFewText(1, 0, 'v2', () => 140, true);
  assert.equal(none.text, 'No Signature Grade trades in this scope yet. It reads one rubric at a time; 140 trades are under the Legacy rubric: switch it above.');
  assert.equal(none.href, '/new');
  // Legacy is frozen: logging a trade never adds to it, so no link to log one.
  const legacy = tooFewText(8, 0, 'legacy', () => 1, true);
  assert.match(legacy.text, /^No Legacy-rubric trades in this scope yet\. .*1 trade is under the Signature Grade: switch it above\.$/);
  assert.equal(legacy.href, undefined);
  assert.equal(tooFewText(8, 3, 'v2', () => 50, true).text, 'Needs 5 more settled trades graded under Signature Grade.');
  assert.equal(tooFewText(1, 0, 'v2', () => 0, true).text, 'Needs 1 more settled trade graded under Signature Grade.', 'nothing anywhere: just the count');
  assert.ok(!tooFewText(1, 0, 'v2', () => 3, false).text.includes('switch'), 'no switch to point at without the toggle');
});

test('Breakeven cost: its sample is every breakeven stop, and none at all is too early rather than "0R, n 0"', () => {
  const def = registry.get('be-cost')!;
  const be = (id: string, later: string | null) => ({ id, moved_to_be: 'Yes', exit_reason: 'BE stop', target_hit_later: later });
  const view = (settled: unknown[], ids: string[], costR: number) => ({ settled, exec: { earlyBe: { ids, costR } } }) as never;
  const empty = def.select(view([{ id: 'x', moved_to_be: 'No', exit_reason: 'Target' }], [], 0), {} as never, undefined as never) as { tooEarly?: { text: string } };
  assert.match(empty.tooEarly?.text ?? '', /stopped there/);
  const clean = def.select(view([be('a', 'No'), be('b', 'No'), be('c', null)], [], 0), {} as never, undefined as never) as { compare: string; claim: { n: number }; tone: string };
  assert.deepEqual([clean.compare, clean.claim.n, clean.tone], ['0 of 3 breakeven stops went on to the target · 1 not checked', 3, 'neutral']);
  const cost = def.select(view([be('a', 'Yes'), be('b', 'No')], ['a'], 1.5), {} as never, undefined as never) as { compare: string; claim: { n: number }; tone: string };
  assert.deepEqual([cost.compare, cost.claim.n, cost.tone], ['1 of 2 breakeven stops went on to the target', 2, 'bad']);
});

test('signed: a zero never carries a minus, whatever rounded it there', async () => {
  const { signed } = await import('../lib/signed');
  assert.deepEqual([signed(1.25, 1), signed(-1.25, 2), signed(0, 1), signed(-0.02, 1), signed(0.04, 1), signed(-0.004, 2), signed(-0.005, 2)],
    ['+1.3', '−1.25', '0.0', '0.0', '0.0', '0.00', '−0.01']);
  assert.equal(signed(-0, 1), '0.0');
  assert.equal(signed(NaN, 1), 'NaN', 'not a number is never signed');
  // The dashboard's own formatter, which drew "−0.0R" on Day and hour.
  const { R } = await import('../lib/dashboard/catalog');
  assert.deepEqual([R(-0.03, 1), R(-0.3, 1), R(null)], ['0.0R', '−0.3R', '—']);
});
