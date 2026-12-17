/**
 * The one drop: how every window, small window and menu opens and closes, the same everywhere. The only
 * thing that changes is where it comes from.
 *
 *   1. A round droplet of glass leaves what you pressed and travels to where the panel will sit (its
 *      centre). Quick, easing out.
 *   2. From there it swells into the panel and reaches full size at 150 ms (at the app's speed, ×1.5),
 *      overshooting a touch and settling. The settle is the bounce: small, capped in pixels, so a big
 *      window wobbles no more than a menu does.
 *   3. The contents come up as it grows and are fully there when it first reaches full size.
 *
 * Closing is the same run backwards and quicker: the contents go, it shrinks into a droplet where it sits,
 * and the droplet runs back into what opened it. Opened with nothing pressed (a key), it grows from, and
 * shrinks into, its own middle.
 *
 * Pure: where the panel is at time t (seconds). lib/glass/dropPlayer draws it with transforms only.
 */
import type { Box, Pose } from './drop';

export interface OneDropParams {
  /** The Motion Lab's speed: 1.5 is the app's own pace (full size at 150 ms). */
  speed: number;
  /** 0 settles without overshoot; 1 is the most bounce the drop allows. */
  bounce: number;
}

export const ONE_DEFAULT: OneDropParams = { speed: 1.5, bounce: 0.45 };

/** At the app's speed: when the droplet has arrived, when it starts to swell, when it is first full size (s). */
export const TRAVEL = 0.075;
export const GROW_AT = 0.04;
export const FULL_AT = 0.15;
/** The height trails the width by this much (s): the jelly. */
const AXIS_LAG = 0.012;
/** The most a panel overshoots its size, per side (px). */
export const MAX_OVERSHOOT = 14;
/** Closing, at the app's speed: contents gone, shrunk into a droplet, back in the button (s). */
export const CLOSE_FADE = 0.06;
export const CLOSE_SHRINK = 0.11;
export const CLOSE_TRAVEL_AT = 0.07;
export const CLOSE_END = 0.17;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (a: number, b: number, v: number) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
const outCubic = (u: number) => 1 - (1 - clamp(u, 0, 1)) ** 3;
const inCubic = (u: number) => clamp(u, 0, 1) ** 3;
const inOutCubic = (u: number) => { const v = clamp(u, 0, 1); return v < 0.5 ? 4 * v * v * v : 1 - (-2 * v + 2) ** 3 / 2; };

/** Time at the app's pace: 1.5 is ×1, 3 is twice as fast. */
export const timeScale = (p: OneDropParams) => clamp(p.speed, 0.25, 3) / 1.5;

/** The spring's damping ratio for a bounce: 0 → critically damped, 1 → about 10% overshoot. */
export const dampingFor = (bounce: number) => clamp(1 - 0.6 * clamp(bounce, 0, 1), 0.4, 0.999);

/**
 * The spring's stiffness so that it first reaches 1 exactly `at` seconds after it starts: the panel is full
 * size at FULL_AT whatever the bounce. Critically damped it never crosses; it then reaches 98% there.
 */
export function stiffnessFor(z: number, at: number): number {
  if (z >= 0.999) return 5.83 / at;
  const s = Math.sqrt(1 - z * z);
  return (Math.PI - Math.atan2(s, z)) / (at * s);
}

/** A damped spring from 0 to 1. */
function springAt(t: number, w: number, z: number): number {
  if (t <= 0) return 0;
  if (z >= 0.999) return 1 - Math.exp(-w * t) * (1 + w * t);
  const s = Math.sqrt(1 - z * z), wd = w * s;
  return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + (z / s) * Math.sin(wd * t));
}

/** The droplet: round, about the size of what was pressed, never tiny and never big. */
export function dropletOf(button: Box): Box {
  const d = clamp(Math.min(button.hw, button.hh) * 2 * 1.05, 22, 44);
  return { x: button.x, y: button.y, hw: d / 2, hh: d / 2, r: d / 2 };
}

