/* No-trade days (062): an entry of its own, in no figure, that a trade taken later wins over, and that travels with the export. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.SIGNATURE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'signature-notrade-'));
const { getDb } = await import('../db/index');
const db = await import('../db/noTrade');
const { NO_TRADE_REASONS, standing, wasTraded } = await import('../lib/noTrade');
const { exportRawTables, restoreRawTables } = await import('../db/rawTables');
const { journalExport } = await import('../lib/journalExport');
const route = await import('../app/api/no-trade/route');
const { ROLLBACK } = { ROLLBACK: fs.readFileSync(new URL('../db/rollback/062_no_trade_days.sql', import.meta.url), 'utf8') };

const put = (b: unknown) => route.PUT(new Request('http://x/api/no-trade', { method: 'PUT', body: JSON.stringify(b) }));
const version = () => (getDb().prepare('SELECT v FROM data_version WHERE id = 1').get() as { v: number }).v;

test('a day is saved with a reason, changed, and removed; a made-up reason or day is refused', async () => {
  const v = version();
  assert.equal((await put({ day: '2026-03-02', reason: 'No setup', note: '  Range all morning ' })).status, 200);
  assert.equal(db.getNoTradeDay('2026-03-02')?.note, 'Range all morning');
  await put({ day: '2026-03-02', reason: 'News' });
  assert.deepEqual(db.listNoTradeDays().map((e) => [e.day, e.reason, e.note]), [['2026-03-02', 'News', null]]);
  assert.ok(version() > v, 'open screens hear about it');
  assert.equal((await put({ day: '2026-03-02', reason: 'Because' })).status, 400);
  assert.equal((await put({ day: 'today', reason: 'News' })).status, 400);
  await route.DELETE(new Request('http://x/api/no-trade?day=2026-03-02', { method: 'DELETE' }));
  assert.equal(db.getNoTradeDay('2026-03-02'), null);
  assert.equal(new Set(NO_TRADE_REASONS).size, NO_TRADE_REASONS.length);
});

const t = (o: Record<string, unknown>) => ({ account: 'Live', outcome: 'Win', status: 'Closed', date: '2026-03-03T10:00', deleted_at: null, ...o }) as never;
test('only a trade really taken makes the day a traded day', () => {
  assert.equal(wasTraded(t({})), true);
  for (const o of [{ account: 'Backtest (FX Replay)' }, { account: 'Missed' }, { outcome: 'Not taken' }, { status: 'Planned' }, { deleted_at: '2026-03-04' }]) assert.equal(wasTraded(t(o)), false, JSON.stringify(o));
  const days = [{ day: '2026-03-03' }, { day: '2026-03-04' }];
  assert.deepEqual(standing(days, [t({}), t({ date: '2026-03-04T10:00', account: 'Backtest (FX Replay)' })]), [{ day: '2026-03-04' }]);
});

test('it travels: out of one journal, into another, and into the journal export', () => {
  db.saveNoTradeDay('2026-03-05', 'Not in the right state', 'Slept badly');
  const out = JSON.parse(JSON.stringify(exportRawTables()));
  db.deleteNoTradeDay('2026-03-05');
  restoreRawTables(out);
  assert.equal(db.getNoTradeDay('2026-03-05')?.note, 'Slept badly');
  const doc = (trades: never[]) => journalExport({ range: 'all', pages: [], trades, reviews: [], preps: [], noTradeDays: db.listNoTradeDays() });
  assert.match(doc([]).markdown, /No trade: not in the right state\. Slept badly/);
  assert.equal(doc([]).days, 1);
});

test('the rollback leaves nothing of it behind', () => {
  getDb().exec(ROLLBACK);
  assert.equal((getDb().prepare("SELECT count(*) n FROM sqlite_master WHERE name LIKE '%no_trade%'").get() as { n: number }).n, 0);
});
