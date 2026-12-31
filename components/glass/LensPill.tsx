'use client';

import { useEffect, useId, useRef, type CSSProperties } from 'react';
import { motion, type Transition } from 'framer-motion';
import { liftPill } from '@/lib/glass/pill';

/** Longer than any slide takes (lib/motion, springSnappy). */
const LANDED_MS = 900;

/**
 * The pill behind the chosen one of a strip: frosted at rest, a clear lens while it slides to the next one. The title
 * bar's and Segmented's do the same, on the same spring (lib/glass/pill).
 */
export function LensPill({ id, transition, style, className = 'rounded-full', drawn = 'window', tone }: { id: string; transition?: Transition; style?: CSSProperties; className?: string;
  /** Drawn as glass at rest (globals.css, "The chosen pill"): on the title bar in the cards' own colour, in a window lighter than it. */
  drawn?: 'bar' | 'window';
  /** The colour a choice means something in, kept in the glass: `var(--amber)`. */
  tone?: string }) {
  const el = useRef<HTMLSpanElement>(null), own = useId();
  const timer = useRef(0);
  // A slide cut short (a page opened meanwhile, a label that changed width) never says it is over: the pill lands by itself then, or it stays clear.
  const lift = (up: boolean) => {
    window.clearTimeout(timer.current);
    if (!el.current) return;
    liftPill(el.current, up);
    if (up) timer.current = window.setTimeout(() => lift(false), LANDED_MS);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    // It slides only when another is chosen (that one's pill takes over). Never because what it lies in opens, moves or is drawn again:
    // the accounts' then went clear on the way to Home, going nowhere, and white long after the tab's.
    <motion.span ref={el} layoutId={id} layoutDependency={own} data-liquid="" data-lg-sel="" data-lg-rest="" aria-hidden data-pill={drawn} data-tone={tone ? '' : undefined} className={`absolute inset-0 ${className}`}
      onLayoutAnimationStart={() => lift(true)} onLayoutAnimationComplete={() => lift(false)} transition={transition} style={tone ? { ...style, ['--pill-tone' as string]: tone } : style} />
  );
}
