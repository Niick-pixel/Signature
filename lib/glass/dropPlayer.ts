/**
 * Plays lib/glass/drop on screen. The window itself is the drop: its glass is built once, for its own
 * size, by the engine (data-liquid), and the flight moves it with a transform alone — translate and scale,
 * the corner kept round by an elliptical border-radius that undoes the scale. Nothing is rebuilt and
 * nothing is swapped while it moves (a drop that re-made its maps every few frames flickered, and was
 * empty until it landed), and its contents ride inside it from the first frame.
 */
import { watchFlight } from './flightWatch';
import { refractionSupported } from './client';
import { CLOSE, LONGEST, MENU, OPEN, boxOf, droplet, flightSeconds, intoButton, poseAt, type Box, type DropMotion } from './drop';
import { currentTier } from './tierStore';
import { menuRows, playMotion } from './motionPlayer';
import { motionPick, pickLiquid, pickTint, type AppliedMotion } from './motionPrefs';
import type { MotionKind } from './motions';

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
  panel.setAttribute('data-liquid', pickLiquid(pick.params));
  const tint = pickTint(pick.params);
  if (tint) panel.style.setProperty('--lg-tint', tint); else panel.style.removeProperty('--lg-tint');
}

/** Opens with the Motion Lab's pick: its glass first, then — once the glass is there — its animation. */
function pickedOpen(panel: HTMLElement, pick: AppliedMotion, mk: MotionKind, button: Box | null, onFly?: () => void): () => void {
  dressFor(panel, pick);
  panel.dataset.motionKind = mk;
  panel.style.visibility = 'hidden';
  let alive = true; let wait = 0; let played: { stop: () => void } | null = null;
  const t0 = performance.now();
  const go = () => {
    if (!alive) return;
    if (!panel.dataset.lgOn && performance.now() - t0 < 260) { wait = requestAnimationFrame(go); return; }
    onFly?.();
    played = playMotion(panel, pick.def, pick.params, button, true, 1, mk === 'menu' ? { rows: menuRows(panel) } : {});
  };
  go();
  const stop = () => { alive = false; cancelAnimationFrame(wait); panel.style.visibility = ''; played?.stop(); flying.delete(panel); };
  flying.set(panel, { stop });
  return stop;
}

/** The window's glass: lightly frosted (you read and type on it), bending clearly at its thick rim. */
export const WINDOW_GLASS = { bezel: 24, refraction: 1.4, frost: 3.5 } as const;
export const WINDOW_LIQUID = `${WINDOW_GLASS.bezel},${WINDOW_GLASS.refraction},${WINDOW_GLASS.frost}`;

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
let pressed: Element | null = null; let pressedAt = 0;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => {
    pressed = e.target instanceof Element ? e.target.closest('button, a, [role="button"], [role="combobox"], [data-liquid]') ?? e.target : null;
    pressedAt = performance.now();
  }, true);
}
/** What was pressed, if it was just now: a window opened by a key grows from its own middle instead. */
export const lastPressed = () => (performance.now() - pressedAt < 1000 ? pressed : null);

/** Any element on screen as a box, rounded by its own corner (a button, a chip, a row). */
export function boxOfElement(el: Element | null): Box | null {
  if (!(el instanceof HTMLElement) || !el.isConnected) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > window.innerHeight) return null;
  const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || Math.min(r.width, r.height) / 2;
  return boxOf(r, radius);
}

