'use client';

/**
 * Moving between screens, animated.
 *
 * The App Router swaps a page out the instant the next one arrives, so a page
 * can animate in but never out — tabs cut rather than move, and the New trade
 * window vanished on close instead of closing. The View Transitions API fixes
 * both: the browser keeps a picture of the old screen, the new one renders
 * underneath, and the two are animated against each other.
 *
 * Every internal link and every programmatic navigation goes through here:
 * <NavTransitions/> catches link clicks, and code calls navigate(). Only a
 * change of screen animates — a filter or a month (same path, new query)
 * swaps in place, because a fade on every filter click is a fade too many.
 *
 * Three shapes, all subtle, all with a little spring at the end:
 *   page    the old screen fades out quickly, the new one rises in 8px with a
 *           faint overshoot. The whiteboard only fades — it is the one screen
 *           that must never be seen to move.
 *   open    the New trade window rises and scales up from just below.
 *   close   it sinks and shrinks away as the board fades back in.
 *
 * Reduced motion (the setting or the OS) skips all of it.
 */

import { askPicture } from './glass/windowPicture';
import { EASE_BOUNCE, EASE_SOFT as EASE_OUT } from './motion';
import { JOURNAL_CHANGED, peekStale } from './freshness';
import { BOARD_NOW } from './keys';
import { closeNewTrade, dropsAllowed } from './glass/dropPlayer';
import { restCardGlass } from './glass/cardGlass';

const EASE_IN = 'cubic-bezier(0.4, 0, 1, 1)';
/** A tab switch, from the press until the new screen has come to rest: the way out, a moment to build it, the way in. */
const SWITCH_MS = 700;

/** A tab was pressed: the title bar's pill sets off for it (detail: its path). */
export const HEADING = 'signature:heading';
/** The New trade window has set off back to its button. */
export const CAPTURE_LEAVING = 'signature:capture-leaving';

/** Screens that are views of one another (components/shell/PageViews): their switch stays as it is and only the page under it changes. */
const VIEWS = [['/strategy', '/playbook'], ['/review/week', '/review', '/consistency']];
const sameViews = (a: string, b: string) => VIEWS.some((v) => v.includes(a) && v.includes(b));
const SWITCH = '[data-page-views]';

type Push = (href: string) => void;
type Kind = 'page' | 'open' | 'close';

let push: Push | null = null;
let arrive: (() => void) | null = null;
/** A tab switch waiting for its new screen, to play the entrance on it. */
let entering: string | null = null;
/** Which way it is going in the tab bar: 1 right, -1 left, 0 elsewhere. */
let enterDir = 0;
/** From one view of a screen to another. */
let between = false;
/** The old screen's way out, cancelled once the new one is in. */
let leaving: { cancel(): void } | null = null;

/** The tabs, left to right — a screen's sub-pages count as their tab. */
const TAB_ORDER = ['/dashboard', '/', '/analytics', '/calendar', '/journal', '/path', '/prop', '/study', '/replay', '/strategy'];
const tabIndex = (path: string) => {
  if (path === '/') return 1;
  // The trades behind a number on your board (/stats/trades) belong to Analytics.
  if (path.startsWith('/stats')) return TAB_ORDER.indexOf('/analytics');
  if (path === '/playbook') return TAB_ORDER.indexOf('/strategy');
  return TAB_ORDER.findIndex((t) => t !== '/' && (path === t || path.startsWith(`${t}/`)));
};
function direction(from: string, to: string): number {
  const a = tabIndex(from); const b = tabIndex(to);
  return a < 0 || b < 0 || a === b ? 0 : b > a ? 1 : -1;
}

/** What is on screen under the title bar: the board layer on the whiteboard, else the page. */
function contentOf(path: string): HTMLElement | null {
  return (path === '/'
    ? document.querySelector('[data-board-layer]')
    // The title bar is pinned in the root layout now; each page keeps a spacer under it (TitleBarSpace).
    : document.querySelector('[data-titlebar-space]')?.nextElementSibling) as HTMLElement | null;
}

/*
  What of a screen fades as it comes and goes. Never something with glass inside it: anything that is part see-through
  shuts the glass in it off from the page behind, so a toolbar went flat for the whole move and then snapped back.
  The pieces round the glass fade instead, and each glass by itself.
*/
const GLASS = '[data-strip], [data-liquid], .lg, .bar-ctl';
// A strip is a holder: its glass lies beside its buttons, so it is gone into like any other.
const WHOLE = '.lg, .bar-ctl, .lg-card, [data-track], [data-liquid]:not([data-strip])';
export function fadeParts(el: HTMLElement, keep?: string): HTMLElement[] {
  const go = (n: HTMLElement, depth: number): HTMLElement[] => {
    if (keep && n.matches(keep)) return [];
    if (keep && n.querySelector(keep)) return (Array.from(n.children) as HTMLElement[]).flatMap((c) => go(c, depth));
    if (depth > 6 || n.matches(WHOLE) || !Array.from(n.querySelectorAll(GLASS)).some((g) => !g.parentElement?.closest('.lg-card, [data-track]'))) return [n];
    return (Array.from(n.children) as HTMLElement[]).filter((c) => typeof c.animate === 'function').flatMap((c) => go(c, depth + 1));
  };
  const parts = go(el, 0);
  return parts.length > 80 && !keep ? [el] : parts;
}

