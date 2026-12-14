/*
  Liquid glass (docs/liquid-glass.md): the shapes, the refraction maps they make, and the level a machine draws.
*/
import test from 'node:test';
import assert from 'node:assert/strict';

const { sd, smin, normal, boxShape, shapeKey, translate } = await import('../lib/glass/sdf.ts');
const { buildMaps, bend, marginFor, scaleFor, mapKey } = await import('../lib/glass/maps.ts');
const { tierFor, stepDown, resolveTier, summarize } = await import('../lib/glass/tier.ts');

test('shapes: negative inside, zero on the edge, positive outside', () => {
  const c = { kind: 'circle', cx: 0, cy: 0, r: 10 } as const;
  assert.equal(sd(c, 0, 0), -10);
  assert.equal(sd(c, 10, 0), 0);
  assert.equal(sd(c, 13, 0), 3);
  const r = boxShape(100, 40, 20);
  assert.ok(sd(r, 50, 20) < 0);
  assert.ok(Math.abs(sd(r, 100, 20)) < 1e-9, 'the right edge');
  assert.ok(sd(r, 1, 1) > 0, 'a rounded corner leaves the very corner outside');
  assert.ok(Math.abs(sd({ kind: 'rrect', cx: 0, cy: 0, hw: 5, hh: 5, r: 99 }, 5, 0)) < 1e-9, 'the radius is capped by the size: a circle');
});

test('two drops melt together: the smooth union reaches into the gap between them', () => {
  assert.ok(smin(2, 2, 4) < 2, 'a neck forms where both are near');
  assert.equal(smin(-5, 30, 4), -5, 'far apart, it is the plain union');
  const a = { kind: 'circle', cx: 0, cy: 0, r: 10 } as const, b = { kind: 'circle', cx: 24, cy: 0, r: 10 } as const;
  assert.ok(sd({ kind: 'union', a, b, k: 0 }, 12, 0) > 0, 'without blending the gap stays open');
  assert.ok(sd({ kind: 'union', a, b, k: 12 }, 12, 0) < 0, 'with it the drops are joined');
});

test('the normal points out of the shape', () => {
  const r = boxShape(100, 40, 10);
  const [nx, ny] = normal(r, 99, 20);
  assert.ok(nx > 0.99 && Math.abs(ny) < 0.01);
  const [ux, uy] = normal(r, 50, 1);
  assert.ok(uy < -0.99 && Math.abs(ux) < 0.01);
  assert.deepEqual(translate({ kind: 'circle', cx: 1, cy: 2, r: 3 }, 10, 20), { kind: 'circle', cx: 11, cy: 22, r: 3 });
});

test('the cache key is stable under sub-half-pixel jitter and changes with the shape', () => {
  assert.equal(shapeKey(boxShape(100, 40, 20)), shapeKey(boxShape(100.1, 40.1, 20)));
  assert.notEqual(shapeKey(boxShape(100, 40, 20)), shapeKey(boxShape(104, 40, 20)));
});

test('the bend is strongest at the edge and gone past the bezel', () => {
  assert.equal(bend(0), 1);
  assert.equal(bend(1), 0);
  assert.equal(bend(2), 0);
  assert.ok(bend(0.2) > bend(0.6));
  assert.ok(marginFor(20, 1) * 2 >= scaleFor(20, 1), 'the furthest sample stays inside the box');
});

const at = (m: { W: number }, buf: Uint8ClampedArray, i: number, j: number) => buf.subarray((j * m.W + i) * 4, (j * m.W + i) * 4 + 4);

