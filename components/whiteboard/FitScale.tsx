'use client';

import { useEffect, useRef, type ReactNode } from 'react';

const MOST = 1.3;
/** A trade that needs only a little more room than there is gets it by being drawn slightly smaller, rather than by scrolling. */
const LEAST = 0.9;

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
    const fit = () => {
      if (!el.clientHeight) return;
      let lo = 1, hi = MOST;
      if (window.innerWidth < 1280) hi = 1;
      else if (!fits(1)) lo = hi = fits(LEAST) ? LEAST : 1;
      else if (fits(MOST)) lo = MOST;
      else for (let i = 0; i < 5; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
      inner.style.zoom = String(lo);
      el.dataset.fitScale = lo.toFixed(2);
    };
    const later = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fit); };
    fit();
    const ro = new ResizeObserver(later);
    ro.observe(el); ro.observe(inner);
    // What arrives later (the charts, the history, the plan) can need more room without changing the outer box.
    const mo = new MutationObserver(later);
    mo.observe(inner, { childList: true, subtree: true, characterData: true });
    inner.addEventListener('load', later, true);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); mo.disconnect(); inner.removeEventListener('load', later, true); };
  }, []);
  return <div ref={box} className={className} {...rest}>{children}</div>;
}
