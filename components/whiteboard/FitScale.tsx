'use client';

import { useEffect, useRef, type ReactNode } from 'react';

const MOST = 1.3;
/** A trade that needs only a little more room than there is gets it by being drawn slightly smaller, rather than by scrolling. */
const LEAST = 0.9;
/** From the normal size to the most, in steps too small to see. */
const STEPS = 32;
const at = (k: number) => 1 + ((MOST - 1) * k) / STEPS;
/** The step the last trade came to; -1 is one that needed to be smaller. */
let last = 0;
/** Kept between launches for this size of window: the first trade opened would else try half a dozen sizes, each a layout of the whole window. */
const KEPT = 'signature:trade-size';
let from = '';
const windowSize = () => `${window.innerWidth}x${window.innerHeight}`;
function recall() {
  if (from === windowSize()) return;
  from = windowSize();
  try { const [size, step] = (localStorage.getItem(KEPT) ?? '').split('|'); if (size === from && Number(step) <= STEPS) last = Number(step); } catch { /* it is found again */ }
}

/**
 * Its contents as large as the window has room for, never larger than it can show without scrolling: a short trade
 * on a big screen is read at a comfortable size, a long one at the normal size. The first child is what is scaled.
 */
export function FitScale({ children, className, ...rest }: { children: ReactNode; className?: string } & Record<`data-${string}`, string>) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current, inner = el?.firstElementChild as HTMLElement | null;
    if (!el || !inner) return;
    let raf = 0;
    const fits = (z: number) => { inner.style.zoom = String(z); return el.scrollHeight <= el.clientHeight; };
    let seen = '';
    const size = () => `${el.clientWidth}|${el.clientHeight}|${inner.offsetWidth}|${inner.offsetHeight}`;
    const fit = () => {
      if (!el.clientHeight) return;
      // It slides up into place as it opens, and the slide counts as height: measured where it will come to rest, then put back.
      const slide = inner.style.transform;
      inner.style.transform = 'none';
      // The most it can be, by halves between what fits and what does not. Each try lays the whole window out again, and what arrives
      // later asks again: it starts beside the last answer, which is right nearly every time (two tries).
      let lo = -1, hi = STEPS + 1;
      if (window.innerWidth < 1280) lo = 0;
      else {
        recall();
        for (const k of [last + 1, last]) if (k > lo && k < hi) { if (fits(at(k))) lo = k; else hi = k; }
        while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (fits(at(mid))) lo = mid; else hi = mid; }
        if (last !== lo) { last = lo; try { localStorage.setItem(KEPT, `${from}|${lo}`); } catch { /* found again next time */ } }
      }
      const z = lo >= 0 ? at(lo) : fits(LEAST) ? LEAST : 1;
      inner.style.zoom = String(z);
      el.dataset.fitScale = z.toFixed(2);
      inner.style.transform = slide;
      seen = size();
    };
    const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fit); };
    fit();
    const ro = new ResizeObserver(() => { if (size() !== seen) later(); /* else it was this that resized it */ });
    ro.observe(el); ro.observe(inner);
    // What arrives later (the charts, the history, the plan) can need more room without changing the outer box.
    const mo = new MutationObserver(later);
    mo.observe(inner, { childList: true, subtree: true, characterData: true });
    inner.addEventListener('load', later, true);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); mo.disconnect(); inner.removeEventListener('load', later, true); };
  }, []);
  return <div ref={box} className={className} {...rest}>{children}</div>;
}
