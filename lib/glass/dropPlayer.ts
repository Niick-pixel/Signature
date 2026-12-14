/**
 * Plays lib/glass/drop on screen: a fixed glass element above the New trade tint, a GlassSurface
 * reshaped every frame along the spring. Maps for a growing window are built at a lower resolution
 * while it moves (a frosted pane in motion needs no fine rim), and the element is always drawn at the
 * size of the maps it has, centred where the drop is, so the shape is never stretched.
 */
import { DEFAULT_PARAMS, GlassSurface, refractionSupported, resolutionFor } from './client';
import { CLOSE, MENU, OPEN, boxOf, dropAt, dropDone, intoButton, type Box, type DropMotion } from './drop';
import { quantize } from './spring';
import { currentTier } from './tierStore';

/** The window's glass: frosted (you read and type through it), refracting at its rim. Shared with the sheet. */
export const WINDOW_GLASS = { bezel: 22, refraction: 1, frost: 7 } as const;
/** How much of the raised ground tints a window, and a menu (read at a glance, over busy rows): globals.css. */
export const WINDOW_TINT = 66;
export const MENU_TINT = 86;
export const WINDOW_LIQUID = `${WINDOW_GLASS.bezel},${WINDOW_GLASS.refraction},${WINDOW_GLASS.frost}`;

/** Whether windows may open as drops here: Liquid glass, Full or Lens level, refraction supported, motion on. */
export function dropsAllowed(): boolean {
  const root = document.documentElement;
  if (root.dataset.reduceMotion === 'true' || root.dataset.glass !== 'liquid') return false;
  if (window.matchMedia('(prefers-contrast: more), (forced-colors: active), (prefers-reduced-motion: reduce)').matches) return false;
  const t = currentTier();
  return (t === 'full' || t === 'lens') && refractionSupported();
}

/** The New trade button on screen (title bar or side rail), as a drop. */
export function newTradeBox(): Box | null {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-new-trade]'))) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && el.offsetParent !== null) {
      return boxOf(r, Math.min(r.width, r.height) / 2);
    }
  }
  return null;
}

/** A window's box on screen, stopped a little below the bottom edge when it is taller than the screen. */
export function windowBox(el: HTMLElement): Box {
  const r = el.getBoundingClientRect();
  const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 22;
  return boxOf(r, radius, window.innerHeight + 48);
}

export interface Drop { finished: Promise<void>; remove(): void }

const active = new Map<HTMLElement, () => void>();

/** Runs a drop from one box to another; resolves when it rests (opening) or has gone into the button (closing). */
export function playDrop(from: Box, to: Box, opening: boolean, z = 56, open: DropMotion = OPEN, tint = WINDOW_TINT): Drop {
  const tier = currentTier();
  const el = document.createElement('div');
  el.dataset.glassDrop = opening ? 'open' : 'close';
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText = `position:fixed;left:0;top:0;z-index:${z};pointer-events:none;visibility:hidden;will-change:transform`;
  document.body.appendChild(el);
  const glass = new GlassSurface(el);
  const motion = opening ? open : CLOSE;
  const target = opening ? to : intoButton(to);
  const win = opening ? to : from; const btn = opening ? from : to;
  const windowness = (hw: number) => Math.max(0, Math.min(1, (hw - btn.hw) / Math.max(1, win.hw - btn.hw)));
  let raf = 0; let done!: () => void; let over = false;
  const finished = new Promise<void>((r) => { done = r; });
  const start = performance.now();

  const end = () => {
    if (over) return;
    over = true;
    cancelAnimationFrame(raf);
    done();
  };
  const frame = (now: number) => {
    const t = (now - start) / 1000;
    const b = dropAt(from, target, t, motion);
    const w = quantize(b.hw * 2, 4); const h = quantize(b.hh * 2, 4);
    // Clear as a drop, frosted as a window: frost and tint follow the size, ending exactly at the
    // window's own glass, so the hand-over is invisible.
    const k = windowness(b.hw);
    el.style.setProperty('--lg-tint', `color-mix(in srgb, var(--bg-raised) ${Math.round(24 + (tint - 24) * k)}%, transparent)`);
    glass.set(w, h, tier, {
      ...DEFAULT_PARAMS,
      bezel: Math.min(WINDOW_GLASS.bezel, Math.max(6, Math.min(w, h) * 0.3)),
      frost: Math.round(1 + (WINDOW_GLASS.frost - 1) * k),
      q: Math.min(0.5, resolutionFor(w, h)),
    }, undefined, quantize(b.r, 2));
    const a = glass.applied;
    if (a) {
      el.style.width = `${a.w}px`; el.style.height = `${a.h}px`;
      el.style.transform = `translate(${b.x - a.w / 2}px, ${b.y - a.h / 2}px)`;
      el.style.visibility = 'visible';
    }
    if (dropDone(t, motion)) { end(); return; }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  const remove = () => { end(); glass.dispose(); el.remove(); active.delete(el); };
  active.set(el, remove);
  return { finished, remove };
}

/** Removes every drop still on screen (a window opened again before the last one finished closing). */
export function clearDrops() {
  for (const remove of [...active.values()]) remove();
}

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

/** Any element on screen as a drop: its box, rounded by its own corner (a button, a chip, a row). */
export function boxOfElement(el: Element | null): Box | null {
  if (!(el instanceof HTMLElement) || !el.isConnected) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > window.innerHeight) return null;
  const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || Math.min(r.width, r.height) / 2;
  return boxOf(r, radius);
}