/**
 * The old screen leaves the moment you click — a short slide toward where
 * you came from, fading — so the click answers at once instead of the page
 * sitting still while the next one loads.
 */
function exit(from: string, dir: number) {
  const el = contentOf(from);
  if (!el) return;
  leaving?.cancel();
  const o = { duration: 150, easing: EASE_IN, fill: 'forwards' as const };
  const out = [...(between ? [] : [el.animate([{ transform: 'none' }, { transform: dir ? `translateX(${-dir * 18}px)` : 'translateY(-4px)' }], o)]), ...fadeParts(el, between ? SWITCH : undefined).map((p) => p.animate([{ opacity: 1 }, { opacity: 0 }], o))];
  leaving = { cancel: () => { for (const x of out) x.cancel(); } };
  // If the move never lands (an error, a cancelled navigation), give the screen back.
  const mine = leaving;
  window.setTimeout(() => { if (leaving === mine) { mine.cancel(); leaving = null; } }, 4000);
}
/** The screen the New trade window was opened over. */
let underneath: string | null = null;
/** Its address after the path (?src=all): without it the screen came back with other figures. */
let underneathQuery = '';
const backUnder = () => (underneath && underneath !== '/new' ? underneath + underneathQuery : '/');

/** Whether New trade, if open, is over the whiteboard. */
export function boardUnderneath(): boolean { return underneath === '/'; }

/**
 * Leave New trade — saved, closed or Esc — back to the screen it was opened
 * over. It always went to the whiteboard, so saving from the Dashboard threw
 * you onto the board (and woke it, the lag spike) instead of where you were.
 * Opened on its own (a reload on /new), it falls back to the board.
 */
export function closeCapture(): void { navigate(backUnder()); }

/** New trade to open again once the screen underneath has arrived (navigate). */
let reopen: string | null = null;

/*
  New trade is closing: its flight back into the button, then the move underneath. A press on New trade in
  that time used to push /new again while the move was still pending — the router kept /new, the closed
  window stayed mounted and invisible, no tab was lit, and every later press was "the same screen". Now the
  press waits and reopens it once the move has landed (arrived).
*/
let sheetClosing = false;
/** New trade was asked for and its window is not there yet; Escape in that moment closes it as soon as it is. */
let sheetOpening = 0;
let closeOnOpen = false;
/** Its safety limit: one at a time, so an earlier close can never end a later one that is still in flight. */
let closingLimit = 0;

/** The board's entrance already played on the click (navigate), not on arrival. */
let enteredEarly = false;

/** Escape pressed between the click on New trade and its window: true when it was taken for that. */
export function escapeWhileOpening(): boolean {
  // A move that never lands must not keep Escape for itself.
  if (!sheetOpening || performance.now() - sheetOpening > 4000) return false;
  closeOnOpen = true;
  return true;
}

/** Wired once by <NavTransitions/> with the router. */
export function registerNavigator(p: Push) { push = p; }

/** On the way to another screen that has not come yet: a press on the one still there turns round. */
export const underway = () => entering !== null && entering !== window.location.pathname;

/** Called by <NavTransitions/> when the new path has rendered — before it is painted. */
export function arrived() {
  arrive?.(); arrive = null;
  sheetOpening = 0;
  if (closeOnOpen) {
    closeOnOpen = false;
    // After the window has mounted and started its opening: there is something to close.
    if (window.location.pathname === '/new') requestAnimationFrame(() => { if (window.location.pathname === '/new') closeCapture(); });
  }
  if (window.location.pathname !== '/new') sheetClosing = false;
  if (reopen && window.location.pathname !== '/new') { const href = reopen; reopen = null; navigate(href); return; }
  if (entering) {
    if (!enteredEarly) enter(entering, enterDir);
    entering = null; enteredEarly = false;
    // The board layer stays mounted and hides itself; let go of its exit only after the entrance has started.
    leaving?.cancel(); leaving = null;
  }
}

const still = () => document.documentElement.dataset.reduceMotion === 'true';

const pathOf = (href: string) => new URL(href, window.location.href).pathname;

