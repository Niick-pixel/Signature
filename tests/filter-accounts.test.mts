/* The journal's one filter offers every account type — an Eval or a Funded account before its first trade too. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { filterAccounts } from '../lib/dashboard.ts';
import type { Trade } from '../lib/types.ts';

const T = (account: string, label: string | null = null) => ({ id: Math.random().toString(36), account, account_label: label, deleted_at: null, outcome: 'Win', r_multiple: 1, status: 'Settled', date: '2026-12-01T14:00:00', undated: false } as unknown as Trade);

test('every account type, in one order, empty ones at 0; labels follow their account', () => {
  const list = filterAccounts([T('Demo'), T('Demo'), T('Backtest (FX Replay)'), T('Live', 'Tradovate')]);
  assert.deepEqual(list.map((a) => [a.key, a.n]), [
    ['Backtest (FX Replay)', 1], ['Demo', 2], ['Live', 1], ['Live|Tradovate', 1], ['Eval', 0], ['Funded', 0], ['Missed', 0],
  ]);
});
