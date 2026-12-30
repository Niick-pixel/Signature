import { glideKeyframes, type Rect } from './slide';
import { spring } from './spring';

/** Asks LiquidEngine for a new look at which elements are lenses (a pill set off, or came to rest). */
export const GLASS_SCAN = 'signature:glass-scan';

/** The pill in the user's hand (components/glass/HoldDrag): clear until it is let go, whatever slide it was taken from. */
let held: HTMLElement | null = null;
export function holdPill(el: HTMLElement | null) { held = el; }

/** Where a pill was let go, for the move that takes it on from there: the row's own pill, wherever it lies next. */
let dropped: { row: Element | null; at: Rect; when: number } | null = null;
export function dropPill(el: HTMLElement, at: Rect) { dropped = { row: el.closest('[data-tab-capsule], [data-track]'), at, when: performance.now() }; }

/** A pill is a clear lens while it moves and a drawn, frosted one at rest (LiquidEngine, atRest). */
export function liftPill(el: HTMLElement, up: boolean) {
  if (!up && el === held) return;
  if (up) delete el.dataset.lgRest; else el.dataset.lgRest = '';
  window.dispatchEvent(new Event(GLASS_SCAN));
}

/** Plays the one move (lib/glass/slide) on a pill already at its new place. The element's origin must be its top left. */
export function movePill(el: HTMLElement, from: Rect, to: Rect): Animation | null {
  const drop = dropped;
  // Nothing to play: a pill let go right where it belongs still has to land.
  const rest = () => { if (drop) liftPill(el, false); return null; };
  if (drop && performance.now() - drop.when < 1200 && drop.row?.contains(el)) {
    // Both in the window's own pixels: a move is a difference, so the row's need not be known.
    dropped = null;
    el.style.transform = '';
    const r = el.getBoundingClientRect();
    from = { left: to.left + drop.at.left - r.left, top: to.top + drop.at.top - r.top, width: drop.at.width, height: drop.at.height };
  }
  if (document.documentElement.dataset.reduceMotion === 'true' || !to.width || !to.height) return rest();
  if (Math.abs(from.left - to.left) < 0.5 && Math.abs(from.top - to.top) < 0.5 && Math.abs(from.width - to.width) < 0.5) return rest();
  liftPill(el, true);
  const { keyframes, duration } = glideKeyframes(from, to);
  const move = el.animate(keyframes, { duration, easing: 'linear', id: 'pill' });
  // Another move may have started meanwhile: only the last one to land puts it to rest.
  move.onfinish = () => { if (el.isConnected && !el.getAnimations().some((a) => a.id === 'pill' && a !== move && a.playState === 'running')) liftPill(el, false); };
  return move;
}

/** How much a switch's knob grows while it is glass. */
const SWELL = 0.42;

const drawnAt = (el: HTMLElement) => { const m = new DOMMatrix(getComputedStyle(el).transform); return { x: m.m41, s: m.a }; };

/** A switch pressed and held: the knob swells into a clear drop, and goes back if nothing came of it (origin: its centre). */
export function pressKnob(el: HTMLElement, down: boolean) {
  const root = document.documentElement.dataset;
  if (root.reduceMotion === 'true' || root.glass !== 'liquid') return;
  const { x, s } = drawnAt(el);
  if (down) liftPill(el, true);
  const move = el.animate([{ transform: `translateX(${x}px) scale(${s})` }, { transform: `scale(${down ? 1 + SWELL : 1})` }],
    { duration: down ? 170 : 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', id: 'knob', fill: 'forwards' });
  if (!down) move.onfinish = () => { if (isLast(el, move)) { move.cancel(); liftPill(el, false); } };
}

const isLast = (el: HTMLElement, move: Animation) => el.isConnected && !el.getAnimations().some((a) => a.id === 'knob' && a !== move && (a.startTime ?? Infinity) >= (move.startTime ?? 0));

/**
 * A switch's knob crossing to the other side, already at its new place: it swells into a clear drop, is pulled long by its own speed,
 * lands and frosts over. `by` is how far back it starts. On the pills' own spring (lib/glass/slide).
 */
export function moveKnob(el: HTMLElement, by: number): Animation | null {
  const root = document.documentElement.dataset;
  if (root.reduceMotion === 'true') return null;
  const swell = root.glass === 'liquid' ? SWELL : 0;
  const from = swell ? (drawnAt(el).s - 1) / SWELL : 0;
  el.getAnimations().forEach((a) => { if (a.id === 'knob') a.cancel(); });
  if (swell) liftPill(el, true);
  const seconds = 0.56, n = 34, keyframes: Keyframe[] = [];
  let last = 0;
  for (let i = 0; i <= n; i++) {
    const t = i / n, g = i === n ? 1 : spring(t * seconds, 15, 0.8);
    const drop = t < 0.3 ? from + (1 - from) * Math.sin((t / 0.3) * (Math.PI / 2)) : Math.max(0, Math.cos(((t - 0.3) / 0.62) * (Math.PI / 2)) * (t < 0.92 ? 1 : 0));
    const pull = i === n ? 0 : Math.min(0.2, Math.abs(g - last) * 1.7), s = 1 + swell * drop;
    last = g;
    keyframes.push({ offset: t, transform: `translateX(${(by * (1 - g)).toFixed(2)}px) scale(${(s * (1 + pull)).toFixed(4)}, ${(s * (1 - pull * 0.5)).toFixed(4)})` });
  }
  const move = el.animate(keyframes, { duration: seconds * 1000, easing: 'linear', id: 'knob' });
  move.onfinish = () => { if (swell && isLast(el, move)) liftPill(el, false); };
  return move;
}
