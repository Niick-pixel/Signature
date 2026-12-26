import test from 'node:test';
import assert from 'node:assert/strict';
import { CLOSE_FOR, PACES, REACH, buttonLeft, middleOf, openFor, stretchClose, stretchOpen } from '../lib/glass/stretch.ts';

const field = { x: 200, y: 120, hw: 150, hh: 18, r: 14 }, menu = { x: 200, y: 290, hw: 150, hh: 140, r: 18 };

test('stretch: a menu is the same movement, only quicker', () => {
  const { reach, close } = PACES.menu;
  assert.ok(reach >= 0.2 && reach <= 0.24 && close <= 0.2, 'quicker than a window');
  assert.deepEqual(stretchOpen(field, menu, reach / 2, reach), stretchOpen(field, menu, REACH / 2));
  assert.deepEqual(stretchClose(menu, field, close / 2, close), stretchClose(menu, field, CLOSE_FOR / 2));
  assert.ok(stretchOpen(field, menu, reach, reach).h > menu.hh * 2 * 0.97, 'there on time');
  assert.ok(Math.abs(stretchOpen(field, menu, openFor(reach), reach).h - menu.hh * 2) < 0.5, 'and at rest at the end');
});
test('stretch: with nothing pressed it grows evenly out of its own middle', () => {
  const from = middleOf(menu), p = stretchOpen(from, menu, 0);
  assert.ok(p.x === menu.x && p.y === menu.y);
  assert.ok(p.w > menu.hw && p.h > menu.hh && Math.abs(p.w / p.h - menu.hw / menu.hh) < 1e-9, 'its own shape, never a dot');
});
test('stretch: the button’s colour goes too when it is as wide as its window, or wider', () => {
  for (const wide of [field, { ...field, hw: 800 }]) {
    assert.equal(buttonLeft(wide, menu, stretchOpen(wide, menu, 0)), 1);
    assert.equal(buttonLeft(wide, menu, stretchOpen(wide, menu, REACH)), 0);
  }
});
