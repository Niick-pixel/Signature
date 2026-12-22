/*
  Liquid glass (docs/liquid-glass.md): the shapes, the refraction maps they make, and the level a machine draws.
*/
import test from 'node:test';
import assert from 'node:assert/strict';

const { sd, smin, normal, boxShape, shapeKey, translate } = await import('../lib/glass/sdf.ts');
const { buildMaps, bend, dome, marginFor, scaleFor, mapKey, BEND_PEAK_AT, PEAK_SHIFT, MAX_SHIFT } = await import('../lib/glass/maps.ts');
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

test('the lens: nothing at the very edge, a squeezed lip, then a long magnifying fall that never folds', () => {
  assert.equal(dome(0), 0); assert.equal(dome(1), 1);
  for (let t = 0; t < 1; t += 0.05) assert.ok(dome(t + 0.05) >= dome(t), 'the glass only gets thicker towards the middle');
  assert.equal(bend(0), 0, 'the very edge shifts nothing: no hard line');
  assert.equal(bend(1), 0); assert.equal(bend(2), 0); assert.equal(bend(-1), 0);
  assert.ok(BEND_PEAK_AT > 0.05 && BEND_PEAK_AT < 0.2, `the peak sits a pixel or two in (${BEND_PEAK_AT})`);
  assert.ok(Math.abs(bend(BEND_PEAK_AT) - 1) < 1e-9);
  // Smooth: no step bigger than a small share of the peak between neighbouring samples (no flickering line).
  let worst = 0;
  for (let t = 0; t <= 1; t += 1 / 256) worst = Math.max(worst, Math.abs(bend(t + 1 / 256) - bend(t)));
  assert.ok(worst < 0.06, `gradual everywhere (largest step ${worst.toFixed(3)})`);
  for (let t = BEND_PEAK_AT; t < 1; t += 0.05) assert.ok(bend(t + 0.05) <= bend(t) + 1e-9, 'falls all the way to the middle');
  assert.ok(bend(0.5) > 0.3, 'the magnifying fall reaches well in');
  assert.equal(scaleFor(20, 1), 2 * 20 * PEAK_SHIFT, 'the largest shift is a share of the bezel');
  // Never folds: x + shift(x) only increases, at any strength the sliders allow (the scale is capped).
  for (const refraction of [1, 1.7, 3, 10]) {
    const s = scaleFor(20, refraction) / 2;
    let prev = -Infinity;
    for (let x = 0; x <= 20; x += 0.05) { const v = x + s * bend(x / 20); assert.ok(v > prev, `folds at ${x} (refraction ${refraction})`); prev = v; }
  }
  assert.ok(MAX_SHIFT < 0.6);
  assert.equal(marginFor(20, 1, true), 0, 'a rounded rect samples nothing outside itself');
});

const at = (m: { W: number }, buf: Uint8ClampedArray, i: number, j: number) => buf.subarray((j * m.W + i) * 4, (j * m.W + i) * 4 + 4);

test('maps: the middle moves nothing; the rim shifts INWARD (never samples outside); free shapes keep a shadow outside', () => {
  const spec = { shape: boxShape(120, 60, 30), w: 120, h: 60, margin: 20, q: 1, bezel: 18 };
  const m = buildMaps(spec);
  assert.equal(m.W, 160); assert.equal(m.H, 100);
  const mid = at(m, m.displacement, 80, 50);
  assert.deepEqual([...mid.slice(0, 3)], [128, 128, 128], 'interior: exactly neutral');
  const peak = Math.round(18 * BEND_PEAK_AT);
  const right = at(m, m.displacement, 20 + 119 - peak, 50);
  assert.ok(right[0] < 30 && Math.abs(right[1] - 128) <= 2, `right rim: x shift inward, to the left (${right[0]})`);
  const left = at(m, m.displacement, 20 + peak, 50);
  assert.ok(left[0] > 226, `left rim: inward, to the right (${left[0]})`);
  assert.ok(Math.abs((128 - right[0]) - (left[0] - 128)) <= 3, 'symmetric');
  assert.ok(Math.abs(at(m, m.displacement, 20 + 119, 50)[0] - 128) < 40, 'right at the edge: a fraction of the peak (the lip eases in)');
  const outside = at(m, m.displacement, 5, 5);
  assert.deepEqual([...outside.slice(0, 3)], [128, 128, 128], 'outside the shape: neutral');
  assert.equal(at(m, m.mask, 80, 50)[3], 255);
  assert.equal(at(m, m.mask, 5, 5)[3], 0);
  assert.equal(at(m, m.shadow, 80, 50)[3], 0, 'never under the glass');
  assert.ok(at(m, m.shadow, 80, 20 + 60 + 4)[3] > 0, 'below the glass, it is there');
  for (const [i, j] of [[80, m.H - 1], [0, 50], [m.W - 1, 50], [80, 0]]) assert.equal(at(m, m.shadow, i, j)[3], 0, `nothing at the box's edge (${i},${j}): no rectangle`);
  assert.ok(at(m, m.specular, 40, 21)[3] > at(m, m.specular, 120, 20 + 59)[3], 'lit from the top: the top rim is brighter');
});