test('maps: the middle of the glass moves nothing; the rim shifts outward; no shadow under the glass', () => {
  const spec = { shape: boxShape(120, 60, 30), w: 120, h: 60, margin: 20, q: 1, bezel: 18 };
  const m = buildMaps(spec);
  assert.equal(m.W, 160); assert.equal(m.H, 100);
  const mid = at(m, m.displacement, 80, 50);
  assert.deepEqual([...mid.slice(0, 3)], [128, 128, 128], 'interior: exactly neutral');
  const right = at(m, m.displacement, 20 + 119, 50);
  assert.ok(right[0] > 200 && Math.abs(right[1] - 128) <= 2, 'right rim: x shift outward');
  const left = at(m, m.displacement, 20, 50);
  assert.ok(left[0] < 56, 'left rim: x shift outward (to the left)');
  assert.equal(right[0] - 128, 128 - left[0] - 0, 'symmetric');
  const outside = at(m, m.displacement, 5, 5);
  assert.deepEqual([...outside.slice(0, 3)], [128, 128, 128], 'outside the shape: neutral');
  assert.equal(at(m, m.mask, 80, 50)[3], 255);
  assert.equal(at(m, m.mask, 5, 5)[3], 0);
  assert.equal(at(m, m.shadow, 80, 50)[3], 0, 'never under the glass');
  assert.ok(at(m, m.shadow, 80, 20 + 60 + 4)[3] > 0, 'below the glass, it is there');
  for (const [i, j] of [[80, m.H - 1], [0, 50], [m.W - 1, 50], [80, 0]]) assert.equal(at(m, m.shadow, i, j)[3], 0, `nothing at the box's edge (${i},${j}): no rectangle`);
  assert.ok(at(m, m.specular, 40, 21)[3] > at(m, m.specular, 120, 20 + 59)[3], 'lit from the top: the top rim is brighter');
});

test('maps: resolution scales the image, not the geometry', () => {
  const base = { shape: boxShape(100, 40, 20), w: 100, h: 40, margin: 10, bezel: 12 };
  const a = buildMaps({ ...base, q: 1 }), b = buildMaps({ ...base, q: 0.5 });
  assert.equal(b.W, 60); assert.equal(a.W, 120);
  assert.notEqual(mapKey({ ...base, q: 1 }, 'k'), mapKey({ ...base, q: 0.5 }, 'k'));
  assert.equal(mapKey({ ...base, q: 1 }, 'k'), mapKey({ ...base, q: 1 }, 'k'));
});

test('tier: measured, stepped down, never refraction where it is not supported', () => {
  assert.equal(tierFor({ fps: 60, p95: 17 }), 'full');
  assert.equal(tierFor({ fps: 58, p95: 28 }), 'lens', 'a smooth average with hitches is not full');
  assert.equal(tierFor({ fps: 40, p95: 40 }), 'frost');
  assert.equal(tierFor({ fps: 12, p95: 120 }), 'solid');
  assert.equal(tierFor({ fps: NaN, p95: 0 }), 'frost');
  assert.equal(stepDown('full'), 'lens');
  assert.equal(stepDown('solid'), 'solid');
  assert.equal(resolveTier('auto', null, true), 'full');
  assert.equal(resolveTier('auto', { fps: 40, p95: 40, at: '' }, true), 'frost');
  assert.equal(resolveTier('lens', { fps: 12, p95: 99, at: '' }, true), 'lens', 'a choice is a choice');
  assert.equal(resolveTier('full', null, false), 'frost');
  const s = summarize([16, 16, 17, 16, 60]);
  assert.equal(s.long, 1);
  assert.equal(Math.round(s.fps), 40, '5 frames over 125 ms');
  assert.equal(summarize([]).fps, 0);
});

test('spring: starts at rest, overshoots like a liquid, settles at 1', async () => {
  const { spring, settled, quantize } = await import('../lib/glass/spring.ts');
  assert.equal(spring(0), 0);
  assert.equal(spring(-1), 0);
  let peak = 0;
  for (let t = 0; t < 2; t += 0.005) peak = Math.max(peak, spring(t));
  assert.ok(peak > 1.05 && peak < 1.4, `one visible overshoot (${peak.toFixed(3)})`);
  assert.ok(Math.abs(spring(3) - 1) < 0.002);
  assert.ok(!settled(0.1) && settled(3));
  assert.equal(quantize(13.2), 14);
  assert.equal(quantize(13.2, 4), 12);
});

test('the committed map worker is built from its source (npm run glass:worker)', async () => {
  const fs = await import('node:fs');
  const { bundleWorker, WORKER_OUT } = await import('../scripts/build-glass-worker.mjs');
  assert.equal(fs.readFileSync(WORKER_OUT, 'utf8'), await bundleWorker(), 'public/glass-maps.worker.js is stale: run npm run glass:worker');
});
