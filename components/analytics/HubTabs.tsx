'use client';

import { motion } from 'framer-motion';
import { HUB_TABS, HUB_TAB_BLURB, HUB_TAB_LABEL, type HubTab } from '@/lib/dashboard/hub';
import { springSnappy } from '@/lib/motion';

/**
 * The seven Analytics tabs, shared by the fixed tabs (AnalyticsHub) and the
 * Overview, which is your own board (StatsBoard). Arrow keys step along them.
 */
export function HubTabs({ tab, onGo, reduce }: { tab: HubTab; onGo: (t: HubTab, fromKeys: boolean) => void; reduce: boolean }) {
  return (
    <nav className="bar-seg min-w-0 overflow-x-auto" role="tablist" aria-label="Analytics" data-hub-tabs
      onKeyDown={(e) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        const next = HUB_TABS[(HUB_TABS.indexOf(tab) + step + HUB_TABS.length) % HUB_TABS.length];
        onGo(next, true);
        e.currentTarget.querySelector<HTMLElement>(`[data-hub-tab="${next}"]`)?.focus();
      }}>
      {HUB_TABS.map((t) => (
        <button key={t} type="button" role="tab" aria-selected={t === tab} tabIndex={t === tab ? 0 : -1} data-hub-tab={t}
          onClick={() => onGo(t, false)} title={HUB_TAB_BLURB[t]}
          className="relative inline-flex h-[22px] items-center whitespace-nowrap rounded-full px-2.5 text-[12px] font-medium transition-colors duration-150"
          style={{ color: t === tab ? 'var(--text)' : 'var(--text-dim)' }}>
          {t === tab && (
            <motion.span layoutId="hub-tab" data-liquid="8" data-lg-sel aria-hidden className="absolute inset-0 rounded-full" transition={reduce ? { duration: 0 } : springSnappy}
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
