/**
 * Plays lib/glass/drop on screen. The window itself is the drop: its glass is built once, for its own
 * size, by the engine (data-liquid), and the flight moves it with a transform alone — translate and scale,
 * the corner kept round by an elliptical border-radius that undoes the scale. Nothing is rebuilt and
 * nothing is swapped while it moves (a drop that re-made its maps every few frames flickered, and was
 * empty until it landed), and its contents ride inside it from the first frame.
 */
import { carries, timeRun } from './power';
import { addNote, bigWindow, frameTimes, glassNow } from './perf';
import { shortcutAllowed } from '../keys';
import { askPicture, bendAt, colourOf, givePicture, layOver, pictureLayers, rimAt, settlePicture, type Wash } from './windowPicture';
import { CLOSE_FOR, OPEN_FOR, buttonLeft, stretchClose, stretchOpen } from './stretch';
import { refractionSupported } from './client';
import { CLOSE, LONGEST, MENU, boxOf, flightSeconds, type Box, type DropMotion, type Pose } from './drop';
import { currentTier } from './tierStore';
import { motionPick, pickLiquid, pickTint, type AppliedMotion } from './motionPrefs';
import type { MotionKind } from './motions';
import { CLOSE_FADE, ONE_DEFAULT, closePose, closeSeconds, openPose, openSeconds, timeScale, type OneDropParams } from './oneDrop';

/**
 * Which of the Motion Lab's kinds a panel is: New trade and any large dialog are big windows, a smaller
 * dialog (a confirm, a card) is a small window, and a menu is a menu.
 */
export function kindOfPanel(panel: HTMLElement, kind: 'window' | 'menu'): MotionKind {
  if (kind === 'menu') return 'menu';
  if (panel.matches('[data-sheet], [data-capture-root] *')) return 'window';
  return panel.offsetWidth >= 560 || panel.offsetHeight >= 520 ? 'window' : 'popover';
}

/** A pick's glass, on the panel before the engine builds it (it reads data-liquid as it fits). */
function dressFor(panel: HTMLElement, pick: AppliedMotion) {
  // A window with a glass of its own (Settings) keeps it: the pick is its flight only.
  if (panel.dataset.ownGlass != null) return;
  panel.setAttribute('data-liquid', pickLiquid(pick.params));
  const tint = pickTint(pick.params);
  if (tint) panel.style.setProperty('--lg-tint', tint); else panel.style.removeProperty('--lg-tint');
}

/**
 * Every window, small window and menu opens with the one drop (lib/glass/oneDrop), whatever its size: the
 * same motion everywhere, only coming from a different place. Its glass, speed and bounce are the big
 * window's (the Motion Lab's pick for it, else the app's own), so they are one material too.
 */
function oneLook(): { pick: AppliedMotion | null; params: OneDropParams } {
  const pick = motionPick('window');
  return { pick, params: pick ? { speed: pick.params.speed, bounce: pick.params.bounce } : ONE_DEFAULT };
}

/** The window's glass: lightly frosted (you read and type on it), bending clearly at its thick rim. */
export const WINDOW_GLASS = { bezel: 24, refraction: 1.4, frost: 3.5 } as const;
export const WINDOW_LIQUID = `${WINDOW_GLASS.bezel},${WINDOW_GLASS.refraction},${WINDOW_GLASS.frost}`;

/** The buttons that open the windows drawn from a picture of the page: New trade, Settings and a toolbar's window buttons. */
const OPENS_BIG = '[data-new-trade]:not([data-closes]), button[aria-label="Settings"], button.bar-ctl[data-bar="window"]';

/** How long a closing window or menu stays mounted for its flight back (ms). */
export const CLOSE_MS = Math.ceil(flightSeconds(CLOSE) * 1000) + 30;

