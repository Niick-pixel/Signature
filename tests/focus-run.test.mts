/* One focus at a time: the 20-trade run, before against after, and no claim before the trades are in. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { compareShares, focusRun, FOCUS_TRADES } from '../lib/focusRun';

const run = (n: number, hits: number) => Array.from({ length: n }, (_, i) => i < hits);

test('says nothing until all 20 trades are in', () => {
  const r = focusRun(run(19, 0), { rate: 0.8, n: 30 });
  assert.equal(r.verdict, null);
  assert.equal(r.left, 1);
  assert.deepEqual(r.before, { hits: 24, of: 30 });
});
test('a clear change is named, either way', () => {
  assert.equal(focusRun(run(20, 1), { rate: 0.5, n: 30 }).verdict, 'less');
  assert.equal(focusRun(run(20, 14), { rate: 0.2, n: 30 }).verdict, 'more');
});
test('a small change is too close to call, not a win', () => {
  assert.equal(focusRun(run(20, 5), { rate: 0.3, n: 30 }).verdict, 'close');
  assert.equal(compareShares({ hits: 0, of: 30 }, { hits: 0, of: 20 }), 'close');
});
test('only the first 20 trades are the run', () => {
  const r = focusRun([...run(20, 0), true, true, true], { rate: 0.5, n: 30 });
  assert.equal(r.squares.length, FOCUS_TRADES);
  assert.equal(r.after.hits, 0);
  assert.equal(r.left, 0);
});
test('nothing before it: shown, not judged', () => {
  assert.equal(focusRun(run(20, 2), { rate: null, n: 0 }).verdict, 'no-before');
});
