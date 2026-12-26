'use client';

import { useEffect } from 'react';
import { drawAhead } from '@/lib/glass/kitSurface';
import { warmPainter, warmPicture } from '@/lib/glass/windowPicture';
import { rehearse } from '@/lib/rehearse';
import { watchPresses } from '@/lib/glass/perf';

const QUIET = 3000;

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
    const idle = (cb: () => void) => {
      if (gone) return;
      const left = QUIET - (performance.now() - touched);
      if (left > 0) { window.setTimeout(() => idle(cb), left); return; }
      if (typeof window.requestIdleCallback !== 'function') { cb(); return; }
      window.requestIdleCallback((d) => { if (d.didTimeout || performance.now() - touched < QUIET) idle(cb); else cb(); }, { timeout: 4000 });
    };
    const run = () => {
      if (done || document.hidden) return;
      done = true;
      // New trade: its page and its form, so its first opening has nothing left to fetch; then the glass of the big windows.
      void fetch('/new', { headers: { 'x-signature-warmup': '1' } }).then((r) => (r.ok ? r.text() : '')).then((html) => { if (html) idle(() => rehearse(html)); }).catch(() => {});
      void import('@/components/capture/DecisionFlow').catch(() => {});
      if (document.documentElement.dataset.glass === 'liquid') { warmPicture(); void drawAhead(idle); }
    watchPresses();
      if (location.pathname.startsWith('/analytics')) return;
      void fetch('/analytics', { headers: { 'x-signature-warmup': '1' } }).catch(() => {});
      void import('@/components/analytics/AnalyticsHub').catch(() => {});
      void import('@/components/dashboard/stats/StatsBoard').catch(() => {});
    };
    // The window glass first and soon: whichever big window you open first waits for nothing, also in the first seconds.
    const soon = window.setTimeout(() => window.requestIdleCallback?.(() => { if (!gone && !document.hidden && document.documentElement.dataset.glass === 'liquid') warmPainter(); }), 1200);
    const t = window.setTimeout(() => idle(run), 3500);
    return () => { gone = true; window.clearTimeout(soon); window.clearTimeout(t); for (const e of INPUT) window.removeEventListener(e, touch, { capture: true }); };
  }, []);
  return null;
}
