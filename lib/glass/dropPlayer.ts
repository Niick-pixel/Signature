/**
 * Plays lib/glass/drop on screen: a fixed glass element above the New trade tint, a GlassSurface
 * reshaped every frame along the spring. Maps for a growing window are built at a lower resolution
 * while it moves (a frosted pane in motion needs no fine rim), and the element is always drawn at the
 * size of the maps it has, centred where the drop is, so the shape is never stretched.
 */
import { DEFAULT_PARAMS, GlassSurface, refractionSupported, resolutionFor } from './client';
import { CLOSE, OPEN, boxOf, dropAt, dropDone, intoButton, type Box } from './drop';
import { quantize } from './spring';
import { currentTier } from './tierStore';

/** The window's glass: frosted (you read and type through it), refracting at its rim. Shared with the sheet. */
export const WINDOW_GLASS = { bezel: 22, refraction: 1, frost: 7 } as const;
export const WINDOW_LIQUID = `${WINDOW_GLASS.bezel},${WINDOW_GLASS.refraction},${WINDOW_GLASS.frost}`;

/** Whether windows may open as drops here: Liquid glass, Full or Lens level, refraction supported, motion on. */
export function dropsAllowed(): boolean {
  const root = document.documentElement;
  if (root.dataset.reduceMotion === 'true' || root.dataset.glass !== 'liquid') return false;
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
export function playDrop(from: Box, to: Box, opening: boolean): Drop {
  const tier = currentTier();
  const el = document.createElement('div');
  el.dataset.glassDrop = opening ? 'open' : 'close';
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText = 'position:fixed;left:0;top:0;z-index:56;pointer-events:none;visibility:hidden;will-change:transform';
  document.body.appendChild(el);
  const glass = new GlassSurface(el);
  const motion = opening ? OPEN : CLOSE;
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
    el.style.setProperty('--lg-tint', `color-mix(in srgb, var(--bg-raised) ${Math.round(24 + 42 * k)}%, transparent)`);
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
