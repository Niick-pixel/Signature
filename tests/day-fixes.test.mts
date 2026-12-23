/*
  Ribbon and Waves take turns; what price did after a Cold Read moment.
*/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TURN_MS, formAt } from '../lib/glass/wallpaper';
import { movedAfter } from '../db/coldRead';

test('Ribbon & Waves: each has its turn, the others never change', () => {
  assert.notEqual(formAt('both', 0), formAt('both', TURN_MS));
  assert.equal(formAt('both', 5), formAt('both', TURN_MS * 2 + 5));
  assert.equal(formAt('silk', 0), formAt('silk', TURN_MS));
});

test('Cold Read, a loaded day: the move is measured from the last close seen, and stops where the reveal does', () => {
  const b = (t: number, o: number, h: number, l: number, c: number) => ({ t, o, h, l, c, v: 1 });
  const bars = [b(0, 100, 101, 99, 100), b(1, 100, 110, 98, 105), b(2, 105, 106, 80, 90), b(3, 90, 500, 1, 90)];
  assert.deepEqual(movedAfter(bars, 1, 3), { up: 10, down: 20, close: -10 });
  assert.equal(movedAfter(bars, 0, 3), null);
  assert.equal(movedAfter(bars, 9, 12), null);
});

const M = await import('../lib/glass/maps');
const C = await import('../lib/glass/client');

test('glass: a frosted pane keeps a clear rim, where the bend is seen, and never folds at the depths asked for', () => {
  assert.equal(M.rimShare(0), 1);
  assert.equal(M.rimShare(M.BEND_PEAK_AT), 1, 'clear where it bends most');
  assert.equal(M.rimShare(1), 0);
  for (const [spec, depth] of [[C.BAR_PANE, 14], [C.SETTINGS_PANE, 34]] as const) {
    const [bezel, refraction, , clear] = spec.split(',').map(Number);
    assert.ok(Math.abs(M.scaleFor(bezel, refraction) - depth) < 0.1, `${spec}: the depth asked for, under the folding limit`);
    assert.equal(clear, 1);
  }
});
