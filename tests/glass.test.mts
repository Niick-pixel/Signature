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

const W = await import('../lib/glass/wallpaper.ts');

test('wallpaper: the session light follows the New York day and never jumps at a boundary', () => {
  assert.equal(W.sessionLight(3 * 60).name, 'London');
  assert.equal(W.sessionLight(9 * 60 + 45).name, 'NY AM');
  assert.equal(W.sessionLight(12 * 60 + 30).name, 'NY Lunch');
  assert.equal(W.sessionLight(15 * 60).name, 'NY PM');
  assert.equal(W.sessionLight(23 * 60).name, 'Asia');
  assert.equal(W.sessionLight(60).name, 'Asia', 'Asia wraps past midnight');
  assert.equal(W.sessionLight(-60).name, W.sessionLight(1380).name, 'minutes wrap');
  // Minute by minute, no colour moves more than a few degrees or points.
  for (let m = 0; m < 1440; m++) {
    const a = W.sessionLight(m).colours; const b = W.sessionLight(m + 1).colours;
    for (let k = 0; k < 3; k++) {
      let dh = Math.abs(a[k][0] - b[k][0]); dh = Math.min(dh, 360 - dh);
      assert.ok(dh < 12 && Math.abs(a[k][1] - b[k][1]) < 6 && Math.abs(a[k][2] - b[k][2]) < 3, `a jump at minute ${m}`);
    }
  }
});

test('wallpaper: hues mix the short way round', () => {
  assert.deepEqual(W.mixHsl([350, 50, 50], [10, 50, 50], 0.5).map((x: number) => Math.round(x)), [0, 50, 50]);
  assert.equal(Math.round(W.mixHsl([10, 0, 0], [350, 0, 0], 0.25)[0]), 5);
});

test('wallpaper: the discipline glow follows the plan, is never green, and has no P&L input', () => {
  const green = (h: number) => h > 85 && h < 165;
  const none = W.disciplineTone(null);
  const half = W.disciplineTone({ prepDone: 2, prepTotal: 4, trades: 0, kept: 0 });
  const done = W.disciplineTone({ prepDone: 4, prepTotal: 4, trades: 2, kept: 2 });
  const broke = W.disciplineTone({ prepDone: 4, prepTotal: 4, trades: 2, kept: 0 });
  for (const t of [none, half, done, broke]) for (const c of t.colours) assert.ok(!green(c[0]), `green hue ${c[0]}`);
  assert.ok(done.colours[0][1] > none.colours[0][1], 'a finished plan is more vivid than none');
  assert.ok(done.energy > half.energy && half.energy > broke.energy, 'kept is the liveliest, broken the quietest');
  assert.match(broke.label, /2 broken/);
  // The input type carries only the plan: prep and rules.
  assert.deepEqual(Object.keys({ prepDone: 0, prepTotal: 0, trades: 0, kept: 0 } satisfies import('../lib/glass/wallpaper.ts').PlanState).sort(), ['kept', 'prepDone', 'prepTotal', 'trades']);
});

test('wallpaper: shapes drift deterministically and stay on the screen', () => {
  assert.deepEqual(W.blobsAt(12.5, 6, 1.6), W.blobsAt(12.5, 6, 1.6));
  const a = W.blobsAt(0, 6, 1.6); const b = W.blobsAt(2, 6, 1.6);
  assert.ok(a.some((x: { x: number }, i: number) => Math.abs(x.x - b[i].x) > 0.001), 'they move');
  assert.ok(a.every((x: { x: number }, i: number) => Math.hypot(x.x - b[i].x, (x as { y: number }).y - (b[i] as { y: number }).y) < 0.15), 'slowly: under a seventh of the screen in two seconds');
  for (let t = 0; t < 600; t += 7) for (const x of W.blobsAt(t, 6, 1.6)) assert.ok(x.x >= 0 && x.x <= 1.6 && x.y >= 0 && x.y <= 1);
});

test('wallpaper: frame rate follows the glass level, still under Reduce motion', () => {
  assert.equal(W.wallpaperFps('full', false), 30);
  assert.ok(W.wallpaperFps('frost', false) < W.wallpaperFps('lens', false));
  assert.equal(W.wallpaperFps('solid', false), 0);
  assert.equal(W.wallpaperFps('full', true), 0);
  assert.ok(W.isWallpaper('session') && !W.isWallpaper('video'));
});

const D = await import('../lib/glass/drop.ts');

