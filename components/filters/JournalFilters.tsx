'use client';

import { useEffect, useRef } from 'react';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import { ActiveFilters, FilterPill, FilterRow, FilterRows } from '@/components/ui/FilterBar';
import { DASH_PERIODS } from '@/lib/dashboard';
import { readPreferences, type Preferences } from '@/lib/preferences';
import { DIRECTIONS, SESSIONS } from '@/lib/domain';

/*
  The journal's one filter, set in the title bar (All, Live, Backtests, Accounts). Every page that filters trades —
  the Dashboard, Stats, the Calendar — reads the same rows in the same order (Accounts, Period, Session, Direction, Grading), read from one
  saved choice, so a filter set on one page is the filter on the next. A row a page cannot apply is shown
  greyed with the reason, never left out: the panel looks the same everywhere.
*/

export interface FilterAccount { key: string; label: string; n: number }
export type FilterRowKey = 'accounts' | 'period' | 'session' | 'direction' | 'grading';

/** The shared choice, with its setters, the tokens it shows and the query a page reads it from. */
export function useJournalFilter(accounts: readonly FilterAccount[]) {
  const { prefs, update } = usePreferences();
  const chosen = prefs.dashAccounts.filter((k) => accounts.some((a) => a.key === k));
  const f = prefs.dashFilters;
  const world = prefs.dashWorld;
  const setF = (patch: Partial<typeof f>) => update({ dashFilters: { ...f, ...patch } });
  const toggle = (k: string) => update({ dashAccounts: chosen.includes(k) ? chosen.filter((x) => x !== k) : [...chosen, k] });
  const setWorld = (w: typeof world) => update({ dashAccounts: [], dashWorld: w });
  const clearAll = () => update({ dashAccounts: [], dashFilters: { period: 'all', sessions: [], dirs: [], pregraded: false } });
  const flip = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const n = (chosen.length ? 1 : 0) + (f.period !== 'all' ? 1 : 0) + (f.sessions.length ? 1 : 0) + (f.dirs.length ? 1 : 0) + (f.pregraded ? 1 : 0);
  const filtered = n > 0;
  const labelOf = (k: string) => accounts.find((a) => a.key === k)?.label ?? k;
  const active = [
    ...chosen.map((k) => ({ id: `acc:${k}`, label: labelOf(k), onRemove: () => update({ dashAccounts: chosen.filter((x) => x !== k) }) })),
    ...(f.period !== 'all' ? [{ id: 'period', label: DASH_PERIODS.find(([k]) => k === f.period)?.[1] ?? f.period, onRemove: () => setF({ period: 'all' }) }] : []),
    ...f.sessions.map((x) => ({ id: `s:${x}`, label: x, onRemove: () => setF({ sessions: f.sessions.filter((y) => y !== x) }) })),
    ...f.dirs.map((x) => ({ id: `d:${x}`, label: `${x}s`, onRemove: () => setF({ dirs: f.dirs.filter((y) => y !== x) }) })),
    ...(f.pregraded ? [{ id: 'pregraded', label: 'Pre-graded only', onRemove: () => setF({ pregraded: false }) }] : []),
  ];
  const worldLabel = world === 'real' ? 'Real accounts' : world === 'backtest' ? 'Backtests' : 'Real and backtests';
  const scope = [chosen.length ? chosen.map(labelOf).join(', ') : worldLabel,
    f.period !== 'all' ? DASH_PERIODS.find(([k]) => k === f.period)?.[1] : null, f.sessions.length ? f.sessions.join(', ') : null,
    f.dirs.length ? f.dirs.join(', ') : null, f.pregraded ? 'pre-graded' : null].filter(Boolean).join(' · ');
  return { chosen, f, world, n, filtered, active, scope, setF, toggle, setWorld, clearAll, flip };
}
export type JournalFilter = ReturnType<typeof useJournalFilter>;

/**
 * A link that carries a filter (a deep link, a widget's "open in Stats") wins once, on arrival: what it asks
 * becomes the saved filter, so the page shows what the link meant and the next page agrees.
 * `url` is what the page's address asked for; absent keys leave the saved choice alone.
 */