function kindFor(from: string, to: string): Kind {
  if (to === '/new') return 'open';
  if (from === '/new') return 'close';
  return 'page';
}

type VT = { ready: Promise<void>; finished: Promise<void> };
type StartVT = (cb: () => Promise<void>) => VT;

/** Go to `href`, animated if it is a different screen. */
export function navigate(href: string): void {
  if (!push) { window.location.href = href; return; }
  const from = window.location.pathname;
  const to = pathOf(href);
  const start = (document as Document & { startViewTransition?: StartVT }).startViewTransition?.bind(document);
  /*
    Still on /new with no window open: a close that never got to move away. A second press on New trade was
    then "the same screen" and did nothing until a tab switch. Go back underneath, then open it again.
  */
  if (to === '/new' && sheetClosing) { reopen = href; return; }
  // A window that is mounted but closed (its root no longer takes clicks) counts as no window.
  const live = document.querySelector<HTMLElement>('[data-capture-root]');
  if (to === '/new' && from === '/new' && (!live || live.style.pointerEvents === 'none' || !document.querySelector('[data-sheet]'))) {
    reopen = href;
    push(backUnder());
    return;
  }
  // Pressed back before the other screen came: that move is off, and this one, already on its way out, comes back at once.
  if (to === from && underway()) {
    const dir = -enterDir;
    entering = null; enteredEarly = false;
    window.dispatchEvent(new CustomEvent(HEADING, { detail: to }));
    leaving?.cancel(); leaving = null;
    enter(to, dir);
    push(href);
    return;
  }
  if (to === from || !start || still()) { push(href); return; }

  // New trade opens over the current screen (components/capture/CaptureSheet
  // animates itself in), and closes by sliding away before the move.
  if (to === '/new' && from !== '/new') { void askPicture(); underneath = from; underneathQuery = window.location.search; sheetOpening = performance.now(); closeOnOpen = false; push(href); return; }
  if (from === '/new' && document.documentElement.dataset.capture !== undefined) {
    const back = underneath;
    const changed = peekStale();
    sheetClosing = true;
    // If the move never lands (an error), New trade must not stay waiting for it.
    window.clearTimeout(closingLimit);
    closingLimit = window.setTimeout(() => { sheetClosing = false; }, 4000);
    void closeSheet().then(() => {
      // Back to the screen it was opened over: nothing to enter, it never left
      // — and nothing rebuilds it, so after a save it is told to reload.
      if (to !== back) entering = to;
      push!(href);
      if (changed && to === back) window.dispatchEvent(new Event(JOURNAL_CHANGED));
    });
    return;
  }

  const kind = kindFor(from, to);
  /*
    Tab switches don't use a view transition any more. A transition freezes
    the screen, snapshots it, waits for the next page and snapshots again
    before it can animate: measured, that was ~8 dropped frames on every
    switch, even to a screen with no work to do. Now the new screen is
    shown on the very next frame and rises in on the compositor (enter).
    The New trade window keeps its transition — the sheet opening is worth it.
  */
  if (kind === 'page') {
    const dir = direction(from, to);
    window.dispatchEvent(new CustomEvent(HEADING, { detail: to }));
    entering = to; enterDir = dir; between = sameViews(from, to);
    restCardGlass(SWITCH_MS);
    exit(from, dir);
    /*
      The whiteboard is always loaded (PersistentBoard), so it does not wait
      for the router: it is shown on the click and fades in at once, and the
      page catches up behind it. Waiting for the server's answer first left
      the old screen faded out and nothing in its place for as long as that
      answer took — on a busy disk, the "lag" going to the board.
    */
    if (to === '/') {
      window.dispatchEvent(new Event(BOARD_NOW));
      if (document.querySelector('[data-board-layer]:not([data-hidden])')) { enter(to, dir); enteredEarly = true; }
    }
    push(href);
    return;
  }
  const root = document.documentElement;
  root.dataset.nav = kind;
  const t = start(() => new Promise<void>((resolve) => {
    // Resolved by arrived(); the cap keeps a slow server from freezing the
    // old picture on screen — past it the new page simply appears.
    const cap = window.setTimeout(resolve, 2500);
    arrive = () => { window.clearTimeout(cap); resolve(); };
    push!(href);
  }));
  let playing: Animation[] = [];
  t.ready.then(() => { playing = play(kind, to); }).catch(() => {});
  t.finished.finally(() => {
    delete root.dataset.nav;
    // They hold their last frame until the transition ends (fill: both) —
    // and would be kept on the document for good after it, one set per
    // navigation, if not let go here.
    for (const a of playing) a.cancel();
  });
}

