/**
 * Watches the frame rate while a window or menu is in flight.
 *
 * Since the one drop (lib/glass/oneDrop) every flight is frosted glass and bends only once it lands
 * (globals.css), so data-fly-frost no longer changes what a flight looks like. The watch is kept as a
 * measure: if four flights run slow (the first opens are slow anyway, loading their code), the root gets
 * data-fly-frost for the session. It is never stored in the journal.
 */
const KEY = 'signature:fly-frost';
/** A frame this long (ms) counts as slow: under ~22 fps. */
export const SLOW_FRAME = 45;
/** Slow frames in one flight before it gives up the bend. */
export const SLOW_LIMIT = 4;
/** Slow flights before the bend is given up for the session. */
export const SLOW_FLIGHTS = 4;
/** The opening frames are skipped: the main thread is busy mounting what is flying, not drawing glass. */
const SETTLE_MS = 120;

let active = 0;
let raf = 0;
let last = 0;
let start = 0;
let slow = 0;
let slowFlights = 0;
let counted = false;

/** Pure part, for tests: whether a run of frame intervals is too slow to keep the bend. */
export function tooSlow(intervals: number[]): boolean {
  return intervals.filter((dt) => dt > SLOW_FRAME).length >= SLOW_LIMIT;
}

function root(): HTMLElement | null { return typeof document === 'undefined' ? null : document.documentElement; }

export function flyFrosted(): boolean { return !!root()?.dataset.flyFrost; }

/** Restores the fallback chosen earlier in this session. */
export function initFlyFrost() {
  try { if (sessionStorage.getItem(KEY)) root()!.dataset.flyFrost = '1'; } catch { /* storage blocked */ }
}

function giveUp() {
  const r = root();
  if (!r) return;
  r.dataset.flyFrost = '1';
  try { sessionStorage.setItem(KEY, '1'); } catch { /* storage blocked */ }
}

/** Starts watching one flight; returns its end. Overlapping flights share one watch. */
export function watchFlight(): () => void {
  const r = root();
  if (!r || r.dataset.flyFrost || r.dataset.glassTier !== 'full' || typeof requestAnimationFrame === 'undefined') return () => {};
  active++;
  if (active === 1) {
    start = last = performance.now();
    slow = 0;
    counted = false;
    const tick = (t: number) => {
      const dt = t - last;
      last = t;
      if (t - start > SETTLE_MS && dt > SLOW_FRAME && ++slow >= SLOW_LIMIT && !counted) {
        counted = true;
        if (++slowFlights >= SLOW_FLIGHTS) { giveUp(); active = 0; return; }
      }
      if (active > 0) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    active = Math.max(0, active - 1);
    if (!active) cancelAnimationFrame(raf);
  };
}
