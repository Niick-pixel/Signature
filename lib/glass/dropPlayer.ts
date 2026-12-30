/**
 * Plays lib/glass/drop on screen. The window itself is the drop: its glass is built once, for its own
 * size, by the engine (data-liquid), and the flight moves it with a transform alone — translate and scale,
 * the corner kept round by an elliptical border-radius that undoes the scale. Nothing is rebuilt and
 * nothing is swapped while it moves (a drop that re-made its maps every few frames flickered, and was
 * empty until it landed), and its contents ride inside it from the first frame.
 */
import { carries, strongHere, timeRun } from './power';
import { addNote, bigWindow, frameTimes, glassNow, watchFlight } from './perf';
import { shortcutAllowed } from '../keys';
import { askPicture, bendAt, colourOf, givePicture, layOver, pictureLayers, rimAt, settlePicture, type Wash } from './windowPicture';
import { PACES, buttonLeft, middleOf, openFor, stretchClose, stretchOpen, type Pace } from './stretch';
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
export function kindOfPanel(panel: HTMLElement, kind: 'window' | 'menu'): Exclude<MotionKind, 'toast'> {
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
 * Every window, small window and menu opens the same way, whatever its size: what was pressed stretches into it
 * (lib/glass/stretch), or, where the card does not carry that, the one drop (lib/glass/oneDrop). Its glass, speed and
 * bounce are the big window's (the Motion Lab's pick for it, else the app's own), so they are one material too.
 */
function oneLook(): { pick: AppliedMotion | null; params: OneDropParams } {
  const pick = motionPick('window');
  return { pick, params: pick ? { speed: pick.params.speed, bounce: pick.params.bounce } : ONE_DEFAULT };
}

/** How fast a panel stretches: by its kind, and by the Motion Lab's speed. New trade (it brings a pace of its own) always takes the same time. */
function paceOf(panel: HTMLElement, kind: 'window' | 'menu', own: OneDropParams, pace?: number): Pace {
  const p = PACES[kindOfPanel(panel, kind)], k = pace ? 1 : timeScale(own);
  return { reach: p.reach / k, close: p.close / k };
}
/** How long a stretched panel must stay mounted as it closes (ms). */
export const stretchCloseMs = () => Math.ceil((PACES.window.close / timeScale(oneLook().params)) * 1000) + 30;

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

const newTradeButton = () => Array.from(document.querySelectorAll<HTMLElement>('[data-new-trade]')).find((el) => el.offsetParent !== null) ?? null;

/*
  What was pressed last, so a window can open out of it and close back into it. Focus is not enough: a
  click on a row or a chip often leaves nothing focused.
*/
let pressed: Element | null = null; let pressedAt = 0; let actedAt = 0; let letGoAt = 0;
/** The last key, when it came after the last press: on what has the focus, or a shortcut. */
let keyed: { at: number; on: 'focus' | string } | null = null;
/** The button a shortcut stands for: its window grows out of it, as N does out of New trade. */
const KEY_BUTTON: Record<string, string> = { s: 'button[aria-label="Settings"]', l: '[aria-label="Open the theme studio"]', t: '[aria-label="Open the theme studio"]', m: '[data-checkin-chip]', p: '[data-checkin-chip]' };
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    actedAt = performance.now();
    if (/^(Enter| |F4|Arrow.*)$/.test(e.key)) keyed = { at: actedAt, on: 'focus' };
    else if (e.key.length === 1 && shortcutAllowed(e)) keyed = { at: actedAt, on: e.key.toLowerCase() };
    // The same windows by their key (check-in, prep, themes, studio, Settings): without a picture they had the live lens, drawn in every frame they are open.
    if (/^[mpltsg?]$/i.test(e.key) && shortcutAllowed(e)) void askPicture();
  }, true);
  window.addEventListener('pointerdown', (e) => {
    pressed = e.target instanceof Element ? e.target.closest('button, a, [role="button"], [role="combobox"], [data-liquid]') ?? e.target.closest('[data-tile]') ?? e.target : null;
    pressedAt = actedAt = performance.now(); keyed = null;
    // The two windows drawn from a picture of the page: it is taken on the press, so it is there when they are.
    if (pressed?.matches(OPENS_BIG)) void askPicture();
  }, true);
  window.addEventListener('pointerup', () => { letGoAt = performance.now(); }, { capture: true, passive: true });
  window.addEventListener('pointerover', (e) => { if (e.target instanceof Element && e.target.closest(OPENS_BIG)) void askPicture(true); }, { capture: true, passive: true });
}
/** What was pressed, if it was just now: with the mouse, by a key on what has the focus, or by its shortcut. Otherwise a window grows from its own middle. */
export function lastPressed(): Element | null {
  const now = performance.now();
  if (!keyed || now - keyed.at > 1000) return now - pressedAt < 1000 ? pressed : null;
  if (keyed.on === 'focus') return document.activeElement;
  const q = KEY_BUTTON[keyed.on];
  return q ? Array.from(document.querySelectorAll<HTMLElement>(q)).find((el) => el.offsetParent !== null || el.getClientRects().length > 0) ?? null : null;
}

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

