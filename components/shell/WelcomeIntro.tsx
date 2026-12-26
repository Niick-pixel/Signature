'use client';

import { useEffect, useState } from 'react';
import { motion, useIsPresent } from 'framer-motion';
import { MARK_S_PATH } from './markPath';

/** The logo's own time, from its first stroke until the welcome takes over (globals.css, wi-*). */
export const INTRO_MS = 2700;

/**
 * The welcome's first moments: the mark signs itself in the theme's own colours, then the name and your line. It starts
 * in the page's first free moment, so the first stroke is not lost to Home being built behind it. A tap or Escape goes on.
 */
export function WelcomeIntro({ slogan, onDone }: { slogan: string; onDone: () => void }) {
  const [run, setRun] = useState(false);
  // Fading away, it is no longer in the way: a press goes to the welcome under it.
  const here = useIsPresent();
  useEffect(() => {
    // The page's own cover (lib/welcomeCover) has done its part once this has been drawn.
    let raf = requestAnimationFrame(() => { raf = requestAnimationFrame(() => { delete document.documentElement.dataset.welcomeDue; }); });
    const go = () => setRun(true);
    const id = window.requestIdleCallback ? window.requestIdleCallback(go, { timeout: 900 }) : window.setTimeout(go, 200);
    return () => { cancelAnimationFrame(raf); if (window.cancelIdleCallback) window.cancelIdleCallback(id); else window.clearTimeout(id); };
  }, []);
  useEffect(() => {
    if (!run) return;
    const t = window.setTimeout(onDone, INTRO_MS);
    return () => window.clearTimeout(t);
  }, [run, onDone]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onDone(); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [onDone]);
  return (
    <motion.div className="fixed inset-0 z-[96] grid place-items-center" style={{ background: 'var(--bg)', pointerEvents: here ? undefined : 'none' }} data-welcome-intro={run ? 'on' : ''} onPointerDown={onDone}
      exit={{ opacity: 0, transition: { duration: 0.55, ease: [0.4, 0, 0.2, 1] } }}>
      <motion.div className="flex flex-col items-center" exit={{ scale: 0.94, transition: { duration: 0.55, ease: [0.4, 0, 0.2, 1] } }}>
        <svg viewBox="0 0 1024 1024" className="size-[min(38vh,340px)]" role="img" aria-label="Signature">
          <rect data-wi="gap" x="150" y="458" width="724" height="118" rx="30" fill="var(--mark-gap)" />
          <g data-wi="low"><path d="M335 610V910" stroke="var(--mark-ink)" strokeWidth={36} strokeLinecap="round" /><rect x="289" y="690" width="92" height="145" rx="24" fill="var(--mark-ink)" /></g>
          <g data-wi="high"><path d="M656 125V430" stroke="var(--mark-ink)" strokeWidth={36} strokeLinecap="round" /><rect x="610" y="185" width="92" height="160" rx="24" fill="var(--mark-ink)" /></g>
          <path data-wi="pen" d={MARK_S_PATH} pathLength={1} fill="none" stroke="var(--mark-ink)" strokeWidth={9} strokeLinecap="round" />
          <path data-wi="ink" d={MARK_S_PATH} fill="var(--mark-ink)" />
        </svg>
        <div data-wi="name" className="font-serif text-[clamp(34px,4.4vh,46px)] leading-tight tracking-tight" style={{ fontFamily: 'Georgia, "Times New Roman", serif' }}>Signature</div>
        {slogan.trim() && <p data-wi="line" className="mt-2 max-w-[80vw] text-center text-[clamp(14px,1.9vh,18px)]" style={{ color: 'var(--text-dim)' }}>{slogan.trim()}</p>}
      </motion.div>
    </motion.div>
  );
}