/** Whether windows may open as drops here: Liquid glass, Full or Lens level, refraction supported, motion on. */
export function dropsAllowed(): boolean {
  const root = document.documentElement;
  if (root.dataset.reduceMotion === 'true' || root.dataset.glass !== 'liquid') return false;
  if (window.matchMedia('(prefers-contrast: more), (forced-colors: active), (prefers-reduced-motion: reduce)').matches) return false;
  const t = currentTier();
  return (t === 'full' || t === 'lens') && refractionSupported();
}

/** The New trade button on screen (title bar or side rail), as a box. */
export function newTradeBox(): Box | null {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-new-trade]'))) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && el.offsetParent !== null) return boxOf(r, Math.min(r.width, r.height) / 2);
  }
  return null;
}
const newTradeButton = () => Array.from(document.querySelectorAll<HTMLElement>('[data-new-trade]')).find((el) => el.offsetParent !== null) ?? null;

/*
  What was pressed last, so a window can open out of it and close back into it. Focus is not enough: a
  click on a row or a chip often leaves nothing focused.
*/
let pressed: Element | null = null; let pressedAt = 0; let actedAt = 0;
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    actedAt = performance.now();
    // The same windows by their key (check-in, prep, themes, studio, Settings): without a picture they had the live lens, drawn in every frame they are open.
    if (/^[mpltsg?]$/i.test(e.key) && shortcutAllowed(e)) void askPicture();
  }, true);
  window.addEventListener('pointerdown', (e) => {
    pressed = e.target instanceof Element ? e.target.closest('button, a, [role="button"], [role="combobox"], [data-liquid]') ?? e.target : null;
    pressedAt = actedAt = performance.now();
    // The two windows drawn from a picture of the page: it is taken on the press, so it is there when they are.
    if (pressed?.matches(OPENS_BIG)) void askPicture();
  }, true);
  window.addEventListener('pointerover', (e) => { if (e.target instanceof Element && e.target.closest(OPENS_BIG)) void askPicture(true); }, { capture: true, passive: true });
}
/** What was pressed, if it was just now: a window opened by a key grows from its own middle instead. */
export const lastPressed = () => (performance.now() - pressedAt < 1000 ? pressed : null);

/** Any element on screen as a box, rounded by its own corner (a button, a chip, a row). */
/*
  What was pressed, when it can be: a control, not the page. A window opened with a key (M, S, N) has
  nothing focused, so "what opened it" is <body>: it then grows from its own middle, and the page is never
  the button that recoils (the whole screen gave a bounce when the check-in closed).
*/
const MAX_OPENER = { w: 480, h: 240 };
function isOpener(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement) || !el.isConnected || el === document.body || el === document.documentElement) return false;
  const r = el.getBoundingClientRect();
  return r.width <= MAX_OPENER.w && r.height <= MAX_OPENER.h;
}

export function boxOfElement(el: Element | null): Box | null {
  if (!isOpener(el)) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > window.innerHeight) return null;
  const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || Math.min(r.width, r.height) / 2;
  return boxOf(r, radius);
}

/** The button a droplet leaves gives a little, then springs back: it let go of something. */
function recoil(el: Element | null, swell: boolean) {
  if (!isOpener(el)) return;
  el.animate(swell
    ? [{ transform: 'scale(1)' }, { transform: 'scale(1.09)', offset: 0.35 }, { transform: 'scale(0.97)', offset: 0.7 }, { transform: 'scale(1)' }]
    : [{ transform: 'scale(1)' }, { transform: 'scale(0.9)', offset: 0.3 }, { transform: 'scale(1.05)', offset: 0.65 }, { transform: 'scale(1)' }],
  { duration: swell ? 420 : 460, easing: 'cubic-bezier(0.3, 0.7, 0.4, 1)', composite: 'add' as CompositeOperation });
}

/** For the hidden Performance page: how long the press waited, and the frames of the flight. */
function noteFlight(panel: HTMLElement, opening: boolean): (() => void) | null {
  const big = bigWindow(panel);
  if (big?.el !== panel) return null;
  const t0 = performance.now(), wait = t0 - actedAt < 3000 ? t0 - actedAt : 0;
  const how = glassNow(panel), stop = frameTimes();
  return () => addNote(`${big.name} ${opening ? 'opens' : 'closes'}`, how, wait, stop());
}

