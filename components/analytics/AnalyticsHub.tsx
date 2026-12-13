'use client';

import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import type { AnalyticsPage } from '@/db/statsBoard';
import { HUB_TABS, HUB_TAB_BLURB, HUB_TAB_LABEL, type HubTab } from '@/lib/dashboard/hub';
import { fitRows, rowsUsed } from '@/lib/dashboard/layout';
import { defaultSettings } from '@/lib/dashboard/schema';
import { springSnappy } from '@/lib/motion';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import { InTitleBar, useMergedHeader } from '@/components/shell/TitleSlot';
import { JournalFilterChip, JournalFilterPanel, useAdoptFromUrl, useJournalFilter } from '@/components/filters/JournalFilters';
import { Tile, triple } from '@/components/dashboard/stats/Tile';
import { HubScope } from './HubScope';

/**
 * Analytics: seven tabs, each a fixed board of Stats widgets (lib/dashboard/hub),
 * fitted to the window like Stats so the page never scrolls. The journal's one
 * filter applies here as everywhere. Nothing is edited here — Stats is the board
 * you shape; these are laid out once, to be read.
 */

const MIN_ROW = 56;
const MAX_ROW = 150;
const GAP = 12;
const SEM = defaultSettings().semantic;
const semVar = (v: string) => (v.startsWith('#') ? triple(v) : `var(--${v})`);

