import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.SIGNATURE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'signature-strategies-'));

const { getDb } = await import('../db/index');
const S = await import('../lib/strategy');
const D = await import('../db/strategies');
const R = await import('../db/rubrics');
const { STARTERS, rubricProblems } = await import('../lib/customRubric');
const { SCREENSHOTS_DIR } = await import('../lib/paths');
const { restoreRawTables, exportRawTables } = await import('../db/rawTables');
const { parseTradeInput } = await import('../lib/validate');
const { screenshotStillUsed, purgeTrade, createTrade } = await import('../db/trades');

let n = 0;
/** A closed trade, through the same door as the form. */
function trade(p: Record<string, unknown> = {}): string {
  n += 1;
  const c = parseTradeInput({ date: `2026-03-${String(n).padStart(2, '0')}T10:00`, instrument: 'NQ', direction: 'Long', session: 'NY AM', reason: 'Rules-based (A+ setup)', setup_type: 'Other',
    htf_bias: 'No bias defined', premium_discount: 'Equilibrium', target_type: 'Other', account: 'Backtest (FX Replay)', status: 'Settled', outcome: 'Win', r_multiple: 2, explanation: 'Price swept the low, closed the gap and I waited for the retest. '.repeat(4), lesson: 'I waited for the close before entering and it kept me out of the first wick. '.repeat(4), mistake: 'None on this one, it followed the plan. '.repeat(6),
    screenshot_path: '2026-03/none.png', mistake_tags: [], worked_tags: [], market_tags: [], planned_rr: '2', ...p });
  assert.ok(c.ok, c.ok ? '' : c.error);
  return createTrade(c.value).id;
}

test('a page is read whole from anything: unknown fields go, missing ones are empty, ids never repeat', () => {
  const d = S.readDoc({ what: 'a', junk: 1, steps: [{ id: 'x', title: 'One' }, { id: 'x', title: 'Two' }, null], test: { sample: '30' }, notes: 'no' });
  assert.equal(d.what, 'a'); assert.ok(!('junk' in d));
  assert.equal(d.steps.length, 3); assert.equal(new Set(d.steps.map((s) => s.id)).size, 3);
  assert.equal(d.test.sample, 30); assert.deepEqual(d.notes, []);
  assert.deepEqual(S.readDoc(null), S.emptyDoc());
  assert.equal(S.readPlace('step:abc'), 'step:abc'); assert.equal(S.readPlace('../x'), null);
});

test('every starter reads back as itself, and only its written sections count', () => {
  for (const s of S.STRATEGY_STARTERS) assert.deepEqual(S.readDoc(s.doc), s.doc, s.id);
  assert.deepEqual(S.progress(S.emptyDoc(), []), { done: 0, of: 7 });
  assert.ok(S.filled(S.emptyDoc(), [{ place: 'example' }]).examples);
});

test('nothing is judged early, and the sample is the trader’s own', () => {
  assert.equal(S.sampleState(0, 30).early, true);
  assert.match(S.sampleState(8, 30).label, /Too early: 8 of 30/);
  assert.equal(S.sampleState(25, 30).early, true);
  assert.equal(S.sampleState(30, 30).early, false);
  assert.equal(S.sampleState(12, null).early, true);
});

test('steps become a rubric that still needs its own words', () => {
  const vwap = S.STRATEGY_STARTERS.find((x) => x.id === 'vwap')!;
  const r = S.rubricFromSteps({ name: 'VWAP', summary: '', doc: vwap.doc });
  assert.deepEqual(r.definition.steps.map((s) => s.label), vwap.doc.steps.map((s) => s.title));
  assert.ok(rubricProblems(r.name, r.definition).length > 0, 'saved only once 2, 1 and 0 are written');
});

