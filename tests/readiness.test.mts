/* Readiness (064): the morning's ratings, optional one by one, kept through the export and gone with the rollback. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';

process.env.SIGNATURE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'signature-ready-'));
const { getDb } = await import('../db/index');
const { getDailyReview, saveDailyReview } = await import('../db/reviews');
const { READINESS, parseReadiness, readinessLine, readinessPath, readinessPoints } = await import('../lib/readiness');
const daily = await import('../app/api/daily/route');
const exp = await import('../app/api/export/route');
const imp = await import('../app/api/import/route');
const ROLLBACK = fs.readFileSync(new URL('../db/rollback/064_readiness.sql', import.meta.url), 'utf8');
const put = (b: unknown) => daily.PUT(new Request('http://x/api/daily', { method: 'PUT', body: JSON.stringify(b) }));

function unzip(buf: Buffer, want: string): Buffer {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let at = buf.readUInt32LE(eocd + 16);
  const count = buf.readUInt16LE(eocd + 10);
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const extra = buf.readUInt16LE(at + 30);
    const comment = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString('utf8');
    if (name === want) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const body = buf.subarray(start, start + size);
      return method === 8 ? inflateRawSync(body) : body;
    }
    at += 46 + nameLen + extra + comment;
  }
  throw new Error(`${want} not in the zip`);
}

test('only the known ratings from 1 to 5 are kept; none given is nothing, never a zero', () => {
  assert.deepEqual(parseReadiness({ focus: 4, calm: 9, patience: 0, mood: 3, energy: '5' }), { focus: 4 });
  for (const x of [null, {}, [], 'oops', { focus: 6 }]) assert.equal(parseReadiness(x), null);
  assert.equal(readinessLine({ calm: 2, focus: 4 }), 'focus 4/5, calm 2/5');
  assert.equal(readinessLine(null), null);
});

test('the shape grows with a rating and always has the same outline commands, so it can morph', () => {
  const far = (r: object) => Math.hypot(...readinessPoints(r, 44)[0]);
  assert.ok(far({}) < far({ focus: 1 }) && far({ focus: 1 }) < far({ focus: 5 }) && far({ focus: 5 }) <= 44.01);
  const commands = (r: object) => readinessPath(readinessPoints(r, 44)).replace(/[^A-Z]/g, '');
  assert.equal(commands({}), commands({ focus: 5, calm: 3 }));
  assert.equal(commands({}).length, READINESS.length + 2);
});

test('the morning saves it, the evening leaves it alone, and it can be cleared', async () => {
  await put({ day: '2026-03-02', check_in: true, readiness: { focus: 4, calm: 3 } });
  saveDailyReview('2026-03-02', { what_happened: 'Range' });
  assert.deepEqual(getDailyReview('2026-03-02')?.readiness, { focus: 4, calm: 3 });
  await put({ day: '2026-03-02', readiness: {} });
  assert.equal(getDailyReview('2026-03-02')?.readiness, null);
});

test('it travels with the export, an older export without it still imports, and the rollback leaves the morning', async () => {
  await put({ day: '2026-03-03', check_in: true, sleep_hours: 7, readiness: { patience: 5 } });
  const zip = Buffer.from(await (await exp.GET()).arrayBuffer());
  const out = JSON.parse(unzip(zip, 'trades.json').toString('utf8'));
  assert.equal(out.version, 42);
  getDb().exec('DELETE FROM daily_reviews');
  const { readiness: _gone, ...old } = out.daily_reviews.find((r: { day: string }) => r.day === '2026-03-03');
  out.daily_reviews.push({ ...old, day: '2026-03-04' });
  await imp.POST(new Request('http://x/api/import', { method: 'POST', body: JSON.stringify(out) }));
  assert.deepEqual(getDailyReview('2026-03-03')?.readiness, { patience: 5 });
  assert.equal(getDailyReview('2026-03-04')?.sleep_hours, 7);
  assert.equal(getDailyReview('2026-03-04')?.readiness, null);
  getDb().exec(ROLLBACK);
  assert.equal((getDb().prepare("SELECT sleep_hours h FROM daily_reviews WHERE day = '2026-03-03'").get() as { h: number }).h, 7);
});
