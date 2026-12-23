/* Analytics on demand: costly widgets behind a stack's front wait, and are the same widget once asked for. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.SIGNATURE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'signature-later-'));
process.env.SIGNATURE_MIGRATIONS_DIR = path.resolve('db/migrations');

// Freezing a result reads every part of it, which is what these tests are about.
process.env.SIGNATURE_FREEZE_CACHE = '0';
const { getDb } = await import('../db/index');
const { genFakeTrades } = await import('../lib/edge/synthetic');
const { saveBoard } = await import('../db/dashboards');
const { analyticsPage, boardPage, laterWidget } = await import('../db/statsBoard');
const { statsEngine } = await import('../db/statsEngine');
const { GET } = await import('../app/api/stats-board/route');
const { registry } = await import('../lib/dashboard/catalog');

const db = getDb();
const cols = new Set((db.prepare('PRAGMA table_info(trades)').all() as Array<{ name: string }>).map((c) => c.name));
function insert(trades: ReturnType<typeof genFakeTrades>, account: string) {
  for (const t of trades) {
    const row = Object.fromEntries(Object.entries({ instrument: 'NQ', direction: 'Long', session: 'NY AM', reason: 'Rules-based (A+ setup)', setup_type: 'iFVG', htf_bias: 'With bias', premium_discount: 'Discount', target_type: 'Opposing FVG', explanation: 'x', ...t, outcome: (t.r_multiple ?? 0) > 0 ? 'Win' : (t.r_multiple ?? 0) < 0 ? 'Loss' : 'Breakeven', account, id: `${account}-${t.id}` }).filter(([k, v]) => cols.has(k) && v !== undefined)
      .map(([k, v]) => [k, typeof v === 'boolean' ? (v ? 1 : 0) : Array.isArray(v) || (v && typeof v === 'object') ? JSON.stringify(v) : v]));
    const keys = Object.keys(row);
    db.prepare(`INSERT INTO trades (${keys.join(',')}) VALUES (${keys.map((k) => '@' + k).join(',')})`).run(row as never);
  }
}

insert(genFakeTrades(80, 3), 'Funded');
// The experiment reads Signature Grade unless told otherwise; these trades are Legacy, so it is told.
const stats = boardPage({ src: 'all' }).board;
saveBoard({ ...stats, layout: { ...stats.layout, tiles: stats.layout.tiles.map((t) => ({ ...t, items: t.items.map((i) => (i.widget === 'focus' ? { ...i, cfg: { ...i.cfg, family: 'legacy' as const } } : i)) })) } });
const plain = (x: unknown) => JSON.parse(JSON.stringify(x));

test('the board leaves only costly widgets behind the front for later; asked for, each is the one the full page has', async () => {
  const full = boardPage({ src: 'all' }); const page = boardPage({ src: 'all' }, true);
  const uids = Object.keys(page.states).filter((u) => page.states[u].later);
  assert.ok(uids.length >= 2, `some wait: ${uids}`);
  for (const t of page.board.layout.tiles) for (const [i, it] of t.items.entries()) {
    const st = page.states[it.uid];
    if (st.later) { assert.ok(registry.get(it.widget)!.lazy && i !== t.active, it.widget); assert.equal(st.title, full.states[it.uid].title); }
    else assert.deepEqual(plain(st), plain(full.states[it.uid]), it.widget);
  }
  for (const uid of uids) {
    assert.deepEqual(plain(laterWidget({ board: page.board.id, src: 'all' }, uid)), plain(full.states[uid]), uid);
    const r = await GET(new Request(`http://x/api/stats-board?board=${page.board.id}&src=all&widget=${uid}`));
    assert.deepEqual(await r.json(), plain(full.states[uid]), uid);
  }
  assert.equal((await GET(new Request('http://x/api/stats-board?src=all&widget=nope'))).status, 404);
  assert.ok(Object.values(full.states).every((s) => !s.later), 'without asking for it, nothing waits');
});

test('the Time tab: the same widgets on demand', () => {
  const full = analyticsPage({ tab: 'time', src: 'all' }); const page = analyticsPage({ tab: 'time', src: 'all' }, true);
  for (const uid of Object.keys(full.states)) assert.deepEqual(plain(laterWidget({ tab: 'time', src: 'all' }, uid)), plain(full.states[uid]), uid);
  assert.deepEqual(Object.keys(page.states), Object.keys(full.states));
});

test('no widget reads the Rule Lab or the learned score unless it is marked costly', () => {
  const e = statsEngine({ account: 'All' }, undefined);
  const read = new Set<string>();
  const spy = new Proxy(Object.create(e), { get: (t, k) => { if (['labEach', 'bestLab', 'focus', 'model'].includes(String(k))) read.add(String(k)); return Reflect.get(t, k); } });
  Object.assign(spy, { source: 'all', deck: () => ({ flaws: [], cards: [] }), deckAll: () => ({ flaws: [], cards: [] }), routine: () => ({ days: [] }), sleep: () => ({}) });
  for (const d of registry.all()) {
    read.clear();
    try { d.select(spy as never, {}, { source: 'all', period: 'all' } as never); } catch { /* the stand-in deck; what was read is what counts */ }
    if (read.size) assert.ok(d.lazy, `${d.id} reads ${[...read]}`);
  }
});