interface Flight { stop(): void }
const flying = new Map<HTMLElement, Flight>();

/** The window's own box, as laid out (the size its glass was built for), ignoring any transform. */
function homeOf(panel: HTMLElement): Box {
  const prev = panel.style.transform;
  panel.style.transform = 'none';
  const r = panel.getBoundingClientRect();
  panel.style.transform = prev;
  const radius = parseFloat(getComputedStyle(panel).borderTopLeftRadius) || 22;
  return boxOf({ left: r.left, top: r.top, width: panel.offsetWidth, height: panel.offsetHeight }, radius);
}

/*
  A window's contents grow evenly while the glass wobbles: each one is scaled back by the glass's uneven
  part, about the window's centre, so text is never squashed. A child already moved by its own animation
  (a menu's rows) is left to it.
*/
interface Rider { el: HTMLElement; even: boolean }
function riders(panel: HTMLElement, kind: 'window' | 'menu'): Rider[] {
  const prev = panel.style.transform;
  panel.style.transform = 'none';
  const p = panel.getBoundingClientRect();
  const out = (Array.from(panel.children) as HTMLElement[]).filter((el) => el.dataset.windowPicture === undefined).map((el) => {
    const even = kind === 'window' && !el.style.transform;
    if (even) {
      const r = el.getBoundingClientRect();
      el.style.transformOrigin = `${(p.left + p.width / 2 - r.left).toFixed(1)}px ${(p.top + p.height / 2 - r.top).toFixed(1)}px`;
    }
    return { el, even };
  });
  panel.style.transform = prev;
  return out;
}

/** A pose as the window's styles: a transform of its own box, the corner undoing the scale, the rim's scale. */
function styleOf(home: Box, pose: Pose) {
  const sx = pose.w / (2 * home.hw), sy = pose.h / (2 * home.hh);
  return {
    sx, sy,
    transform: `translate(${(pose.x - home.x).toFixed(2)}px, ${(pose.y - home.y).toFixed(2)}px) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`,
    borderRadius: `${(pose.r / sx).toFixed(1)}px / ${(pose.r / sy).toFixed(1)}px`,
    ix: (1 / sx).toFixed(3), iy: (1 / sy).toFixed(3),
    even: `scale(${(Math.min(sx, sy) / sx).toFixed(4)}, ${(Math.min(sx, sy) / sy).toFixed(4)})`,
    droplet: Math.max(pose.w, pose.h) < 180,
  };
}

/** Puts the window at one pose with inline styles (the first frame, before the flight's animations start). */
function place(panel: HTMLElement, home: Box, pose: Pose, rs: Rider[]) {
  const v = styleOf(home, pose), st = panel.style;
  st.transformOrigin = '50% 50%';
  st.transform = v.transform; st.borderRadius = v.borderRadius;
  st.setProperty('--lg-ix', v.ix); st.setProperty('--lg-iy', v.iy);
  if (v.droplet) panel.dataset.droplet = ''; else delete panel.dataset.droplet;
  for (const r of rs) { r.el.style.opacity = pose.content.toFixed(3); if (r.even) r.el.style.transform = v.even; }
}

/*
  The contents ride on their own layers in flight, so fading them and the corner changing never repaint
  them. Only in flight: opacity on a layer cuts any glass inside it off from what it refracts, so it is all
  cleared when the window rests.
*/
function lift(rs: Rider[]) { for (const r of rs) r.el.style.willChange = r.even ? 'opacity, transform' : 'opacity'; }
function rest(rs: Rider[]) { for (const r of rs) { const st = r.el.style; st.opacity = ''; st.willChange = ''; if (r.even) { st.transform = ''; st.transformOrigin = ''; } } }

