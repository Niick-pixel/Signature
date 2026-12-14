/**
 * A damped spring from 0 to 1 (time in seconds): the motion of a liquid surface settling. Underdamped, so it
 * overshoots and wobbles once or twice before it rests — what makes a drop growing into a window read as
 * liquid rather than as a scale animation. stiffness is the angular frequency, damping the ratio (0..1).
 */
export function spring(t: number, stiffness = 11, damping = 0.55): number {
  if (t <= 0) return 0;
  const z = Math.min(0.999, Math.max(0.01, damping));
  const wd = stiffness * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * stiffness * t) * (Math.cos(wd * t) + (z / Math.sqrt(1 - z * z)) * Math.sin(wd * t));
}

/** Whether the spring has come to rest (within eps of 1, and staying there). */
export function settled(t: number, stiffness = 11, damping = 0.55, eps = 0.002): boolean {
  return t > 0 && Math.exp(-Math.min(0.999, Math.max(0.01, damping)) * stiffness * t) * 1.5 < eps;
}

/** Rounds to a step, so a moving shape revisits the same sizes and the map cache can serve them. */
export const quantize = (v: number, step = 2) => Math.round(v / step) * step;
