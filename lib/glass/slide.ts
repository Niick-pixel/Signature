/**
 * A highlight (the title bar's tab pill, a Segmented control's pill) moving like a drop of liquid
 * (docs/liquid-glass.md): its leading edge sets off first on a quick spring and its trailing edge follows on
 * a softer one, so it stretches across the gap, thins while stretched (its volume stays), and lands with a
 * small wobble as the back catches up. Pure: keyframes for the Web Animations API, sampled from the springs,
 * so the move runs on the compositor however busy the page is.
 */
import { settled, spring } from './spring';

export interface Rect { left: number; top: number; width: number; height: number }

/** The leading edge: quick, nearly critically damped. The trailing edge: slower, a touch of overshoot. */
export const LEAD = { stiffness: 30, damping: 0.78 };
export const TRAIL = { stiffness: 19, damping: 0.6 };
/** How much it thins across its path while stretched (0: never; 1: keeps its area exactly). */
const THIN = 0.45;

const edge = (a: number, b: number, t: number, s: { stiffness: number; damping: number }) => a + (b - a) * spring(t, s.stiffness, s.damping);

/**
 * How much more a sideways move stretches when it is short for the drop's size: between two neighbours in the top
 * capsule there is little gap to cross, and it would slide like a plain block. 1 from 1.6 widths up, at most 2.
 */
export function pullFor(from: Rect, to: Rect): number {
  const d = Math.abs(to.left + to.width / 2 - from.left - from.width / 2) / to.width;
  return d < 0.01 ? 1 : Math.min(2, Math.max(1, 1.6 / d));
}

/** The box at time t (seconds), for a move from `from` to `to`. `pull` (pullFor) holds the trailing edge back more. */
export function slideAt(from: Rect, to: Rect, t: number, pull = 1): Rect {
  // On each axis the edge on the side it is heading leads; the other trails. No move on an axis: both lead.
  const axis = (a0: number, s0: number, a1: number, s1: number) => {
    const d = a1 + s1 / 2 - (a0 + s0 / 2);
    const lo = edge(a0, a1, t, d < -0.5 ? LEAD : Math.abs(d) <= 0.5 ? LEAD : TRAIL);
    const hi = edge(a0 + s0, a1 + s1, t, d > 0.5 ? LEAD : Math.abs(d) <= 0.5 ? LEAD : TRAIL);
    return [lo, Math.max(1, hi - lo)] as const;
  };
  let [left, width] = axis(from.left, from.width, to.left, to.width);
  let [top, height] = axis(from.top, from.height, to.top, to.height);
  if (pull > 1) {
    const more = (width - (from.width + (to.width - from.width) * Math.min(1, spring(t, LEAD.stiffness, LEAD.damping)))) * (pull - 1);
    if (more > 0) { if (to.left + to.width / 2 > from.left + from.width / 2) left -= more; width += more; }
  }
  // Stretched along its path, it thins across it, about its own middle.
  const rest = (a: number, b: number) => a + (b - a) * Math.min(1, spring(t, TRAIL.stiffness, TRAIL.damping));
  const sx = width / rest(from.width, to.width), sy = height / rest(from.height, to.height);
  if (sx > 1.001 && sx >= sy) { const h = height * Math.pow(sx, -THIN); top += (height - h) / 2; height = h; }
  else if (sy > 1.001) { const w = width * Math.pow(sy, -THIN); left += (width - w) / 2; width = w; }
  return { left, top, width, height };
}

/** Whether both edges have come to rest. */
export function slideDone(t: number): boolean {
  return t > 1.4 || (settled(t, LEAD.stiffness, LEAD.damping, 0.003) && settled(t, TRAIL.stiffness, TRAIL.damping, 0.003));
}

/** How long the move takes, in seconds. */
export function slideSeconds(): number {
  for (let t = 0; t < 1.4; t += 1 / 120) if (slideDone(t)) return t;
  return 1.4;
}

/**
 * The move as keyframes of `transform` on the element at its new place (origin: top left), sampled at
 * 60 per second — linear between samples, the springs' own shape in the samples.
 */
export function slideKeyframes(from: Rect, to: Rect, pull = 1): { keyframes: Keyframe[]; duration: number } {
  const seconds = slideSeconds();
  const n = Math.max(2, Math.ceil(seconds * 60));
  const keyframes: Keyframe[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * seconds;
    const b = i === n ? to : slideAt(from, to, t, pull);
    keyframes.push({
      offset: i / n,
      transform: `translate(${(b.left - to.left).toFixed(2)}px, ${(b.top - to.top).toFixed(2)}px) scale(${(b.width / to.width).toFixed(4)}, ${(b.height / to.height).toFixed(4)})`,
    });
  }
  return { keyframes, duration: Math.round(seconds * 1000) };
}