/*
  A panel bigger than the screen (New trade, Settings in a short window) flies as clear glass: tint and rim,
  no frost. Frosting a scaled panel that reaches past the screen makes Chromium blur a backdrop it does not
  have, and it fills the gap with a mirrored copy of the page.
  Not on a real graphics card (lib/glass/power): there it keeps its own strong frost, which shows no such copy.
*/
function flyClear(panel: HTMLElement, home: Box) {
  const out = home.y - home.hh < 0 || home.y + home.hh > window.innerHeight || home.x - home.hw < 0 || home.x + home.hw > window.innerWidth;
  if (out) panel.dataset.flyClear = ''; else delete panel.dataset.flyClear;
}

function land(panel: HTMLElement) {
  delete panel.dataset.droplet;
  delete panel.dataset.flyClear;
  const st = panel.style;
  st.removeProperty('--lg-ix'); st.removeProperty('--lg-iy');
  st.transform = ''; st.borderRadius = ''; st.transformOrigin = ''; st.willChange = '';
  delete panel.dataset.glassDrop;
  delete panel.dataset.lgRadius;
}

/** Keyframes per second of flight. The compositor interpolates between them at the display's own rate. */
const RATE = 100;

/*
  The whole flight, sampled once into keyframes and handed to the browser: the window's transform and its
  contents' fade and evening-out run on the compositor, so they keep the display's own rate (60, 144 or
  280 Hz) even while the main thread is busy mounting the form — which is what made a requestAnimationFrame
  flight jump straight to a half-grown window. Only the corner and the rim's scale are main-thread
  animations; if those lag a frame the shape is off by a pixel, never the motion.
*/
/** A path through time: the window's pose at t seconds, and how long it runs. */
interface Path { T: number; at: (t: number) => Pose; /** The button that grows (lib/glass/stretch): the colour laid over its glass at a pose, drawn with it on every frame. */ skin?: { at: (p: Pose) => Wash } }

