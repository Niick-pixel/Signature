import { graphicsName, readGraphics } from './graphics';

/**
 * How hard the graphics card may be worked. A real one (Settings → Appearance → Glass, "Drawn by") at the Full level is
 * given the expensive version of everything: the wallpaper at the screen's own pace and sharpness, windows that stay
 * liquid while they fly and while they scroll. Drawn by the processor, or at a lower level, the app keeps its lighter ways.
 *
 * Nothing is assumed for long: each use is timed while it happens, and one that keeps running slow goes back to the
 * lighter way until the app is next opened. The others keep theirs.
 */
export type Use = 'wallpaper' | 'scroll' | 'flight';

/** 'strong' or 'light' in here settles it by hand (the checks, a second opinion). */
export const POWER_KEY = 'signature:glass-power';
const EASED_KEY = 'signature:glass-eased';
/** Slow runs in a row before a use goes back to the lighter way. */
const STRIKES = 3;

let card: boolean | null = null;
function strongCard(): boolean {
  if (card != null) return card;
  try { const by = localStorage.getItem(POWER_KEY); if (by) return (card = by === 'strong'); } catch { /* storage blocked */ }
  const raw = readGraphics();
  return (card = !!raw && !graphicsName(raw).soft);
}

const eased = new Set<Use>();
const strikes: Record<Use, number> = { wallpaper: 0, scroll: 0, flight: 0 };
let read = false;

/** Whether this machine carries the expensive version of `use` right now. */
export function carries(use: Use): boolean {
  if (typeof document === 'undefined' || document.documentElement.dataset.glassTier !== 'full') return false;
  if (!read) { read = true; try { for (const u of JSON.parse(sessionStorage.getItem(EASED_KEY) ?? '[]')) eased.add(u); } catch { /* storage blocked */ } }
  return strongCard() && !eased.has(use);
}

/** Whether this is such a machine at all, eased off or not: for what costs nothing more on it, like the way a window moves. */
export const strongHere = () => typeof document !== 'undefined' && document.documentElement.dataset.glassTier === 'full' && strongCard();

/** Pure: whether a run of frame times (ms) was too slow. Short runs say nothing. */
export function ranSlow(frames: number[]): boolean {
  if (frames.length < 12) return false;
  const sorted = [...frames].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] > 21 || frames.filter((f) => f > 40).length > frames.length * 0.2;
}

/** A finished run of one use: three slow ones in a row and it eases off. Returns whether it just did. */
export function report(use: Use, frames: number[]): boolean {
  if (frames.length < 12) return false;
  strikes[use] = ranSlow(frames) ? strikes[use] + 1 : 0;
  if (strikes[use] < STRIKES || eased.has(use)) return false;
  eased.add(use);
  try { sessionStorage.setItem(EASED_KEY, JSON.stringify([...eased])); } catch { /* storage blocked */ }
  mark();
  return true;
}

/** Times frames until the function it returns is called. The first moments are the page's own work, not the glass. */
export function timeRun(use: Use, skip = 0): () => void {
  const frames: number[] = [];
  const t0 = performance.now(); let last = t0;
  let raf = requestAnimationFrame(function tick(t) { if (last - t0 > skip) frames.push(t - last); last = t; raf = requestAnimationFrame(tick); });
  return () => {
    cancelAnimationFrame(raf);
    // So slow that there are hardly any frames to judge by: that is the worst run there is, not one that says nothing.
    const took = last - t0 - skip;
    report(use, frames.length && frames.length < 12 && took > 400 ? Array.from({ length: 12 }, () => took / frames.length) : frames);
  };
}

/** For the stylesheet: html[data-power="flight scroll wallpaper"]. */
export function mark() {
  const list = (['flight', 'scroll', 'wallpaper'] as const).filter(carries);
  if (list.length) document.documentElement.dataset.power = list.join(' '); else delete document.documentElement.dataset.power;
}
