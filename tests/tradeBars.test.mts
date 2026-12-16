/*
  lib/bars/tradeBars + db/tradeBars: a logged trade found on the Replay data, moved onto its own prices, and
  its MFE/MAE measured there as approximate — in the new columns only, never in mfe_r / mae_r / reached_1r.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { around, moved, shiftFor, tradeInstants, tradingDayOf } from '../lib/bars/tradeBars.ts';
import { wallToUtc } from '../lib/traderZone.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sig-tradebars-'));
process.env.SIGNATURE_DATA_DIR = tmp;
process.env.SIGNATURE_MIGRATIONS_DIR = path.resolve('db/migrations');
const { getDb } = await import('../db/index.ts');
const TB = await import('../db/tradeBars.ts');

const M = 60_000;

function trade(over: Record<string, unknown> = {}): string {
  const id = crypto.randomUUID();
  const row: Record<string, unknown> = {
    id, date: '2025-10-20T08:00', instrument: 'NQ', direction: 'Long', session: 'NY AM', reason: 'Rules-based (A+ setup)',
    setup_type: 'iFVG', htf_bias: 'With bias', premium_discount: 'Discount', target_type: 'Other', outcome: 'Win', explanation: '',
    entry_price: 1050, stop_loss: 1040, take_profit: 1070, exit_price: 1051, entry_time: '08:00:00', exit_time: '08:30:00', mfe_r: 0.7,
    ...over,
  };
  const cols = Object.keys(row);
  getDb().prepare(`INSERT INTO trades (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => row[c] as never));
  return id;
}

test('the pure parts: the trading day, the instants, the window and the move', () => {
  assert.equal(tradingDayOf(Date.parse('2025-10-20T14:00:00Z')), '2025-10-20');
  assert.equal(tradingDayOf(Date.parse('2025-10-20T23:00:00Z')), '2025-10-21', '19:00 New York is the next trading day');
  const w = tradeInstants({ date: '2025-10-20T08:00', entry_time: '08:00:00', exit_time: '08:30:00' }, wallToUtc)!;
  assert.equal(w.entryAt, Date.parse('2025-10-20T14:00:00Z'), 'UTC−6 in the tests');
  assert.equal(w.exitAt, Date.parse('2025-10-20T14:30:00Z'));
  const night = tradeInstants({ date: '2025-10-20T23:50', entry_time: '23:50', exit_time: '00:10' }, wallToUtc)!;
  assert.equal(night.exitAt! - night.entryAt, 20 * M, 'an exit past midnight is the next day');
  assert.equal(tradeInstants({ date: '2025-10-20T08:00', entry_time: null, exit_time: null }, wallToUtc)!.exitAt, null);
  assert.equal(tradeInstants({ date: '2025-10-20', entry_time: null }, wallToUtc), null, 'no time, nothing to find');
  const bars = [0, 1, 2, 3].map((i) => ({ t: i * M, o: 10, h: 11, l: 9, c: 10 + i }));
  assert.equal(shiftFor(bars, 2 * M + 30_000, 20), 8);
  assert.equal(shiftFor(bars, 9 * M, 20), null);
  assert.deepEqual(moved(bars, 8)[1], { t: M, o: 18, h: 19, l: 17, c: 19 });
  assert.deepEqual(around(bars, 2 * M, null, M, M).map((b) => b.t), [M, 2 * M, 3 * M]);
});

test('no Replay data at all: the section stays out of the way', () => {
  const v = TB.tradeBarsView(trade())!;
  assert.equal(v.ok, false);
  assert.equal((v as { noData?: boolean }).noData, true);
});

test('a trade on the bars: moved onto its prices, measured as approximate in the new columns only', () => {
  // Sunday evening to Tuesday, flat at 1000, each minute 2 up and 1 down.
  const m1 = path.join(tmp, 'bars', 'usatechidxusd', 'm1', '2025');
  fs.mkdirSync(m1, { recursive: true });
  for (const d of ['2025-10-19', '2025-10-20', '2025-10-21']) {
    const s0 = Date.parse(`${d}T00:00:00Z`), rows = ['t,o,h,l,c'];
    for (let i = 0; i < 1440; i++) rows.push(`${s0 + i * M},1000,1002,999,1000`);
    fs.writeFileSync(path.join(m1, `${d}.csv`), rows.join('\n') + '\n');
  }
  const id = trade();
  const v = TB.tradeBarsView(id)!;
  assert.ok(v.ok, JSON.stringify(v).slice(0, 200));
  if (!v.ok) return;
  assert.equal(v.day, '2025-10-20');
  assert.equal(v.shift, 50, 'the CFD closed 1000 in the entry minute; the trade went in at 1050');
  assert.equal(v.replayed, false);
  assert.equal(v.bars[0].c, 1050);
  assert.equal(v.bars[0].t, v.entryAt - 3 * 3_600_000);
  assert.equal(v.canMeasure, true);
  assert.equal(v.measure?.measure, null);

  const r = TB.measureTradeOnBars(id);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual({ ...r.measure, sessionId: undefined, entryType: undefined }, {
    sessionId: undefined, entryType: undefined, measure: 'approx',
    mfePoints: 2, maePoints: 1, mfeR: 0.2, maeR: 0.1, reached1R: false, maxR: 0.2,
  });
  const row = { ...getDb().prepare('SELECT mfe_r, mae_r, reached_1r FROM trades WHERE id = ?').get(id) as object };
  assert.deepEqual(row, { mfe_r: 0.7, mae_r: null, reached_1r: null }, 'the trade’s own MFE/MAE untouched');
});

test('what it says when a trade can’t be found on the bars', () => {
  const other = TB.tradeBarsView(trade({ instrument: 'Other' }))!;
  assert.ok(!other.ok && /US Tech 100/.test(other.why));
  const undated = TB.tradeBarsView(trade({ undated: 1, account: 'Backtest (FX Replay)', reason: 'Backtest replay' }))!;
  assert.ok(!undated.ok && /undated/.test(undated.why));
  const nodata = TB.tradeBarsView(trade({ date: '2025-11-20T08:00' }))!;
  assert.ok(!nodata.ok && /No Replay data for 2025-11-20/.test(nodata.why));
  const noExit = trade({ exit_time: null });
  const v = TB.tradeBarsView(noExit)!;
  assert.ok(v.ok && !v.canMeasure);
  assert.equal(TB.measureTradeOnBars(noExit).ok, false);
});
