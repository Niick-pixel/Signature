/*
  lib/bars/histdata and db/marketBars.importBarsFile: a HistData zip as it was downloaded. The clock is what
  the files were found to keep (London minus five hours), not what their page says; the rows here carry the
  times real rows had in each season.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sig-histdata-'));
process.env.SIGNATURE_DATA_DIR = tmp;
const H = await import('../lib/bars/histdata.ts');
const B = await import('../db/marketBars.ts');
const { positionAt } = await import('../lib/bars/sim.ts');
const utc = (s: string) => new Date(H.parseHistDataTime(s)!).toISOString().slice(0, 16);

/** A one-entry-per-file zip, deflated, as HistData's are. */
function zip(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [], dir: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text), body = deflateRawSync(raw), nm = Buffer.from(name);
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 8); l.writeUInt32LE(body.length, 18); l.writeUInt32LE(raw.length, 22); l.writeUInt16LE(nm.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(at, 42);
    parts.push(l, nm, body); dir.push(c, nm); at += 30 + nm.length + body.length;
  }
  const cd = Buffer.concat(dir), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Object.keys(files).length, 8); e.writeUInt16LE(Object.keys(files).length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, cd, e]);
}
/** `minutes` rows from a wall time on HistData's clock. */
function rows(day: string, minutes: number, from = 0, price = 21000) {
  const out: string[] = [];
  for (let i = from; i < from + minutes; i++) {
    const at = `${day.replaceAll('-', '')} ${String(Math.floor(i / 60)).padStart(2, '0')}${String(i % 60).padStart(2, '0')}00`;
    const o = price + (i % 9);
    out.push(`${at};${o}.000000;${o + 3}.000000;${o - 2}.000000;${o + 1}.000000;0`);
  }
  return out.join('\n') + '\n';
}

test('the clock: London minus five hours in every season, the weeks between clock changes included', () => {
  assert.equal(utc('20250115 093000'), '2025-01-15T14:30', 'winter: New York\'s 09:30');
  assert.equal(utc('20250715 093000'), '2025-07-15T13:30', 'summer: New York\'s 09:30');
  assert.equal(utc('20240312 083000'), '2024-03-12T13:30', 'New York has moved, London has not: the bell is on the 08:30 row');
  assert.equal(utc('20240402 093000'), '2024-04-02T13:30', 'both have moved');
  assert.equal(utc('20221031 083000'), '2022-10-31T13:30', 'autumn, London back first');
  assert.equal(utc('20221108 093000'), '2022-11-08T14:30');
  assert.equal(H.parseHistDataTime('20250230 093000'), null);
  assert.equal(H.parseHistDataTime('2025-01-15 09:30'), null);
});

test('a wrong file says which, and what to do', () => {
  assert.equal(H.checkHistDataName('HISTDATA_COM_ASCII_NSXUSD_M1_2025.zip'), null);
  assert.equal(H.checkHistDataName('DAT_ASCII_NSXUSD_M1_202511.csv'), null);
  assert.equal(H.checkHistDataName('my nasdaq.zip'), null, 'renamed: the rows decide');
  assert.match(H.checkHistDataName('HISTDATA_COM_ASCII_EURUSD_M1_2025.zip')!, /EURUSD.*NSX\/USD/);
  assert.match(H.checkHistDataName('HISTDATA_COM_ASCII_NSXUSD_T202511.zip')!, /ticks/);
  assert.match(H.checkHistDataName('HISTDATA_COM_MT_NSXUSD_M1_2025.zip')!, /MetaTrader version/);
  const old = H.parseHistData(rows('2018-05-02', 20, 570, 6700));
  assert.ok(!old.ok && /2019 or later/.test(old.error));
  const eur = H.parseHistData(rows('2025-05-02', 20, 570, 100));
  assert.ok(!eur.ok && /aren't the Nasdaq/.test(eur.error));
});

test('rows: zero volume is not padding, a bad row is counted and never guessed', () => {
  const r = H.parseHistData(rows('2025-01-15', 60, 570) + '20250115 103000;21000;20990;21010;21000;0\nnonsense\n');
  assert.ok(r.ok);
  assert.equal(r.bars, 60);
  assert.equal(r.padding, 0);
  assert.equal(r.bad, 2);
});

test('the zip as downloaded: read whole, twice changes nothing, two halves of a day make one', () => {
  const name = 'HISTDATA_COM_ASCII_NSXUSD_M1_202501.zip';
  const file = zip({ 'DAT_ASCII_NSXUSD_M1_202501.csv': rows('2025-01-14', 600) + rows('2025-01-15', 975), 'DAT_ASCII_NSXUSD_M1_202501.txt': 'Gap of 61s found' });
  const a = B.importBarsFile(file, name);
  assert.ok(a.ok && a.copied === 2 && a.bars === 1575, JSON.stringify(a));
  const again = B.importBarsFile(file, name);
  assert.ok(again.ok && again.copied === 0 && again.same === 2);
  const rest = B.importBarsFile(Buffer.from(rows('2025-01-14', 700, 600)), 'DAT_ASCII_NSXUSD_M1_202501.csv');
  assert.ok(rest.ok && rest.replaced >= 1);
  assert.equal(B.barsSummary().fetchedWith, 'HistData (NSX/USD, 1-minute)');
  const cut = B.importBarsFile(file.subarray(0, file.length >> 1), name);
  assert.ok(!cut.ok && /didn't finish downloading/.test(cut.error));
  const none = B.importBarsFile(zip({ 'readme.txt': 'x' }), 'a.zip');
  assert.ok(!none.ok && /no CSV inside/.test(none.error));
  assert.ok(!B.importBarsFile(file, 'HISTDATA_COM_ASCII_EURUSD_M1_2025.zip').ok);
});

test('the years offered: whole ones, and not last year\'s until February', () => {
  assert.deepEqual(H.histDataYears(new Date(2026, 11, 22)).slice(0, 2), [2025, 2024]);
  assert.equal(H.histDataYears(new Date(2027, 0, 10))[0], 2025);
  assert.equal(H.histDataYears(new Date(2027, 1, 1))[0], 2026);
  assert.equal(H.histDataYears(new Date(2026, 5, 1)).at(-1), 2019);
});

test('a trade picked up again stands where the bars left it', () => {
  const M = 60_000, bar = (i: number, l: number, h: number) => ({ t: i * M, o: 100, h, l, c: 100 });
  const bars = [bar(0, 99, 101), bar(1, 99, 102), bar(2, 98, 104), bar(3, 94, 101)];
  const o = { side: 'Long' as const, type: 'market_close' as const, entry: 100, stop: 95, target: 110, placedAt: M };
  assert.equal(positionAt(o, bars, 3 * M).status, 'open');
  assert.equal(positionAt(o, bars, 3 * M).mfePoints, 4);
  const out = positionAt(o, bars, 4 * M);
  assert.equal(out.status, 'closed');
  assert.equal(out.reason, 'SL');
  assert.equal(positionAt({ ...o, type: 'limit_click', entry: 97 }, bars, 3 * M).status, 'pending');
});

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
