/**
 * The button becomes the window: one shape from the first frame to the last, with no droplet in between. Position and
 * size run on the same spring, so every edge goes straight from the button's to the window's; the height trails the width
 * by a moment, as a liquid would. Closing is the same way back, quicker and without a bounce.
 *
 * Every window and menu moves this way; a small one is only quicker (PACES). Opened by a key there is no button, and it
 * grows out of its own middle from a share of its size (middleOf).
 *
 * Pure: where the panel is at time t (seconds). lib/glass/dropPlayer draws it.
 */
import type { Box, Pose } from './drop';

/** When the spring would first reach the window (s), and how soon it calms. */
export const REACH = 0.36;
const DAMPING = 0.86;
/** The height comes after the width (s). */
const TRAIL = 0.022;
/** It is at rest (s): what is left is under half a pixel on the widest screen. */
export const OPEN_FOR = 0.72;
export const CLOSE_FOR = 0.34;

/** How long each kind takes (s): to first reach its size, and to be gone. New trade and the big windows have the first. */
export interface Pace { reach: number; close: number }
export const PACES: Record<'window' | 'popover' | 'menu', Pace> = {
  window: { reach: REACH, close: CLOSE_FOR },
  popover: { reach: 0.28, close: 0.26 },
  menu: { reach: 0.22, close: 0.18 },
};
/** How long an opening with this reach runs until it rests (s). */
export const openFor = (reach: number) => OPEN_FOR * (reach / REACH);

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (a: number, b: number, v: number) => { const u = clamp((v - a) / (b - a)); return u * u * (3 - 2 * u); };
const S = Math.sqrt(1 - DAMPING * DAMPING);
const W = (Math.PI - Math.atan2(S, DAMPING)) / (REACH * S);

function spring(t: number): number {
  return 1 - Math.exp(-DAMPING * W * t) * (Math.cos(W * S * t) + (DAMPING / S) * Math.sin(W * S * t));
}
/*
  It never goes past the window, by any amount. The spring did, by half a percent, and Chromium draws a moving window once,
  at the largest size of its way: half a percent too large, then scaled down to fit, so every word in it stayed soft until
  the window was down and then snapped sharp and darker. The last twentieth is eased in, from the speed the spring has there.
*/
const EASE_FROM = 0.95;
const FROM = (() => { let a = 0, b = REACH; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (spring(m) < EASE_FROM) a = m; else b = m; } return a; })();
const RATE = (spring(FROM + 1e-5) - spring(FROM - 1e-5)) / 2e-5 / (1 - EASE_FROM);
function springAt(t: number): number {
  if (t <= 0) return 0;
  return t < FROM ? spring(t) : 1 - (1 - EASE_FROM) * Math.exp(-RATE * (t - FROM));
}
/** Away at once, down gently. */
const back = (u: number) => { const v = clamp(u); return v * v * v * (v * (6 * v - 15) + 10); };

function between(a: Box, b: Box, gx: number, gy: number, content: number): Pose {
  const w = 2 * (a.hw + (b.hw - a.hw) * gx), h = 2 * (a.hh + (b.hh - a.hh) * gy);
  const g = clamp(Math.min(gx, gy));
  return { x: a.x + (b.x - a.x) * gx, y: a.y + (b.y - a.y) * gy, w: Math.max(4, w), h: Math.max(4, h), r: Math.min(w / 2, h / 2, a.r + (b.r - a.r) * g), content };
}

export function stretchOpen(button: Box, to: Box, t: number, reach = REACH): Pose {
  const s = t * (REACH / reach), gx = springAt(s), gy = springAt(s - TRAIL);
  return between(button, to, gx, gy, smooth(0.45, 0.95, Math.min(gx, gy)));
}
export function stretchClose(home: Box, button: Box, t: number, close = CLOSE_FOR): Pose {
  const u = t / close, gx = 1 - back(u), gy = 1 - back(u * 1.06);
  return between(button, home, gx, gy, 1 - smooth(0, 0.35, u));
}
/** The share of its size a window with no button starts at. */
const SHARE = 0.6;
export const middleOf = (home: Box): Box => ({ ...home, hw: home.hw * SHARE, hh: home.hh * SHARE, r: home.r * SHARE });
/** How much of the button's own colour is still on it at a size between the two, by the side that changes most (a row can be as wide as its window). */
export function buttonLeft(button: Box, home: Box, pose: Pose) {
  const dw = home.hw - button.hw, dh = home.hh - button.hh;
  const gone = Math.abs(dw) >= Math.abs(dh) ? (pose.w / 2 - button.hw) / (dw || 1) : (pose.h / 2 - button.hh) / dh;
  return 1 - smooth(0.02, 0.3, gone);
}
