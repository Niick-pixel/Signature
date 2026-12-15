/**
 * A window opening as a drop of liquid glass (docs/liquid-glass.md). The window itself flies: from the
 * button that opened it, a small round droplet swells out of the button, separates, and travels to the
 * window's place while it grows into the window — overshooting a little and settling with a wobble, its two
 * axes a beat apart like a jelly, stretched along the way it is moving. Its contents are in it from the
 * first frame and come up as it grows. Closing runs the other way, without the overshoot, back into the
 * button. Pure: where the window is at time t (seconds). lib/glass/dropPlayer draws it, with transforms only.
 */
import { settled, spring } from './spring';

/** A rounded box by its centre, half-width, half-height and corner radius. */
export interface Box { x: number; y: number; hw: number; hh: number; r: number }

export interface DropMotion {
  /** The growth spring (angular frequency, damping ratio). */
  stiffness: number;
  damping: number;
  /** How long the droplet buds out of the button before it leaves (s). */
  detach: number;
  /** When the droplet starts growing into the window (s): after it has left, so it travels small. */
  growDelay: number;
  /** How far the height trails the width (s): the jelly. */
  axisLag: number;
  /** The travel spring. */
  travel: number;
  travelDamping: number;
}

/**
 * Opening a window, in three beats you can follow: a small droplet buds out of the button (~0.25 s), lets go
 * and travels while still small, then swells into the window with one soft overshoot — open at ~1.2 s,
 * at rest by ~2 s. Unhurried on purpose: a window is a place you go to, and the eye should see where from.
 */
// 1.7× the 3.4.259 pace (open in ~0.64 s, at rest by ~1.55 s): the same shape, quicker — at three times the
// original it read as slow once it ran at a real frame rate.
export const OPEN: DropMotion = { stiffness: 8.16, damping: 0.68, detach: 0.14, growDelay: 0.25, axisLag: 0.04, travel: 8.84, travelDamping: 0.86 };
/** A menu: the same liquid, far quicker — "the bubble simply pops open" right where you pressed. */
export const MENU: DropMotion = { stiffness: 24, damping: 0.7, detach: 0.03, growDelay: 0.03, axisLag: 0.015, travel: 28, travelDamping: 0.86 };
/** Closing: critically damped, so it never bounces back out of the button. */
export const CLOSE: DropMotion = { stiffness: 15, damping: 1, detach: 0, growDelay: 0, axisLag: 0.02, travel: 15, travelDamping: 1 };

/** The window at a moment: centre, visible size, corner, and how far its contents are up (0..1). */
export interface Pose { x: number; y: number; w: number; h: number; r: number; content: number }

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (a: number, b: number, v: number) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };

/** The droplet a window starts from: round, about the button's height, at the button's centre. */
export function droplet(button: Box): Box {
  const d = clamp(Math.min(button.hw, button.hh) * 2 * 1.1, 24, 56);
  return { x: button.x, y: button.y, hw: d / 2, hh: d / 2, r: d / 2 };
}

/** Where a closing window ends: the button, a little smaller, so it disappears into it rather than onto it. */
export function intoButton(b: Box): Box {
  const d = Math.min(b.hw, b.hh) * 2 * 0.62;
  return { x: b.x, y: b.y, hw: d / 2, hh: d / 2, r: d / 2 };
}

/** How far along the travel is at t (0..1, overshooting a touch). */
function travelAt(t: number, m: DropMotion) { return spring(t - m.detach, m.travel, m.travelDamping); }

/**
 * The pose at time t, from `from` to `to`. `opening` decides the contents: they rise as the window grows,
 * and are already gone (the player faded them) on the way back.
 */
