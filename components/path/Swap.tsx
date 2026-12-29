'use client';

import { AnimatePresence, usePresence } from 'framer-motion';
import { useLayoutEffect, useRef } from 'react';
import { fadeParts } from '@/lib/nav';

/** Out quickly, in gently (ms): one path's words and cards go, the next one's come, and what holds them stays. */
const OUT = 140, IN = 300;

/**
 * What a strip of tabs swaps, in place: the old goes before the new comes. `k` is what was picked. The pieces fade each
 * by itself (fadeParts): a see-through parent would shut the glass of every card in it off from the page behind.
 */
export function Swap({ k, className, children }: { k: string; className?: string; children: React.ReactNode }) {
  return <AnimatePresence mode="wait" initial={false}><Body key={k} className={className}>{children}</Body></AnimatePresence>;
}

function Body({ className, children }: { className?: string; children: React.ReactNode }) {
  const el = useRef<HTMLDivElement>(null);
  const [here, gone] = usePresence();
  const first = useRef(true);
  useLayoutEffect(() => {
    const box = el.current;
    const still = !box || document.documentElement.dataset.reduceMotion === 'true';
    if (here) {
      if (!first.current || still) return;
      first.current = false;
      // Nothing is played for the page as it first opens: the tab switch brings that in (lib/nav).
      if (box.parentElement?.dataset.swapped === undefined) { if (box.parentElement) box.parentElement.dataset.swapped = ''; return; }
      const o = { duration: IN, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' as const };
      box.animate([{ transform: 'translateY(8px)' }, { transform: 'none' }], o);
      // To and from what each piece is by itself: a greyed button ends grey.
      for (const p of fadeParts(box)) p.animate([{ opacity: 0, offset: 0 }], o);
      return;
    }
    if (still) { gone(); return; }
    const o = { duration: OUT, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' as const };
    box.animate([{ transform: 'none' }, { transform: 'translateY(-4px)' }], o);
    for (const p of fadeParts(box)) p.animate([{ opacity: 0, offset: 1 }], o);
    const t = window.setTimeout(gone, OUT);
    return () => window.clearTimeout(t);
  }, [here, gone]);
  return <div ref={el} className={className}>{children}</div>;
}
