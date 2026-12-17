/*
  lib/bars/dukascopyCsv and db/marketBars.importExportCsv: a CSV from Dukascopy's Historical Data Export,
  split into Replay day files. Runs in its own data folder.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sig-csv-'));
process.env.SIGNATURE_DATA_DIR = path.join(tmp, 'journal');
const P = await import('../lib/bars/dukascopyCsv.ts');
const B = await import('../db/marketBars.ts');

const M = 60_000;
const pad = (n: number) => String(n).padStart(2, '0');
/** A time as the export writes it: dd.mm.yyyy hh:mm:ss.000, shifted to `offMin` minutes from UTC. */
const stamp = (t: number, offMin = 0) => {
  const d = new Date(t + offMin * M);
  const s = `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00.000`;
  if (!offMin) return s;
  const a = Math.abs(offMin);
  return `${s} GMT${offMin < 0 ? '-' : '+'}${pad(Math.floor(a / 60))}${pad(a % 60)}`;
};
/** An export from `from` for `minutes` minutes: Saturday rows (UTC) are padding with zero volume. */
function exportCsv(from: string, minutes: number, { offMin = 0, header = 'Gmt time,Open,High,Low,Close,Volume' } = {}) {
  const rows = [header];
  let p = 17000;
  for (let i = 0, t = Date.parse(`${from}T00:00:00Z`); i < minutes; i++, t += M) {
    if (new Date(t).getUTCDay() === 6) { rows.push(`${stamp(t, offMin)},${p},${p},${p},${p},0`); continue; }
    const c = +(p + (i % 9) - 4).toFixed(2);
    rows.push(`${stamp(t, offMin)},${p},${Math.max(p, c) + 1.5},${Math.min(p, c) - 1.5},${c},0.0123`);
    p = c;
  }
  return rows.join('\r\n') + '\r\n';
}

test('export times: GMT, a local time with its offset, ISO, and no zone never guessed', () => {
  const t = Date.UTC(2024, 0, 2, 14, 30);
  assert.equal(P.parseExportTime('02.01.2024 14:30:00.000', true), t);
  assert.equal(P.parseExportTime('02.01.2024 15:30:00.000 GMT+0100', false), t);
  assert.equal(P.parseExportTime('02.01.2024 09:30:00.000 GMT-0500', false), t);
  assert.equal(P.parseExportTime('2024-01-02 14:30', true), t);
  assert.equal(P.parseExportTime('2024.01.02 14:30:00 UTC', false), t);
  assert.equal(P.parseExportTime('02.01.2024 14:30:00.000', false), null, 'no zone, not a GMT column');
  assert.equal(P.parseExportTime('31.02.2024 14:30:00.000', true), null);
  assert.equal(P.parseExportTime('not a time', true), null);
});

test('the file name Dukascopy gives: right instrument, 1-minute, bid', () => {
  assert.equal(P.checkExportName('USATECHIDXUSD_Candlestick_1_M_BID_01.01.2024-31.12.2024.csv'), null);
  assert.equal(P.checkExportName('C:\\Downloads\\USATECH.IDXUSD_Candlestick_1_M_BID_01.01.2024-31.01.2024.csv'), null);
  assert.equal(P.checkExportName('my-bars.csv'), null, 'renamed: the rows decide');
  assert.match(P.checkExportName('EURUSD_Candlestick_1_M_BID_01.01.2024-31.12.2024.csv')!, /not US Tech 100/);
  assert.match(P.checkExportName('USATECHIDXUSD_Candlestick_5_M_BID_01.01.2024-31.12.2024.csv')!, /1-minute/);
  assert.match(P.checkExportName('USATECHIDXUSD_Candlestick_1_M_ASK_01.01.2024-31.12.2024.csv')!, /Bid/);
});

test('an export splits into UTC days; zero-volume padding and the Saturday are left out', () => {
  // Thursday 4 Jan 2024 00:00 UTC to Monday 8 Jan 00:00: Thu, Fri, Sat (padding), Sun.
  const r = P.parseDukascopyExport(exportCsv('2024-01-04', 4 * 1440), 'USATECHIDXUSD_Candlestick_1_M_BID_04.01.2024-07.01.2024.csv');
  assert.ok(r.ok);
  assert.deepEqual(r.days.map((d) => d.day), ['2024-01-04', '2024-01-05', '2024-01-07']);
  assert.equal(r.padding, 1440);
  assert.equal(r.bad, 0);
  assert.equal(r.days[0].bars.length, 1440);
  assert.equal(r.days[0].bars[0].t, Date.parse('2024-01-04T00:00:00Z'));
  const back = P.dayFileCsv(r.days[0].bars).split('\n');
  assert.equal(back[0], 't,o,h,l,c');
  assert.equal(back[1].split(',')[0], String(Date.parse('2024-01-04T00:00:00Z')));
});

