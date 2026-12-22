import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.SIGNATURE_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'signature-strategy-layout-'));
const S = await import('../lib/strategy');
const D = await import('../db/strategies');
const R = await import('../db/rubrics');
const { STARTERS } = await import('../lib/customRubric');

const usual = S.SECTIONS.map((s) => s.key as string);

test('a page nobody customised, or saved before it could be, is the usual one', () => {
  assert.deepEqual(S.placedSections(S.readDoc({ what: 'old page' })).map((s) => s.key), usual);
  assert.ok(S.placedSections(S.emptyDoc()).every((s) => !s.hidden));
});

test('order, names and hidden sections are kept; junk is not', () => {
  const d = S.readDoc({ own: [{ id: 'psy', title: 'Psychology', body: 'calm' }], look: { order: ['test', 'own:psy', 'idea', 'nope', 'test'], hidden: ['where', 7], names: { idea: 'Thesis', where: 'Where it works', nope: 'x' }, color: 'red', cover: '../x' } });
  assert.deepEqual(d.look.order, ['test', 'own:psy', 'idea']); assert.deepEqual(d.look.hidden, ['where']);
  assert.deepEqual(d.look.names, { idea: 'Thesis' }); assert.equal(d.look.color, null); assert.equal(d.look.cover, null);
  const p = S.placedSections(d);
  assert.equal(p.length, usual.length + 1); assert.equal(new Set(p.map((s) => s.key)).size, p.length, 'every section once');
  assert.deepEqual(p.slice(0, 2).map((s) => s.key), ['test', 'notes'], 'one the order never saw follows its neighbour');
  assert.equal(p.find((s) => s.key === 'idea')!.title, 'Thesis'); assert.ok(p.find((s) => s.key === 'where')!.hidden);
  assert.deepEqual(S.readDoc(d), d, 'reads back as itself');
});

test('a hidden section is not asked for, keeps its words, and leaves the text', () => {
  const d = S.readDoc({ where: '', markets: 'NQ only', own: [{ id: 'psy', title: 'Psychology', body: 'Stay calm' }], look: { hidden: ['where'] } });
  assert.equal(S.progress(d, []).of, S.progress(S.emptyDoc(), []).of - 1); assert.equal(d.markets, 'NQ only');
  const text = S.strategyText({ name: 'X', summary: '', status: 'idea', doc: d }, null);
  assert.ok(!text.includes('NQ only')); assert.match(text, /## Psychology\n\nStay calm/);
});

test('a copy has the words, layout and charts; not the trades, the rubric or the status', () => {
  const s = D.createStrategy({ name: 'First', doc: { what: 'w', own: [{ id: 'psy', title: 'P', body: 'b' }] } });
  const a = D.addStrategyShot(s.id, 'idea', '2026-03/a.png'); const b = D.addStrategyShot(s.id, 'own:psy', '2026-03/b.png', null, 'cap');
  const rub = R.createRubric({ name: 'R', description: '', definition: STARTERS[0].definition });
  D.updateStrategy(s.id, { status: 'live', rubric_id: rub.id, doc: { ...D.getStrategy(s.id)!.doc, look: { cover: b.id, color: '#2f5d7c' } } });
  const p = D.strategyPage(D.duplicateStrategy(s.id)!.id)!;
  assert.equal(p.strategy.name, 'First copy'); assert.equal(p.strategy.status, 'idea'); assert.equal(p.rubric, null); assert.equal(p.trades.length, 0);
  assert.equal(p.strategy.doc.what, 'w'); assert.equal(p.strategy.doc.look.color, '#2f5d7c'); assert.equal(p.shots.length, 2);
  const cover = p.shots.find((x) => x.id === p.strategy.doc.look.cover)!;
  assert.equal(cover.path, '2026-03/b.png'); assert.notEqual(cover.id, b.id); assert.notEqual(p.shots[0].id, a.id);
  assert.equal(D.duplicateStrategy('none'), null);
});

test('New trade opens on the rubric it was asked for, else on the usual one', () => {
  const x = R.createRubric({ name: 'Asked', description: '', definition: STARTERS[0].definition }); const y = R.createRubric({ name: 'Usual', description: '', definition: STARTERS[0].definition });
  R.setActiveRubric(y.id);
  assert.equal(R.rubricsForForm().active, y.id); assert.equal(R.rubricsForForm(x.id).active, x.id);
  assert.equal(R.rubricsForForm('signature').active, null); assert.equal(R.rubricsForForm('gone').active, y.id);
});