test('drop: starts as the button, overshoots once, rests as the window', () => {
  const from = { x: 30, y: 20, hw: 18, hh: 18, r: 18 };
  const to = { x: 600, y: 400, hw: 420, hh: 300, r: 28 };
  assert.deepEqual(D.dropAt(from, to, 0), { ...from, r: 18 });
  const ws = Array.from({ length: 120 }, (_, i) => D.dropAt(from, to, i / 60).hw);
  assert.ok(Math.max(...ws) > to.hw * 1.02, 'it overshoots the window a little');
  assert.ok(Math.max(...ws) < to.hw * 1.25, 'but not wildly');
  const end = D.dropAt(from, to, 1.6);
  assert.ok(Math.abs(end.hw - to.hw) < 2 && Math.abs(end.y - to.y) < 2 && Math.abs(end.r - 28) < 0.1);
  assert.ok(D.dropDone(1.6) && !D.dropDone(0.2));
  for (let i = 0; i < 100; i++) { const b = D.dropAt(from, to, i / 60); assert.ok(b.r <= Math.min(b.hw, b.hh) && b.hw >= 6 && b.hh >= 6); }
});

test('drop: closing never bounces back out of the button, and ends smaller than it', () => {
  const win = { x: 600, y: 400, hw: 420, hh: 300, r: 28 };
  const btn = D.intoButton({ x: 30, y: 20, hw: 18, hh: 18, r: 18 });
  assert.ok(btn.hw < 18);
  let prev = Infinity;
  for (let i = 0; i < 60; i++) {
    const b = D.dropAt(win, btn, i / 60, D.CLOSE);
    assert.ok(b.hw <= prev + 0.5, `grew again at frame ${i}`);
    assert.ok(b.hw >= btn.hw - 1.5, 'no undershoot past the end size');
    prev = b.hw;
  }
  assert.ok(D.dropDone(0.6, D.CLOSE), 'a closing drop is quick');
});

test('drop: a window taller than the screen is boxed to just below its edge', () => {
  const b = D.boxOf({ left: 100, top: 60, width: 800, height: 2000 }, 28, 948);
  assert.equal(b.hh * 2, 888);
  assert.equal(b.y, 60 + 444);
  assert.equal(D.boxOf({ left: 0, top: 0, width: 40, height: 40 }, 99).r, 20);
});

const L = await import('../lib/glass/light.ts');

test('light: comes from the pointer when it is near, in eight directions; the room light otherwise', () => {
  assert.deepEqual(L.lightFrom(100, 100, 200, 100), [1, 0], 'pointer to the right: lit from the right');
  assert.deepEqual(L.lightFrom(100, 100, 100, 20), [0, -1], 'pointer above');
  assert.deepEqual(L.lightFrom(100, 100, 60, 140), [-0.707, 0.707], 'below left');
  assert.deepEqual(L.lightFrom(100, 100, 210, 108), L.lightFrom(100, 100, 210, 92), 'small moves stay in the same eighth');
  assert.equal(L.lightFrom(100, 100, 900, 100), null, 'too far: the room light');
  assert.equal(L.lightFrom(100, 100, null, null), null, 'no pointer');
  assert.equal(L.lightFrom(100, 100, 101, 101), null, 'over the centre');
  assert.equal(L.lightKey(null), 'room');
  for (let a = 0; a < 360; a += 7) { const l = L.lightFrom(0, 0, Math.cos(a) * 100, Math.sin(a) * 100)!; assert.ok(Math.abs(Math.hypot(l[0], l[1]) - 1) < 0.002); }
});

test('drop: a menu lands about three times as fast as a window, still with one small overshoot', () => {
  const from = { x: 50, y: 20, hw: 40, hh: 14, r: 14 };
  const to = { x: 80, y: 140, hw: 90, hh: 110, r: 14 };
  const doneAt = (m: typeof D.OPEN) => { for (let t = 0; t < 3; t += 1 / 120) if (D.dropDone(t, m)) return t; return 3; };
  assert.ok(doneAt(D.MENU) < 0.45, `a menu rests by ${doneAt(D.MENU).toFixed(2)} s`);
  assert.ok(doneAt(D.OPEN) > 2.5 * doneAt(D.MENU));
  const hs = Array.from({ length: 60 }, (_, i) => D.dropAt(from, to, i / 120, D.MENU).hh);
  assert.ok(Math.max(...hs) > to.hh && Math.max(...hs) < to.hh * 1.2, 'one small overshoot');
});