test('maps: a vector surface (a rounded rect) is displacement only, with no margin, keyed apart', () => {
  const spec = { shape: boxShape(120, 60, 30), w: 120, h: 60, margin: 0, q: 1, bezel: 18, vector: true };
  const m = buildMaps(spec);
  assert.equal(m.W, 120); assert.equal(m.H, 60);
  assert.equal(m.mask.length + m.specular.length + m.shadow.length, 0);
  assert.notEqual(mapKey(spec, 'k'), mapKey({ ...spec, vector: false }, 'k'));
  assert.equal(mapKey({ ...spec, light: [1, 0] }, 'k'), mapKey(spec, 'k'), 'the light is CSS: it does not split the cache');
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

test('wallpaper: the theme gives three colours, a grey accent takes the cool set', () => {
  const [a, b, c] = W.themePalette([233, 166, 63], true);
  assert.ok(Math.abs(a[0] - 36) < 2, `the accent's own hue: ${a[0]}`);
  for (const k of [b, c]) { let d = Math.abs(k[0] - a[0]); d = Math.min(d, 360 - d); assert.ok(d >= 40, 'far enough to shimmer'); }
  assert.deepEqual(W.themePalette([200, 200, 204], false).map((k: number[]) => k[0]), [178, 346, 232]);
  assert.deepEqual(W.hslToUnit([0, 100, 50]).map((v: number) => Math.round(v * 255)), [255, 0, 0]);
  assert.deepEqual(W.rgbToHsl([0, 0, 255]).map(Math.round), [240, 100, 50]);
});

test('wallpaper: a slow machine draws fewer pixels, a fast one keeps them all; the colour balls are gone', () => {
  assert.equal(W.nextScale(1, 3), 1);
  let s = 1; for (let i = 0; i < 20; i++) s = W.nextScale(s, 60);
  assert.equal(s, 0.12, 'never to nothing');
  assert.ok(!W.isWallpaper('shapes'));
  for (const w of W.WALLPAPERS) if (w !== 'plain') assert.ok(W.WALLPAPER_FORM[w], `${w} has a form`);
});

test('wallpaper: frame rate follows the glass level, still under Reduce motion', () => {
  assert.equal(W.wallpaperFps('full', false), 30);
  assert.ok(W.wallpaperFps('frost', false) < W.wallpaperFps('lens', false));
  assert.equal(W.wallpaperFps('solid', false), 0);
  assert.equal(W.wallpaperFps('full', true), 0);
  assert.ok(W.isWallpaper('session') && !W.isWallpaper('video'));
});

const D = await import('../lib/glass/drop.ts');

const button = { x: 30, y: 20, hw: 60, hh: 16, r: 16 };
const win = { x: 600, y: 400, hw: 420, hh: 300, r: 28 };

test('drop: a round droplet swells at the button, leaves it, and rests as the window', () => {
  const from = D.droplet(button);
  assert.equal(from.hw, from.hh, 'round');
  assert.ok(from.hw * 2 >= 24 && from.hw * 2 <= 56, 'about the button\'s height');
  const p0 = D.poseAt(from, win, 0);
  assert.ok(Math.abs(p0.x - button.x) < 0.01 && Math.abs(p0.y - button.y) < 0.01 && p0.w < from.hw * 2 * 0.5, 'a bud, smaller than the droplet');
  // It buds before it moves: growing at the button through the detach, still there.
  const early = D.poseAt(from, win, D.OPEN.detach * 0.9);
  assert.ok(early.w > p0.w * 2 && Math.hypot(early.x - button.x, early.y - button.y) < 1, 'buds in place first');
  // Then it travels while still small: a third of the way there, it is no bigger than a few droplets.
  let third = 0; for (let t = 0; t < 2; t += 1 / 240) { const p = D.poseAt(from, win, t); if (Math.hypot(p.x - button.x, p.y - button.y) > Math.hypot(win.x - button.x, win.y - button.y) / 3) { third = p.w; break; } }
  assert.ok(third > 0 && third < 160, `small as it leaves: ${third.toFixed(0)} px`);
  const ws = Array.from({ length: 200 }, (_, i) => D.poseAt(from, win, i / 60).w);
  assert.ok(Math.max(...ws) > win.hw * 2 * 1.02 && Math.max(...ws) < win.hw * 2 * 1.12, 'one soft overshoot');
  const end = D.poseAt(from, win, 3);
  assert.ok(Math.abs(end.w - 840) < 2 && Math.abs(end.h - 600) < 2 && Math.abs(end.x - 600) < 1 && Math.abs(end.r - 28) < 0.5);
  assert.ok(D.dropDone(3.2) && !D.dropDone(0.8));
  // Quick but readable: about two thirds of a second to open, at rest within two.
  const open = D.openSeconds(from, win);
  assert.ok(open > 0.5 && open < 0.8, `open at ${open.toFixed(2)} s`);
  assert.ok(D.flightSeconds(D.OPEN) < 2, `rests by ${D.flightSeconds(D.OPEN).toFixed(2)} s`);
});

test('drop: its contents ride in it, rising as it grows, and are up well before it rests', () => {
  const from = D.droplet(button);
  assert.equal(D.poseAt(from, win, 0).content, 0);
  const at = (c: number) => { for (let t = 0; t < 2; t += 1 / 240) if (D.poseAt(from, win, t).content >= c) return t; return 2; };
  assert.ok(at(0.05) > D.OPEN.growDelay && at(0.05) < 0.8, `contents show as it grows, from ${at(0.05).toFixed(3)} s`);
  assert.ok(at(0.99) < D.openSeconds(from, win), `and are fully up by ${at(0.99).toFixed(3)} s, before it is full size`);
  assert.ok(at(0.99) < D.flightSeconds(D.OPEN) * 0.6, 'long before the wobble ends');
});

test('drop: every frame is a small step — no jumps, no flicker — and the corner always fits', () => {
  const from = D.droplet(button);
  for (const [m, to] of [[D.OPEN, win], [D.MENU, { x: 80, y: 140, hw: 90, hh: 110, r: 14 }]] as const) {
    // Smooth: at 120 Hz each frame's step differs from the one before by little (the acceleration is bounded),
    // so nothing jumps, stutters or snaps back — a flicker shows up as a spike here.
    const span = Math.max(to.hw * 2, Math.hypot(to.x - from.x, to.y - from.y));
    let prev = D.poseAt(from, to, 0, m); let dw = 0, dh = 0, dp = 0;
    for (let i = 1; i < 360; i++) {
      const p = D.poseAt(from, to, i / 120, m);
      const w = Math.abs(p.w - prev.w), h = Math.abs(p.h - prev.h), q = Math.hypot(p.x - prev.x, p.y - prev.y);
      assert.ok(Math.abs(w - dw) < span / 15 && Math.abs(h - dh) < span / 15, `size jump at ${i}`);
      assert.ok(Math.abs(q - dp) < span / 15, `position jump at ${i}`);
      assert.ok(Math.abs(p.content - prev.content) < 0.1, `contents jump at ${i}`);
      assert.ok(p.r <= Math.min(p.w, p.h) / 2 + 1e-9 && p.w >= 8 && p.h >= 8);
      prev = p; dw = w; dh = h; dp = q;
    }
  }
});

test('drop: it stretches along the way it travels, a little, and is round again at rest', () => {
  const from = D.droplet({ x: 30, y: 400, hw: 16, hh: 16, r: 16 });
  const to = { x: 900, y: 400, hw: 20, hh: 20, r: 20 }; // a horizontal throw, same size: only the stretch shapes it
  const ratios = Array.from({ length: 200 }, (_, i) => { const p = D.poseAt(from, to, i / 120); return p.w / p.h; });
  assert.ok(Math.max(...ratios) > 1.08, 'longer than tall while it flies sideways');
  assert.ok(Math.max(...ratios) < 1.45, 'but never a streak');
  const end = D.poseAt(from, to, 3);
  assert.ok(Math.abs(end.w / end.h - 1) < 0.01);
});

test('drop: closing never bounces back out of the button, ends smaller than it, and is quick', () => {
  const btn = D.intoButton(button);
  assert.ok(btn.hw < button.hh);
  let prev = Infinity;
  for (let i = 0; i < 60; i++) {
    const p = D.poseAt(win, btn, i / 60, D.CLOSE, false);
    assert.ok(p.w <= prev + 1, `grew again at frame ${i}`);
    assert.ok(p.w >= btn.hw * 2 - 3, 'no undershoot past the end size');
    assert.equal(p.content, 0);
    prev = p.w;
  }
  assert.ok(D.flightSeconds(D.CLOSE) < 0.6, `a closing drop is quick: ${D.flightSeconds(D.CLOSE).toFixed(2)} s`);
});

test('drop: a menu lands about three times as fast as a window', () => {
  assert.ok(D.flightSeconds(D.MENU) < 0.55, `a menu rests by ${D.flightSeconds(D.MENU).toFixed(2)} s`);
  assert.ok(D.flightSeconds(D.OPEN) > 2.5 * D.flightSeconds(D.MENU));
  assert.equal(D.boxOf({ left: 0, top: 0, width: 40, height: 40 }, 99).r, 20);
});

const SL = await import('../lib/glass/slide.ts');

test('liquid slide: the leading edge sets off first, it stretches across the gap and thins, then lands', () => {
  const from = { left: 100, top: 10, width: 60, height: 28 };
  const to = { left: 400, top: 10, width: 80, height: 28 };
  const a = SL.slideAt(from, to, 0);
  assert.ok(Math.abs(a.left - 100) < 0.01 && Math.abs(a.width - 60) < 0.01 && Math.abs(a.height - 28) < 0.01, 'starts where it was');
  const frames = Array.from({ length: 90 }, (_, i) => SL.slideAt(from, to, i / 120));
  const widest = Math.max(...frames.map((f) => f.width));
  assert.ok(widest > 80 * 1.6, `stretches across the gap: ${widest.toFixed(0)}px`);
  const thinnest = Math.min(...frames.map((f) => f.height));
  assert.ok(thinnest < 28 * 0.92 && thinnest > 28 * 0.6, `thins while stretched, not to a line: ${thinnest.toFixed(1)}`);
  // The front leads: early on, the right edge has gone further (as a share of its way) than the left.
  const e = SL.slideAt(from, to, 0.06);
  assert.ok((e.left + e.width - 160) / 320 > (e.left - 100) / 300 + 0.15, 'the leading edge is ahead');
  // It lands: no edge overshoots by more than a few pixels, and it rests exactly on the new tab.
  for (const f of frames) { assert.ok(f.left + f.width < 480 + 8, 'front overshoot small'); assert.ok(f.left > 95, 'never runs backwards'); }
  const end = SL.slideAt(from, to, 1.4);
  assert.ok(Math.abs(end.left - 400) < 0.5 && Math.abs(end.width - 80) < 0.5 && Math.abs(end.height - 28) < 0.3);
  assert.ok(SL.slideSeconds() > 0.35 && SL.slideSeconds() < 0.9, `a tab move takes ${SL.slideSeconds().toFixed(2)} s`);
});

test('liquid slide: going left mirrors going right, and the keyframes are smooth and end on the tab', () => {
  const a = { left: 100, top: 0, width: 60, height: 28 }, b = { left: 400, top: 0, width: 60, height: 28 };
  for (let i = 0; i < 60; i++) {
    const r = SL.slideAt(a, b, i / 120), l = SL.slideAt(b, a, i / 120);
    // Mirror about the middle (the centres, 130 and 430, meet at 280).
    assert.ok(Math.abs((r.left + r.width / 2 - 280) + (l.left + l.width / 2 - 280)) < 0.01 && Math.abs(r.width - l.width) < 0.01);
  }
  const { keyframes, duration } = SL.slideKeyframes(a, b);
  assert.ok(duration > 300 && keyframes.length > 20);
  assert.equal(keyframes.at(-1)!.transform, 'translate(0.00px, 0.00px) scale(1.0000, 1.0000)');
  const xs = keyframes.map((k) => Number(/translate\(([-\d.]+)px/.exec(String(k.transform))![1]));
  for (let i = 2; i < xs.length; i++) assert.ok(Math.abs((xs[i] - xs[i - 1]) - (xs[i - 1] - xs[i - 2])) < 30, `a jump at keyframe ${i}`);
});

test('liquid slide: a move down a wrapped row stretches vertically and thins sideways', () => {
  const a = { left: 10, top: 0, width: 80, height: 30 }, b = { left: 10, top: 40, width: 80, height: 30 };
  const frames = Array.from({ length: 60 }, (_, i) => SL.slideAt(a, b, i / 120));
  assert.ok(Math.max(...frames.map((f) => f.height)) > 33 && Math.min(...frames.map((f) => f.width)) < 80);
});

test('the New trade window opens with the menu drop, out of its button, and always closes', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../lib/glass/dropPlayer.ts', import.meta.url), 'utf8');
  assert.match(src, /openNewTrade = [^\n]*motion: MENU/, 'New trade uses the menu drop');
  assert.match(src, /finished\.then\(finish, finish\)/, 'a cancelled flight still ends, so closing always resolves');
});

/*
  "Please don't lose it again": every menu opens with the liquid drop (useGlassDrop, or DropReveal for a
  panel opened in place). A file that draws a popup menu, or a button of the menu kind, must use one.
*/
test('every menu and drop-down opens with the liquid drop', async () => {
  const fs = await import('node:fs'); const path = await import('node:path');
  const root = new URL('..', import.meta.url).pathname;
  const files: string[] = [];
  const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith('.tsx')) files.push(p); } };
  walk(path.join(root, 'components')); walk(path.join(root, 'app'));
  // Not popups: the radar chart's axes are a listbox you arrow through in place.
  const notPopups = ['components/dashboard/Panels.tsx'];
  const missing = files.filter((f) => {
    const rel = path.relative(root, f), src = fs.readFileSync(f, 'utf8');
    if (notPopups.includes(rel) || rel.startsWith('components/ui/FilterBar') || rel.startsWith('components/ui/BarButton')) return false;
    const popup = /role="(menu|listbox)"|kind="menu"|<FilterPanel\b/.test(src);
    return popup && !/useGlassDrop|DropReveal|<FilterPanel\b|<Select\b/.test(src);
  });
  assert.deepEqual(missing.map((f) => path.relative(root, f)), [], 'these open a menu without the liquid drop');
  // No native <select>: the system draws it (grey and square), never the theme. Choice is the drop-in.
  const native = files.filter((f) => !f.endsWith('components/ui/Select.tsx') && /<select\b/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(root, f));
  assert.deepEqual(native, [], 'native selects: use Choice or Select (components/ui/Select)');
  // Every window is the same glass with Liquid glass: a solid surface is for Classic and Solid only.
  assert.match(fs.readFileSync(path.join(root, 'components/ui/Overlay.tsx'), 'utf8'), /surface && !liquidGlass/);
});

