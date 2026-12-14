/**
 * A window opening as a drop of liquid glass (docs/liquid-glass.md, Phase 2): from the button that
 * opened it, a small round drop springs into the window's size and place, overshooting a little and
 * settling, the way a liquid surface does; closing runs the other way, without the overshoot, into
 * the button. Pure: where the drop is at time t (seconds). lib/glass/dropPlayer draws it.
 */
import { settled, spring } from './spring';

/** A rounded box by its centre, half-width, half-height and corner radius. */
export interface Box { x: number; y: number; hw: number; hh: number; r: number }

export interface DropMotion { stiffness: number; damping: number; lag: number }

/** Opening: lively, one visible overshoot; the height trails the width a touch, like a drop stretching. */
export const OPEN: DropMotion = { stiffness: 10, damping: 0.5, lag: 0.05 };
/** A menu: the same liquid overshoot, about three times as quick — a menu is waited on. */
export const MENU: DropMotion = { stiffness: 30, damping: 0.62, lag: 0.02 };
/** Closing: quick and critically damped, so it never bounces back out of the button. */
export const CLOSE: DropMotion = { stiffness: 18, damping: 1, lag: 0.02 };

/** The box at time t, from `from` to `to`. Never smaller than a 6px drop, never inside-out. */
export function dropAt(from: Box, to: Box, t: number, m: DropMotion = OPEN): Box {
  const px = spring(t, m.stiffness, m.damping);
  const py = spring(t - m.lag, m.stiffness * 0.92, m.damping * 0.86);
  const hw = Math.max(6, from.hw + (to.hw - from.hw) * px);
  const hh = Math.max(6, from.hh + (to.hh - from.hh) * py);
  // The corner follows the width but never overshoots: a drop is round, then a window's corner.
  const k = Math.max(0, Math.min(1, px));
  const r = Math.min(hw, hh, from.r + (to.r - from.r) * k);
  return { x: from.x + (to.x - from.x) * px, y: from.y + (to.y - from.y) * py, hw, hh, r };
}

/** Whether the drop has come to rest (both axes), or has run long enough that it should stop anyway. */
export function dropDone(t: number, m: DropMotion = OPEN): boolean {
  return t > 1.6 || (settled(t - m.lag, m.stiffness * 0.92, m.damping * 0.86, 0.004) && settled(t, m.stiffness, m.damping, 0.004));
}

/** A box from a rectangle on screen; `clipBottom` stops a window taller than the screen just below it. */
export function boxOf(r: { left: number; top: number; width: number; height: number }, radius: number, clipBottom = Infinity): Box {
  const bottom = Math.min(r.top + r.height, clipBottom);
  const h = Math.max(0, bottom - r.top);
  return { x: r.left + r.width / 2, y: r.top + h / 2, hw: r.width / 2, hh: h / 2, r: Math.min(radius, r.width / 2, h / 2) };
}

/** Where a closing drop ends: the button, a little smaller, so it disappears into it rather than onto it. */
export function intoButton(b: Box): Box {
  return { x: b.x, y: b.y, hw: b.hw * 0.62, hh: b.hh * 0.62, r: Math.min(b.hw, b.hh) * 0.62 };
}