/** A small drop at the middle of a window, for a window opened by no button on screen (a key, a timer). */
export function dropAtCentre(to: Box): Box {
  return { x: to.x, y: to.y, hw: 22, hh: 22, r: 22 };
}

/**
 * Opens a window as a drop: hides it (visibility: nothing may fade glass), runs a drop from `from` to its
 * box, waits for its own glass (data-lg-on, from the engine) and then shows it, its contents rising in, and
 * lifts the drop off. `panel` should carry data-liquid so the engine makes it glass. Returns a stop.
 */
export function dropOpen(panel: HTMLElement, from: Box | null, z = 56, kind: 'window' | 'menu' = 'window'): () => void {
  clearDrops();
  const to = windowBox(panel);
  const drop = playDrop(from ?? dropAtCentre(to), to, true, z, kind === 'menu' ? MENU : OPEN, kind === 'menu' ? MENU_TINT : WINDOW_TINT);
  panel.style.visibility = 'hidden';
  let alive = true; let raf = 0;
  const show = () => {
    if (!alive) return;
    panel.style.visibility = '';
    for (const child of Array.from(panel.children)) {
      (child as HTMLElement).animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
    }
    // One frame with both drawn in the same place, then the drop goes.
    raf = requestAnimationFrame(() => drop.remove());
  };
  void drop.finished.then(() => {
    const t0 = performance.now();
    const wait = () => {
      if (!alive) return;
      if (panel.dataset.lgOn || performance.now() - t0 > 500) show();
      else raf = requestAnimationFrame(wait);
    };
    wait();
  });
  return () => { alive = false; cancelAnimationFrame(raf); panel.style.visibility = ''; drop.remove(); };
}

/**
 * Closes a window as a drop: its contents fade, it hides, and a drop runs from its box back into `to` (the
 * button that opened it) or, with none, shrinks away where it was. Resolves when the window is hidden (the
 * drop outlives it, and removes itself).
 */
export function dropClose(panel: HTMLElement, to: Box | null, z = 56, kind: 'window' | 'menu' = 'window'): Promise<void> {
  const from = windowBox(panel);
  const out = Array.from(panel.children).map((c) => (c as HTMLElement).animate([{ opacity: 1 }, { opacity: 0 }], { duration: 110, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }));
  return (out[0]?.finished ?? Promise.resolve()).then(() => {
    panel.style.visibility = 'hidden';
    const drop = playDrop(from, to ?? dropAtCentre(from), false, z, OPEN, kind === 'menu' ? MENU_TINT : WINDOW_TINT);
    void drop.finished.then(() => drop.remove());
  }, () => {});
}
