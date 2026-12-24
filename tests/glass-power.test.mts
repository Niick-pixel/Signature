/*
  How hard the graphics card may be worked (lib/glass/power), and the one move every pill makes (lib/glass/slide).
*/
import test from 'node:test';
import assert from 'node:assert/strict';

const { ranSlow } = await import('../lib/glass/power.ts');
const { glideKeyframes } = await import('../lib/glass/slide.ts');

test('a run is slow by its typical frame or by many long ones, never by one hitch or on too little to go by', () => {
  const run = (n: number, ms: number) => Array.from({ length: n }, () => ms);
  assert.equal(ranSlow(run(60, 10)), false);
  assert.equal(ranSlow(run(60, 16.7)), false, 'a 60 Hz screen keeping up');
  assert.equal(ranSlow(run(60, 33)), true);
  assert.equal(ranSlow([...run(59, 10), 180]), false, 'one hitch');
  assert.equal(ranSlow([...run(40, 10), ...run(20, 60)]), true);
  assert.equal(ranSlow(run(5, 100)), false);
});

test('a pill starts where it was, ends where it belongs, and takes long enough to be seen', () => {
  const at = (left: number, width = 112) => ({ left, top: 0, width, height: 28 });
  for (const [a, b] of [[at(0), at(40)], [at(300), at(0, 80)], [at(0), at(500)]] as const) {
    const { keyframes, duration } = glideKeyframes(a, b);
    assert.ok(duration > 250 && duration < 1200, `${duration} ms`);
    assert.match(String(keyframes[0].transform), new RegExp(`^translate\\(${a.left - b.left}.00px`));
    assert.match(String(keyframes.at(-1)!.transform), /^translate\(0.00px, 0.00px\) scale\(1.0000, 1.0000\)$/);
  }
});
