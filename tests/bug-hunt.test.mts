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
  assert.equal(none.text, 'No Signature Grade trades in this scope yet: switch the rubric above to read your 140 Legacy trades. It reads one rubric at a time.');
  assert.equal(none.href, '/new');
  // Legacy is frozen: logging a trade never adds to it, so no link to log one.
  const legacy = tooFewText(8, 0, 'legacy', () => 1, true);
  assert.equal(legacy.text, 'No Legacy-rubric trades in this scope yet: switch the rubric above to read your 1 Signature Grade trade. It reads one rubric at a time.');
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

test('The first flaw card is never blank, so the board keeps no hole; the others still step aside', async () => {
  const { noFlaw, registry: reg } = await import('../lib/dashboard/catalog');
  const none = noFlaw(0) as { tooEarly?: { text: string; href?: string } };
  assert.match(none.tooEarly?.text ?? '', /trades to compare/);
  assert.equal(none.tooEarly?.href, '/new');
  const few = noFlaw(6) as { headline: string; body: string; tone: string };
  assert.deepEqual([few.headline, few.tone], ['No flaw stands out yet', 'neutral'], 'a clean-looking record is not a win to colour');
  assert.match(few.body, /^6 settled trades: little to compare/);
  assert.match((noFlaw(1) as { body: string }).body, /^1 settled trade:/);
  assert.match((noFlaw(80) as { body: string }).body, /costs enough, often enough/);
  const view = { settled: [], deck: () => ({ flaws: [] }) } as never;
  assert.notEqual(reg.get('flaw-1')!.select(view, {} as never, undefined as never).kind, 'none');
  assert.equal(reg.get('flaw-2')!.select(view, {} as never, undefined as never).kind, 'none');
});

test('Risk under 10 trades is too early like every other tile, with the count still needed', async () => {
  const { registry: reg } = await import('../lib/dashboard/catalog');
  const point = { id: 'risk', title: 'Risk', tone: 'neutral', headline: 'Needs 10 trades', body: '' };
  const view = (n: number) => ({ rs: Array(n).fill(0.5), settled: Array(n).fill({}), summary: { points: [point] }, focus: {} }) as never;
  const early = reg.get('point-risk')!.select(view(7), {} as never, undefined as never) as { tooEarly?: { text: string; href?: string } };
  assert.match(early.tooEarly?.text ?? '', /^Needs 3 more settled trades\./);
  assert.equal(early.tooEarly?.href, '/new');
  assert.match((reg.get('point-risk')!.select(view(9), {} as never, undefined as never) as { tooEarly: { text: string } }).tooEarly.text, /^Needs 1 more settled trade\./);
});

test('One trade\'s R never reads "0.0R" when it made or lost something; the win-rate tile is one bar with break-even as its tick', async () => {
  const { tradeR, signed } = await import('../lib/signed');
  assert.equal(tradeR(-0.04), '−0.04R');
  assert.equal(tradeR(0.02), '+0.02R');
  assert.equal(tradeR(0), '0.0R');
  assert.equal(tradeR(-0.5), '−0.5R');
  assert.equal(tradeR(1.25), '+1.3R');
  assert.equal(`${signed(-0.04, 1)}R`, '0.0R', 'totals still round to zero unsigned');
  const w = registry.get('win-rate')!;
  const vm = w.select({ metrics: { winRate: 0.33, breakevenWinRate: 0.81, n: 5, winRateCI: { lo: 0.1, hi: 0.7 } } } as never) as { chart?: { items: unknown[]; marker?: { value: number } } };
  assert.equal(vm.chart?.items.length, 1);
  assert.equal(vm.chart?.marker?.value, 0.81);
});

test('Path: when "kept every rule" empties the pool, it says so instead of "No trades yet"', async () => {
  const { measure } = await import('../lib/path');
  const step = { id: 's', position: 1, title: 'S', why: '', criteria: [], commitments: [], budget: null, started_at: null, manual_state: {} } as never;
  const c = { id: 'exp', kind: 'auto', label: 'Expectancy', metric: 'expectancy', op: '>', target: 0, filter: { accounts: ['X'], followed: true } } as never;
  const t = { outcome: 'Win', account: 'X', r_multiple: 1, graded_post_hoc: 0, deleted_at: null, mistake_tags: [], checklist_score: 0 } as never;
  assert.equal(measure(c, [t], step).display, 'None of 1 kept every rule');
  assert.equal(measure(c, [], step).display, 'No trades yet');
  const { derivePath } = await import('../lib/path');
  const [v] = derivePath([{ ...(step as object), criteria: [{ ...(c as object), short: 'rule-following expectancy' }] } as never], [t]);
  assert.equal(v.headline, 'rule-following expectancy: none of 1 kept every rule', 'the banner reads as a sentence, not "None of 1 kept every rule rule-following expectancy"');
});

test('launch: the app opens straight on the start screen, no Trades-then-Home jump that wipes the welcome', async () => {
  const { launchTarget } = await import('../lib/launch.ts');
  assert.equal(launchTarget(undefined, 'dashboard'), '/dashboard');
  assert.equal(launchTarget(undefined, 'board'), '/');
  assert.equal(launchTarget(undefined), '/');
  assert.equal(launchTarget(encodeURIComponent(JSON.stringify({ startScreen: 'dashboard' }))), '/dashboard');
  assert.equal(launchTarget(JSON.stringify({ startScreen: 'board' })), '/');
  assert.equal(launchTarget('%E0%A4%A'), '/', 'a broken cookie falls back to Trades');
  assert.equal(launchTarget(JSON.stringify({ startScreen: 'board' }), 'dashboard'), '/dashboard', 'the small start cookie wins over the big prefs cookie');
});