function run(panel: HTMLElement, to: Box, home: Box, path: Path, opening: boolean, rs: Rider[], onEnd: () => void): Flight {
  const T = path.T, n = Math.max(2, Math.ceil(T * RATE));
  const last = path.at(opening ? LONGEST : T);
  const exact: Pose = { x: to.x, y: to.y, w: to.hw * 2, h: to.hh * 2, r: to.r, content: last.content };
  const move: Keyframe[] = [], shape: Keyframe[] = [], kids: Keyframe[] = [], fade: Keyframe[] = [];
  // Glass drawn from a picture of the page: the page stays where it is while the window moves over it.
  const glass = pictureLayers(panel);
  const still: Keyframe[] = [], rim: Keyframe[] = [];
  const flips: [number, boolean][] = [];
  const fill: Keyframe[] = [];
  const poses: Pose[] = [];
  let held: { r: Pose['r']; v: ReturnType<typeof styleOf> } | null = null;
  let wasDroplet: boolean | null = null;
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * T, offset = i / n;
    let pose = path.at(t);
    // Eased onto the exact end over the last stretch, so the hand-over to the resting window is seamless.
    const b = Math.max(0, Math.min(1, (offset - 0.8) / 0.2));
    if (b > 0) { const k = b * b * (3 - 2 * b); pose = { x: pose.x + (exact.x - pose.x) * k, y: pose.y + (exact.y - pose.y) * k, w: pose.w + (exact.w - pose.w) * k, h: pose.h + (exact.h - pose.h) * k, r: pose.r + (exact.r - pose.r) * k, content: pose.content + (exact.content - pose.content) * k }; }
    const v = styleOf(home, pose);
    poses.push(pose);
    if (path.skin) fill.push({ offset, opacity: fillShown(v.sx).toFixed(3) });
    move.push({ offset, transform: v.transform });
    // The corner is painted, at the window's full size, each time it changes: a change nobody can see (a third of a pixel) waits.
    if (!held || i === n || Math.abs((held.r / held.v.sx) * v.sx - pose.r) > 0.35 || Math.abs((held.r / held.v.sy) * v.sy - pose.r) > 0.35 || v.droplet) held = { r: pose.r, v };
    // A plain circle wherever the stretch leaves it less than a pixel off one: the graphics card cuts those itself, an oval is
    // drawn as a mask the size of the window, again each time it changes.
    const rx = held.r / held.v.sx, ry = held.r / held.v.sy, round = Math.abs(rx - ry) * Math.max(held.v.sx, held.v.sy) < 1;
    shape.push({ offset, borderRadius: round ? `${((rx + ry) / 2).toFixed(1)}px` : held.v.borderRadius, '--lg-ix': held.v.ix, '--lg-iy': held.v.iy, ...(path.skin && { '--ground-in': pose.content.toFixed(3) }) } as Keyframe);
    kids.push({ offset, transform: v.even, opacity: pose.content.toFixed(3) });
    fade.push({ offset, opacity: pose.content.toFixed(3) });
    if (glass) {
      still.push({ offset, transform: `scale(${(1 / v.sx).toFixed(5)}, ${(1 / v.sy).toFixed(5)}) translate(${(home.x - pose.x).toFixed(2)}px, ${(home.y - pose.y).toFixed(2)}px)` });
      rim.push({ offset, opacity: path.skin ? 1 : rimAt(Math.min(v.sx, v.sy)).toFixed(3) });
    }
    const drop = v.droplet && !path.skin;
    if (drop !== wasDroplet) { flips.push([t, drop]); wasDroplet = drop; }
  }
  const opts: KeyframeAnimationOptions = { duration: T * 1000, fill: 'both', easing: 'linear' };
  panel.style.willChange = 'transform';
  const anims: Animation[] = [panel.animate(move, { ...opts, id: 'lg-drop' }), panel.animate(shape, opts)];
  if (opening) for (const r of rs) anims.push(r.el.animate(r.even ? kids : fade, opts));
  if (glass) {
    glass.page.style.transformOrigin = `${home.x.toFixed(2)}px ${home.y.toFixed(2)}px`;
    anims.push(glass.page.animate(still, opts), glass.rim.animate(rim, opts));
    // The window's own fill takes over from the one drawn with the glass once it is nearly there: small, it is not cut round.
    if (path.skin) anims.push(glass.page.closest('[data-window-picture]')!.animate(fill, { ...opts, pseudoElement: '::after' }));
  }
  // Over the title bar while it moves, or the button would be seen to grow only once it is past it. Not where the form is scrolled: it is cut off at the bar there.
  const root = path.skin ? panel.closest<HTMLElement>('[data-capture-root]') : null;
  if (root && root.scrollTop < 1) { root.style.setProperty('--scrollbar', `${root.offsetWidth - root.clientWidth}px`); root.dataset.over = ''; }
  let bending = 0;
  const { skin } = path;
  if (skin) (function bend() {
    const i = Math.min(1, Number(anims[0].currentTime ?? 0) / (T * 1000)) * n, a = poses[Math.floor(i)], b = poses[Math.ceil(i)], k = i % 1;
    const now = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, w: a.w + (b.w - a.w) * k, h: a.h + (b.h - a.h) * k, r: a.r + (b.r - a.r) * k, content: 1 };
    bendAt(panel, now, skin.at(now));
    bending = requestAnimationFrame(bend);
  })();
  const timers: number[] = [];
  const timed = opening && !glass && panel.offsetWidth >= 460 && carries('flight') ? timeRun('flight', 120) : null;
  const noted = panel.offsetWidth >= 460 ? noteFlight(panel, opening) : null;
  let over = false;
  const finish = () => {
    if (over) return; over = true;
    timed?.(); noted?.();
    for (const id of timers) clearTimeout(id);
    cancelAnimationFrame(bending); delete root?.dataset.over;
    for (const a of anims) a.cancel();
    onEnd();
  };
  void anims[0].ready.then(() => {
    if (over) return;
    for (const [t, on] of flips) timers.push(window.setTimeout(() => { if (on) panel.dataset.droplet = ''; else delete panel.dataset.droplet; }, t * 1000));
  }).catch(() => {});
  // Cancelled from outside (a style change, the element leaving) counts as done too: a close must always resolve.
  anims[0].finished.then(finish, finish);
  return { stop: finish };
}