test('trades join by rubric or by hand; one strategy each; backtests and real accounts apart', () => {
  const definition = STARTERS.find((s) => s.id === 'vwap')!.definition;
  const rub = R.createRubric({ name: 'VWAP', description: '', definition });
  const a = D.createStrategy({ name: 'A' }); const b = D.createStrategy({ name: 'B' });
  assert.equal(D.updateStrategy(a.id, { rubric_id: rub.id }).ok, true);
  assert.equal(D.updateStrategy(b.id, { rubric_id: rub.id }).ok, false, 'a rubric belongs to one strategy');
  assert.equal(D.updateStrategy(b.id, { rubric_id: 'nope' }).ok, false);
  const real = trade({ account: 'Live' }); const bt = trade({ outcome: 'Loss', r_multiple: -1 }); const loose = trade();
  D.linkTrade(a.id, real, true); D.linkTrade(a.id, bt, true);
  const missed = trade({ account: 'Missed' }); D.linkTrade(a.id, missed, true);
  let p = D.strategyPage(a.id)!;
  assert.equal(p.results.real.m.n, 1); assert.equal(p.results.real.m.netR, 2);
  assert.equal(p.results.backtest.m.n, 1); assert.equal(p.results.backtest.m.netR, -1);
  assert.ok(p.loose.some((t) => t.id === loose)); assert.ok(!p.loose.some((t) => t.id === real));
  D.linkTrade(b.id, real, true);
  p = D.strategyPage(a.id)!;
  assert.equal(p.results.real.m.n, 0, 'moved, not copied');
  assert.equal(D.linkTrade(a.id, 'none', true).ok, false);
  // Graded on the rubric: joins by itself, unless it was put on another by hand.
  const graded = trade({ decision: 'take', decided_at: '2026-03-01T15:00:00.000Z', outcome_at: '2026-03-01T17:00:00.000Z', decision_seconds: 9, decision_limit: 60, grade_override: false,
    rubric_id: rub.id, rubric_rev: rub.revision, rubric_record: { name: 'VWAP', definition, answers: { vwapside: true, trend: 2, pullback: 2, reaction: 2, room: 2, touch: 'First' }, times: {} } });
  assert.ok(D.strategyPage(a.id)!.trades.some((t) => t.id === graded && !t.byHand));
  D.linkTrade(b.id, graded, true);
  assert.ok(!D.strategyPage(a.id)!.trades.some((t) => t.id === graded));
});

test('a chart used in two places is deleted with the last of them', () => {
  const file = '2026-03/x.png'; const abs = path.join(SCREENSHOTS_DIR, file);
  fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, 'png');
  const s = D.createStrategy({ name: 'Charts' }); const t = trade({ screenshot_path: file });
  const shot = D.addStrategyShot(s.id, 'example', file);
  assert.equal(shot.kind, null, 'not called textbook for you');
  purgeTrade(t);
  assert.ok(fs.existsSync(abs), 'the page still shows it'); assert.ok(screenshotStillUsed(file));
  assert.ok(D.removeStrategyShot(s.id, shot.id)); assert.ok(!fs.existsSync(abs));
});

test('an export brings back pages, charts and links', () => {
  const s = D.createStrategy({ name: 'Backup', doc: { what: 'kept' } }); const t = trade();
  D.addStrategyShot(s.id, 'idea', '2026-03/y.png'); D.linkTrade(s.id, t, true);
  const out = JSON.parse(JSON.stringify(exportRawTables()));
  D.deleteStrategy(s.id);
  assert.equal(D.strategyPage(s.id), null);
  assert.equal(getDb().prepare('SELECT count(*) AS n FROM trades WHERE id = ?').get(t)!.n, 1, 'the trade stays');
  restoreRawTables(out);
  const p = D.strategyPage(s.id)!;
  assert.equal(p.strategy.doc.what, 'kept'); assert.equal(p.shots.length, 1); assert.equal(p.trades.length, 1);
});

test('a save changes only what it was sent', () => {
  const s = D.createStrategy({ name: 'Partial', doc: { what: 'w' } });
  D.updateStrategy(s.id, { status: 'testing' });
  const after = D.getStrategy(s.id)!;
  assert.equal(after.doc.what, 'w'); assert.equal(after.status, 'testing'); assert.equal(after.name, 'Partial');
  const text = S.strategyText({ ...after, name: 'Partial' }, null);
  assert.match(text, /# Partial/); assert.ok(!text.includes('## Notes'));
});
