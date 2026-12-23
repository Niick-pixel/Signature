'use client';

import { useEffect } from 'react';
import { drawAhead } from '@/lib/glass/kitSurface';

/**
 * Analytics is the heaviest screen: the first open paid for the server compiling its page and the window
 * downloading its boards and charts. A few seconds after the app opens, when nothing else is going on,
 * both are done once in the background, so the first open is as quick as the second. Nothing is shown,
 * nothing leaves the machine (it is this app's own server), and a page that is not open is never touched.
 */
export function Warmup() {
  useEffect(() => {
    let done = false;
    const idle = (cb: () => void) => (typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(cb, { timeout: 4000 }) : setTimeout(cb, 200));
    const run = () => {
      if (done || document.hidden) return;
      done = true;
      // New trade: its page and its form, so its first opening has nothing left to fetch; then the glass of the big windows.
      void fetch('/new', { headers: { 'x-signature-warmup': '1' } }).catch(() => {});
      void import('@/components/capture/DecisionFlow').catch(() => {});
      if (document.documentElement.dataset.glass === 'liquid') void drawAhead(idle);
      if (location.pathname.startsWith('/analytics')) return;
      void fetch('/analytics', { headers: { 'x-signature-warmup': '1' } }).catch(() => {});
      void import('@/components/analytics/AnalyticsHub').catch(() => {});
      void import('@/components/dashboard/stats/StatsBoard').catch(() => {});
    };
    const t = window.setTimeout(() => idle(run), 3500);
    return () => window.clearTimeout(t);
  }, []);
  return null;
}
