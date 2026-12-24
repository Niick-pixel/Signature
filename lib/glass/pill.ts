import { glideKeyframes, type Rect } from './slide';

/** Asks LiquidEngine for a new look at which elements are lenses (a pill set off, or came to rest). */
export const GLASS_SCAN = 'signature:glass-scan';

/** A pill is a clear lens while it moves and a drawn, frosted one at rest (LiquidEngine, atRest). */
export function liftPill(el: HTMLElement, up: boolean) {
  if (up) delete el.dataset.lgRest; else el.dataset.lgRest = '';
  window.dispatchEvent(new Event(GLASS_SCAN));
}

/** Plays the one move (lib/glass/slide) on a pill already at its new place. The element's origin must be its top left. */
export function movePill(el: HTMLElement, from: Rect, to: Rect): Animation | null {
  if (document.documentElement.dataset.reduceMotion === 'true' || !to.width || !to.height) return null;
  if (Math.abs(from.left - to.left) < 0.5 && Math.abs(from.top - to.top) < 0.5 && Math.abs(from.width - to.width) < 0.5) return null;
  liftPill(el, true);
  const { keyframes, duration } = glideKeyframes(from, to);
  const move = el.animate(keyframes, { duration, easing: 'linear', id: 'pill' });
  // Another move may have started meanwhile: only the last one to land puts it to rest.
  move.onfinish = () => { if (el.isConnected && !el.getAnimations().some((a) => a.id === 'pill' && a !== move && a.playState === 'running')) liftPill(el, false); };
  return move;
}
