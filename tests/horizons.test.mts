import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  splitPayout, pendingSplits, balances, planValid, payoutStreak, sixMonthAverage, evaluateCondition, evaluateItem,
  unlocksDue, isStale, pruneDue, canStart, projectMonths, fundTarget, prevMonth,
  type Condition, type Context, type Fund, type FundMove, type SomedayItem, type Withdrawal,
} from '../lib/horizons.ts';

const PLAN = {
  id: 'plan-1', created_at: '2000-01-01',
  phase_a: { buffer: 60, parents: 10, account_budget: 20, real_estate: 0, car: 0, fun: 10 },
  phase_b: { buffer: 0, parents: 10, account_budget: 20, real_estate: 35, car: 25, fun: 10 },
};
const FUNDS: Fund[] = [
  { id: 'buffer', name: 'Buffer', note: '', position: 0, target: null, target_ref: 'six_months_living' },
  { id: 'parents', name: 'Parents', note: '', position: 1, target: null, target_ref: null },
  { id: 'account_budget', name: 'Account budget', note: '', position: 2, target: null, target_ref: null },
  { id: 'real_estate', name: 'Real estate', note: '', position: 3, target: null, target_ref: null },
  { id: 'car', name: 'Car', note: '', position: 4, target: null, target_ref: null },
  { id: 'fun', name: 'Fun', note: '', position: 5, target: null, target_ref: null },
];
const w = (id: string, date: string, amount: number): Withdrawal => ({ id, date, amount, account_id: 'a' });
const sum = (ls: { amount: number }[]) => Math.round(ls.reduce((s, l) => s + l.amount, 0) * 100) / 100;
const cond = (c: Partial<Condition>): Condition => ({
  id: 'c', item_id: 'i', position: 0, kind: 'manual', ref: null, value: null, value_ref: null,
  manual_done: 0, manual_note: null, manual_proof: null, manual_at: null, ...c,
});
const ctx = (over: Partial<Context> = {}): Context => ({
  today: '2026-12-17', settings: { living: 900, parents: null }, withdrawals: [], balances: {}, funds: FUNDS,
  fundedActive: 0, steps: new Map(), items: new Map(), plan: PLAN, ...over,
});

test('phase A splits by its percentages and adds up to the cent', () => {
  const lines = splitPayout(1000.01, PLAN, 0, 5400);
  assert.equal(sum(lines), 1000.01);
  assert.ok(lines.every((l) => l.phase === 'A'));
  assert.equal(lines.find((l) => l.fund_id === 'buffer')!.amount, 600.01);
  assert.equal(lines.find((l) => l.fund_id === 'fun')!.amount, 100);
  assert.ok(!lines.some((l) => l.fund_id === 'car'));
});

test('a payout that fills the Buffer is cut at the target: A until full, B for the rest', () => {
  // Needs $600 more in the Buffer → $1,000 of the payout goes by phase A, the other $1,000 by phase B.
  const lines = splitPayout(2000, PLAN, 4800, 5400);
  assert.equal(sum(lines), 2000);
  assert.equal(sum(lines.filter((l) => l.phase === 'A')), 1000);
  assert.equal(lines.find((l) => l.fund_id === 'buffer')!.amount, 600);
  assert.equal(lines.find((l) => l.fund_id === 'car' && l.phase === 'B')!.amount, 250);
  // Once full, everything is phase B.
  assert.ok(splitPayout(500, PLAN, 5400, 5400).every((l) => l.phase === 'B'));
});

test('pending splits run oldest first and the phase switches by itself', () => {
  const ws = [w('p2', '2026-02-10', 6000), w('p1', '2026-01-10', 6000)];
  const out = pendingSplits(ws, [], PLAN, 5400);
  assert.deepEqual(out.map((o) => o.payout.id), ['p1', 'p2']);
  // p1: 60% of 6000 = 3600 to the Buffer; p2 needs 1800 → $3,000 under A, $3,000 under B.
  assert.equal(sum(out[1].lines.filter((l) => l.phase === 'A')), 3000);
  const moves = out.flatMap((o) => o.lines.map((l) => ({ fund_id: l.fund_id, amount: l.amount })));
  assert.equal(balances(moves).buffer, 5400);
  // Already split payouts are skipped.
  const done = [{ id: 'm', fund_id: 'buffer', date: '2026-01-10', amount: 3600, kind: 'split', payout_id: 'p1', phase: 'A', plan_id: 'plan-1', note: null, created_at: '' }] as FundMove[];
  assert.deepEqual(pendingSplits(ws, done, PLAN, 5400).map((o) => o.payout.id), ['p2']);
});

