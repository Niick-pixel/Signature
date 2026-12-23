/* The daily A+ setup (lib/dailySetup), and Cold Read's two minutes. */
import test from 'node:test';
import assert from 'node:assert/strict';

const S = await import('../lib/dailySetup');
const { coldLimit } = await import('../lib/coldRead');
const t = (id: string, o = {}) => ({ id, sweep_level: null, leg_location: 'Discount', premium_discount: 'Discount', target_type: 'PDH/PDL', entry_method: 'CE of FVG', htf_origin: '1H', ...o }) as never;
const day = (d: string, id: string, right = 1, asked = 2) => ({ day: d, trade_id: id, answers: {}, right, asked, spot: null });
type P = { id: string; g: string };

test('one setup a day: the same all day, A+ first, never one shown before while another waits', () => {
  const pool: P[] = [{ id: 'a', g: 'A' }, { id: 'b', g: 'A+' }, { id: 'c', g: 'A+' }];
  const isPlus = (x: P) => x.g === 'A+';
  const first = S.pickSetup('2026-12-01', pool, isPlus, [])!;
  assert.equal(first.g, 'A+');
  assert.equal(S.pickSetup('2026-12-01', [...pool].reverse(), isPlus, [])!.id, first.id, 'the order of the list changes nothing');
  const log = [day('2026-12-01', 'b'), day('2026-12-02', 'c')];
  assert.equal(S.pickSetup('2026-12-03', pool, isPlus, log)!.id, 'a', 'the A comes once every A+ was shown');
  assert.equal(S.pickSetup('2026-12-04', pool, isPlus, [...log, day('2026-12-03', 'a')])!.id, 'b', 'then the one seen longest ago');
  assert.equal(S.pickSetup('2026-12-04', [], isPlus, []), null);
});

test('the questions are answered by what was written; what was never written is not asked', () => {
  const qs = S.setupQuestions(t('x', { sweep_level: null }));
  assert.deepEqual(qs.map((q) => q.id), ['leg', 'target', 'entry', 'htf']);
  for (const q of qs) { assert.ok(q.options.includes(q.answer)); assert.equal(new Set(q.options).size, q.options.length); assert.ok(q.options.length <= 4); }
  assert.equal(S.setupQuestions(t('x', { leg_location: null, premium_discount: 'Equilibrium' }))[0].answer, 'EQ');
  assert.equal(S.setupQuestions(t('x', { leg_location: null, premium_discount: null, target_type: 'Other', entry_method: null, htf_origin: null })).length, 0);
  assert.equal(S.scoreSetup(qs, { leg: 'Discount', target: 'wrong' }), 1);
});

test('the log: the run of days, what was remembered, and a damaged row dropped', () => {
  const log = [day('2026-12-01', 'a'), day('2026-12-02', 'b', 2)];
  assert.deepEqual(S.setupStats(log, '2026-12-03'), { days: 2, streak: 2, right: 3, asked: 4 });
  assert.equal(S.setupStats(log, '2026-12-05').streak, 0);
  assert.deepEqual(S.readSetupLog('not json'), []);
  assert.equal(S.readSetupLog(JSON.stringify([log[0], null, { day: 'x' }])).length, 1);
});

test('Cold Read gives two minutes or more', () => {
  assert.equal(coldLimit(40), 120);
  assert.equal(coldLimit(undefined), 120);
  assert.equal(coldLimit(300), 300);
});
