/* One trade on several accounts (063): it counts once, its money adds up, and each account sees only its own. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.SIGNATURE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'signature-copies-'));
const { getDb } = await import('../db/index');
const trades = await import('../db/trades');
const { createPropAccount } = await import('../db/prop');
const { exportRawTables, restoreRawTables } = await import('../db/rawTables');
const { dayLimit } = await import('../db/rules');
const { parseTradeInput } = await import('../lib/validate');
const C = await import('../lib/tradeCopies');
const { balanceFor } = await import('../lib/balance');
const { cellsByDay } = await import('../lib/calendar');
const { dashboardData, filterAccounts, totals } = await import('../lib/dashboard');
const { PRESETS, tradesFor } = await import('../lib/prop');
const { shareFigures } = await import('../lib/share');
const { forAccount, money, riskOf } = await import('../lib/stats');
const tradesRoute = await import('../app/api/trades/route');
const route = await import('../app/api/trade-accounts/route');
type Trade = import('../lib/types').Trade;
type TradeCopy = import('../lib/tradeCopies').TradeCopy;
const ROLLBACK = fs.readFileSync(new URL('../db/rollback/063_trade_accounts.sql', import.meta.url), 'utf8');

const copy = (account: string, label = '', o: Partial<TradeCopy> = {}) => ({ account, account_label: label, contracts: null, pnl_dollars: null, ...o }) as TradeCopy;
const t = (o: Record<string, unknown> = {}) => ({
  id: 't1', account: 'Funded', account_label: 'A', outcome: 'Win', status: 'Settled', date: '2026-10-06T09:45', undated: false, deleted_at: null,
  r_multiple: 2, contracts: 2, pnl_dollars: 500, risk_dollars: 250, risk_percent: null, fees_dollars: null, mistake_tags: [], worked_tags: [], market_tags: [], ...o }) as unknown as Trade;

test('+$500 on three accounts is +$1,500 over all of them and +$500 on each; one trade everywhere', () => {
  const x = t({ copies: [copy('Funded', 'B'), copy('Live')] });
  assert.equal(C.pnlOf(x), 500);
  assert.equal(C.pnlAll(x), 1500);
  assert.equal(C.recordedAll(x), 1500);
  assert.deepEqual(C.legsOf(x).map((l) => [C.accountId(l), l.pnl_dollars, l.contracts]), [['Funded|a', 500, 2], ['Funded|b', 500, 2], ['Live|', 500, 2]]);
  const all = totals([x]);
  assert.equal(all.money, 1500);
  assert.equal(dashboardData([x], 'real', '2026-10-06', null).total.money, 1500);
  const live = dashboardData([x], 'real', '2026-10-06', null, new Set(['Live']));
  assert.deepEqual([live.total.money, live.total.r, live.total.trades], [500, all.r, 1]);
  assert.equal(dashboardData([x], 'real', '2026-10-06', null, new Set(['Funded'])).total.money, 1000, 'two of them are Funded');
  assert.deepEqual(filterAccounts([x]).filter((o) => o.n).map((o) => o.n), filterAccounts([x]).filter((o) => o.n).map(() => 1), 'one trade on each');
  assert.equal(money([x]).net, 1500);
  assert.equal(money(forAccount([x], 'Live')).net, 500);
  const cell = cellsByDay([x], new Set()).get('2026-10-06')!;
  assert.deepEqual([cell.pnl, cell.taken], [1500, 1]);
  const s = shareFigures([x], 'day', '2026-10-06');
  assert.deepEqual([s.net, s.taken, s.netR], [1500, 1, 2]);
});

test('a size or a P&L of its own; nothing is made up when the size cannot be compared', () => {
  assert.equal(C.copyMoney(t(), copy('Live', '', { contracts: 1 })), 250);
  assert.equal(C.copyMoney(t(), copy('Live', '', { contracts: 1, pnl_dollars: 231.4 })), 231.4);
  assert.equal(C.copyMoney(t({ contracts: null }), copy('Live', '', { contracts: 1 })), null);
  assert.equal(C.copyMoney(t({ pnl_dollars: null }), copy('Live')), 500, 'from risk and R, as the trade itself');
  assert.equal(C.recordedAll(t({ pnl_dollars: null, copies: [copy('Live')] })), null, 'never on the calendar, as the trade itself');
});

test('risk is one account\'s: three accounts are not three times the size', () => {
  assert.deepEqual(riskOf(t({ copies: [copy('Funded', 'B'), copy('Live')] })), riskOf(t()));
});

test('a trade without copies is the very same object to every reader', () => {
  const x = t(); assert.equal(C.legsOf(x)[0], x); assert.equal(C.onAccounts([x], () => true)[0], x); assert.equal(C.pnlAll(x), C.pnlOf(x));
  const y = t({ copies: [copy('Live')] }); assert.equal(C.onAccounts([y], () => true)[0], y);
});

test('the account and its label are matched together, never one from each', () => {
  const x = t({ account_label: 'A', copies: [copy('Live', 'B')] });
  assert.equal(C.onAccounts([x], (l) => l.account === 'Live' && l.account_label === 'A').length, 0);
});

test('a prop account and a balance hold only their own share, and an account without a label counts a trade once', () => {
  const x = t({ copies: [copy('Funded', 'B', { contracts: 1 }), copy('Live')] });
  const acc = (id: string, label: string) => ({ id, label, journal_account: 'Funded', started_on: '2026-10-01', ended_on: null }) as never;
  const list = [acc('a', 'A'), acc('b', 'B')];
  assert.deepEqual(tradesFor(list[1], [x], list).map((l) => l.pnl_dollars), [250]);
  assert.deepEqual(tradesFor(list[0], [x], list).map((l) => l.pnl_dollars), [500]);
  const open = acc('c', '');
  assert.equal(tradesFor(open, [x], [open]).length, 1);
  const at = (a: string) => balanceFor([x], [{ id: 'e', account: a, kind: 'deposit', amount: 1000, date: '2026-01-01' }] as never, a as never).current;
  assert.equal(at('Live'), 1500);
  assert.equal(at('Funded'), 1750);
});

test('picking the named accounts of a plain "Funded" trade puts it on them, not on one more', () => {
  const opt = (account: string, account_label: string) => ({ account, account_label, name: account_label }) as never;
  const two = [opt('Funded', 'A'), opt('Funded', 'B')];
  const own = { account: 'Funded', account_label: null };
  assert.deepEqual(C.placeTrade(own, [copy('Funded', 'A'), copy('Funded', 'B')], two), { account_label: 'A', copies: [copy('Funded', 'B')] });
  assert.deepEqual(C.placeTrade({ account: 'Live', account_label: null }, [copy('Funded', 'A')], two), { account_label: null, copies: [copy('Funded', 'A')] });
  // One account: nothing is offered. Neither on a backtest or a missed setup.
  assert.equal(C.offered(own, [two[0]]).length, 0);
  assert.equal(C.offered({ account: 'Funded', account_label: 'A' }, [two[0]]).length, 0);
  assert.equal(C.offered(own, two).length, 2);
  for (const account of ['Backtest (FX Replay)', 'Missed']) assert.equal(C.offered({ account }, two).length, 0);
  assert.equal(C.standingCopies({ account: 'Missed' }, [copy('Live')]).length, 0);
  assert.equal(C.standingCopies({ account: 'Live' }, [copy('Live'), copy('Missed'), copy('Funded', 'A'), copy('Funded', 'a')]).length, 1);
});

const base = (o: Record<string, unknown> = {}) => {
  const r = parseTradeInput({ date: '2026-10-06T09:45', instrument: 'NQ', direction: 'Short', session: 'NY AM', reason: 'Rules-based (A+ setup)', setup_type: 'iFVG',
    htf_bias: 'With bias', premium_discount: 'Premium', target_type: 'PDH/PDL', outcome: 'Win', r_multiple: 2, pnl_dollars: 500, contracts: 2, account: 'Funded',
    explanation: 'E'.repeat(170), lesson: 'L'.repeat(170), screenshot_path: 'x.png', sweep_tier: 'major', singular_gap: true, sweep_level: 'PDH', chk_returned_to_fvg: true, chk_inversion_close: true, ...o });
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const post = async (o: Record<string, unknown>, also?: unknown) => {
  const fd = new FormData();
  fd.append('trade', JSON.stringify({ ...base(), ...o }));
  fd.append('screenshot', new File([new Uint8Array([137, 80, 78, 71])], 'x.png', { type: 'image/png' }));
  if (also !== undefined) fd.append('also_on', typeof also === 'string' ? also : JSON.stringify(also));
  const res = await tradesRoute.POST(new Request('http://x/api/trades', { method: 'POST', body: fd }));
  assert.equal(res.status, 201, await res.clone().text());
  return res.json() as Promise<Trade>;
};
const put = async (id: string, accounts: unknown) => route.PUT(new Request('http://x/api/trade-accounts', { method: 'PUT', body: JSON.stringify({ id, accounts }) }));

test('logged on two named accounts, changed, saved again, and carried by the export', async () => {
  const meta = { firm: 'F', plan: 'P', phase: 'funded', journal_account: 'Funded', status: 'active', started_on: '2026-01-01', ended_on: null };
  for (const label of ['Apex-1', 'Apex-2']) createPropAccount({ ...meta, label } as never, PRESETS[0].rules);
  const made = await post({}, [{ account: 'Funded', account_label: 'Apex-1' }, { account: 'Funded', account_label: 'Apex-2' }]);
  assert.equal(made.account_label, 'Apex-1');
  assert.deepEqual(made.copies?.map((c) => c.account_label), ['Apex-2']);

  const changed = await (await put(made.id, [{ account: 'Funded', account_label: 'Apex-2', contracts: '1', pnl_dollars: '240' }, { account: 'Missed' }, { account: 'nope' }, null])).json() as Trade;
  assert.deepEqual(changed.copies, [copy('Funded', 'Apex-2', { contracts: 1, pnl_dollars: 240 })]);

  // An ordinary save of the trade leaves them; turning it into a loss turns the written figure too.
  trades.updateTrade(made.id, { ...base({ outcome: 'Loss', r_multiple: -1, pnl_dollars: -250 }), account_label: 'Apex-1' } as never);
  assert.equal(trades.getTrade(made.id)!.copies![0].pnl_dollars, -240);
  assert.equal(trades.listTrades().find((x) => x.id === made.id)!.copies!.length, 1, 'the list agrees');
  assert.equal(dayLimit('Funded', '2026-10-06').losses, 1, 'one loss, though it was on two of them');

  const out = JSON.parse(JSON.stringify(exportRawTables()));
  await put(made.id, []);
  assert.equal(trades.getTrade(made.id)!.copies, undefined);
  restoreRawTables(out);
  assert.equal(trades.getTrade(made.id)!.copies!.length, 1);
});

test('a loss copied to another account counts toward that account\'s day', async () => {
  await post({ date: '2026-10-07T09:45', account: 'Live', outcome: 'Loss', r_multiple: -1, pnl_dollars: -100 }, [{ account: 'Demo' }]);
  assert.equal(dayLimit('Demo', '2026-10-07').losses, 1);
  assert.equal(dayLimit('Eval', '2026-10-07').losses, 0);
});

test('a bad list never loses the trade; a wrong request is refused', async () => {
  const kept = await post({ account: 'Live' }, '{not json');
  assert.equal(kept.copies, undefined);
  assert.equal((await put('no-such-trade', [])).status, 404);
  assert.equal((await put(kept.id, 'x')).status, 400);
});

test('the rollback leaves nothing of it behind', () => {
  getDb().exec(ROLLBACK);
  assert.equal((getDb().prepare("SELECT count(*) n FROM sqlite_master WHERE name LIKE '%trade_accounts%'").get() as { n: number }).n, 0);
  assert.ok(trades.listTrades().length > 0 && trades.listTrades().every((x) => !x.copies), 'every trade still reads');
});