/** The button a droplet leaves gives a little, then springs back: it let go of something. */
function recoil(el: Element | null, swell: boolean) {
  if (!(el instanceof HTMLElement) || !el.isConnected) return;
  el.animate(swell
    ? [{ transform: 'scale(1)' }, { transform: 'scale(1.09)', offset: 0.35 }, { transform: 'scale(0.97)', offset: 0.7 }, { transform: 'scale(1)' }]
    : [{ transform: 'scale(1)' }, { transform: 'scale(0.9)', offset: 0.3 }, { transform: 'scale(1.05)', offset: 0.65 }, { transform: 'scale(1)' }],
  { duration: swell ? 420 : 460, easing: 'cubic-bezier(0.3, 0.7, 0.4, 1)', composite: 'add' as CompositeOperation });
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
  const out = (Array.from(panel.children) as HTMLElement[]).map((el) => {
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

type Pose = ReturnType<typeof poseAt>;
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

function land(panel: HTMLElement) {
  delete panel.dataset.droplet;
  const st = panel.style;
  st.removeProperty('--lg-ix'); st.removeProperty('--lg-iy');
  st.transform = ''; st.borderRadius = ''; st.transformOrigin = ''; st.willChange = '';
  delete panel.dataset.glassDrop;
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
interface Path { T: number; at: (t: number) => Pose }
const dropPath = (from: Box, to: Box, motion: DropMotion, opening: boolean): Path => ({ T: flightSeconds(motion), at: (t) => poseAt(from, to, t, motion, opening) });

function run(panel: HTMLElement, to: Box, home: Box, path: Path, opening: boolean, rs: Rider[], onEnd: () => void): Flight {
  const T = path.T, n = Math.max(2, Math.ceil(T * RATE));
  const last = path.at(opening ? LONGEST : T);
  const exact: Pose = { x: to.x, y: to.y, w: to.hw * 2, h: to.hh * 2, r: to.r, content: last.content };
  const move: Keyframe[] = [], shape: Keyframe[] = [], kids: Keyframe[] = [], fade: Keyframe[] = [];
  const flips: [number, boolean][] = [];
  let wasDroplet: boolean | null = null;
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * T, offset = i / n;
    let pose = path.at(t);
    // Eased onto the exact end over the last stretch, so the hand-over to the resting window is seamless.
    const b = Math.max(0, Math.min(1, (offset - 0.8) / 0.2));
    if (b > 0) { const k = b * b * (3 - 2 * b); pose = { x: pose.x + (exact.x - pose.x) * k, y: pose.y + (exact.y - pose.y) * k, w: pose.w + (exact.w - pose.w) * k, h: pose.h + (exact.h - pose.h) * k, r: pose.r + (exact.r - pose.r) * k, content: pose.content + (exact.content - pose.content) * k }; }
    const v = styleOf(home, pose);
    move.push({ offset, transform: v.transform });
    shape.push({ offset, borderRadius: v.borderRadius, '--lg-ix': v.ix, '--lg-iy': v.iy } as Keyframe);
    kids.push({ offset, transform: v.even, opacity: pose.content.toFixed(3) });
    fade.push({ offset, opacity: pose.content.toFixed(3) });
    const drop = v.droplet;
    if (drop !== wasDroplet) { flips.push([t, drop]); wasDroplet = drop; }
  }
  const opts: KeyframeAnimationOptions = { duration: T * 1000, fill: 'both', easing: 'linear' };
  panel.style.willChange = 'transform';
  const anims: Animation[] = [panel.animate(move, { ...opts, id: 'lg-drop' }), panel.animate(shape, opts)];
  if (opening) for (const r of rs) anims.push(r.el.animate(r.even ? kids : fade, opts));
  const timers: number[] = [];
  const unwatch = watchFlight();
  let over = false;
  const finish = () => {
    if (over) return; over = true;
    unwatch();
    for (const id of timers) clearTimeout(id);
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
 * Opens a window as a drop out of `origin` (what was pressed), or out of its own middle. The window must
 * carry data-liquid so the engine makes it glass; the flight waits a moment for that glass (cached after the
 * first open) so it never flies bare. Returns a stop that lands it at once.
 */
export function dropOpen(panel: HTMLElement, origin: Element | Box | null, kind: 'window' | 'menu' = 'window', opt: { motion?: DropMotion; onFly?: () => void } = {}): () => void {
  flying.get(panel)?.stop();
  const button = origin && 'hw' in origin ? origin : boxOfElement(origin as Element | null);
  // The Motion Lab's pick for this kind, when there is one, replaces the drop.
  const mk = kindOfPanel(panel, kind);
  const pick = motionPick(mk);
  if (pick) return pickedOpen(panel, pick, mk, button, opt.onFly);
  delete panel.dataset.motionKind;
  const home = homeOf(panel);
  const from = button ? droplet(button) : { x: home.x, y: home.y, hw: 22, hh: 22, r: 22 };
  const path = dropPath(from, home, opt.motion ?? (kind === 'menu' ? MENU : OPEN), true);
  for (const c of Array.from(panel.children)) for (const a of c.getAnimations()) if (a.id === 'lg-fade') a.cancel();
  const rs = riders(panel, kind);
  panel.dataset.glassDrop = 'open';
  // Placed at the droplet straight away (no frame of the full window), hidden until its glass is there.
  lift(rs);
  place(panel, home, path.at(0), rs);
  panel.style.visibility = 'hidden';
  let flight: Flight | null = null; let alive = true; let wait = 0;
  const t0 = performance.now();
  const go = () => {
    if (!alive) return;
    if (!panel.dataset.lgOn && performance.now() - t0 < 260) { wait = requestAnimationFrame(go); return; }
    panel.style.visibility = '';
    opt.onFly?.();
    if (!(origin && 'hw' in origin)) recoil(origin as Element | null, true);
    flight = run(panel, home, home, path, true, rs, () => { rest(rs); land(panel); flying.delete(panel); });
  };
  go();
  const stop = () => { alive = false; cancelAnimationFrame(wait); panel.style.visibility = ''; if (flight) flight.stop(); else { rest(rs); land(panel); } flying.delete(panel); };
  flying.set(panel, { stop });
  return stop;
}

/**
 * Closes a window as a drop: its contents fade, and the window runs back into `origin` (the button that
 * opened it) or, with none, shrinks away where it is. Resolves when it is gone (hidden) — the caller
 * unmounts it then.
 */
export function dropClose(panel: HTMLElement, origin: Element | Box | null): Promise<void> {
  flying.get(panel)?.stop();
  const button = origin && 'hw' in origin ? origin : boxOfElement(origin as Element | null);
  // Opened with a pick: closes with it too (its own close style).
  const mk = panel.dataset.motionKind as MotionKind | undefined;
  const pick = mk ? motionPick(mk) : null;
  if (pick) {
    const played = playMotion(panel, pick.def, pick.params, button, false, 1, mk === 'menu' ? { rows: menuRows(panel) } : {});
    flying.set(panel, { stop: played.stop });
    return played.done.then(() => { flying.delete(panel); });
  }
  const home = homeOf(panel);
  const to = button ? intoButton(button) : { x: home.x, y: home.y, hw: 10, hh: 10, r: 10 };
  const path = dropPath(home, to, CLOSE, false);
  // The contents only fade on the way out (their own layers, so the flight never repaints them).
  const rs = riders(panel, 'menu');
  lift(rs);
  for (const { el } of rs) el.animate([{ opacity: 1 }, { opacity: 0 }], { id: 'lg-fade', duration: 90, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' });
  panel.dataset.glassDrop = 'close';
  return new Promise<void>((resolve) => {
    place(panel, home, path.at(0), []);
    const flight = run(panel, to, home, path, false, rs, () => {
      panel.style.visibility = 'hidden';
      flying.delete(panel);
      if (!(origin && 'hw' in origin)) recoil(origin as Element | null, false);
      resolve();
    });
    flying.set(panel, flight);
  });
}

/**
 * The New trade window: out of, and back into, the New trade button — the same quick drop as every menu
 * (MENU: the bubble pops out of the button and swells into the window). Its contents still grow evenly
 * ('window' riders), so no text is squashed while it settles.
 */
export const openNewTrade = (sheet: HTMLElement, onFly?: () => void) => dropOpen(sheet, newTradeButton(), 'window', { motion: MENU, onFly });
export const closeNewTrade = (sheet: HTMLElement) => dropClose(sheet, newTradeButton());
