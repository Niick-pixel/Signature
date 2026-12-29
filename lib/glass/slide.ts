import { settled, spring } from './spring';

export interface Rect { left: number; top: number; width: number; height: number }


/*
  THE PILL'S MOVE, the same in every strip and choice of the app: the Study tabs' own (lib/motion, springSnappy). It goes
  as one piece on a single spring with a touch of overshoot, clear while it moves and frosted once it lands. A long way
  takes a little more time than a step to the next one, so it is seen to travel and never just appears.
*/
const GLIDE = { stiffness: Math.sqrt(520), damping: 30 / (2 * Math.sqrt(520)) };

/** The spring's pace for this move: 1 between neighbours, down to 0.6 across a whole strip. */
export function glidePace(from: Rect, to: Rect): number {
  const x = Math.abs(to.left + to.width / 2 - from.left - from.width / 2) / Math.max(1, to.width);
  const y = Math.abs(to.top + to.height / 2 - from.top - from.height / 2) / Math.max(1, to.height);
  return Math.max(0.6, Math.min(1, 1 / (1 + (Math.max(x, y) - 1) * 0.14)));
}

/** The move as keyframes of `transform` on the pill at its new place (origin: top left), for the compositor to play. */
export function glideKeyframes(from: Rect, to: Rect): { keyframes: Keyframe[]; duration: number } {
  const w = GLIDE.stiffness * glidePace(from, to), z = GLIDE.damping;
  let seconds = 0.2;
  while (!settled(seconds, w, z, 0.004) && seconds < 1.4) seconds += 1 / 60;
  const n = Math.ceil(seconds * 60);
  const keyframes: Keyframe[] = [];
  for (let i = 0; i <= n; i++) {
    const g = i === n ? 1 : spring((i / n) * seconds, w, z);
    const at = (a: number, b: number) => a + (b - a) * g;
    keyframes.push({
      offset: i / n,
      transform: `translate(${(at(from.left, to.left) - to.left).toFixed(2)}px, ${(at(from.top, to.top) - to.top).toFixed(2)}px) scale(${(at(from.width, to.width) / to.width).toFixed(4)}, ${(at(from.height, to.height) / to.height).toFixed(4)})`,
    });
  }
  return { keyframes, duration: Math.round(seconds * 1000) };
}
