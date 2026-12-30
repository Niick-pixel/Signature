'use client';

import { useEffect } from 'react';
import { dropPill, holdPill, liftPill, movePill } from '@/lib/glass/pill';

/** A press this long without moving takes hold of the pill, as it does on a phone. Shorter is a click. */
const HOLD_MS = 220;
/** So does moving this far. */
const PULL_PX = 5;
const OPTION = 'a, button';
/** Only where one is picked: in a row of several (FilterPill) each has its own, and none of them travels. */
const PILL = "[data-pill][data-lg-sel]:not([data-pill='switch'])";
const seen = (o: HTMLElement) => o.offsetWidth > 0;

const still = () => document.documentElement.dataset.reduceMotion === 'true';
const between = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The one choice an element of a row holds, or none. */
const optionIn = (el: Element): HTMLElement | null => {
  if (el.matches(OPTION)) return el as HTMLElement;
  const all = el.querySelectorAll<HTMLElement>(OPTION);
  return all.length === 1 ? all[0] : null;
};
/** Two choices of one row are built alike; an action that happens to stand beside them is not. */
const alike = (a: HTMLElement, b: HTMLElement) => {
  if (a === b) return true;
  if (a.tagName !== b.tagName) return false;
  const x = [...a.classList], y = new Set(b.classList);
  return !x.length || x.filter((c) => y.has(c)).length >= Math.max(x.length, y.size) * 0.6;
};

interface Row { options: HTMLElement[]; own: HTMLElement; pill: HTMLElement }

/** The row of choices a pressed one belongs to, if exactly one glass pill marks what is picked in it. */
function rowOf(pressed: HTMLElement): Row | null {
  const whole = pressed.closest<HTMLElement>('[data-drag-options]');
  if (whole) {
    const options = [...whole.querySelectorAll<HTMLElement>(whole.dataset.dragOptions!)].filter(seen);
    const pill = whole.querySelector<HTMLElement>(PILL), own = pill && options.find((o) => o.contains(pill));
    return pill && own && options.includes(pressed) ? { options, own, pill } : null;
  }
  let slot: Element = pressed;
  for (let i = 0; i < 4 && slot.parentElement; i++, slot = slot.parentElement) {
    const options = [pressed];
    for (const way of ['previousElementSibling', 'nextElementSibling'] as const) {
      // As far as the choices run: a line between two groups ends both.
      for (let el = slot[way]; el; el = el[way]) { const o = optionIn(el); if (!o) break; if (!alike(o, pressed)) break; if (seen(o)) options.push(o); }
    }
    if (options.length < 2) continue;
    const inside = options.flatMap((o) => [...o.querySelectorAll<HTMLElement>(PILL)].map((pill) => ({ pill, own: o })));
    if (inside.length === 1) return { options, ...inside[0] };
    if (inside.length) return null;
    // A pill of the row's own, under its choices (Segmented).
    const loose = [...slot.parentElement!.children].filter((c) => c.matches(PILL)) as HTMLElement[];
    const own = options.find((o) => o.matches("[aria-pressed='true'], [aria-checked='true'], [aria-selected='true'], [aria-current='page']"));
    return loose.length === 1 && own ? { options, own, pill: loose[0] } : null;
  }
  return null;
}

/**
 * The glass, taken in hand, wherever one pill marks the choice (the tabs, every strip, every row of answers): hold a choice, or pull,
 * and the pill comes to the pointer as a clear lens, follows it along the row, drawn long by its own speed, and lands on the one it is let
 * go over, which is picked by the same click as ever. Let go where it began, or Escape, and it goes home. One listener for the whole app.
 */
