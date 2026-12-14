/* Analytics in one place (lib/dashboard/hub): seven fixed tabs of Stats widgets, the two widgets made for them, and the page end to end. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.SIGNATURE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'signature-hub-'));
process.env.SIGNATURE_MIGRATIONS_DIR = path.resolve('db/migrations');

const { HUB_TABS, FIXED_TABS, HUB_LAYOUTS, HUB_MAX_ROWS, hubTabFor, hubWidgets } = await import('../lib/dashboard/hub');
const { registry } = await import('../lib/dashboard/catalog');
const { problems } = await import('../lib/dashboard/layout');
const { riskOf, riskSizing } = await import('../lib/stats');
const { routineSummary, dayRings } = await import('../lib/consistency');
type Trade = import('../lib/types').Trade;

const ROWS = { S: 2, M: 2, T: 4, L: 4, W: 1, XL: 4 } as const;

test('every fixed tab: sound, every widget in the catalog at a size it has, and it fits one screen; Overview is your board', () => {
  assert.deepEqual([...HUB_TABS], ['overview', 'performance', 'time', 'habits', 'psychology', 'insights', 'risk']);
  assert.deepEqual([...FIXED_TABS], HUB_TABS.slice(1), 'Overview has no fixed layout: it is the board you shape');
  assert.ok(!('overview' in HUB_LAYOUTS));
  for (const w of hubWidgets()) assert.ok(registry.get(w), `${w} is not in the catalog`);
  const uids = new Set<string>();
  for (const tab of FIXED_TABS) {
    const l = HUB_LAYOUTS[tab];
    assert.deepEqual(problems(l, registry.supports), [], tab);
    const rows = l.tiles.reduce((m, t) => Math.max(m, t.y + ROWS[t.size]), 0);
    assert.ok(rows <= HUB_MAX_ROWS, `${tab}: ${rows} rows`);
    // Every cell of the rows it uses is covered: no hole in the middle of a tab.
    const used = l.tiles.reduce((a, t) => a + ROWS[t.size] * { S: 3, M: 6, T: 3, L: 6, W: 12, XL: 12 }[t.size], 0);
    assert.equal(used, rows * 12, `${tab}: ${used} of ${rows * 12} cells`);
    for (const t of l.tiles) for (const i of t.items) { assert.ok(!uids.has(i.uid), i.uid); uids.add(i.uid); }
  }
});

test('old links land: the Analytics tabs of before and Tilt map onto the new ones; anything else is Overview', () => {
  assert.equal(hubTabFor('time'), 'time');
  assert.equal(hubTabFor('news'), 'time');
  assert.equal(hubTabFor('confluences'), 'performance');
  assert.equal(hubTabFor('mistakes'), 'psychology');
  assert.equal(hubTabFor('tilt'), 'psychology');
  assert.equal(hubTabFor('whatif'), 'insights');
  assert.equal(hubTabFor('ask'), 'insights');
  assert.equal(hubTabFor('risk'), 'risk');
  assert.equal(hubTabFor(undefined), 'overview');
  assert.equal(hubTabFor('<script>'), 'overview');
});

const t = (over: Partial<Trade>): Trade => ({ id: Math.random().toString(36).slice(2), date: '2026-12-01T14:30:00', r_multiple: 1, pnl_dollars: null, risk_dollars: null, ...over } as Trade);

test('risk: what you entered wins; else P&L ÷ R; a scratch never reads as a huge risk', () => {
  assert.deepEqual(riskOf({ risk_dollars: 250, pnl_dollars: 900, r_multiple: 2 }), { risk: 250, inferred: false });
  assert.deepEqual(riskOf({ risk_dollars: null, pnl_dollars: -200, r_multiple: -1 }), { risk: 200, inferred: true });
  assert.equal(riskOf({ risk_dollars: null, pnl_dollars: 20, r_multiple: 0.05 }), null);
  assert.equal(riskOf({ risk_dollars: null, pnl_dollars: null, r_multiple: 1 }), null);
  assert.equal(riskOf({ risk_dollars: 0, pnl_dollars: null, r_multiple: 1 }), null);
});

test('risk sizing: the usual is the median; under ½×, within, over 1½× — with what each netted', () => {
  const trades = [
    ...[200, 200, 200, 200, 200].map((r) => t({ risk_dollars: r, r_multiple: 1, pnl_dollars: r })),
    t({ risk_dollars: 600, r_multiple: -1, pnl_dollars: -600 }), // oversized, and it lost
    t({ risk_dollars: 50, r_multiple: 2, pnl_dollars: 100 }), // undersized
    t({ r_multiple: -1, pnl_dollars: -210 }), // no risk entered: read as $210
  ];
  const s = riskSizing(trades);
  assert.equal(s.n, 8);
  assert.equal(s.inferred, 1);
  assert.equal(s.usual, 200);
  assert.deepEqual(s.buckets.map((b) => [b.key, b.n, b.net]), [['under', 1, 100], ['usual', 6, 790], ['over', 1, -600]]);
  assert.equal(s.even, 6 / 8);
  // Only the last 30 are read.
  assert.equal(riskSizing(Array.from({ length: 40 }, () => t({ risk_dollars: 100 }))).n, 30);
  assert.equal(riskSizing([]).usual, null);
});

const day = (d: string, over: Partial<Parameters<typeof dayRings>[0]> = {}) => dayRings({ day: d, checkedIn: true, prepSteps: 4, trades: 1, broke: 0, unfinished: 0, reviewed: true, ...over });

test('routine: today (still open), weekends and the days before the journal began never count as missed', () => {
  const days = [
    day('2026-11-27', { checkedIn: false }), // before the journal began: left out
    day('2026-11-30'), // Mon, all done
    day('2026-12-01', { broke: 1, reviewed: false }), // Tue: a rule broken, no journal
    day('2026-12-02', { trades: 0 }), // Wed: no trades, so "Trades" does not apply
    day('2026-12-05', { checkedIn: false, reviewed: false }), // Saturday: not a market day
    day('2026-12-07', { checkedIn: false, reviewed: false }), // Mon: today, still open
  ];
  const s = routineSummary(days, '2026-12-07', '2026-11-30');
  assert.equal(s.days, 3);
  const r = Object.fromEntries(s.rings.map((x) => [x.id, [x.done, x.of]]));
  assert.deepEqual(r, { prep: [3, 3], rules: [2, 3], journal: [2, 2], review: [2, 3] });
  assert.equal(s.closed, 2);
  assert.equal(routineSummary([], '2026-12-07', '2026-12-07').days, 0);
});

test('the page: every tab of an empty journal and of a full one draws, each state crosses to the browser, nothing errors', async () => {
  const { analyticsPage } = await import('../db/statsBoard');
  // Overview is the board (boardPage); asked of the fixed tabs, it reads the first of them.
  assert.equal(analyticsPage({}).tab, 'performance');
  assert.equal(analyticsPage({ tab: 'overview' }).tab, 'performance');
  for (const tab of FIXED_TABS) {
    const p = analyticsPage({ tab });
    assert.equal(Object.keys(p.states).length, HUB_LAYOUTS[tab].tiles.flatMap((x) => x.items).length, tab);
  }
  const { getDb } = await import('../db/index');
  const { genFakeTrades } = await import('../lib/edge/synthetic');
  const db = getDb();
  const cols = new Set((db.prepare('PRAGMA table_info(trades)').all() as Array<{ name: string }>).map((c) => c.name));
  for (const [i, f] of genFakeTrades(60, 5).entries()) {
    const row = Object.fromEntries(Object.entries({ instrument: 'NQ', direction: 'Long', session: 'NY AM', reason: 'Rules-based (A+ setup)', setup_type: 'iFVG', htf_bias: 'With bias', premium_discount: 'Discount', target_type: 'Opposing FVG', explanation: 'x', ...f,
      risk_dollars: i % 9 === 0 ? 600 : 200, pnl_dollars: (f.r_multiple ?? 0) * (i % 9 === 0 ? 600 : 200),
      outcome: (f.r_multiple ?? 0) > 0 ? 'Win' : (f.r_multiple ?? 0) < 0 ? 'Loss' : 'Breakeven', account: 'Demo', id: `hub-${f.id}` })
      .filter(([k, v]) => cols.has(k) && v !== undefined)
      .map(([k, v]) => [k, typeof v === 'boolean' ? (v ? 1 : 0) : Array.isArray(v) || (v && typeof v === 'object') ? JSON.stringify(v) : v]));
    const keys = Object.keys(row);
    db.prepare(`INSERT INTO trades (${keys.join(',')}) VALUES (${keys.map((k) => '@' + k).join(',')})`).run(row as never);
  }
  for (const tab of FIXED_TABS) for (const src of ['real', 'backtest', 'all']) {
    const p = analyticsPage({ tab, src });
    assert.equal(p.source, src);
    for (const [uid, s] of Object.entries(p.states)) {
      assert.ok(!s.vm.tooEarly?.text.startsWith('This widget could not be drawn'), `${tab}/${src}/${uid}: ${s.vm.tooEarly?.text}`);
      assert.doesNotThrow(() => JSON.stringify(s.vm), uid);
    }
    // Only what the tab draws crosses to the browser.
    assert.deepEqual(Object.keys(p.widgets).sort(), [...new Set(HUB_LAYOUTS[tab].tiles.flatMap((x) => x.items.map((i) => i.widget)))].sort());
  }
  // Risk size on real trades: 1 in 9 sized 3×, never coloured as a win.
  const risk = analyticsPage({ tab: 'risk', src: 'real' }).states['hub-rk-3.0'].vm;
  assert.equal(risk.kind, 'kpi');
  if (risk.kind === 'kpi') {
    assert.ok(!risk.tooEarly, risk.tooEarly?.text);
    assert.match(risk.caption, /your usual \$200/);
    assert.ok(risk.chart?.kind === 'bars' && risk.chart.items[2].tone === 'bad' && risk.chart.items[2].value > 0);
  }
});