test('a local-time export lands on the same UTC minutes as the GMT one', () => {
  const gmt = P.parseDukascopyExport(exportCsv('2024-03-05', 600));
  const local = P.parseDukascopyExport(exportCsv('2024-03-05', 600, { offMin: 60, header: 'Local time,Open,High,Low,Close,Volume' }));
  assert.ok(gmt.ok && local.ok);
  assert.deepEqual(local.days, gmt.days);
});

test('semicolons with decimal commas, a BOM, and a bad row counted, never guessed', () => {
  const lines = exportCsv('2024-03-05', 30).trim().split('\r\n');
  const semi = ['\uFEFFGmt time;Open;High;Low;Close;Volume', ...lines.slice(1).map((l) => l.split(',').map((c, i) => (i ? c.replace('.', ',') : c)).join(';'))];
  semi.push('05.03.2024 00:31:00.000;17000;16990;17010;17000;1'); // a high below the low
  semi.push('garbage');
  const r = P.parseDukascopyExport(semi.join('\n'));
  assert.ok(r.ok);
  assert.equal(r.bars, 30);
  assert.equal(r.bad, 2);
});

test('refused with a reason: no zone, not 1-minute, not US Tech 100, not an export', () => {
  const noZone = P.parseDukascopyExport(exportCsv('2024-03-05', 30, { header: 'Time,Open,High,Low,Close,Volume' }));
  assert.ok(!noZone.ok && /time zone/.test(noZone.error));
  const fiveMin = ['Gmt time,Open,High,Low,Close,Volume', ...Array.from({ length: 20 }, (_, i) => `05.03.2024 ${pad(Math.floor(i * 5 / 60))}:${pad(i * 5 % 60)}:00.000,17000,17001,16999,17000,1`)].join('\n');
  const five = P.parseDukascopyExport(fiveMin);
  assert.ok(!five.ok && /5-minute/.test(five.error));
  const fx = ['Gmt time,Open,High,Low,Close,Volume', ...Array.from({ length: 20 }, (_, i) => `05.03.2024 00:${pad(i)}:00.000,1.0850,1.0852,1.0848,1.0851,3`)].join('\n');
  const eur = P.parseDukascopyExport(fx, 'bars.csv');
  assert.ok(!eur.ok && /US Tech 100/.test(eur.error));
  const other = P.parseDukascopyExport('a,b,c\n1,2,3\n');
  assert.ok(!other.ok && /Dukascopy export/.test(other.error));
  assert.ok(!P.parseDukascopyExport('').ok);
});

test('import: day files written, a day already here kept, a fuller export replaces a partial day', () => {
  const name = 'USATECHIDXUSD_Candlestick_1_M_BID.csv';
  const half = B.importExportCsv(exportCsv('2024-01-04', 1440 + 720), name);
  assert.ok(half.ok);
  assert.deepEqual([half.copied, half.replaced, half.same], [2, 0, 0]);
  const file = path.join(tmp, 'journal', 'bars', 'usatechidxusd', 'm1', '2024', '2024-01-05.csv');
  assert.equal(fs.readFileSync(file, 'utf8').trim().split('\n').length, 1 + 720);

  const full = B.importExportCsv(exportCsv('2024-01-04', 2 * 1440), name);
  assert.ok(full.ok);
  assert.deepEqual([full.copied, full.replaced, full.same], [0, 1, 1], 'Thursday kept, the half Friday replaced');
  assert.equal(fs.readFileSync(file, 'utf8').trim().split('\n').length, 1 + 1440);

  const s = B.barsSummary();
  assert.equal(s.files, 2);
  assert.equal(s.bad, 0);
  assert.equal(s.fetchedWith, 'Dukascopy Historical Data Export (CSV)');
  const bad = B.importExportCsv('nothing here', name);
  assert.equal(bad.ok, false);
  assert.equal(B.barsSummary().files, 2);
});
