'use client';

import { useEffect, useLayoutEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { arrived, escapeWhileOpening, navigate, registerNavigator, underway } from '@/lib/nav';
import { freshPush, peekStale, watchWrites } from '@/lib/freshness';
import { CAPTURE_OUTSIDE } from '@/components/capture/CaptureSheet';
import { PrefetchKind } from 'next/dist/client/components/router-reducer/router-reducer-types';

/**
 * Routes every internal link through lib/nav.ts, so moving between screens
 * animates however it was started — a tab, a calendar square, the New trade
 * button, a card's Edit link. Mounted once, in the root layout.
 */
export function NavTransitions() {
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => { watchWrites(); }, []);
  useEffect(() => { registerNavigator((href) => freshPush(router, href)); }, [router]);
  /*
    New trade's code, loaded while the app sits idle after it starts. Its first open used to fetch and run
    ~100 KB of script mid-flight, and the drop stuttered until something else (Analytics) had happened to
    load the same code. A full prefetch brings every chunk of the route (and its screen, kept like any
    visited screen: dropped after a save, lib/freshness).
  */
  useEffect(() => {
    const warm = () => { try { router.prefetch('/new', { kind: PrefetchKind.FULL }); } catch { /* only a warm-up */ } };
    const idle = window.requestIdleCallback?.(warm, { timeout: 2500 });
    const timer = idle == null ? window.setTimeout(warm, 1500) : 0;
    // And again as the pointer reaches the button, when that screen has been used or dropped since: the press then waits for no server.
    const near = (e: Event) => { if (!peekStale() && e.target instanceof Element && e.target.closest('[data-new-trade]:not([data-closes])')) warm(); };
    window.addEventListener('pointerover', near, { passive: true });
    window.addEventListener('pointerdown', near, { passive: true });
    return () => {
      if (idle != null) window.cancelIdleCallback(idle); window.clearTimeout(timer);
      window.removeEventListener('pointerover', near); window.removeEventListener('pointerdown', near);
    };
  }, [router]);
  // The new screen has rendered: let the transition (or entrance) play —
  // before the browser paints it, so the entrance owns its first frame.
  useLayoutEffect(() => { arrived(); }, [pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && escapeWhileOpening()) { e.preventDefault(); e.stopPropagation(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target || a.hasAttribute('download') || a.dataset.noTransition !== undefined) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname.startsWith('/api/')) return;
      // Same screen (a filter, a month): let the link do its own thing. Never New trade: lib/nav.ts decides
      // (a press while the window is closing reopens it once the move lands; its own push then kept a
      // closed, invisible window on /new, and New trade stopped answering).
      // Nor a tab pressed again before the next screen came: that calls the move off.
      if (url.pathname === window.location.pathname && url.pathname !== '/new' && !underway()) return;
      e.preventDefault();
      // The New trade button while its window is open and at rest: Close, asked of the form as a press beside it is.
      const sheet = a.dataset.closes !== undefined ? document.querySelector<HTMLElement>('[data-capture-root] [data-sheet]') : null;
      if (sheet && sheet.dataset.glassDrop === undefined && !sheet.getAnimations().length && sheet.closest<HTMLElement>('[data-capture-root]')?.style.pointerEvents !== 'none') { window.dispatchEvent(new CustomEvent(CAPTURE_OUTSIDE)); return; }
      navigate(url.pathname + url.search + url.hash);
    };
    // Capture, so this runs before next/link's own handler — which then sees
    // defaultPrevented and stands down.
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  return null;
}
