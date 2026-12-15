/**
 * Plays lib/glass/drop on screen. The window itself is the drop: its glass is built once, for its own
 * size, by the engine (data-liquid), and the flight moves it with a transform alone — translate and scale,
 * the corner kept round by an elliptical border-radius that undoes the scale. Nothing is rebuilt and
 * nothing is swapped while it moves (a drop that re-made its maps every few frames flickered, and was
 * empty until it landed), and its contents ride inside it from the first frame.
 */
import { refractionSupported } from './client';
import { CLOSE, MENU, OPEN, boxOf, droplet, dropDone, flightSeconds, intoButton, poseAt, type Box, type DropMotion } from './drop';
import { currentTier } from './tierStore';

/** The window's glass: frosted (you read and type through it), refracting at its rim. */
export const WINDOW_GLASS = { bezel: 22, refraction: 1, frost: 7 } as const;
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

/** One frame of a flight: the pose as a transform of the window's own box. Returns its two scales. */
function place(panel: HTMLElement, home: Box, pose: ReturnType<typeof poseAt>): [number, number] {
  const sx = pose.w / (2 * home.hw), sy = pose.h / (2 * home.hh);
  const st = panel.style;
  st.transform = `translate(${(pose.x - home.x).toFixed(2)}px, ${(pose.y - home.y).toFixed(2)}px) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
  // The corner, undoing the scale so the droplet is round. A corner change repaints the window's layer, so it
  // is written only when what is on screen would otherwise be more than 0.75px off.
  const last = corners.get(panel);
  if (!last || Math.abs(last[0] * sx - pose.r) > 0.75 || Math.abs(last[1] * sy - pose.r) > 0.75) {
    const rx = pose.r / sx, ry = pose.r / sy;
    corners.set(panel, [rx, ry]);
    st.borderRadius = `${rx.toFixed(1)}px / ${ry.toFixed(1)}px`;
  }
  st.setProperty('--lg-ix', (1 / sx).toFixed(3));
  st.setProperty('--lg-iy', (1 / sy).toFixed(3));
  // Clear while it is a droplet, a window's tint once it is window-sized (eased by globals.css).
  const droplet = Math.max(pose.w, pose.h) < 180;
  if (droplet !== ('droplet' in panel.dataset)) { if (droplet) panel.dataset.droplet = ''; else delete panel.dataset.droplet; }
  return [sx, sy];
}
const corners = new WeakMap<HTMLElement, [number, number]>();

/*
  The contents ride on their own layers in flight, so fading them and the corner changing never repaint
  them (a repaint of a whole form, every frame, is what made a flight stutter). Only in flight: opacity
  on a layer cuts any glass inside it off from what it refracts, so it is all cleared when the window rests.
*/
function lift(rs: Rider[]) { for (const r of rs) r.el.style.willChange = r.even ? 'opacity, transform' : 'opacity'; }
function rest(rs: Rider[]) { for (const r of rs) { const st = r.el.style; st.opacity = ''; st.willChange = ''; if (r.even) { st.transform = ''; st.transformOrigin = ''; } } }
/** The contents at a moment: how far up they are, and scaled to even out the glass's two scales. */
function ride(rs: Rider[], content: number | null, [sx, sy]: [number, number]) {
  const o = content === null ? null : content.toFixed(3);
  const u = Math.min(sx, sy);
  const even = `scale(${(u / sx).toFixed(4)}, ${(u / sy).toFixed(4)})`;
  for (const r of rs) { if (o !== null) r.el.style.opacity = o; if (r.even) r.el.style.transform = even; }
}

function land(panel: HTMLElement) {
  corners.delete(panel);
  delete panel.dataset.droplet;
  const st = panel.style;
  st.removeProperty('--lg-ix'); st.removeProperty('--lg-iy');
  st.transform = ''; st.borderRadius = ''; st.transformOrigin = ''; st.willChange = '';
  delete panel.dataset.glassDrop;
}

function run(panel: HTMLElement, from: Box, to: Box, home: Box, motion: DropMotion, opening: boolean, onFrame: (content: number, scales: [number, number]) => void, onEnd: () => void): Flight {
  let raf = 0; let over = false; let start = -1;
  // Timed by the frames' own clock (the first frame is t = 0), so every pose lands on the frame it is drawn in.
  const frame = (now: number) => {
    if (start < 0) start = now;
    const t = (now - start) / 1000;
    const pose = poseAt(from, to, t, motion, opening);
    onFrame(pose.content, place(panel, home, pose));
    if (dropDone(t, motion)) { finish(); return; }
    raf = requestAnimationFrame(frame);
  };
  const finish = () => { if (over) return; over = true; cancelAnimationFrame(raf); onEnd(); };
  panel.style.transformOrigin = '50% 50%';
  panel.style.willChange = 'transform';
  const p0 = poseAt(from, to, 0, motion, opening);
  onFrame(p0.content, place(panel, home, p0));
  raf = requestAnimationFrame(frame);
  return { stop: finish };
}

/**
 * Opens a window as a drop out of `origin` (what was pressed), or out of its own middle. The window must
 * carry data-liquid so the engine makes it glass; the flight waits a moment for that glass (cached after the
 * first open) so it never flies bare. Returns a stop that lands it at once.
 */
export function dropOpen(panel: HTMLElement, origin: Element | Box | null, kind: 'window' | 'menu' = 'window'): () => void {
  flying.get(panel)?.stop();
  const home = homeOf(panel);
  const button = origin && 'hw' in origin ? origin : boxOfElement(origin as Element | null);
  const from = button ? droplet(button) : { x: home.x, y: home.y, hw: 22, hh: 22, r: 22 };
  const motion = kind === 'menu' ? MENU : OPEN;
  for (const c of Array.from(panel.children)) for (const a of c.getAnimations()) if (a.id === 'lg-fade') a.cancel();
  const rs = riders(panel, kind);
  panel.dataset.glassDrop = 'open';
  // Placed at the droplet straight away (no frame of the full window), hidden until its glass is there.
  lift(rs);
  ride(rs, 0, place(panel, home, poseAt(from, home, 0, motion)));
  panel.style.visibility = 'hidden';
  let flight: Flight | null = null; let alive = true; let wait = 0;
  const t0 = performance.now();
  const go = () => {
    if (!alive) return;
    if (!panel.dataset.lgOn && performance.now() - t0 < 260) { wait = requestAnimationFrame(go); return; }
    panel.style.visibility = '';
    if (!(origin && 'hw' in origin)) recoil(origin as Element | null, true);
    flight = run(panel, from, home, home, motion, true,
      (c, scales) => ride(rs, c, scales),
      () => { rest(rs); land(panel); flying.delete(panel); });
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
  const home = homeOf(panel);
  const button = origin && 'hw' in origin ? origin : boxOfElement(origin as Element | null);
  const to = button ? intoButton(button) : { x: home.x, y: home.y, hw: 10, hh: 10, r: 10 };
  // The contents only fade on the way out (their own layers, so the flight never repaints them).
  const rs = riders(panel, 'menu');
  lift(rs);
  for (const { el } of rs) el.animate([{ opacity: 1 }, { opacity: 0 }], { id: 'lg-fade', duration: 90, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' });
  panel.dataset.glassDrop = 'close';
  return new Promise<void>((resolve) => {
    const flight = run(panel, home, to, home, CLOSE, false, () => {}, () => {
      panel.style.visibility = 'hidden';
      flying.delete(panel);
      if (!(origin && 'hw' in origin)) recoil(origin as Element | null, false);
      resolve();
    });
    flying.set(panel, flight);
  });
}

/** The New trade window: out of, and back into, the New trade button. */
export const openNewTrade = (sheet: HTMLElement) => dropOpen(sheet, newTradeButton());
export const closeNewTrade = (sheet: HTMLElement) => dropClose(sheet, newTradeButton());