test('plans must add up to 100', () => {
  assert.ok(planValid(PLAN.phase_a) && planValid(PLAN.phase_b));
  assert.ok(!planValid({ buffer: 60, fun: 30 }));
  assert.ok(!planValid({ buffer: 120, fun: -20 }));
});

test('the Buffer target is six months of living costs', () => {
  assert.equal(fundTarget(FUNDS[0], { living: 900, parents: null }), 5400);
  assert.equal(fundTarget(FUNDS[0], { living: 0, parents: null }), null);
});

test('streak: consecutive months, gaps break it, the running month does not', () => {
  assert.equal(prevMonth('2026-01'), '2025-12');
  const ws = [w('a', '2026-09-03', 100), w('b', '2026-10-03', 100), w('c', '2026-11-20', 100)];
  assert.equal(payoutStreak(ws, '2026-12-17'), 3); // December has no payout yet: it does not count against you
  assert.equal(payoutStreak([...ws, w('d', '2026-12-01', 50)], '2026-12-17'), 4);
  assert.equal(payoutStreak([w('a', '2026-08-03', 100), w('c', '2026-11-20', 100)], '2026-12-17'), 1);
  assert.equal(payoutStreak(ws, '2027-01-05'), 0); // December ended empty
  assert.equal(payoutStreak([], '2026-12-17'), 0);
});

test('6-month average: empty months count as $0, one big month cannot carry it', () => {
  assert.equal(sixMonthAverage([], '2026-12-17'), null);
  assert.equal(sixMonthAverage([w('a', '2026-11-02', 6000)], '2026-12-17'), 1000);
  const ws = [1, 2, 3, 4, 5, 6].map((m) => w(`m${m}`, `2026-${String(m + 5).padStart(2, '0')}-10`, 1000));
  assert.equal(sixMonthAverage(ws, '2026-12-17'), 1000);
  // Old months fall out of the window.
  assert.equal(sixMonthAverage([w('old', '2026-01-10', 9000)], '2026-12-17'), 0);
});

test('conditions with no payout say so, never 0%', () => {
  const v = evaluateCondition(cond({ kind: 'payout_streak', value: 1 }), ctx(), null);
  assert.equal(v.text, 'No payout yet');
  assert.equal(v.fraction, null);
  assert.equal(v.missing, 'no_payout');
  const avg = evaluateCondition(cond({ kind: 'payout_avg', value_ref: 'living' }), ctx(), null);
  assert.equal(avg.fraction, null);
  assert.match(avg.text, /No payout yet/);
});

test('retire my parents is blocked until their expenses are given', () => {
  const c = cond({ kind: 'payout_avg', value_ref: 'twice_living_and_parents' });
  const ws = [w('a', '2026-11-02', 12000)];
  const blocked = evaluateCondition(c, ctx({ withdrawals: ws }), null);
  assert.equal(blocked.text, 'Needs a number: their monthly expenses');
  assert.equal(blocked.met, false);
  const set = evaluateCondition(c, ctx({ withdrawals: ws, settings: { living: 900, parents: 600 } }), null);
  assert.equal(set.target, 3000);
  assert.equal(set.current, 2000);
  assert.equal(set.met, false);
});