export function poseAt(from: Box, to: Box, t: number, m: DropMotion = OPEN, opening = true): Pose {
  const gx = spring(t - m.growDelay, m.stiffness, m.damping);
  const gy = spring(t - m.growDelay - m.axisLag, m.stiffness * 0.94, m.damping * 0.9);
  const p = travelAt(t, m);
  // The bud: an opening droplet comes out of the button from a third of its size, with a little swell.
  const bud = opening && m.detach > 0.1 ? 0.35 + 0.65 * spring(t, 16, 0.55) : 1;
  let w = Math.max(8, 2 * (from.hw * bud + (to.hw - from.hw * bud) * gx));
  let h = Math.max(8, 2 * (from.hh * bud + (to.hh - from.hh * bud) * gy));
  // Stretched along the way it moves, squeezed across it (the volume stays), by how fast it is going — while
  // it is small: a droplet is all surface tension and gives; a window-sized drop is heavy and keeps its shape.
  const dt = 1 / 240;
  const dp = (travelAt(t + dt, m) - travelAt(t - dt, m)) / (2 * dt);
  const vx = (to.x - from.x) * dp, vy = (to.y - from.y) * dp;
  const speed = Math.hypot(vx, vy);
  if (speed > 1) {
    const k = Math.min(0.2, speed / 7000) * clamp((260 - Math.max(w, h)) / 200, 0, 1);
    const ux = Math.abs(vx) / speed, uy = Math.abs(vy) / speed;
    w *= 1 + k * (ux - 0.5 * uy);
    h *= 1 + k * (uy - 0.5 * ux);
  }
  const grown = clamp(Math.min(gx, gy), 0, 1);
  const r = Math.min(w / 2, h / 2, from.r * bud + (to.r - from.r * bud) * grown);
  // The contents rise as it grows — a beat after the growth starts, up before it reaches full size — and never
  // faster than over 200 ms (a quick menu would pop them in).
  const lead = 0.6 / m.stiffness, rise = Math.max(0.2, 2.2 / m.stiffness);
  const content = opening ? smooth(0, 1, (t - m.growDelay - lead) / rise) : 0;
  return { x: from.x + (to.x - from.x) * p, y: from.y + (to.y - from.y) * p, w, h, r, content };
}

/** Whether the flight has come to rest (size and travel), or has run long enough that it should stop anyway. */
export const LONGEST = 3.2;
export function dropDone(t: number, m: DropMotion = OPEN): boolean {
  return t > LONGEST || (
    settled(t - m.growDelay, m.stiffness, m.damping, 0.004)
    && settled(t - m.growDelay - m.axisLag, m.stiffness * 0.94, m.damping * 0.9, 0.004)
    && settled(t - m.detach, m.travel, m.travelDamping, 0.004)
  );
}

/** How long a flight takes to rest, in seconds (a dialog stays mounted this long as it closes). */
export function flightSeconds(m: DropMotion): number {
  for (let t = 0; t < LONGEST; t += 1 / 120) if (dropDone(t, m)) return t;
  return LONGEST;
}

/** When the window first reaches (within 2%) its full size: "open", as the eye reads it. */
export function openSeconds(from: Box, to: Box, m: DropMotion = OPEN): number {
  for (let t = 0; t < LONGEST; t += 1 / 240) { const p = poseAt(from, to, t, m); if (p.w >= to.hw * 2 * 0.98 && p.h >= to.hh * 2 * 0.98) return t; }
  return LONGEST;
}

/** A box from a rectangle on screen. */
export function boxOf(r: { left: number; top: number; width: number; height: number }, radius: number): Box {
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, hw: r.width / 2, hh: r.height / 2, r: Math.min(radius, r.width / 2, r.height / 2) };
}

/*
  The New trade window grows out of its button's corner instead (docs/liquid-glass.md): one shape, pinned at
  the corner of the window nearest the button, from the button's own size to the whole window — smallest to
  biggest, no droplet, no travel. Quick out, gentle in; the contents come up over the middle of it. Closing
  runs it back into the button, quicker. Pure: where it is at time t.
*/
export const GROW_OPEN_S = 0.42;
export const GROW_CLOSE_S = 0.24;

export function growPose(button: Box, win: Box, t: number, opening: boolean): Pose {
  const T = opening ? GROW_OPEN_S : GROW_CLOSE_S;
  const p = clamp(t / T, 0, 1);
  // How grown it is: opening, a quart out (most of the size early, a soft landing); closing, a cubic in.
  const e = opening ? 1 - (1 - p) ** 4 : 1 - p ** 3;
  const right = button.x > win.x, top = button.y < win.y;
  const lerp = (a: number, b: number) => a + (b - a) * e;
  const w = lerp(button.hw * 2, win.hw * 2), h = lerp(button.hh * 2, win.hh * 2);
  const edgeX = right ? lerp(button.x + button.hw, win.x + win.hw) : lerp(button.x - button.hw, win.x - win.hw);
  const edgeY = top ? lerp(button.y - button.hh, win.y - win.hh) : lerp(button.y + button.hh, win.y + win.hh);
  return {
    x: right ? edgeX - w / 2 : edgeX + w / 2,
    y: top ? edgeY + h / 2 : edgeY - h / 2,
    w, h,
    r: lerp(button.r, win.r),
    content: opening ? smooth(0.22, 0.7, p) : 1 - smooth(0, 0.4, p),
  };
}