export function HoldDrag() {
  useEffect(() => {
    let press: null | { id: number; x0: number; y0: number; x: number; y: number; timer: number; row: Row } = null;
    let held: null | (Row & { home: DOMRect; lo: DOMPoint; hi: DOMPoint; x: number; y: number; vx: number; vy: number; goalX: number; goalY: number; target: HTMLElement; far: boolean }) = null;
    let frame = 0, last = 0, swallow = false;
    /** The button is still down on a row's choice, even once Escape has sent the glass home. */
    let pressing = false;
    const root = document.documentElement;

    const paint = () => {
      const d = held; if (!d) return;
      const calm = still(), pull = (v: number) => (calm ? 0 : Math.min(0.2, Math.abs(v) / 5200)), up = calm ? 1 : 1 + Math.min(0.07, 7 / d.home.width);
      const px = pull(d.vx), py = pull(d.vy), sx = up * (1 + px - py * 0.5), sy = up * (1 + py - px * 0.5);
      // Its origin is its top left (the slide's): grown about the middle by hand.
      d.pill.style.transform = `translate(${(d.x - (d.home.width * (sx - 1)) / 2).toFixed(2)}px, ${(d.y - (d.home.height * (sy - 1)) / 2).toFixed(2)}px) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
    };
    const tick = (now: number) => {
      const d = held; if (!d) { frame = 0; return; }
      if (!d.pill.isConnected) { stop(false); return; }
      const dt = Math.min(0.032, (now - last) / 1000 || 0.016); last = now;
      if (still()) { d.x = d.goalX; d.y = d.goalY; } else for (let i = 0; i < 4; i++) {
        d.vx += ((d.goalX - d.x) * 900 - d.vx * 52) * dt / 4; d.x += d.vx * dt / 4;
        d.vy += ((d.goalY - d.y) * 900 - d.vy * 52) * dt / 4; d.y += d.vy * dt / 4;
      }
      paint();
      frame = requestAnimationFrame(tick);
    };
    const aim = (x: number, y: number) => {
      const d = held; if (!d) return;
      d.goalX = between(x - d.home.left - d.home.width / 2, d.lo.x, d.hi.x);
      d.goalY = between(y - d.home.top - d.home.height / 2, d.lo.y, d.hi.y);
      let best = d.target, near = Infinity;
      for (const o of d.options) {
        const r = o.getBoundingClientRect(), off = Math.hypot(x - between(x, r.left, r.right), y - between(y, r.top, r.bottom));
        if (off < near && !(o as HTMLButtonElement).disabled) { near = off; best = o; }
      }
      if (best === d.target && best.dataset.underPill != null) return;
      delete d.target.dataset.underPill;
      d.target = best; best.dataset.underPill = '';
      // As if the pointer were on it: a tab gets its screen ready.
      best.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: root }));
    };
    const take = () => {
      const p = press; if (!p || held) return;
      window.clearTimeout(p.timer);
      const { pill, own, options } = p.row;
      if (!pill.isConnected || !own.isConnected) { press = null; return; }
      root.dataset.pillHeld = ''; own.dataset.pillHome = '';
      pill.getAnimations().forEach((a) => a.cancel());
      Object.assign(pill.style, { transform: 'none', transformOrigin: '0 0', transition: 'none' });
      if (pill.parentElement !== own && root.dataset.glass === 'liquid') pill.style.zIndex = '1'; // over the words it passes, to bend them
      const home = pill.getBoundingClientRect(), all = options.map((o) => o.getBoundingClientRect());
      held = { ...p.row, home, x: 0, y: 0, vx: 0, vy: 0, goalX: 0, goalY: 0, target: own, far: false,
        lo: new DOMPoint(Math.min(0, ...all.map((r) => r.left - home.left)), Math.min(0, ...all.map((r) => r.top - home.top))),
        hi: new DOMPoint(Math.max(0, ...all.map((r) => r.right - home.right)), Math.max(0, ...all.map((r) => r.bottom - home.bottom))) };
      try { own.setPointerCapture(p.id); } catch { /* let go already */ }
      holdPill(pill);
      liftPill(pill, true);
      aim(p.x, p.y);
      last = performance.now(); frame = requestAnimationFrame(tick);
    };
    const stop = (pick: boolean) => {
      if (press) window.clearTimeout(press.timer);
      const p = press, d = held;
      press = held = null;
      cancelAnimationFrame(frame); frame = 0;
      if (!d) return;
      delete root.dataset.pillHeld;
      delete d.target.dataset.underPill; delete d.own.dataset.pillHome;
      holdPill(null);
      // Pressed long on the one already picked, and not moved: that was a click (the accounts' opens its list).
      swallow = !!p && (d.far || d.target !== d.own);
      const settle = () => Object.assign(d.pill.style, { transform: '', transformOrigin: d.pill.parentElement === d.own && !d.pill.closest('[data-tab-capsule]') ? '' : '0 0', transition: '', zIndex: '' });
      if (!d.pill.isConnected) return;
      const at = { left: d.home.left + d.x, top: d.home.top + d.y, width: d.home.width, height: d.home.height };
      const home = { left: d.home.left, top: d.home.top, width: d.home.width, height: d.home.height };
      const goHome = () => {
        d.pill.style.transform = ''; d.pill.style.zIndex = ''; d.pill.style.transition = '';
        const back = movePill(d.pill, at, home);
        if (back) back.addEventListener('finish', settle); else { settle(); liftPill(d.pill, false); }
      };
      if (!pick || d.target === d.own) { goHome(); return; }
      d.pill.style.zIndex = ''; d.pill.style.transition = '';
      dropPill(d.pill, at);
      d.target.click();
      // Not taken (an answer that asks first, a screen already on its way): never left hanging between two.
      window.setTimeout(() => { if (d.pill.isConnected && d.pill.style.transform && !held) goHome(); }, 500);
    };

    const down = (e: PointerEvent) => {
      swallow = pressing = false;
      stop(false);
      if (e.button !== 0 || !e.isPrimary || e.ctrlKey || e.metaKey || e.shiftKey || !(e.target instanceof Element)) return;
      const pressed = e.target.closest<HTMLElement>(OPTION);
      if (!pressed || pressed.closest('[data-folded], [data-no-hold]')) return;
      const row = rowOf(pressed);
      if (!row) return;
      pressing = true;
      press = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, timer: window.setTimeout(take, HOLD_MS), row };
    };
    const move = (e: PointerEvent) => {
      if (!press || e.pointerId !== press.id) return;
      press.x = e.clientX; press.y = e.clientY;
      const far = Math.hypot(e.clientX - press.x0, e.clientY - press.y0) > PULL_PX;
      if (!held && far) take();
      if (held) { held.far ||= far; aim(e.clientX, e.clientY); }
    };
    const up = (e: PointerEvent) => { pressing = false; if (press && e.pointerId === press.id) stop(true); };
    const cancel = () => stop(false);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && held) { e.stopPropagation(); e.preventDefault(); stop(false); } };
    // The press that carried the pill ends in a click of its own, on whatever it began on: not one the user made.
    const click = (e: MouseEvent) => { if (swallow && e.detail > 0) { e.preventDefault(); e.stopImmediatePropagation(); } if (e.detail > 0) swallow = false; };
    // The glass is what is dragged, not the link or its picture.
    const noImage = (e: Event) => { if (pressing) e.preventDefault(); };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('blur', cancel);
    window.addEventListener('keydown', key, true);
    window.addEventListener('click', click, true);
    window.addEventListener('dragstart', noImage, true);
    return () => {
      stop(false);
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('click', click, true);
      window.removeEventListener('dragstart', noImage, true);
    };
  }, []);
  return null;
}