/**
 * Opens a window or a menu with the one drop (lib/glass/oneDrop) out of `origin` (what was pressed), or out of
 * its own middle. The window must carry data-liquid so the engine makes it glass. `opt.motion` is no longer
 * read: every panel opens the same way. Returns a stop that lands it at once.
 */
export function dropOpen(panel: HTMLElement, origin: Element | Box | null, kind: 'window' | 'menu' = 'window', opt: { motion?: DropMotion; onFly?: () => void; pace?: number; stretch?: boolean } = {}): () => void {
  flying.get(panel)?.stop();
  const radius = parseFloat(getComputedStyle(panel).borderTopLeftRadius) || 22;
  const picture = givePicture(panel, radius);
  if (!picture) return flyOpen(panel, origin, kind, opt);
  // Laid out but not shown, and already in flight as far as its glass goes: nothing is built for it in the meantime.
  // Moved out of sight, not made invisible: that is inherited, so everything in the window was styled again for it, twice.
  panel.style.translate = '-300vw 0';
  panel.dataset.lgRadius = String(radius);
  panel.dataset.glassDrop = 'open';
  let stop = () => { off = true; panel.style.translate = ''; land(panel); flying.delete(panel); opt.onFly?.(); };
  let off = false;
  flying.set(panel, { stop: () => stop() });
  void picture.then(() => { if (!off) stop = flyOpen(panel, origin, kind, opt); });
  return () => stop();
}

function flyOpen(panel: HTMLElement, origin: Element | Box | null, kind: 'window' | 'menu', opt: { onFly?: () => void; pace?: number; stretch?: boolean }): () => void {
  const button = origin && 'hw' in origin ? origin : boxOfElement(origin as Element | null);
  const { pick, params: own } = oneLook();
  const params = { ...own, speed: own.speed * (opt.pace ?? 1) };
  if (pick) dressFor(panel, pick);
  panel.dataset.motionKind = kindOfPanel(panel, kind);
  panel.style.translate = '';
  const home = homeOf(panel);
  const skin = opt.stretch ? skinOf(panel, origin, button, home) : null;
  const path: Path = skin && button ? { T: OPEN_FOR, at: (t) => stretchOpen(button, home, t), skin }
    : { T: openSeconds(params, home), at: (t) => openPose(button, home, t, params) };
  for (const c of Array.from(panel.children)) for (const a of c.getAnimations()) if (a.id === 'lg-fade') a.cancel();
  const rs = riders(panel, 'window');
  panel.dataset.lgRadius = String(home.r);
  panel.dataset.glassDrop = 'open';
  flyClear(panel, home);
  // Placed at the droplet straight away and flown at once: no frame of the full window, and no wait for the
  // glass — the drop is frosted glass in flight (globals.css), so it needs no maps to look like glass.
  lift(rs);
  place(panel, home, path.at(0), rs);
  panel.style.visibility = '';
  opt.onFly?.();
  if (!skin && !(origin && 'hw' in origin)) recoil(origin as Element | null, true);
  const flight = run(panel, home, home, path, true, rs, () => { rest(rs); land(panel); settlePicture(panel); flying.delete(panel); });
  const stop = () => { panel.style.visibility = ''; flight.stop(); flying.delete(panel); };
  flying.set(panel, { stop });
  return stop;
}

/**
 * Closes a window as a drop: its contents fade, and the window runs back into `origin` (the button that
 * opened it) or, with none, shrinks away where it is. Resolves when it is gone (hidden) — the caller
 * unmounts it then.
 */
