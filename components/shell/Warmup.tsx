'use client';

import { useEffect } from 'react';
import { drawAhead } from '@/lib/glass/kitSurface';
import { warmPainter, warmPicture } from '@/lib/glass/windowPicture';
import { inTheWay, rehearse } from '@/lib/rehearse';
import { madeReady, watchPresses } from '@/lib/glass/perf';

const QUIET = 3000;
/** New trade's dry run comes sooner: whoever opens the app to log a trade presses it in the first seconds. */
const SOON = 2000, SOON_QUIET = 900;
/** How often it looks whether the window that was in its way has closed (ms), and how often a press may cut it short before it gives up. */
const LOOK = 200, TRIES = 6;

/**
 * Analytics is the heaviest screen: the first open paid for the server compiling its page and the window
 * downloading its boards and charts. A few seconds after the app opens, when nothing else is going on,
 * both are done once in the background, so the first open is as quick as the second. Nothing is shown,
 * nothing leaves the machine (it is this app's own server), and a page that is not open is never touched.
 */
export function Warmup() {
  useEffect(() => {
    let done = false, gone = false, touched = performance.now();
    // Never while you are doing something: each step waits for a few seconds without a tap, a key or a scroll, and for a free moment.
    const touch = () => { touched = performance.now(); };
    const INPUT = ['pointerdown', 'keydown', 'wheel'] as const;
    for (const e of INPUT) window.addEventListener(e, touch, { capture: true, passive: true });
    const idle = (cb: () => void, quiet = QUIET) => {
      if (gone) return;
      const left = quiet - (performance.now() - touched);
      if (left > 0) { window.setTimeout(() => idle(cb, quiet), left); return; }
      if (typeof window.requestIdleCallback !== 'function') { cb(); return; }
      window.requestIdleCallback((d) => { if (d.didTimeout || performance.now() - touched < quiet) idle(cb, quiet); else cb(); }, { timeout: 4000 });
    };
    /** Now, or when the window is first seen: the app can start minimised. */
    const seen = (cb: () => void) => {
      if (!document.hidden) { cb(); return; }
      const on = () => { if (document.hidden) return; document.removeEventListener('visibilitychange', on); if (!gone) cb(); };
      document.addEventListener('visibilitychange', on);
    };
    // New trade: its page and its form, so its first opening has nothing left to fetch or to measure.
    let cuts = 0;
    const dryRun = (html: string) => {
      const hidden = document.hidden;
      // New trade itself is open: that is the real thing.
      if (gone || document.querySelector('[data-sheet]')) return;
      // Something else is open (the morning check-in, What's new): as soon as it has closed, New trade may well be next.
      if (inTheWay()) { window.setTimeout(() => { if (gone) return; if (inTheWay()) dryRun(html); else idle(() => dryRun(html), 0); }, LOOK); return; }
      if (!rehearse(html, (drawn) => { if (drawn) madeReady('form'); else if (++cuts < TRIES) idle(() => dryRun(html), SOON_QUIET); })) return;
      // Minimised, it is only measured: drawn once it can be seen.
      if (hidden) seen(() => idle(() => dryRun(html), SOON_QUIET));
    };
    const first = window.setTimeout(() => {
      void fetch('/new', { headers: { 'x-signature-warmup': '1' } }).then((r) => (r.ok ? r.text() : '')).then((html) => { if (html.includes('data-sheet')) idle(() => dryRun(html), SOON_QUIET); }).catch(() => {});
    }, SOON);
    const run = () => {
      if (done) return;
      if (document.hidden) { seen(() => idle(run)); return; }
      done = true;
      void import('@/components/capture/DecisionFlow').catch(() => {});
      if (document.documentElement.dataset.glass === 'liquid') { warmPicture(idle); void drawAhead(idle); }
    watchPresses();
      if (location.pathname.startsWith('/analytics')) return;
      void fetch('/analytics', { headers: { 'x-signature-warmup': '1' } }).catch(() => {});
      void import('@/components/analytics/AnalyticsHub').catch(() => {});
      void import('@/components/dashboard/stats/StatsBoard').catch(() => {});
    };
    // The window glass first and soon: whichever big window you open first waits for nothing, also in the first seconds.
    const soon = window.setTimeout(() => seen(() => window.requestIdleCallback?.(() => { if (!gone && document.documentElement.dataset.glass === 'liquid') warmPainter(); })), 1200);
    const t = window.setTimeout(() => idle(run), 3500);
    return () => { gone = true; window.clearTimeout(soon); window.clearTimeout(first); window.clearTimeout(t); for (const e of INPUT) window.removeEventListener(e, touch, { capture: true }); };
  }, []);
  return null;
}
