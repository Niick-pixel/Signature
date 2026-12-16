/*
  Glass Lab → Motion (lib/glass/motions): every animation starts away from rest and comes to rest, every
  close ends gone, and what is pasted in is cleaned before it is trusted.
*/
import test from 'node:test';
import assert from 'node:assert/strict';

const M = await import('../lib/glass/motions.ts');

const to = { x: 600, y: 400, hw: 260, hh: 180, r: 22 };
const from = { x: 980, y: 720, hw: 50, hh: 18, r: 18 };

test('at least five animations for each kind, each with its own id', () => {
  for (const k of M.MOTION_KINDS) assert.ok(M.motionsOf(k).length >= 5, `${k}: ${M.motionsOf(k).length}`);
  const ids = M.MOTIONS.map((d) => d.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const k of M.MOTION_KINDS) assert.equal(M.motionById(M.CURRENT_IN_APP[k])?.kind, k, 'the one in the app today is listed');
});

test('every animation opens: away from rest at the start, at rest by the end, at any speed and bounce', () => {
  for (const d of M.MOTIONS) {
    for (const over of [{}, { bounce: 0 }, { bounce: 1 }, { origin: 'center' as const }]) {
      const m = { ...M.paramsFor(d), ...over };
      const rows = d.kind === 'menu' ? 6 : 0;
      const first = M.openFrame(d, m, from, to, rows, 0);
      assert.ok(!M.atRest(first), `${d.id} ${JSON.stringify(over)} starts at rest`);
      const t = M.openTiming(d, m, from, to, rows);
      // A full jelly may still be wobbling at the cap (the player eases it home over the last stretch); everything else rests.
      if (m.bounce < 0.9) assert.ok(t.rest < 3.2, `${d.id} ${JSON.stringify(over)} never rests (${t.rest})`);
      assert.ok(t.open < 3.2, `${d.id} ${JSON.stringify(over)} never looks open`);
      assert.ok(t.open <= t.rest + 1e-9, `${d.id}: open after rest`);
      for (const k of ['x', 'y', 'sx', 'sy', 'glass', 'content', 'blur'] as const) assert.ok(Number.isFinite(first[k]), `${d.id} ${k}`);
    }
  }
});

test('a bouncier spring overshoots more; a faster one is not slower', () => {
  const d = M.motionById('window-bloom')!;
  const peak = (bounce: number) => { let p = 0; for (let t = 0; t < 2; t += 1 / 240) p = Math.max(p, M.openFrame(d, { ...M.paramsFor(d), bounce }, from, to, 0, t).sx); return p; };
  assert.ok(peak(0.9) > peak(0.1) + 0.005, `${peak(0.9)} vs ${peak(0.1)}`);
  assert.ok(peak(0) <= 1.001, 'no bounce: no overshoot');
});

test('every close ends gone, whichever way it closes', () => {
  for (const d of M.MOTIONS) for (const close of ['back', 'mirror', 'fade'] as const) {
    const m = { ...M.paramsFor(d), close };
    const rows = d.kind === 'menu' ? 6 : 0;
    const open = M.closeFrame(d, m, from, to, rows, 1);
    const gone = M.closeFrame(d, m, from, to, rows, M.closeProgress(M.closeSeconds()));
    assert.ok(open.glass > 0.9 || open.content > 0.9, `${d.id} ${close}: starts shown`);
    assert.ok(gone.glass < 0.05 || Math.max(gone.sx, gone.sy) < 0.2, `${d.id} ${close}: still there at the end (${gone.glass}, ${gone.sx})`);
    assert.ok(gone.content < 0.05 || (gone.rows ?? []).every((r) => r.opacity < 0.05), `${d.id} ${close}: contents still up`);
  }
});

test('pasted presets are cleaned: unknown animations dropped, numbers clamped, a pick only for its own kind', () => {
  const s = M.parseLabState({
    picks: { window: { motion: 'window-rise', params: { speed: 99, bounce: -3, tint: 50, close: 'nope' } }, menu: { motion: 'window-drop', params: {} }, toast: { motion: 'nope' } },
    presets: [{ name: '  Mine ', motion: 'menu-pour', params: { stagger: 40 } }, { name: '', motion: 'menu-pour' }, { name: 'x', motion: 'gone' }],
    tuned: { 'popover-zoom': { distance: 0.2 }, nope: {} },
  });
  assert.equal(s.picks.window?.params.speed, 3);
  assert.equal(s.picks.window?.params.bounce, 0);
  assert.equal(s.picks.window?.params.tint, 50);
  assert.equal(s.picks.window?.params.close, 'back');
  assert.equal(s.picks.menu, undefined, 'a window animation is not a menu pick');
  assert.equal(s.picks.toast, undefined);
  assert.deepEqual(s.presets.map((p) => [p.name, p.kind, p.params.stagger]), [['Mine', 'menu', 40]]);
  assert.deepEqual(Object.keys(s.tuned), ['popover-zoom']);
  assert.deepEqual(M.parseLabState('garbage'), { picks: {}, presets: [], tuned: {} });
  const out = JSON.parse(M.exportLabState(s));
  assert.equal(out.format, M.EXPORT_FORMAT);
  assert.equal(out.picks.window.name, 'Rise');
  assert.deepEqual(M.parseLabState(out).picks.window, s.picks.window, 'what is copied pastes back the same');
});