test('every condition type', () => {
  const steps = new Map([['s1', { title: 'Pass the eval', done: true }], ['s2', { title: 'Funded', done: false }]]);
  assert.ok(evaluateCondition(cond({ kind: 'step_done', ref: 's1' }), ctx({ steps }), null).met);
  assert.ok(!evaluateCondition(cond({ kind: 'step_done', ref: 's2' }), ctx({ steps }), null).met);
  const items = new Map([['x', { title: 'X', status: 'unlocked' as const, cost: null }]]);
  assert.ok(evaluateCondition(cond({ kind: 'item_unlocked', ref: 'x' }), ctx({ items }), null).met);
  assert.ok(evaluateCondition(cond({ kind: 'manual', manual_done: 1 }), ctx(), null).met);
  const f = evaluateCondition(cond({ kind: 'funded_active', value: 3 }), ctx({ fundedActive: 2 }), null);
  assert.equal(f.text, '2 of 3 active');
  assert.ok(!f.met);
  const car = evaluateCondition(cond({ kind: 'fund_at_least', ref: 'car', value: 30000 }), ctx({ withdrawals: [w('a', '2026-11-01', 1)], balances: { car: 7500 } }), null);
  assert.equal(car.fraction, 0.25);
  const full = evaluateCondition(cond({ kind: 'fund_at_least', ref: 'buffer', value_ref: 'target' }), ctx({ withdrawals: [w('a', '2026-11-01', 1)], balances: { buffer: 5400 } }), null);
  assert.ok(full.met);
  const down = evaluateCondition(cond({ kind: 'fund_at_least', ref: 'real_estate', value_ref: 'cost' }), ctx(), null);
  assert.match(down.text, /^Needs a number/);
});

test('projection appears only after 3 payouts, at the 6-month average', () => {
  const two = [w('a', '2026-10-01', 3000), w('b', '2026-11-01', 3000)];
  assert.equal(projectMonths(10000, 'car', ctx({ withdrawals: two, balances: { buffer: 5400 } })), null);
  const three = [...two, w('c', '2026-09-01', 3000)];
  // Average 1500/month, car gets 25% in phase B → $375/month → 10000/375 = 26.7 → 27 months.
  assert.equal(projectMonths(10000, 'car', ctx({ withdrawals: three, balances: { buffer: 5400 } })), 27);
  // In phase A the car gets nothing: no projection.
  assert.equal(projectMonths(10000, 'car', ctx({ withdrawals: three, balances: { buffer: 0 } })), null);
});

test('an item unlocks only when all conditions are true, and chains in one pass', () => {
  const base: Omit<SomedayItem, 'id' | 'title'> = { type: 'family', why: '', cost: null, will_not: null, parent_id: null, status: 'locked', unlocked_at: null, unlocked_by: null, promoted_path_id: null, position: 0, touched_at: '2026-12-01', created_at: '2026-12-01' };
  const items: SomedayItem[] = [{ ...base, id: 'a', title: 'A' }, { ...base, id: 'b', title: 'B' }];
  const conds = [
    cond({ id: 'c1', item_id: 'a', kind: 'payout_streak', value: 1 }),
    cond({ id: 'c2', item_id: 'b', kind: 'item_unlocked', ref: 'a' }),
    cond({ id: 'c3', item_id: 'b', kind: 'funded_active', value: 1 }),
  ];
  const map = new Map(items.map((i) => [i.id, i]));
  assert.deepEqual(unlocksDue(items, conds, ctx({ items: map })), []);
  assert.deepEqual(unlocksDue(items, conds, ctx({ items: map, withdrawals: [w('p', '2026-12-02', 10)] })), ['a']);
  assert.deepEqual(unlocksDue(items, conds, ctx({ items: map, withdrawals: [w('p', '2026-12-02', 10)], fundedActive: 1 })), ['a', 'b']);
  assert.ok(!evaluateItem(base, [], ctx()).allMet); // no conditions never unlock by themselves
});

test('stale after 90 untouched days, prune once a month, Next starts after MAIN unless supporting', () => {
  assert.ok(isStale({ status: 'locked', touched_at: '2026-09-18' }, '2026-12-17'));
  assert.ok(!isStale({ status: 'locked', touched_at: '2026-09-19' }, '2026-12-17'));
  assert.ok(!isStale({ status: 'unlocked', touched_at: '2020-01-01' }, '2026-12-17'));
  assert.ok(pruneDue(null, '2026-12-17'));
  assert.ok(pruneDue('2026-11', '2026-12-01'));
  assert.ok(!pruneDue('2026-12', '2026-12-17'));
  assert.ok(!canStart(false, false));
  assert.ok(canStart(true, false));
  assert.ok(canStart(false, true));
});