export function dropClose(panel: HTMLElement, origin: Element | Box | null, pace = 1, stretch = false): Promise<void> {
  flying.get(panel)?.stop();
  const button = origin && 'hw' in origin ? origin : boxOfElement(origin as Element | null);
  const { params: own } = oneLook();
  const params = { ...own, speed: own.speed * pace };
  const home = homeOf(panel);
  const skin = stretch ? skinOf(panel, origin, button, home) : null;
  const T = skin ? CLOSE_FOR : closeSeconds(!!button, params);
  const path: Path = skin && button ? { T, at: (t) => stretchClose(home, button, t), skin } : { T, at: (t) => closePose(home, button, t, params) };
  const end = path.at(T);
  const to: Box = { x: end.x, y: end.y, hw: end.w / 2, hh: end.h / 2, r: end.r };
  // The contents only fade on the way out (their own layers, so the flight never repaints them).
  const rs = riders(panel, 'menu');
  lift(rs);
  for (const { el } of rs) el.animate([{ opacity: 1 }, { opacity: 0 }], { id: 'lg-fade', duration: (CLOSE_FADE / timeScale(params)) * 1000, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' });
  panel.dataset.lgRadius = String(home.r);
  panel.dataset.glassDrop = 'close';
  flyClear(panel, home);
  return new Promise<void>((resolve) => {
    place(panel, home, path.at(0), []);
    const flight = run(panel, to, home, path, false, rs, () => {
      panel.style.visibility = 'hidden';
      delete panel.dataset.flyClear;
      flying.delete(panel);
      if (!(origin && 'hw' in origin)) recoil(origin as Element | null, false);
      resolve();
    });
    flying.set(panel, flight);
  });
}

/** How much of the window's own fill shows at a scale of the flight. */
const fillShown = (scale: number) => Math.max(0, Math.min(1, (scale - 0.8) / 0.18));
/**
 * What lies over the glass on its way (the idea is liquidGL's, by NaughtyDuk: a pane drawn again at the size it has now, its dye with it):
 * the button's colour going, the window's fill coming. Null where that cannot be drawn on every frame: the drop, then.
 */
function skinOf(panel: HTMLElement, origin: Element | Box | null, button: Box | null, home: Box): Path['skin'] | null {
  if (!button || !(origin instanceof Element) || !pictureLayers(panel) || !carries('flight')) return null;
  const from = colourOf(getComputedStyle(origin).backgroundColor), to = colourOf(getComputedStyle(panel.querySelector('[data-window-picture]')!, '::after').backgroundColor);
  return { at: (p) => {
    const scale = p.w / (2 * home.hw), own = to[3] * fillShown(scale), whole = to[3] * (0.35 + 0.65 * Math.min(1, scale * scale * 1.4));
    // What the window's own fill does not cover yet of what there should be.
    return layOver([to[0], to[1], to[2], Math.max(0, 1 - (1 - whole) / (1 - own))], [from[0], from[1], from[2], from[3] * buttonLeft(button, home, p)]);
  } };
}

/** New trade opens as the button itself, stretched (lib/glass/stretch), or as the drop everything else uses. */
export const STRETCH_KEY = 'signature:new-trade-opening';
export const stretches = () => { try { return localStorage.getItem(STRETCH_KEY) !== 'drop'; } catch { return true; } };

/** The biggest window crosses most of the screen: at a menu's pace it was there before it was seen to move. */
const NEW_TRADE_PACE = 0.62;

/**
 * The New trade window: out of, and back into, the New trade button, with the one drop every window and
 * menu uses (the MENU it passes is kept for older callers and not read). Its contents grow evenly, so no
 * text is squashed while it settles.
 */
export const openNewTrade = (sheet: HTMLElement, onFly?: () => void) => dropOpen(sheet, newTradeButton(), 'window', { motion: MENU, onFly, pace: NEW_TRADE_PACE, stretch: stretches() });
export const closeNewTrade = (sheet: HTMLElement) => dropClose(sheet, newTradeButton(), NEW_TRADE_PACE, stretches());
