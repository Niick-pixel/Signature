import { test } from 'node:test';
import assert from 'node:assert/strict';

const O = await import('../lib/glass/oneDrop.ts');

const button = { x: 40, y: 30, hw: 17, hh: 17, r: 17 };
const big = { x: 720, y: 450, hw: 512, hh: 368, r: 22 };
const menu = { x: 120, y: 160, hw: 140, hh: 120, r: 14 };

test('one drop: the droplet leaves the button, reaches the panel centre, and is full size at 150 ms', () => {
  for (const to of [big, menu]) {
    const start = O.openPose(button, to, 0);
    assert.equal(start.x, button.x); assert.equal(start.y, button.y);
    assert.ok(start.w < 50 && Math.abs(start.w - start.h) < 0.01, 'a round droplet about the button\'s size');
    const there = O.openPose(button, to, O.TRAVEL);
    assert.ok(Math.abs(there.x - to.x) < 0.5 && Math.abs(there.y - to.y) < 0.5, 'at the centre once it has travelled');
    assert.ok(O.openPose(button, to, O.GROW_AT * 0.9).w < 50, 'it travels small');
    const full = O.openPose(button, to, O.FULL_AT);
    assert.ok(full.w >= 2 * to.hw * 0.99, `full width at 150 ms: ${full.w.toFixed(0)}`);
    assert.ok(full.content >= 0.99, 'contents up by then');
  }
});

test('one drop: the same motion for every panel — only where it comes from changes', () => {
  // Normalised to each panel's own size, the growth is the same curve for a window and a menu.
  for (const ms of [60, 90, 120, 150, 200, 300]) {
    const a = O.openPose(button, big, ms / 1000), b = O.openPose({ ...button, x: 300, y: 700 }, menu, ms / 1000);
    const ga = (a.w - 36) / (2 * big.hw - 36), gb = (b.w - 36) / (2 * menu.hw - 36);
    if (ga <= 1 && gb <= 1) assert.ok(Math.abs(ga - gb) < 0.02, `${ms} ms: ${ga.toFixed(3)} vs ${gb.toFixed(3)}`);
  }
});

test('one drop: the bounce is small and capped in pixels, and settles', () => {
  let most = 0;
  for (let t = 0; t < 0.6; t += 1 / 240) most = Math.max(most, O.openPose(button, big, t).w - 2 * big.hw);
  assert.ok(most > 4 && most <= 2 * O.MAX_OVERSHOOT, `it overshoots a little: ${most.toFixed(1)} px`);
  const rest = O.openSeconds(O.ONE_DEFAULT, big);
  assert.ok(rest > O.FULL_AT && rest < 0.5, `at rest by ${rest.toFixed(3)} s`);
  const end = O.openPose(button, big, rest);
  assert.ok(Math.abs(end.w - 2 * big.hw) < 1 && Math.abs(end.h - 2 * big.hh) < 1);
  let calm = 0;
  for (let t = 0; t < 0.6; t += 1 / 240) calm = Math.max(calm, O.openPose(button, big, t, { speed: 1.5, bounce: 0 }).w - 2 * big.hw);
  assert.ok(calm < 0.5, 'no bounce: no overshoot');
});

test('one drop: speed scales time; with nothing pressed it grows from its own middle', () => {
  const fast = O.openPose(button, big, O.FULL_AT / 2, { speed: 3, bounce: 0.45 });
  assert.ok(fast.w >= 2 * big.hw * 0.99, 'twice the speed: full at 75 ms');
  const mid = O.openPose(null, big, 0);
  assert.equal(mid.x, big.x); assert.equal(mid.y, big.y);
});

test('one drop closes quicker than it opens, back into the button, contents first', () => {
  const T = O.closeSeconds(true);
  assert.ok(T < O.openSeconds() && T <= 0.2, `${T.toFixed(3)} s`);
  assert.ok(O.closePose(big, button, O.CLOSE_FADE).content < 0.01, 'the contents go first');
  const end = O.closePose(big, button, T);
  assert.ok(Math.abs(end.x - button.x) < 0.5 && Math.abs(end.y - button.y) < 0.5 && end.w < 2 * button.hw, 'into the button');
  const alone = O.closePose(big, null, O.closeSeconds(false));
  assert.ok(alone.x === big.x && alone.w < 20, 'nothing pressed: into its own middle');
});
