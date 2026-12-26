import test from 'node:test';
import assert from 'node:assert/strict';
import { CLOSE_FOR, OPEN_FOR, REACH, buttonLeft, stretchClose, stretchOpen } from '../lib/glass/stretch.ts';

const button = { x: 1700, y: 22, hw: 51, hh: 14, r: 14 }, home = { x: 960, y: 540, hw: 800, hh: 480, r: 28 };

test('stretch: it leaves as the button and only grows until it is the window', () => {
  const first = stretchOpen(button, home, 0);
  assert.deepEqual([first.x, first.y, first.w, first.h, first.r], [1700, 22, 102, 28, 14]);
  let w = 0;
  for (let t = 0; t <= REACH; t += 1 / 240) { const p = stretchOpen(button, home, t); assert.ok(p.w >= w && p.w >= 102 && p.h >= 28, `never a droplet (${t})`); w = p.w; }
});
test('stretch: it gives by under 1% and is at rest at the end', () => {
  for (let t = REACH; t <= OPEN_FOR; t += 1 / 240) assert.ok(stretchOpen(button, home, t).w < 1600 * 1.01);
  assert.ok(Math.abs(stretchOpen(button, home, OPEN_FOR).w - 1600) < 1.5);
});
test('stretch: closing goes from the window to the button, without a turn', () => {
  assert.equal(stretchClose(home, button, 0).w, 1600);
  const end = stretchClose(home, button, CLOSE_FOR);
  assert.ok(Math.abs(end.w - 102) < 0.01 && Math.abs(end.h - 28) < 0.01 && end.content === 0);
  let w = 1601;
  for (let t = 0; t <= CLOSE_FOR; t += 1 / 240) { const p = stretchClose(home, button, t); assert.ok(p.w <= w); w = p.w; }
});
test('stretch: the button’s colour is all there at its size and gone well before the window', () => {
  assert.equal(buttonLeft(button, home, stretchOpen(button, home, 0)), 1);
  assert.equal(buttonLeft(button, home, stretchOpen(button, home, REACH)), 0);
});
