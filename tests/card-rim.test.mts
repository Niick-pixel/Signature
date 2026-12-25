import test from 'node:test';
import assert from 'node:assert/strict';
import { rimOf } from '../lib/glass/cardGlass.ts';

const at = (left: number, top: number, w: number, h: number, k: number) => rimOf({ left, top, right: left + w, bottom: top + h }, k).map((v) => Math.round(v * 1000) / 1000);

test('a rim on whole pixels at 100% is two wide at the left and top, one at the right and bottom, its corner thin between', () => {
  assert.deepEqual(at(20, 20, 200, 130, 1), [0, 0, 0, 0, 2, 2, 1, 1, 4, 4, 1, 1]);
});

test('its edges fall on the screen\'s own pixels wherever the card starts', () => {
  for (const k of [1, 1.1, 1.25, 1.5, 1.75, 2]) for (const x of [20, 260.33, 500.5, 740.66]) {
    const w = 210.67, r = at(x, x / 3, w, 130.5, k);
    for (const v of [x + r[0], x + r[4], x + w - r[2], x + w - r[6]]) assert.ok(Math.abs(v * k - Math.round(v * k)) < 0.01, `${x} at ${k}: ${v * k}`);
  }
});

test('where the rim is near a whole pixel, every side is that wide', () => {
  for (const [k, px] of [[1.1, 2], [1.25, 2], [1.75, 3], [2, 3]] as const) for (const x of [20, 260.33, 550.5, 925.82]) {
    const r = at(x, 20.4, 180.7, 129.6, k);
    for (let i = 0; i < 4; i++) { assert.equal(Math.round((r[i + 4] - r[i]) * k), px); assert.equal(r[i + 8], 1.5); }
  }
});