/** What can stretch may be bigger (a long row, a card, a panel of Home), short of being the page. */
function isWide(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement) || !el.isConnected || el === document.body || el === document.documentElement) return false;
  const r = el.getBoundingClientRect();
  return r.height <= window.innerHeight * 0.75 && r.width * r.height <= window.innerWidth * window.innerHeight * 0.4;
}

/** Where it is now; null once it is gone, or its own window is closed. */
export function boxOfElement(el: Element | null, wide = false): Box | null {
  if (!el || !(wide ? isWide(el) : isOpener(el)) || getComputedStyle(el).visibility === 'hidden') return null;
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
  const how = glassNow(panel), what = `${big.name} ${opening ? 'opens' : 'closes'}`;
  if (!opening) { const stop = frameTimes(); return () => addNote(what, how, wait, stop()); }
  const flight = watchFlight(wait && actedAt === pressedAt && letGoAt > pressedAt ? letGoAt - pressedAt : 0), stop = frameTimes(flight.drawn);
  return () => { const drawn = stop(); flight.done((more) => addNote(what, how, wait, drawn, more)); };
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

/** Puts the window at one pose with inline styles (the first frame, before the flight's animations start). Stretched, it never looks like a droplet. */
function place(panel: HTMLElement, home: Box, pose: Pose, rs: Rider[], stretched: boolean) {
  const v = styleOf(home, pose), st = panel.style;
  st.transformOrigin = '50% 50%';
  st.transform = v.transform; st.borderRadius = v.borderRadius;
  st.setProperty('--lg-ix', v.ix); st.setProperty('--lg-iy', v.iy);
  if (v.droplet && !stretched) panel.dataset.droplet = ''; else delete panel.dataset.droplet;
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
  st.removeProperty('--rim-r'); st.removeProperty('--lg-ix'); st.removeProperty('--lg-iy');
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
/** The glass alone is on its way: what lies in it is where it will be, and is uncovered or cut as the glass passes. */
const CLEAR: Wash = [0, 0, 0, 0];
/** A path through time: the window's pose at t seconds, and how long it runs. */
interface Path { /** Only the glass goes (dropReshape). */ pinned?: boolean; T: number; at: (t: number) => Pose; /** What was pressed grows into it (lib/glass/stretch): no droplet, and its ground comes with its words. */ stretched?: boolean; /** There was nothing pressed to grow out of. */ alone?: boolean; /** With a picture of the page: the colour laid over its glass at a pose, drawn with it on every frame. */ skin?: { at: (p: Pose) => Wash } }

function frames(to: Box, home: Box, path: Path, opening: boolean, glass: boolean) {
  const T = path.T, n = Math.max(2, Math.ceil(T * RATE));
  const last = path.at(opening ? LONGEST : T);
  const exact: Pose = { x: to.x, y: to.y, w: to.hw * 2, h: to.hh * 2, r: to.r, content: last.content };
  const move: Keyframe[] = [], shape: Keyframe[] = [], kids: Keyframe[] = [], fade: Keyframe[] = [];
  // Glass drawn from a picture of the page (glass): the page stays where it is while the window moves over it.
  const still: Keyframe[] = [], rim: Keyframe[] = [];
  const flips: [number, boolean][] = [];
  const fill: Keyframe[] = [], light: Keyframe[] = [];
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
    if (path.skin && !path.pinned) fill.push({ offset, opacity: fillShown(v.sx).toFixed(3) });
    light.push({ offset, opacity: path.pinned ? 1 : fillShown(Math.min(v.sx, v.sy)).toFixed(3) });
    move.push({ offset, transform: v.transform });
    // The corner is painted, at the window's full size, each time it changes: a change nobody can see (a third of a pixel) waits.
    if (!held || i === n || Math.abs((held.r / held.v.sx) * v.sx - pose.r) > 0.35 || Math.abs((held.r / held.v.sy) * v.sy - pose.r) > 0.35 || v.droplet) held = { r: pose.r, v };
    // A plain circle wherever the stretch leaves it less than a pixel off one: the graphics card cuts those itself, an oval is
    // drawn as a mask the size of the window, again each time it changes.
    const rx = held.r / held.v.sx, ry = held.r / held.v.sy, round = Math.abs(rx - ry) * Math.max(held.v.sx, held.v.sy) < 1;
    shape.push({ offset, borderRadius: round ? `${((rx + ry) / 2).toFixed(1)}px` : held.v.borderRadius, '--lg-ix': held.v.ix, '--lg-iy': held.v.iy, ...(path.stretched && { '--ground-in': pose.content.toFixed(3), '--fly-solid': solidAt(Math.min(v.sx, v.sy)).toFixed(3) }) } as Keyframe);
    const lying = `scale(${(1 / v.sx).toFixed(5)}, ${(1 / v.sy).toFixed(5)}) translate(${(home.x - pose.x).toFixed(2)}px, ${(home.y - pose.y).toFixed(2)}px)`;
    kids.push(path.pinned ? { offset, transform: lying } : { offset, transform: v.even, opacity: pose.content.toFixed(3) });
    fade.push({ offset, opacity: pose.content.toFixed(3) });
    if (glass) {
      still.push({ offset, transform: lying });
      rim.push({ offset, opacity: path.skin ? 1 : rimAt(Math.min(v.sx, v.sy)).toFixed(3) });
    }
    const drop = v.droplet && !path.stretched;
    if (drop !== wasDroplet) { flips.push([t, drop]); wasDroplet = drop; }
  }
  return { n, move, shape, kids, fade, still, rim, fill, light, poses, flips };
}

/** `follow`: the box changed size on its way (a list arrived in it), and this is where it goes now. */
interface Playing extends Flight { follow(home: Box, path: Path): void }

function run(panel: HTMLElement, to: Box, home: Box, path: Path, opening: boolean, rs: Rider[], onEnd: () => void): Playing {
  const T = path.T, glass = pictureLayers(panel);
  let f = frames(to, home, path, opening, !!glass);
  const opts: KeyframeAnimationOptions = { duration: T * 1000, fill: 'both', easing: 'linear' };
  panel.style.willChange = 'transform';
  panel.style.setProperty('--rim-r', `${(opening ? to : home).r}px`);
  const anims: Animation[] = [panel.animate(f.move, { ...opts, id: 'lg-drop' }), panel.animate(f.shape, opts)];
  const drawn: Array<(g: typeof f) => Keyframe[]> = [(g) => g.move, (g) => g.shape];
  const play = (el: HTMLElement, of: (g: typeof f) => Keyframe[], how: KeyframeAnimationOptions = opts) => { anims.push(el.animate(of(f), how)); drawn.push(of); };
  if (opening) for (const r of rs) play(r.el, (g) => (r.even ? g.kids : g.fade));
  // A window's drawn rim comes with it, drawn once and only faded: lit after it had landed, the whole edge was seen to change (globals.css).
  if (path.stretched && panel.matches('.lg-sheet:not(.lg-menu)')) play(panel, (g) => g.light, { ...opts, pseudoElement: '::before' });
  if (glass) {
    glass.page.style.transformOrigin = `${home.x.toFixed(2)}px ${home.y.toFixed(2)}px`;
    play(glass.page, (g) => g.still); play(glass.rim, (g) => g.rim);
    // The window's own fill takes over from the one drawn with the glass once it is nearly there: small, it is not cut round.
    const box = glass.page.closest<HTMLElement>('[data-window-picture]')!;
    if (path.skin && !path.pinned) play(box, (g) => g.fill, { ...opts, pseudoElement: '::after' });
    // With nothing to come out of, it comes up as it grows, and goes the same way.
    if (path.alone) panel.dataset.alone = opening ? 'bare' : '';
    if (path.alone) anims.push(box.animate(opening ? [{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 1, offset: 0.25 }, { opacity: 0, offset: 0.8 }, { opacity: 0 }], opts));
  }
  // Over the title bar while it moves, or the button would be seen to grow only once it is past it. Not where the form is scrolled: it is cut off at the bar there.
  const root = path.stretched ? panel.closest<HTMLElement>('[data-capture-root]') : null;
  // A menu of the bar, over its button's neighbours for the same reason.
  const cell = path.stretched ? panel.closest<HTMLElement>('[data-strip] > *') : null;
  if (cell) cell.dataset.over = '';
  if (root && root.scrollTop < 1) { root.style.setProperty('--over-gap', `${root.offsetWidth - root.clientWidth}px`); root.dataset.over = ''; }
  let bending = 0;
  if (path.skin) (function bend() {
    const { n, poses } = f, i = Math.min(1, Number(anims[0].currentTime ?? 0) / (T * 1000)) * n, a = poses[Math.floor(i)], b = poses[Math.ceil(i)], k = i % 1;
    const now = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, w: a.w + (b.w - a.w) * k, h: a.h + (b.h - a.h) * k, r: a.r + (b.r - a.r) * k, content: a.content + (b.content - a.content) * k };
    bendAt(panel, now, path.skin!.at(now));
    bending = requestAnimationFrame(bend);
  })();
  const timers: number[] = [];
  const timed = opening && !path.pinned && !glass && panel.offsetWidth >= 460 && carries('flight') ? timeRun('flight', 120) : null;
  const noted = !path.pinned && panel.offsetWidth >= 460 ? noteFlight(panel, opening) : null;
  let over = false;
  const finish = () => {
    if (over) return; over = true;
    timed?.(); noted?.();
    for (const id of timers) clearTimeout(id);
    cancelAnimationFrame(bending); delete root?.dataset.over; delete cell?.dataset.over;
    delete panel.dataset.alone;
    for (const a of anims) a.cancel();
    onEnd();
  };
  void anims[0].ready.then(() => {
    if (over) return;
    // Its shadow with it: it lies on the window, not on the picture.
    if (panel.dataset.alone != null) timers.push(window.setTimeout(() => { panel.dataset.alone = opening ? '' : 'going'; }, T * (opening ? 100 : 350)));
    for (const [t, on] of f.flips) timers.push(window.setTimeout(() => { if (on) panel.dataset.droplet = ''; else delete panel.dataset.droplet; }, t * 1000));
  }).catch(() => {});
  // Cancelled from outside (a style change, the element leaving) counts as done too: a close must always resolve.
  anims[0].finished.then(finish, finish);
  return { stop: finish, follow: (box, way) => {
    if (over) return;
    path = way; f = frames(box, box, way, opening, !!glass);
    drawn.forEach((of, i) => (anims[i].effect as KeyframeEffect).setKeyframes(of(f)));
    if (glass) glass.page.style.transformOrigin = `${box.x.toFixed(2)}px ${box.y.toFixed(2)}px`;
    for (const r of rs) if (r.even) r.el.style.transformOrigin = `${(panel.offsetWidth / 2 - r.el.offsetLeft - panel.clientLeft).toFixed(1)}px ${(panel.offsetHeight / 2 - r.el.offsetTop - panel.clientTop).toFixed(1)}px`;
  } };
}

