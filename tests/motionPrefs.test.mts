/*
  The app's motion (lib/glass/motionPrefs): the built-in defaults are the set sent in from the Motion Lab, a lab
  pick replaces the default for its kind, removing the pick brings the default back; and the flight watch
  (lib/glass/flightWatch) gives up the rim bend only on a run of slow frames.
*/
import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map<string, string>();
(globalThis as Record<string, unknown>).window = globalThis;
(globalThis as Record<string, unknown>).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

const P = await import('../lib/glass/motionPrefs.ts');
const M = await import('../lib/glass/motions.ts');
const F = await import('../lib/glass/flightWatch.ts');

test('the built-in defaults are the picks sent in', () => {
  const want = { window: ['window-drop', 0.45, 7, 30], popover: ['popover-bubble', 0.35, 0, 30], menu: ['menu-drop', 0.45, 7, 30], toast: ['toast-lift', 0.1, 7, 22] } as const;
  for (const k of M.MOTION_KINDS) {
    const d = P.APP_DEFAULTS[k], [motion, bounce, blur, tint] = want[k];
    assert.equal(d.motion, motion);
    assert.equal(M.motionById(d.motion)?.kind, k, `${k}: the default exists`);
    assert.deepEqual({ ...d.params }, { speed: 1.5, bounce, distance: 0.5, stagger: 22, fade: 1, blur, refraction: 2, bezel: 20, frost: 3, tint, close: 'mirror', origin: 'button' });
    assert.deepEqual(M.cleanParams(d.params), d.params, `${k}: within the sliders' ranges`);
  }
});

test('no pick: the default; a pick replaces it; removing it brings the default back', () => {
  store.clear();
  assert.equal(P.ownPick('menu'), null);
  assert.equal(P.motionPick('menu')?.def.id, 'menu-drop');
  assert.equal(P.pickLiquid(P.motionPick('window')!.params), '20,2,3');
  const params = { ...M.BASE_PARAMS, stagger: 48, close: 'fade' as const };
  store.set(P.LAB_STORE, M.exportLabState({ picks: { menu: { motion: 'menu-pour', params } }, presets: [], tuned: {} }));
  assert.equal(P.motionPick('menu')?.def.id, 'menu-pour');
  assert.equal(P.motionPick('menu')?.params.stagger, 48);
  assert.equal(P.motionPick('window')?.def.id, 'window-drop', 'other kinds keep the default');
  // A pick naming an animation that no longer exists, or one of another kind, falls back to the default.
  store.set(P.LAB_STORE, JSON.stringify({ format: M.EXPORT_FORMAT, version: 1, picks: { menu: { motion: 'window-rise', params } }, presets: [] }));
  assert.equal(P.motionPick('menu')?.def.id, 'menu-drop');
  store.set(P.LAB_STORE, M.exportLabState({ picks: {}, presets: [], tuned: {} }));
  assert.equal(P.motionPick('menu')?.def.id, 'menu-drop');
  store.set(P.LAB_STORE, '{not json');
  assert.equal(P.motionPick('menu')?.def.id, 'menu-drop', 'a broken store is no pick');
});

test('a close stays mounted for as long as it takes, at its speed', () => {
  store.clear();
  const ms = P.pickCloseMs('window');
  assert.ok(ms > 30 && Math.abs(ms - (Math.ceil((M.closeSeconds() / 1.5) * 1000) + 30)) <= 1, String(ms));
});

test('the tint is only set when it was moved off the starting point', () => {
  assert.equal(P.pickTint(M.BASE_PARAMS), null);
  assert.match(P.pickTint({ ...M.BASE_PARAMS, tint: 30 }) ?? '', /30%/);
});

test('the flight watch gives up the bend only on a run of slow frames', () => {
  assert.equal(F.tooSlow(Array(60).fill(16.7)), false);
  assert.equal(F.tooSlow([...Array(60).fill(7), 60, 70, 50]), false, 'a hitch or three is not slow');
  assert.equal(F.tooSlow([...Array(30).fill(16.7), 60, 70, 50, 90]), true);
});
