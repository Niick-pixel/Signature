'use client';

import { useRef, type CSSProperties } from 'react';
import { motion, type Transition } from 'framer-motion';
import { GLASS_SCAN } from '@/components/glass/LiquidEngine';

/**
 * The pill behind the chosen tab of a strip: flat at rest, a lens only while it slides to the next one
 * (the title bar's pill does the same with its own flight, components/shell/TitleBar).
 */
export function LensPill({ id, transition, style, className = 'rounded-full', drawn }: { id: string; transition?: Transition; style?: CSSProperties; className?: string;
  /** Drawn as glass at rest (globals.css, "The chosen pill"): on the title bar in the cards' own colour, in a window lighter than it. */
  drawn?: 'bar' | 'window' }) {
  const el = useRef<HTMLSpanElement>(null);
  const lift = (up: boolean) => {
    if (!el.current) return;
    if (up) delete el.current.dataset.lgRest; else el.current.dataset.lgRest = '';
    window.dispatchEvent(new Event(GLASS_SCAN));
  };
  return (
    <motion.span ref={el} layoutId={id} data-liquid="" data-lg-sel="" data-lg-rest="" aria-hidden data-pill={drawn} className={`absolute inset-0 ${className}`}
      onLayoutAnimationStart={() => lift(true)} onLayoutAnimationComplete={() => lift(false)} transition={transition} style={style} />
  );
}
