'use client';

import { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { SHOWN_TABS, HUB_TAB_BLURB, HUB_TAB_LABEL, type HubTab } from '@/lib/dashboard/hub';
import { springSnappy } from '@/lib/motion';

/**
 * The Analytics tabs (Overview and Time), shared by the fixed tabs (AnalyticsHub) and the
 * Overview, which is your own board (StatsBoard). Arrow keys step along them.
 */
/** The tab an arrow key went to: the next strip (Overview and Time are drawn by different screens) takes the focus. */
let keyedTo: HubTab | null = null;

export function HubTabs({ tab, onGo, reduce }: { tab: HubTab; onGo: (t: HubTab, fromKeys: boolean) => void; reduce: boolean }) {
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    if (keyedTo !== tab) return;
    // The old screen's strip can take the focus and then leave with its screen, and the new one can be
    // drawn twice (one per width, one hidden): for a moment, whenever the focus is not on a live tab of
    // this name, the visible strip here takes it.
    let raf = 0;
    const until = performance.now() + 1200;
    const take = () => {
      const a = document.activeElement;
      if (!(a instanceof HTMLElement && a.isConnected && a.dataset.hubTab === tab)) nav.current?.querySelector<HTMLElement>(`[data-hub-tab="${tab}"]`)?.focus({ preventScroll: true });
      if (performance.now() < until) raf = requestAnimationFrame(take); else if (keyedTo === tab) keyedTo = null;
    };
    take();
    return () => cancelAnimationFrame(raf);
  }, [tab]);
  return (
    <nav ref={nav} className="bar-seg min-w-0 overflow-x-auto" role="tablist" aria-label="Analytics" data-hub-tabs
      onKeyDown={(e) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        const at = Math.max(0, (SHOWN_TABS as readonly HubTab[]).indexOf(tab));
        const next = SHOWN_TABS[(at + step + SHOWN_TABS.length) % SHOWN_TABS.length];
        keyedTo = next;
        onGo(next, true);
        e.currentTarget.querySelector<HTMLElement>(`[data-hub-tab="${next}"]`)?.focus();
      }}>
      {SHOWN_TABS.map((t) => (
        <button key={t} type="button" role="tab" aria-selected={t === tab} tabIndex={t === tab ? 0 : -1} data-hub-tab={t}
          onClick={() => onGo(t, false)} title={HUB_TAB_BLURB[t]}
          className="relative inline-flex h-[22px] items-center whitespace-nowrap rounded-full px-2.5 text-[12px] font-medium transition-colors duration-150"
          style={{ color: t === tab ? 'var(--text)' : 'var(--text-dim)', zIndex: t === tab ? 1 : undefined }}>
          {t === tab && (
            <motion.span layoutId="hub-tab" data-liquid="" data-lg-sel aria-hidden className="absolute inset-0 rounded-full" transition={reduce ? { duration: 0 } : springSnappy}
              style={{ background: 'var(--bg-raised)', boxShadow: 'var(--shadow-card)' }} />
          )}
          <span className="relative">{HUB_TAB_LABEL[t]}</span>
        </button>
      ))}
    </nav>
  );
}

/** The journal filter's keys, carried from tab to tab. */
export const HUB_FILTER_KEYS = ['src', 'accts', 'period', 'session', 'dir', 'pregraded'] as const;

/** The address of a tab, keeping the filter. Overview is your board; its board and editing state stay behind. */
export function hubHref(t: HubTab, carry: Record<string, string | undefined>): string {
  const p = new URLSearchParams({ tab: t });
  for (const k of HUB_FILTER_KEYS) { const v = carry[k]; if (v) p.set(k, v); }
  return `/analytics?${p.toString()}`;
}
