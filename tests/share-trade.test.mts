/*
  lib/shareTrade + db/shareTrade: the trade card's figures, and the price line it draws — only ever from bars this
  computer has, through both fills, and never when the bars do not cover the trade.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { headAt, liveR, pathUntil, tradeFileName, tradePath } from '../lib/shareTrade.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sig-sharetrade-'));
process.env.SIGNATURE_DATA_DIR = tmp;
process.env.SIGNATURE_MIGRATIONS_DIR = path.resolve('db/migrations');
const { getDb } = await import('../db/index.ts');
const { shareTradeFigures } = await import('../db/shareTrade.ts');
const { saveBars } = await import('../db/executions.ts');
const P = await import('../db/sharePictures.ts');

const M = 60_000;
const T0 = Date.UTC(2025, 9, 20, 12, 0);
/** Minute closes walking up a point a minute. */
const bars = (from: number, n: number, start = 1000) => Array.from({ length: n }, (_, i) => ({ t: T0 + (from + i) * M, c: start + from + i }));

test('the line passes through both fills, with a little before and after', () => {
  const p = tradePath(bars(-120, 300), { entryAt: T0, exitAt: T0 + 40 * M }, { entry: 1000.25, exit: 1041.5 }, 'file')!;
  assert.equal(p.entry.p, 1000.25); assert.equal(p.exit!.p, 1041.5);
  assert.ok(p.points.includes(p.entry) && p.points.includes(p.exit!));
  assert.ok(p.points.every((x, i) => i === 0 || x.t > p.points[i - 1].t), 'in time order, no minute twice');
  assert.ok(p.entry.t - p.points[0].t >= 15 * M && p.entry.t - p.points[0].t <= 21 * M, 'half the time held, before');
  assert.ok(p.points[p.points.length - 1].t > p.exit!.t);
});

test('in and out in one minute: the exit still comes after the entry', () => {
  const p = tradePath(bars(-60, 120), { entryAt: T0, exitAt: T0 }, { entry: 1000, exit: 1001 }, 'file')!;
  assert.ok(p.exit!.t > p.entry.t);
});

test('no line when the bars stop short, have a hole, or are of another price', () => {
  const at = { entryAt: T0, exitAt: T0 + 40 * M }; const px = { entry: 1000, exit: 1040 };
  assert.equal(tradePath([], at, px, 'file'), null);
  assert.equal(tradePath(bars(-60, 80), at, px, 'file'), null, 'ends before the exit');
  assert.equal(tradePath(bars(10, 200), at, px, 'file'), null, 'starts after the entry');
  assert.equal(tradePath(bars(-60, 200).filter((b) => b.t < T0 + 5 * M || b.t > T0 + 25 * M), at, px, 'file'), null, 'twenty minutes missing in the trade');
  assert.equal(tradePath(bars(-60, 200), at, { entry: 21_500, exit: 21_540 }, 'file'), null, 'another contract');
});

test('no prices on the trade: the marks sit on the line, and an open trade has no exit', () => {
  const p = tradePath(bars(-60, 200), { entryAt: T0, exitAt: null }, { entry: null, exit: null }, 'cfd')!;
  assert.equal(p.exit, null);
  assert.ok(Math.abs(p.entry.p - 999.5) < 1, `on the line: ${p.entry.p}`);
});

test('the replay reaches the entry, then the exit, then the end — always forward', () => {
  const p = tradePath(bars(-120, 300), { entryAt: T0, exitAt: T0 + 40 * M }, { entry: 1000, exit: 1040 }, 'file')!;
  assert.equal(headAt(p, 0), p.points[0].t); assert.equal(headAt(p, 1), p.points[p.points.length - 1].t);
  assert.equal(headAt(p, 0.2), p.entry.t); assert.equal(headAt(p, 0.84), p.exit!.t);
  let last = -Infinity;
  for (let u = 0; u <= 1; u += 0.01) { const t = headAt(p, u); assert.ok(t >= last); last = t; }
  assert.equal(pathUntil(p.points, headAt(p, 1)).length, p.points.length, 'the finished card has the whole line');
  const cut = pathUntil([{ t: 0, p: 10 }, { t: 10, p: 20 }], 4);
  assert.deepEqual(cut, [{ t: 0, p: 10 }, { t: 4, p: 14 }]);
});

