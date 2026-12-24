/**
 * When a flight counts as slow. The watch that used this to turn windows frosty for the rest of the session is gone:
 * the two big windows no longer have a lens to give up (lib/glass/windowPicture), and lib/glass/power judges the rest.
 */
/** A frame this long (ms) counts as slow: under ~22 fps. */
export const SLOW_FRAME = 45;
/** Slow frames in one flight before it is one. A hitch or three is not. */
export const SLOW_LIMIT = 4;

/** Pure: whether a run of frame intervals is too slow. */
export function tooSlow(intervals: number[]): boolean {
  return intervals.filter((dt) => dt > SLOW_FRAME).length >= SLOW_LIMIT;
}
