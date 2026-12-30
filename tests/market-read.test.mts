/* Market read (066): the answers, the due day, the phase's days, the reminder, storage, and backup. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'signature-market-'));
process.env.SIGNATURE_DATA_DIR = DIR;
process.env.SIGNATURE_MIGRATIONS_DIR = path.resolve('db/migrations');
const { getDb } = await import('../db/index');
const m = await import('../lib/marketRead');
const store = await import('../db/marketReads');
const { reminderSnapshot, setNotifySettings, tickReminders } = await import('../db/notify');
const { dueReminders, resolvedIds } = await import('../lib/reminders');
const route = await import('../app/api/market-reads/route');
const exportRoute = await import('../app/api/export/route');
const importRoute = await import('../app/api/import/route');

const png = () => new File([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')], 'a.png', { type: 'image/png' });
const post = (data: unknown, files: Record<string, File> = {}) => {
  const f = new FormData(); f.set('data', JSON.stringify(data));
  for (const [k, v] of Object.entries(files)) f.set(k, v);
  return route.POST(new Request('http://local/api/market-reads', { method: 'POST', body: f }));
};
const wipe = () => getDb().exec('DELETE FROM market_reads; DELETE FROM notifications;');

test('answers: nothing is picked for you, junk is dropped, a zone upside down is turned over', () => {
  assert.ok(m.isEmpty(m.parseAnswers(null)));
  const a = m.parseAnswers({ trend: 'Up', phase: 'Buy', signs: ['Equal lows', 'x'], zoneTop: '24,100.5', zoneBottom: 24850, levels: { PMH: 'fresh', PML: 'maybe', ZZ: 'fresh' }, wrongNote: '  daily closes back in  ' });
  assert.equal(a.trend, 'Up'); assert.equal(a.phase, null);
  assert.deepEqual(a.signs, ['Equal lows']);
  assert.deepEqual([a.zoneTop, a.zoneBottom], [24850, 24100.5]);
  assert.deepEqual(a.levels, { PMH: 'fresh' });
  assert.equal(a.wrongNote, 'daily closes back in');
  assert.equal(m.zoneLine(a), '24,100.5 – 24,850');
  assert.equal(m.readPrice('abc'), null); assert.equal(m.readPrice('-3'), null);
});

test('a level goes fresh, tapped, off', () => {
  const a = m.nextLevel({}, 'ATH'); const b = m.nextLevel(a, 'ATH');
  assert.deepEqual([a, b, m.nextLevel(b, 'ATH')], [{ ATH: 'fresh' }, { ATH: 'tapped' }, {}]);
});

test('the next read: two weeks on, or the same date next month', () => {
  assert.equal(m.nextDue('2026-12-20', 'two-weeks'), '2027-01-03');
  assert.equal(m.nextDue('2026-12-15', 'monthly'), '2027-01-15');
  assert.equal(m.nextDue('2027-01-31', 'monthly'), '2027-02-28');
});

test('the phase counts its days from the first read in a row that named it', () => {
  const r = (id: string, read_on: string, phase: unknown) => ({ ...m.emptyAnswers(), phase, id, read_on, outcome: null, weekly_shot: null, daily_shot: null }) as never;
  const reads = [r('a', '2026-10-01', 'Accumulating'), r('b', '2026-10-15', 'Trending'), r('c', '2026-11-01', 'Accumulating'), r('d', '2026-11-08', 'Accumulating')];
  assert.deepEqual(m.phaseRun(reads, '2026-11-12'), { phase: 'Accumulating', day: 12 });
  assert.equal(m.biggerPicture(reads, '2026-11-12'), 'Bigger picture: accumulating, day 12');
  assert.equal(m.biggerPicture([...reads, r('e', '2026-11-12', null)], '2026-11-12'), null);
  assert.equal(m.biggerPicture([], '2026-11-12'), null);
  // Two in one day, as the server lists them: the later one counts.
  assert.equal(m.phaseRun([r('a', '2026-11-12', 'Trending'), r('z', '2026-11-12', 'Accumulating')], '2026-11-12')?.phase, 'Trending');
});

test('saved with its charts, edited, its outcome said by the next one, deleted with its files', async () => {
  wipe();
  assert.equal((await post({ answers: {} })).status, 400, 'an empty read is not kept');
  const first = await (await post({ answers: { phase: 'Accumulating' } }, { weekly: png(), daily: png() })).json();
  const file = (p: string) => path.join(DIR, 'screenshots', p);
  assert.ok(fs.existsSync(file(first.weekly_shot)) && fs.existsSync(file(first.daily_shot)));
  const edited = await (await post({ id: first.id, answers: { phase: 'Trending' }, remove: ['weekly'] })).json();
  assert.equal(edited.phase, 'Trending'); assert.equal(edited.weekly_shot, null); assert.equal(edited.daily_shot, first.daily_shot);
  assert.ok(!fs.existsSync(file(first.weekly_shot)), 'the chart taken off is gone'); assert.ok(fs.existsSync(file(first.daily_shot)));
  await post({ answers: { trend: 'Up' }, last: { id: first.id, outcome: 'partly' } });
  assert.equal(store.getMarketRead(first.id)?.outcome, 'partly');
  assert.equal((await post({ id: 'nope', answers: { trend: 'Up' } })).status, 404);
  const del = await route.DELETE(new Request(`http://local/api/market-reads?id=${first.id}`, { method: 'DELETE' }));
  assert.equal(del.status, 200); assert.ok(!fs.existsSync(file(first.daily_shot)));
  assert.equal(store.listMarketReads().length, 1);
});

test('the reminder: none before the first read, then once when due, cleared by a new read', () => {
  wipe(); setNotifySettings({ marketEvery: 'two-weeks' });
  // A Saturday, the afternoon in the trader's zone.
  const now = new Date(Date.UTC(2026, 10, 14, 20, 0));
  const market = () => dueReminders(reminderSnapshot(now)).filter((r) => r.kind === 'market');
  assert.equal(market().length, 0);
  store.saveMarketRead({ read_on: '2026-11-01', answers: { trend: 'Up' } });
  assert.equal(market().length, 0, 'due on the 15th');
  store.saveMarketRead({ read_on: '2026-10-20', answers: { trend: 'Up' } });
  getDb().prepare('DELETE FROM market_reads WHERE read_on = ?').run('2026-11-01');
  assert.deepEqual(market().map((r) => [r.id, r.route, r.urgent]), [['market:2026-11-03', 'market', false]]);
  setNotifySettings({ marketEvery: 'monthly' });
  assert.equal(market().length, 0, 'monthly: the 20th');
  setNotifySettings({ marketEvery: 'two-weeks' });
  tickReminders(now);
  const open = () => (getDb().prepare("SELECT resolved_at FROM notifications WHERE kind = 'market'").all() as Array<{ resolved_at: string | null }>).map((r) => r.resolved_at != null);
  assert.deepEqual(open(), [false]);
  store.saveMarketRead({ read_on: '2026-11-14', answers: { trend: 'Down' } });
  assert.deepEqual(resolvedIds(reminderSnapshot(now), ['market:2026-11-03']), ['market:2026-11-03']);
  tickReminders(now);
  assert.deepEqual(open(), [true]);
});

test('it is in the backup, charts too, and comes back', async () => {
  wipe();
  const made = await (await post({ answers: { phase: 'Distributing', watch: 'the weekly gap' } }, { daily: png() })).json();
  const zip = Buffer.from(await (await exportRoute.GET(new Request('http://local/api/export'))).arrayBuffer());
  store.deleteMarketRead(made.id);
  assert.equal(store.listMarketReads().length, 0);
  await importRoute.POST(new Request('http://local/api/import', { method: 'POST', body: zip }));
  assert.deepEqual(store.getMarketRead(made.id), made);
  assert.ok(fs.existsSync(path.join(DIR, 'screenshots', made.daily_shot)));
});

test('kept apart: the grades, rules, score and statistics never read it', () => {
  const ok = new Set(['db/marketReads.ts', 'db/rawTables.ts', 'db/trades.ts', 'db/notify.ts']);
  const using = fs.readdirSync('db').filter((f) => f.endsWith('.ts') && /market_reads|marketReads|marketRead\b/.test(fs.readFileSync(`db/${f}`, 'utf8'))).map((f) => `db/${f}`);
  assert.deepEqual(using.filter((f) => !ok.has(f)), []);
  const inTrades = fs.readFileSync('db/trades.ts', 'utf8').match(/market_reads/g);
  assert.equal(inTrades?.length, 1, 'only the check for a chart file still in use');
});

test('what was written before: newest first, only reads with words, and carried on without doubling', () => {
  const r = (id: string, read_on: string, explain: string, watch = '') => ({ ...m.emptyAnswers(), explain, watch, id, read_on, outcome: null, weekly_shot: null, daily_shot: null }) as never;
  const reads = [r('d', '2026-12-01', 'It held the lows.'), r('c', '2026-11-15', ''), r('b', '2026-11-01', '', 'the gap'), r('a', '2026-10-15', 'Building at 24k.')];
  assert.deepEqual(m.pastWords(reads).map((x) => x.text), ['It held the lows.', 'the gap', 'Building at 24k.']);
  assert.deepEqual(m.pastWords(reads, 'b').map((x) => x.id), ['a'], 'a read being changed sees only the ones before it');
  const once = m.carryOn('', 'It held the lows.');
  assert.equal(once, 'It held the lows.\n\n');
  assert.equal(m.carryOn(once, 'It held the lows.'), once);
  assert.equal(m.carryOn('New.', 'Old.'), 'New.\n\nOld.\n\n');
  assert.equal(m.parseAnswers({ explain: '  a\nb ' }).explain, 'a\nb');
  assert.equal(m.isEmpty(m.parseAnswers({ explain: 'a' })), false);
});