export function AnalyticsHub({ page }: { page: AnalyticsPage }) {
  const router = useRouter();
  const { prefs } = usePreferences();
  const merged = useMergedHeader();
  const [pending, start] = useTransition();
  // The tab you clicked, shown at once; the page's own once its data is in.
  const [asked, setAsked] = useState<HubTab | null>(null);
  const tab = pending && asked ? asked : page.tab;
  const [filtersOpen, setFiltersOpen] = useState(false);
  // A tab changed from the keyboard keeps the focus on the tab row once the new tab is in
  // (the header lives in the title bar's slot and is drawn afresh with each page).
  const keyNav = useRef(false);
  useEffect(() => {
    if (!keyNav.current || pending) return;
    keyNav.current = false;
    document.querySelector<HTMLElement>(`[data-hub-tab="${page.tab}"]`)?.focus();
  }, [page.tab, pending]);

  const query = (q: Record<string, string | undefined>) => {
    const p = new URLSearchParams({ ...page.filters, tab: page.tab, src: page.source });
    for (const [k, v] of Object.entries(q)) { if (v == null || v === '') p.delete(k); else p.set(k, v); }
    return `/analytics?${p.toString()}`;
  };
  const go = (t: HubTab) => {
    if (t === page.tab) return;
    setAsked(t);
    start(() => router.push(query({ tab: t }), { scroll: false }));
  };

  // The journal's one filter (the same rows as Stats and the Dashboard), carried into the address the widgets are read from.
  const adopting = useAdoptFromUrl(page.accounts, { accts: page.filters.accts, src: page.srcAsked ? page.source : null, period: page.filters.period, session: page.filters.session, dir: page.filters.dir, pregraded: page.filters.pregraded });
  const jf = useJournalFilter(page.accounts);
  const want: Record<string, string | undefined> = {
    src: jf.world,
    accts: jf.chosen.length ? jf.chosen.join(',') : undefined,
    period: jf.f.period === 'all' ? undefined : jf.f.period === '30' ? '30d' : jf.f.period === '90' ? '90d' : jf.f.period,
    session: jf.f.sessions.length ? jf.f.sessions.join(',') : undefined,
    dir: jf.f.dirs.length ? jf.f.dirs.join(',') : undefined,
    pregraded: jf.f.pregraded ? '1' : undefined,
  };
  const wantKey = JSON.stringify(want);
  useEffect(() => {
    if (adopting()) return;
    const have: Record<string, string | undefined> = { src: page.source };
    for (const k of ['accts', 'period', 'session', 'dir', 'pregraded']) have[k] = page.filters[k] || undefined;
    if (Object.keys(want).some((k) => (want[k] ?? '') !== (have[k] ?? ''))) start(() => router.replace(query(want), { scroll: false }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantKey]);

  // The rows fill the box under the header: the whole tab on one screen.
  const box = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const fit = () => { const cs = getComputedStyle(el); setHeight(el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)); };
    fit(); const ro = new ResizeObserver(fit); ro.observe(el);
    return () => ro.disconnect();
  }, [merged]);
  const { rowH, overflow } = fitRows(height || 700, Math.max(1, rowsUsed(page.layout)), GAP, MIN_ROW, MAX_ROW);
  const reduce = prefs.reduceMotion;
  // The deep dives inside read the hub's world; the rest of the filter (accounts, period…) they cannot apply, and say so.
  const narrower = jf.chosen.length > 0 || jf.f.period !== 'all' || jf.f.sessions.length > 0 || jf.f.dirs.length > 0 || jf.f.pregraded;
  const scope = useMemo(() => ({ world: page.source, note: narrower ? 'the rest of the filter does not apply here' : null }), [page.source, narrower]);

  const tabs = (
    <nav className="bar-seg min-w-0 overflow-x-auto" role="tablist" aria-label="Analytics" data-hub-tabs
      onKeyDown={(e) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        const next = HUB_TABS[(HUB_TABS.indexOf(tab) + step + HUB_TABS.length) % HUB_TABS.length];
        keyNav.current = true;
        go(next);
        e.currentTarget.querySelector<HTMLElement>(`[data-hub-tab="${next}"]`)?.focus();
      }}>
      {HUB_TABS.map((t) => (
        <button key={t} type="button" role="tab" aria-selected={t === tab} tabIndex={t === tab ? 0 : -1} data-hub-tab={t}
          onClick={() => go(t)} title={HUB_TAB_BLURB[t]}
          className="relative inline-flex h-[22px] items-center whitespace-nowrap rounded-full px-2.5 text-[12px] font-medium transition-colors duration-150"
          style={{ color: t === tab ? 'var(--text)' : 'var(--text-dim)' }}>
          {t === tab && (
            <motion.span layoutId="hub-tab" aria-hidden className="absolute inset-0 rounded-full" transition={reduce ? { duration: 0 } : springSnappy}
              style={{ background: 'var(--bg-raised)', boxShadow: 'var(--shadow-card)' }} />
          )}
          <span className="relative">{HUB_TAB_LABEL[t]}</span>
        </button>
      ))}
    </nav>
  );
  const chip = <JournalFilterChip filter={jf} open={filtersOpen} onToggle={() => setFiltersOpen((o) => !o)} />;
  const col = 'mx-auto w-full max-w-[var(--page-wide)]';

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-analytics-hub={page.tab}
      style={{ ['--sem-good' as string]: semVar(SEM.good), ['--sem-bad' as string]: semVar(SEM.bad), ['--sem-watch' as string]: semVar(SEM.watch) }}>
      <InTitleBar
        merged={
          <div className="flex min-w-0 flex-1 items-center gap-2 text-[12px]" data-hub-header="merged">
            <span className="shrink-0 text-[15px] font-semibold tracking-tight">Analytics</span>
            {tabs}
            <div className="ml-auto flex min-w-0 items-center gap-1.5">{chip}</div>
          </div>
        }
        inline={
          <header className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-6 pb-1 pt-3 ${col}`}>
            <h1 className="text-[18px] font-semibold tracking-tight">Analytics</h1>
            {tabs}
            <div className="ml-auto flex items-center gap-2 text-[12px]">{chip}</div>
          </header>
        } />
      <div className={`px-6 ${col}`}>
        <JournalFilterPanel filter={jf} accounts={page.accounts} open={filtersOpen} />
        <p className={`truncate pb-1 text-[12px] ${merged ? 'pt-2' : ''}`} style={{ color: 'var(--text-faint)' }} data-hub-blurb>
          {HUB_TAB_BLURB[tab]} <span style={{ color: 'var(--text-faint)', opacity: 0.8 }}>· {jf.scope}</span>
        </p>
      </div>
      <div ref={box} className={`relative min-h-0 w-full flex-1 px-6 pb-4 ${col} ${overflow ? 'overflow-y-auto' : 'overflow-hidden'}`} data-grid>
        <div className="grid transition-opacity duration-200" aria-busy={pending || undefined}
          style={{ gridTemplateColumns: 'repeat(12, minmax(0, 1fr))', gridAutoRows: `${rowH}px`, gap: GAP, opacity: pending ? 0.55 : 1 }}>
          <HubScope.Provider value={scope}>
            {page.layout.tiles.map((t, i) => (
              <Tile key={t.id} tile={t} widgets={page.widgets} states={page.states} reduce={reduce} index={i} />
            ))}
          </HubScope.Provider>
        </div>
      </div>
    </div>
  );
}