/** One side's size: the spring's way from the droplet to the panel, its overshoot soft-capped in pixels. */
function sized(from: number, to: number, g: number): number {
  const s = from + (to - from) * g;
  if (g <= 1) return s;
  const over = s - to;
  return to + 2 * MAX_OVERSHOOT * Math.tanh(over / (2 * MAX_OVERSHOOT));
}

/** The panel opening, at time t (seconds). `button` is what was pressed, or null. */
export function openPose(button: Box | null, to: Box, t: number, p: OneDropParams = ONE_DEFAULT): Pose {
  const k = timeScale(p), u = t * k;
  const from = button ? dropletOf(button) : { x: to.x, y: to.y, hw: 14, hh: 14, r: 14 };
  const z = dampingFor(p.bounce), w = stiffnessFor(z, FULL_AT - GROW_AT);
  const gx = springAt(u - GROW_AT, w, z), gy = springAt(u - GROW_AT - AXIS_LAG, w, z);
  const travel = outCubic(u / TRAVEL);
  const W = Math.max(8, sized(2 * from.hw, 2 * to.hw, gx)), H = Math.max(8, sized(2 * from.hh, 2 * to.hh, gy));
  const grown = clamp(Math.min(gx, gy), 0, 1);
  const r = Math.min(W / 2, H / 2, from.r + (to.r - from.r) * grown);
  return { x: from.x + (to.x - from.x) * travel, y: from.y + (to.y - from.y) * travel, w: W, h: H, r, content: smooth(0.3, 0.92, grown) };
}

/** How long an opening runs before it is at rest (s, real time): the bounce settled within a pixel. */
export function openSeconds(p: OneDropParams = ONE_DEFAULT, to: Box = { x: 0, y: 0, hw: 500, hh: 360, r: 20 }): number {
  const k = timeScale(p), z = dampingFor(p.bounce), w = stiffnessFor(z, FULL_AT - GROW_AT);
  const big = 2 * Math.max(to.hw, to.hh);
  for (let u = FULL_AT; u < 2; u += 1 / 240) {
    const late = u - GROW_AT - AXIS_LAG;
    // Every later extreme of the spring is smaller than this envelope.
    const env = Math.exp(-z * w * late) * (z >= 0.999 ? 1 + w * late : 1 / Math.sqrt(1 - z * z));
    if (env * big < 0.5 && u >= TRAVEL) return u / k;
  }
  return 2 / k;
}

/** The panel closing, at time t (seconds): from where it sits back into `button` (or into its own middle). */
export function closePose(home: Box, button: Box | null, t: number, p: OneDropParams = ONE_DEFAULT): Pose {
  const u = t * timeScale(p);
  const d = button ? dropletOf(button) : { ...home, hw: 6, hh: 6, r: 6 };
  const shrink = inCubic(u / CLOSE_SHRINK);
  let w = 2 * home.hw + (2 * d.hw - 2 * home.hw) * shrink;
  let h = 2 * home.hh + (2 * d.hh - 2 * home.hh) * shrink;
  let x = home.x, y = home.y;
  if (button) {
    const v = inOutCubic((u - CLOSE_TRAVEL_AT) / (CLOSE_END - CLOSE_TRAVEL_AT));
    x = home.x + (button.x - home.x) * v; y = home.y + (button.y - home.y) * v;
    // Into the button, a little smaller than it: it disappears into it rather than onto it.
    const into = 1 - 0.4 * v;
    w *= into; h *= into;
  }
  const r = Math.min(w / 2, h / 2, home.r + (Math.min(w, h) / 2 - home.r) * shrink);
  return { x, y, w: Math.max(4, w), h: Math.max(4, h), r, content: 1 - smooth(0, CLOSE_FADE, u) };
}

/** How long a closing runs (s, real time). */
export const closeSeconds = (button: boolean, p: OneDropParams = ONE_DEFAULT) => (button ? CLOSE_END : CLOSE_SHRINK) / timeScale(p);
