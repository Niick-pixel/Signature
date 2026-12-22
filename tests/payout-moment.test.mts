/* lib/payoutMoment: the payout animation's figures are the hub's own sums, and old payouts typed in do not set it off. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { isRecentPayout, ordinal, payoutMoment } from '../lib/payoutMoment.ts';
import type { PropPayout } from '../lib/prop.ts';

const accounts = [{ id: 'a', firm: 'Lucid Trading', plan: '50K', label: '', payout_split: 0.9 }, { id: 'b', firm: 'Apex', plan: '50K', label: 'Apex-1', payout_split: null }];
const p = (id: string, account_id: string, date: string, amount: number, received: number | null, status: PropPayout['status'] = 'paid'): PropPayout =>
  ({ id, account_id, date, amount, received, status, note: null, created_at: `${date}T00:00:00Z` });

test('received where it is written, the split where it is not, the amount without a split; asked for and denied never count', () => {
  const all = [p('3', 'a', '2026-03-01', 1000, null), p('1', 'b', '2026-01-01', 500, null), p('2', 'a', '2026-02-01', 1000, 880), p('x', 'a', '2026-02-15', 900, 810, 'requested'), p('y', 'b', '2026-01-15', 900, 900, 'denied')];
  const m = payoutMoment('3', accounts, all, [{ cost: 150 }, { cost: 80 }])!;
  assert.deepEqual(m, { received: 900, gross: 1000, account: 'Lucid Trading 50K', date: '2026-03-01', nth: 3, total: 2280, net: 2050 });
  const first = payoutMoment('1', accounts, all, [])!;
  assert.deepEqual([first.nth, first.gross, first.account, first.net], [1, null, 'Apex-1', null]);
  assert.equal(payoutMoment('x', accounts, all, []), null);
  assert.equal(payoutMoment('gone', accounts, all, []), null);
});

test('recent is two weeks', () => {
  assert.equal(isRecentPayout('2026-03-01', '2026-03-15'), true);
  assert.equal(isRecentPayout('2026-03-01', '2026-03-16'), false);
});

test('ordinals', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 103, 111].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '103rd', '111th']);
});