test('the pointer light belongs to the element under the pointer: never inherited into the glass inside it', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
  for (const v of ['--mx', '--my']) assert.match(css, new RegExp(`@property ${v} \\{ syntax: '\\*'; inherits: false; \\}`), `${v} is registered non-inheriting`);
  assert.match(css, /:where\(\*\)::before, :where\(\*\)::after \{ --mx: inherit; --my: inherit; \}/, 'the glow layers read it from their own host');
});

test('a short move in the top capsule still stretches like a drop, and both ends stay where they belong', () => {
  const at = (left: number) => ({ left, top: 0, width: 112, height: 30 });
  const widest = (d: number) => Math.max(...Array.from({ length: 80 }, (_, i) => SL.slideAt(at(0), at(d), i / 60, SL.pullFor(at(0), at(d))).width / 112));
  assert.ok(widest(108) > 1.3 && widest(108) < 1.6, String(widest(108)));
  assert.ok(widest(36) > 1.1, String(widest(36)));
  assert.equal(SL.pullFor(at(0), at(324)), 1, 'a long move is as before');
  const back = SL.slideAt(at(108), at(0), 0, SL.pullFor(at(108), at(0)));
  assert.ok(Math.abs(back.left - 108) < 0.01 && Math.abs(back.width - 112) < 0.01, 'starts where it was');
});