test('R at a price, either way, and none without a stop', () => {
  const prices = { entry: 100, stop: 90, target: null, exit: null };
  assert.equal(liveR({ prices, direction: 'Long' }, 115), 1.5);
  assert.equal(liveR({ prices: { ...prices, stop: 110 }, direction: 'Short' }, 95), 0.5);
  assert.equal(liveR({ prices: { ...prices, stop: null }, direction: 'Long' }, 115), null);
});

test('file names', () => {
  assert.equal(tradeFileName({ day: '2025-10-20', instrument: 'NQ' }, 'png'), 'Signature-2025-10-20-NQ.png');
  assert.equal(tradeFileName({ day: null, instrument: 'EUR/USD' }, 'mp4'), 'Signature-EURUSD.mp4');
});

function trade(over: Record<string, unknown> = {}): string {
  const row: Record<string, unknown> = {
    id: crypto.randomUUID(), date: '2025-10-20T08:00', instrument: 'NQ', direction: 'Long', session: 'NY AM', reason: 'Rules-based (A+ setup)', account: 'Demo',
    setup_type: 'iFVG', htf_bias: 'With bias', premium_discount: 'Discount', target_type: 'Other', outcome: 'Win', explanation: '',
    entry_price: 1000, stop_loss: 990, take_profit: 1030, exit_price: 1020, entry_time: '08:00:00', exit_time: '08:20:00', r_multiple: 2, pnl_dollars: 400, ...over,
  };
  const cols = Object.keys(row);
  getDb().prepare(`INSERT INTO trades (${cols.join(',')}) VALUES (${cols.map((c) => `@${c}`).join(',')})`).run(row as never);
  return String(row.id);
}

test('a trade with its own price file gets its line; one without gets its figures alone', () => {
  const id = trade();
  const bare = shareTradeFigures(id)!;
  assert.equal(bare.path, null);
  assert.deepEqual([bare.r, bare.pnl, bare.plannedR, bare.heldMinutes, bare.account, bare.label], [2, 400, 3, 20, 'Demo', 'Monday, 20 October 2025']);
  saveBars(id, Array.from({ length: 90 }, (_, i) => {
    const m = 7 * 60 + 20 + i; const c = 960 + i;
    return { t: `2025-10-20T${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`, o: c, h: c + 1, l: c - 1, c };
  }), 'x.csv');
  const f = shareTradeFigures(id)!;
  assert.equal(f.path?.source, 'file');
  assert.equal(f.path!.entry.p, 1000); assert.equal(f.path!.exit!.p, 1020);
});

test('a passed setup shows no result and no line; a deleted or unknown trade is no card', () => {
  const p = shareTradeFigures(trade({ outcome: 'Not taken', pnl_dollars: null }))!;
  assert.deepEqual([p.r, p.pnl, p.path], [null, null, null]);
  assert.equal(shareTradeFigures(trade({ deleted_at: '2025-10-21T00:00:00Z' })), null);
  assert.equal(shareTradeFigures('nope'), null);
});

test('share pictures: kept in their own folder, pictures only, no way out of it', () => {
  assert.deepEqual(P.listSharePictures(), []);
  const saved = P.saveSharePicture('me.webp', Buffer.from('x'))!;
  assert.deepEqual(P.listSharePictures(), [saved]);
  assert.equal(fs.existsSync(path.join(tmp, 'share-pictures', saved.name)), true);
  assert.equal(P.saveSharePicture('clip.mp4', Buffer.from('x')), null);
  assert.equal(P.saveSharePicture('page.html', Buffer.from('x')), null);
  assert.equal(P.sharePictureFile('../journal.db'), null);
  assert.equal(P.deleteSharePicture('../journal.db'), false);
  assert.equal(P.deleteSharePicture(saved.name), true);
  assert.deepEqual(P.listSharePictures(), []);
});
