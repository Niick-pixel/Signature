'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { JournalFilterPanel, useJournalFilter, type FilterAccount } from '@/components/filters/JournalFilters';
import { LensPill } from '@/components/glass/LensPill';
import { useGlassDrop } from '@/components/glass/useGlassDrop';
import { accountKeyLabel } from '@/lib/dashboard';
import { JOURNAL_CHANGED } from '@/lib/freshness';
import { springSnappy } from '@/lib/motion';
import { usePreferences } from './PreferencesProvider';
import { useScreenPath } from './useScreenPath';
import { useCloseOnMove } from './useCloseOnMove';

/**
 * The fourth choice beside All, Live and Backtests: a small menu with every account to pick from, one or several,
 * and under them the rest of the journal's one filter (period, session, direction, grading). The button says
 * what is picked, so a filter is never on without showing.
 */
export function AccountsMenu({ align = 'left', pill = false }: { align?: 'left' | 'right'; /** The switch's sliding pill is here: accounts are picked. */ pill?: boolean }) {
  const { prefs } = usePreferences();
  const path = useScreenPath();
  const [accounts, setAccounts] = useState<FilterAccount[] | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const { attach, liquid, liquidProps, exit } = useGlassDrop(open, { kind: 'menu' });

  useEffect(() => {
    const load = () => { void fetch('/api/filter-accounts').then((r) => (r.ok ? r.json() : null)).then((j) => { if (Array.isArray(j)) setAccounts(j); }).catch(() => {}); };
    load();
    window.addEventListener(JOURNAL_CHANGED, load);
    return () => window.removeEventListener(JOURNAL_CHANGED, load);
  }, []);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    document.addEventListener('pointerdown', away);
    window.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('pointerdown', away); window.removeEventListener('keydown', esc, true); };
  }, [open]);

  useCloseOnMove(open, () => setOpen(false));

  // Until the list is read, what is picked still counts.
  const list = accounts ?? prefs.dashAccounts.map((key) => ({ key, label: accountKeyLabel(key), n: 0 }));
  const jf = useJournalFilter(list);
  const rest = jf.n - (jf.chosen.length ? 1 : 0);
  const label = jf.chosen.length === 0 ? 'Accounts' : jf.chosen.length === 1 ? list.find((a) => a.key === jf.chosen[0])?.label ?? 'Accounts' : `${jf.chosen.length} accounts`;

  return (
    <div ref={box} className="relative flex">
      <button type="button" className="bar-seg-opt relative gap-1.5" aria-pressed={jf.n > 0} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}
        data-filter-chip={jf.n} data-bar-accounts title={jf.n ? `Showing: ${jf.scope}` : 'Pick accounts, a period, a session, a direction'}>
        {pill && <LensPill id="bar-world" drawn="bar" transition={springSnappy} />}
        <span className="relative max-w-[9rem] truncate">{label}</span>
        {rest > 0 && <span className="relative tabular-nums" style={{ color: 'rgb(var(--accent))' }}>+{rest}</span>}
        <svg width="9" height="9" viewBox="0 0 10 10" aria-hidden className="relative shrink-0 transition-transform duration-200" style={{ transform: open ? 'rotate(180deg)' : undefined }}>
          <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div role="dialog" aria-label="Which accounts" ref={attach} {...liquidProps} data-filter-panel=""
            initial={liquid ? false : { opacity: 0, scale: 0.94, y: -6 }} animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={liquid ? exit : { opacity: 0, scale: 0.97, y: -4, transition: { duration: 0.12 } }} transition={springSnappy}
            style={{ transformOrigin: `top ${align}`, background: 'color-mix(in srgb, var(--bg-raised) 94%, transparent)', ['--lg-tint' as string]: 'var(--lg-menu-tint)' }}
            className={`glass absolute top-[calc(100%+10px)] z-50 w-max max-w-[min(60rem,calc(100vw-4rem))] rounded-[calc(24px*var(--rk))] ${align === 'left' ? 'left-0' : 'right-0'}`}>
            <JournalFilterPanel filter={jf} accounts={list} unsupported={path === '/calendar' ? { period: 'The calendar moves a month at a time.' } : {}} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
