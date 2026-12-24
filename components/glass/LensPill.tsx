'use client';

import { useRef, type CSSProperties } from 'react';
import { motion, type Transition } from 'framer-motion';
import { liftPill } from '@/lib/glass/pill';

/**
 * The pill behind the chosen one of a strip: frosted at rest, a clear lens while it slides to the next one. The title
 * bar's and Segmented's do the same, on the same spring (lib/glass/pill).
 */
export function LensPill({ id, transition, style, className = 'rounded-full', drawn = 'window' }: { id: string; transition?: Transition; style?: CSSProperties; className?: string;
  /** Drawn as glass at rest (globals.css, "The chosen pill"): on the title bar in the cards' own colour, in a window lighter than it. */
  drawn?: 'bar' | 'window' }) {
  const el = useRef<HTMLSpanElement>(null);
  const lift = (up: boolean) => { if (el.current) liftPill(el.current, up); };
  return (
    <motion.span ref={el} layoutId={id} data-liquid="" data-lg-sel="" data-lg-rest="" aria-hidden data-pill={drawn} className={`absolute inset-0 ${className}`}
      onLayoutAnimationStart={() => lift(true)} onLayoutAnimationComplete={() => lift(false)} transition={transition} style={style} />
  );
}
