/*
  lib/sleepBuckets (the "R by sleep" widget): the five buckets, real trades only, n and the 80% interval,
  days without sleep counted apart.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { rBySleep, SLEEP_BUCKETS } from '../lib/sleepBuckets.ts';

const t = (date: string, r: number | null, over: Record<string, unknown> = {}) =>
  ({ date: `${date}T09:00`, account: 'Live', r_multiple: r, outcome: r == null ? 'Not taken' : r > 0 ? 'Win' : 'Loss', undated: false, ...over });

test('the buckets: edges fall upward (5 is 5–6, 8 is 8 or more)', () => {
  const where = (h: number) => SLEEP_BUCKETS.find((b) => b.test(h))!.key;
  assert.deepEqual([4.9, 5, 5.5, 6, 6.99, 7, 7.5, 8, 10].map(where), ['lt5', '5-6', '5-6', '6-7', '6-7', '7-8', '7-8', '8+', '8+']);
});

test('real trades by the morning sleep, with n and the interval; backtests, undated and not-taken left out', () => {
  const sleep = { '2025-03-03': 4.5, '2025-03-04': 7.5, '2025-03-05': 8 };
  const trades = [
    t('2025-03-03', -1), t('2025-03-03', -1), t('2025-03-03', 0.5),
    t('2025-03-04', 2), t('2025-03-04', 1),
    t('2025-03-05', 1),
    t('2025-03-06', 3), // no sleep logged
    t('2025-03-04', 5, { account: 'Backtest (FX Replay)' }),
    t('2025-03-04', 5, { undated: true }),
    t('2025-03-04', null),
  ];
  const { rows, n, noSleep } = rBySleep(trades, sleep);
  assert.equal(n, 6);
  assert.equal(noSleep, 1);
  const by = Object.fromEntries(rows.map((r) => [r.key, r]));
  assert.equal(by.lt5.n, 3);
  assert.ok(Math.abs(by.lt5.mean! - (-0.5)) < 1e-9);
  assert.ok(by.lt5.lo80! <= by.lt5.mean! && by.lt5.mean! <= by.lt5.hi80!, 'the interval holds the mean');
  assert.equal(by['7-8'].n, 2);
  assert.equal(by['8+'].n, 1);
  assert.equal(by['8+'].lo80, null, 'one trade has no interval');
  assert.deepEqual(by['5-6'], { key: '5-6', label: '5–6 h', n: 0, mean: null, lo80: null, hi80: null });
  assert.deepEqual(rows.map((r) => r.key), ['lt5', '5-6', '6-7', '7-8', '8+'], 'always in order, all five');
});

test('nothing logged: nothing claimed', () => {
  assert.deepEqual(rBySleep([t('2025-03-03', 1)], {}).n, 0);
  assert.deepEqual(rBySleep([], { '2025-03-03': 6 }).rows.every((r) => r.n === 0), true);
});

test('the widget: claims its n, shows the interval past the minimum, says Too early under it', async () => {
  const { registry } = await import('../lib/dashboard/catalog.ts');
  const { MIN_N } = await import('../lib/edge/verdict.ts');
  const w = registry.get('r-by-sleep')!;
  assert.equal(w.minTrades, 0);
  const days = Array.from({ length: MIN_N }, (_, i) => `2025-04-${String(i + 1).padStart(2, '0')}`);
  const settled = [...days.map((d, i) => t(d, i % 3 === 0 ? -1 : 1.5)), t('2025-05-01', 2), t('2025-05-02', 1)];
  const sleep: Record<string, number> = Object.fromEntries(days.map((d) => [d, 7.2]));
  sleep['2025-05-01'] = 4;
  const vm = w.select({ settled, sleep: () => sleep } as never, {} as never) as { kind: string; claim: { n: number }; items: { label: string; display: string; sub?: string; tone: string }[]; caption: string };
  assert.equal(vm.kind, 'bars');
  assert.equal(vm.claim.n, MIN_N + 1);
  const seven = vm.items.find((i) => i.label === '7–8 h')!;
  assert.match(seven.display, /· n \d+$/);
  assert.match(seven.sub ?? '', /^80% /);
  assert.equal(seven.tone, 'accent', 'never green: sleep is not a rule');
  const under5 = vm.items.find((i) => i.label === 'Under 5 h')!;
  assert.equal(under5.display, 'Too early · n 1');
  assert.match(vm.caption, /1 trade with no sleep logged/);
  const none = w.select({ settled: [], sleep: () => ({}) } as never, {} as never) as { tooEarly?: { text: string } };
  assert.ok(none.tooEarly);
});