/*
  The entrance for a tab switch, on the content under the title bar (which
  stays put): opacity and transform only, both on the compositor, so it
  stays smooth while the new screen finishes mounting. It slides in from
  the side it is coming from — the tab bar's order — with a little spring
  at the end, answering the exit that started on the click. (It used to
  start at 40% with no exit: too slight to read as a transition at all —
  a flash of the new tab.) Played from a layout effect, before the first
  paint, so no frame shows the page at full strength before it moves.
*/
function enter(to: string, dir = 0) {
  const board = to === '/';
  const content = contentOf(to);
  if (!content) return;
  // The whiteboard does not slide or scale: it is a canvas, never seen to move — and scaling a
  // layer of every card and chart costs a redraw per frame. Opacity alone stays on the compositor.
  if (board) { content.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: EASE_OUT }); return; }
  const o = { duration: 380, easing: EASE_BOUNCE };
  if (between) { for (const p of fadeParts(content, SWITCH)) p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: EASE_OUT }); return; }
  content.animate([{ transform: dir ? `translateX(${dir * 26}px)` : 'translateY(10px)' }, { transform: 'none' }], o);
  for (const p of fadeParts(content)) p.animate([{ opacity: 0 }, { opacity: 1 }], o);
}

/**
 * The New trade window leaving: a quick sink and fade, then the move. As glass (lib/glass/dropPlayer),
 * its contents fade, and the window runs back into the New trade button as a drop that outlives the
 * move; the tint goes by its colour, never by fading anything the glass sits in.
 */
function closeSheet(): Promise<void> {
  const root = document.querySelector<HTMLElement>('[data-capture-root]');
  if (!root) return Promise.resolve();
  // Closing: it no longer takes a click (a New trade press during the flight reaches the button), and the
  // move away happens even if an animation never reports back.
  root.style.pointerEvents = 'none';
  window.dispatchEvent(new Event(CAPTURE_LEAVING));
  const cap = new Promise<void>((r) => window.setTimeout(r, 900));
  return Promise.race([closing(root), cap]);
}
function closing(root: HTMLElement): Promise<void> {
  const sheet = root.querySelector<HTMLElement>('[data-sheet]');
  if (sheet?.dataset.lgOn && dropsAllowed()) {
    const tint = getComputedStyle(root).backgroundColor;
    return closeNewTrade(sheet).then(() => root.animate([{ backgroundColor: tint }, { backgroundColor: 'transparent' }], { duration: 200, easing: EASE_IN, fill: 'forwards' }).finished.then(() => {}, () => {}));
  }
  sheet?.animate(
    [{ transform: 'none' }, { transform: 'translateY(14px) scale(0.97)' }],
    { duration: 170, easing: EASE_IN, fill: 'forwards' });
  const fade = root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, easing: EASE_IN, fill: 'forwards' });
  return fade.finished.then(() => {}, () => {});
}

function play(kind: Kind, to: string): Animation[] {
  const root = document.documentElement;
  const out: Animation[] = [];
  const anim = (pseudo: string, frames: Keyframe[], o: KeyframeAnimationOptions) => {
    out.push(root.animate(frames, { fill: 'both', pseudoElement: pseudo, ...o }));
  };

  /*
    The old screen never fades out. It stays fully drawn underneath while the
    new one fades in over it, so at no moment is neither there. (Fading the
    old one out as the new one came in — the first version — left a beat in
    the middle where both were half-transparent and the bare background showed
    through: a flicker on every tab switch.) Holding it takes an explicit
    animation: left alone, the browser's default fades it out on its own.
  */
  const hold = (pseudo: string, duration: number) =>
    anim(pseudo, [{ opacity: 1 }, { opacity: 1 }], { duration });

  if (kind === 'page') {
    const board = to === '/';
    const duration = board ? 240 : 380;
    hold('::view-transition-old(root)', duration);
    anim('::view-transition-new(root)', board
      // The whiteboard only fades: it is the one screen never seen to move.
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
    { duration, easing: board ? EASE_OUT : EASE_BOUNCE });
  } else if (kind === 'open') {
    hold('::view-transition-old(root)', 260);
    anim('::view-transition-new(root)', [{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: EASE_OUT });
    anim('::view-transition-new(sheet)', [
      { opacity: 0, transform: 'translateY(22px) scale(0.965)' },
      { opacity: 1, transform: 'none' },
    ], { duration: 480, easing: EASE_BOUNCE });
  } else {
    anim('::view-transition-old(sheet)', [
      { opacity: 1, transform: 'none' },
      { opacity: 0, transform: 'translateY(14px) scale(0.97)' },
    ], { duration: 200, easing: EASE_IN });
    hold('::view-transition-old(root)', 280);
    anim('::view-transition-new(root)', [{ opacity: 0 }, { opacity: 1 }], { duration: 280, easing: EASE_OUT });
  }
  return out;
}