/**
 * Opens a window or a menu: `origin` (what was pressed) stretches into it (lib/glass/stretch), or it grows out of
 * its own middle. The window must carry data-liquid so the engine makes it glass. `opt.motion` is no longer
 * read: every panel opens the same way. `opt.stretch: false` is the one drop. `opt.box` is where
 * the origin was when it was pressed, for one in a window that closes meanwhile. Returns a stop that lands it at once.
 */
export function dropOpen(panel: HTMLElement, origin: Element | Box | null, kind: 'window' | 'menu' = 'window', opt: { motion?: DropMotion; onFly?: () => void; pace?: number; stretch?: boolean; box?: Box | null } = {}): () => void {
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

/**
 * Sets a menu on whole pixels of the screen. Hung from a button it starts at some fraction of one; moving, its words are
 * drawn at that fraction, a little soft, and at rest at the nearest whole one: each opening ended with its rows jumping over.
 */
function onPixels(panel: HTMLElement) {
  const st = panel.style, dpr = window.devicePixelRatio || 1;
  st.marginLeft = ''; st.marginRight = ''; st.marginTop = ''; st.marginBottom = '';
  const was = st.transform; st.transform = 'none';
  const off = () => { const r = panel.getBoundingClientRect(); return [Math.round(r.left * dpr) / dpr - r.left, Math.round(r.top * dpr) / dpr - r.top]; };
  const has = getComputedStyle(panel), side = (name: 'marginLeft' | 'marginRight' | 'marginTop' | 'marginBottom', by: number) => { st[name] = `${parseFloat(has[name]) + by}px`; };
  const [x, y] = off();
  if (Math.abs(x) > 0.01) { side('marginLeft', x); if (Math.abs(off()[0]) > 0.01) { st.marginLeft = ''; side('marginRight', -x); } }
  if (Math.abs(y) > 0.01) { side('marginTop', y); if (Math.abs(off()[1]) > 0.01) { st.marginTop = ''; side('marginBottom', -y); } }
  st.transform = was;
}

function flyOpen(panel: HTMLElement, origin: Element | Box | null, kind: 'window' | 'menu', opt: { onFly?: () => void; pace?: number; stretch?: boolean; box?: Box | null }): () => void {
  const stretched = mayStretch(opt.stretch), button = origin && 'hw' in origin ? origin : (stretched && opt.box) || boxOfElement(origin as Element | null, stretched);
  const { pick, params: own } = oneLook();
  const params = { ...own, speed: own.speed * (opt.pace ?? 1) };
  if (pick) dressFor(panel, pick);
  panel.dataset.motionKind = kindOfPanel(panel, kind);
  panel.style.translate = '';
  if (kind === 'menu') onPixels(panel);
  const home = homeOf(panel);
  const { reach } = paceOf(panel, kind, own, opt.pace);
  const stretchTo = (to: Box): Path => {
    const from = button ?? middleOf(to);
    return { T: openFor(reach), at: (t) => stretchOpen(from, to, t, reach), stretched, alone: !button, skin: skinOf(panel, button && origin, from, to) };
  };
  const path: Path = stretched ? stretchTo(home)
    : { T: openSeconds(params, home), at: (t) => openPose(button, home, t, params) };
  for (const c of Array.from(panel.children)) for (const a of c.getAnimations()) if (a.id === 'lg-fade') a.cancel();
  const rs = riders(panel, 'window'), corner = parseFloat(getComputedStyle(panel).borderTopLeftRadius) || 22;
  panel.dataset.lgRadius = String(home.r);
  panel.dataset.glassDrop = 'open';
  flyClear(panel, home);
  // Placed at the droplet straight away and flown at once: no frame of the full window, and no wait for the
  // glass — the drop is frosted glass in flight (globals.css), so it needs no maps to look like glass.
  lift(rs);
  place(panel, home, path.at(0), rs, stretched);
  panel.style.visibility = '';
  opt.onFly?.();
  if (!stretched && !(origin && 'hw' in origin)) recoil(origin as Element | null, true);
  const flight = run(panel, home, home, path, true, rs, () => { sized.disconnect(); rest(rs); land(panel); settlePicture(panel); flying.delete(panel); });
  // What it shows can arrive on the way: from then on it grows to the size it has with that, or its first frames would be drawn as tall as the full list.
  let left = panel.offsetLeft, top = panel.offsetTop, w = panel.offsetWidth, h = panel.offsetHeight, x = home.x - home.hw, y = home.y - home.hh;
  const sized = new ResizeObserver(() => {
    if (!stretched || (panel.offsetWidth === w && panel.offsetHeight === h && panel.offsetLeft === left && panel.offsetTop === top)) return;
    x += panel.offsetLeft - left; y += panel.offsetTop - top;
    left = panel.offsetLeft; top = panel.offsetTop; w = panel.offsetWidth; h = panel.offsetHeight;
    // Its corner as it is drawn, not as it fitted the small box it was: that one was seen to round off as it landed.
    const to = boxOf({ left: x, top: y, width: w, height: h }, corner);
    panel.dataset.lgRadius = String(to.r);
    panel.style.setProperty('--rim-r', `${to.r}px`);
    flight.follow(to, stretchTo(to));
  });
  sized.observe(panel);
  const stop = () => { panel.style.visibility = ''; flight.stop(); flying.delete(panel); };
  flying.set(panel, { stop });
  return stop;
}

/**
 * Closes a window the way it opened: its contents fade, and the window runs back into `origin` (the button that
 * opened it) or, with none, shrinks away where it is. Resolves when it is gone (hidden) — the caller
 * unmounts it then.
 */
export function dropClose(panel: HTMLElement, origin: Element | Box | null, kind: 'window' | 'menu' = 'window', opt: { pace?: number; stretch?: boolean } = {}): Promise<void> {
  flying.get(panel)?.stop();
  const stretched = mayStretch(opt.stretch), button = origin && 'hw' in origin ? origin : boxOfElement(origin as Element | null, stretched);
  const { params: own } = oneLook();
  const params = { ...own, speed: own.speed * (opt.pace ?? 1) };
  const home = homeOf(panel);
  const into = button ?? middleOf(home), { close } = paceOf(panel, kind, own, opt.pace);
  const T = stretched ? close : closeSeconds(!!button, params);
  const path: Path = stretched ? { T, at: (t) => stretchClose(home, into, t, close), stretched, alone: !button, skin: skinOf(panel, button && origin, into, home) }
    : { T, at: (t) => closePose(home, button, t, params) };
  const end = path.at(T);
  const to: Box = { x: end.x, y: end.y, hw: end.w / 2, hh: end.h / 2, r: end.r };
  // The contents only fade on the way out (their own layers, so the flight never repaints them).
  const rs = riders(panel, 'menu');
  lift(rs);
  for (const { el } of rs) el.animate([{ opacity: 1 }, { opacity: 0 }], { id: 'lg-fade', duration: (stretched ? T * 0.285 : CLOSE_FADE / timeScale(params)) * 1000, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' });
  panel.dataset.lgRadius = String(home.r);
  panel.dataset.glassDrop = 'close';
  flyClear(panel, home);
  return new Promise<void>((resolve) => {
    place(panel, home, path.at(0), [], stretched);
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

/** Whether a sheet can unroll out of its row here (unroll, below). */
export const mayUnroll = () => dropsAllowed() && mayStretch();
/**
 * An open trade: a solid sheet, not glass, that unrolls out of its row in the list and rolls back into it. The same
 * movement as every window, and nothing else of it: what lies on the sheet is styled as it was. Without a row on
 * screen it grows from its own middle. Resolves when it is there, or gone (hidden).
 */
export function unroll(panel: HTMLElement, row: Element | null, opening: boolean): Promise<void> {
  flying.get(panel)?.stop();
  const home = homeOf(panel), end = boxOfElement(row, true) ?? middleOf(home), { reach, close } = paceOf(panel, 'window', oneLook().params);
  const path: Path = { T: opening ? openFor(reach) : close, at: (t) => (opening ? stretchOpen(end, home, t, reach) : stretchClose(home, end, t, close)), stretched: true };
  const rs = riders(panel, opening ? 'window' : 'menu');
  lift(rs);
  if (!opening) for (const { el } of rs) el.animate([{ opacity: 1 }, { opacity: 0 }], { id: 'lg-fade', duration: path.T * 285, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' });
  place(panel, home, path.at(0), opening ? rs : [], true);
  panel.style.visibility = '';
  return new Promise((resolve) => {
    flying.set(panel, run(panel, opening ? home : end, home, path, opening, rs, () => {
      flying.delete(panel);
      if (opening) { rest(rs); land(panel); } else panel.style.visibility = 'hidden';
      resolve();
    }));
  });
}

/** How long an open window takes to become another size (s, to first reach it). */
const RESHAPE = 0.3;
/**
 * An open window has another size: its glass goes there from `from`, where it was a moment ago, and nothing in it moves. What it holds is laid
 * out once, at its new size, and lies still while the glass passes over it: the window is never seen half empty or squashed.
 */
export function dropReshape(panel: HTMLElement, from: { left: number; top: number; width: number; height: number }) {
  if (!dropsAllowed() || !from.width || !from.height) return;
  flying.get(panel)?.stop();
  const home = homeOf(panel), start = boxOf(from, home.r);
  if (Math.abs(start.hw - home.hw) < 0.5 && Math.abs(start.hh - home.hh) < 0.5) return;
  const path: Path = { T: openFor(RESHAPE), at: (t) => ({ ...stretchOpen(start, home, t, RESHAPE), content: 1 }), stretched: true, pinned: true, skin: pictureLayers(panel) ? { at: () => CLEAR } : undefined };
  const rs = riders(panel, 'window');
  lift(rs);
  panel.dataset.lgRadius = String(home.r);
  panel.dataset.glassDrop = 'open';
  flying.set(panel, run(panel, home, home, path, true, rs, () => { rest(rs); land(panel); settlePicture(panel); flying.delete(panel); }));
}

/** How much more solid a stretched panel is while it is small: frost scaled down with it hides nothing, and draws the page behind it several times over. */
const solidAt = (scale: number) => 1 - Math.max(0, Math.min(1, (scale - 0.3) / 0.45));
/** How solid the calm ground under the words is (globals.css, .lg-read::after). */
const GROUND = 0.6;
/** How much of the window's own fill shows at a scale of the flight. */
const fillShown = (scale: number) => Math.max(0, Math.min(1, (scale - 0.8) / 0.18));
/**
 * Stretching is for a real graphics card (lib/glass/power); elsewhere the drop, as before. A few slow flights in a row take the glass
 * down a step, never the movement: every window changing its way of opening halfway through a day read as a bug.
 */
const mayStretch = (asked = true) => asked && strongHere();
/**
 * What lies over the glass on its way (the idea is liquidGL's, by NaughtyDuk: a pane drawn again at the size it has now, its dye with it):
 * the button's colour going, the window's fill coming. Only on a window drawn from a picture: live glass keeps its own look.
 */
function skinOf(panel: HTMLElement, origin: Element | Box | null, button: Box, home: Box): Path['skin'] {
  if (!pictureLayers(panel) || !carries('flight')) return undefined;
  const from: Wash = origin instanceof Element ? colourOf(getComputedStyle(origin).backgroundColor) : [0, 0, 0, 0];
  const to = colourOf(getComputedStyle(panel.querySelector('[data-window-picture]')!, '::after').backgroundColor);
  const ground = panel.classList.contains('lg-read') ? GROUND : 0;
  return { at: (p) => {
    // As solid on the way as at rest: what its own fill, and the ground that comes with the words, do not cover yet.
    const own = to[3] * fillShown(p.w / (2 * home.hw)), rest = Math.max(0, 1 - (1 - to[3]) * (1 - ground) / ((1 - own) * (1 - ground * p.content)));
    return layOver([to[0], to[1], to[2], rest], [from[0], from[1], from[2], from[3] * buttonLeft(button, home, p)]);
  } };
}

/** New trade opens as the button itself, stretched (lib/glass/stretch), or as the drop it was. */
export const STRETCH_KEY = 'signature:new-trade-opening';
export const stretches = () => { try { return localStorage.getItem(STRETCH_KEY) !== 'drop'; } catch { return true; } };

/** The biggest window crosses most of the screen: at a menu's pace it was there before it was seen to move. */
const NEW_TRADE_PACE = 0.62;

/**
 * The New trade window: out of, and back into, the New trade button, as every window and
 * menu does (the MENU it passes is kept for older callers and not read). Its contents grow evenly, so no
 * text is squashed while it settles.
 */
export const openNewTrade = (sheet: HTMLElement, onFly?: () => void) => dropOpen(sheet, newTradeButton(), 'window', { motion: MENU, onFly, pace: NEW_TRADE_PACE, stretch: stretches() });
export const closeNewTrade = (sheet: HTMLElement) => dropClose(sheet, newTradeButton(), 'window', { pace: NEW_TRADE_PACE, stretch: stretches() });