export function useAdoptFromUrl(accounts: readonly FilterAccount[], url: { account?: string | null; label?: string | null; accts?: string | null; src?: string | null; period?: string | null; session?: string | null; dir?: string | null; pregraded?: string | null }) {
  const { update } = usePreferences();
  const done = useRef(false);
  // While the address carries a filter, the page's first sync waits for it to be adopted (no redirect back to the old one).
  const carries = useRef(Object.values(url).some(Boolean));
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    const patch: Partial<Preferences> = {};
    // The stored choice, not this render's: on a fresh load the provider has not read it yet.
    const saved = readPreferences();
    const f = { ...saved.dashFilters };
    let changed = false;
    if (url.accts) { patch.dashAccounts = url.accts.split(',').filter((k) => accounts.some((a) => a.key === k)); changed = true; }
    else if (url.account) {
      if (url.account === 'All' || url.account === 'real') { patch.dashAccounts = []; patch.dashWorld = url.account === 'All' ? 'all' : 'real'; }
      else {
        const key = url.label ? `${url.account}|${url.label}` : url.account;
        patch.dashAccounts = accounts.some((a) => a.key === key) ? [key] : accounts.some((a) => a.key === url.account) ? [url.account] : saved.dashAccounts;
      }
      changed = true;
    }
    if (url.src === 'all' || url.src === 'real' || url.src === 'backtest') { patch.dashWorld = url.src; changed = true; }
    const period = url.period === '30d' ? '30' : url.period === '90d' ? '90' : url.period;
    if (period && ['all', 'week', 'month', '30', '90', 'year'].includes(period)) { f.period = period as typeof f.period; changed = true; }
    if (url.session) { f.sessions = url.session.split(',').filter(Boolean); changed = true; }
    if (url.dir) { f.dirs = url.dir.split(',').filter(Boolean); changed = true; }
    if (url.pregraded === '1') { f.pregraded = true; changed = true; }
    // Only what the address carried: an untouched filter is not written back.
    if (changed) update({ ...patch, ...(JSON.stringify(f) !== JSON.stringify(saved.dashFilters) ? { dashFilters: f } : {}) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** Call from the page's URL sync: true once, on the first run, when the address's own filter is being adopted. */
  return () => { if (!carries.current) return false; carries.current = false; return true; };
}

/** What narrows the page beyond its accounts (those the title bar names): one token each, × lets it go. */
export function JournalTokens({ filter }: { filter: JournalFilter }) {
  return <ActiveFilters open={false} items={filter.active.filter((x) => !x.id.startsWith('acc:'))} />;
}

/** The rows, in the title bar's Accounts menu (components/shell/AccountsMenu). `unsupported` greys a row on a page that cannot apply it, with why. */
export function JournalFilterPanel({ filter: j, accounts, unsupported = {} }: {
  filter: JournalFilter; accounts: readonly FilterAccount[]; unsupported?: Partial<Record<FilterRowKey, string>>;
}) {
  const off = (k: FilterRowKey) => unsupported[k];
  const shown = accounts.filter((a) => !a.key.includes('|') || j.chosen.includes(a.key) || accounts.filter((x) => x.key.startsWith(`${a.key.split('|')[0]}|`)).length > 1);
  return (
      <FilterRows count={j.n} onClear={j.clearAll}>
        <div className="contents" data-journal-filters>
          <FilterRow label="Accounts">
            {shown.map((a) => (
              <FilterPill key={a.key} on={j.chosen.includes(a.key)} onClick={() => j.toggle(a.key)} dim={a.n === 0 && !j.chosen.includes(a.key)}
                title={a.n === 0 ? `No ${a.label} trades yet — it filters as soon as there are` : a.key === 'Missed' ? `${a.n} missed setup${a.n === 1 ? '' : 's'}, counted by what they would have made` : `${a.n} trade${a.n === 1 ? '' : 's'}`}>{a.label}</FilterPill>
            ))}
          </FilterRow>
          <FilterRow label="Period" hint={off('period')}>
            {DASH_PERIODS.map(([k, l]) => <FilterPill key={k} slide="filter-period" on={j.f.period === k} disabled={Boolean(off('period'))} onClick={() => j.setF({ period: k })}>{l}</FilterPill>)}
            {off('period') && <span className="text-[11px]" style={{ color: 'var(--text-faint)' }} data-filter-off="period">{off('period')}</span>}
          </FilterRow>
          <FilterRow label="Session" hint={off('session')}>
            <FilterPill on={!j.f.sessions.length} disabled={Boolean(off('session'))} onClick={() => j.setF({ sessions: [] })}>Any</FilterPill>
            {SESSIONS.map((x) => <FilterPill key={x} on={j.f.sessions.includes(x)} disabled={Boolean(off('session'))} onClick={() => j.setF({ sessions: j.flip(j.f.sessions, x) })}>{x}</FilterPill>)}
          </FilterRow>
          <FilterRow label="Direction" hint={off('direction')} also={<div className="flex flex-auto items-center gap-3"><FilterRow label="Grading" hint="Pre-graded: graded before the outcome was known.">
            <FilterPill slide="filter-grading" on={!j.f.pregraded} onClick={() => j.setF({ pregraded: false })}>Every trade</FilterPill>
            <FilterPill slide="filter-grading" on={j.f.pregraded} onClick={() => j.setF({ pregraded: true })} title="Only trades graded before the outcome was known">Pre-graded only</FilterPill>
          </FilterRow></div>}>
            <FilterPill on={!j.f.dirs.length} disabled={Boolean(off('direction'))} onClick={() => j.setF({ dirs: [] })}>Both</FilterPill>
            {DIRECTIONS.map((x) => <FilterPill key={x} on={j.f.dirs.includes(x)} disabled={Boolean(off('direction'))} onClick={() => j.setF({ dirs: j.flip(j.f.dirs, x) })}>{x}</FilterPill>)}
          </FilterRow>
        </div>
      </FilterRows>
  );
}
