'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { JournalFilterChip, JournalFilterPanel, useAdoptFromUrl, useJournalFilter, type FilterAccount } from '@/components/filters/JournalFilters';
import { readPreferences } from '@/lib/preferences';
import { CALENDAR_KEYS, calendarFilter, type CalendarFilter } from '@/lib/calendarFilter';
import { InTitleBar, MergedHeader } from '@/components/shell/TitleSlot';

/**
 * The Calendar's header and its filter: the journal's one filter (the same rows as the Dashboard and Stats),
 * carried into the URL the page is drawn from. One account, or several added up day by day (each keeps its
 * own balance); with none picked, All or Real only. Period is greyed: the calendar moves a month at a time.
 */
export function CalendarFilters({ accounts, title, sub, drawn }: { accounts: FilterAccount[]; title: string; sub: string;
  /** The filter this page was drawn with (lib/calendarFilter): only a different one asks for the page again. */
  drawn: CalendarFilter }) {
  const params = useSearchParams();
  // A link that opened the calendar on an account (a day's "back to the calendar", a backtest link) wins once.
  const adopting = useAdoptFromUrl(accounts, { accts: params.get('accts'), account: params.get('account'), label: params.get('label'), session: params.get('session'), dir: params.get('dir'), pregraded: params.get('pregraded') });
  const jf = useJournalFilter(accounts);
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const path = usePathname();
  const want: Partial<Record<string, string>> = calendarFilter(jf.chosen, jf.world, jf.f);
  const key = JSON.stringify(want);
  const drawnKey = JSON.stringify(drawn);
  const synced = useRef(false);
  useEffect(() => {
    if (adopting()) { synced.current = true; return; }
    // On a fresh load the saved filter is read after this first runs: until then, what is "wanted" is only the default.
    if (!synced.current) {
      const p = readPreferences();
      if (JSON.stringify(calendarFilter(p.dashAccounts, p.dashWorld, p.dashFilters)) !== key) return;
      synced.current = true;
    }
    const q = new URLSearchParams(params.toString());
    for (const k of CALENDAR_KEYS) { const v = want[k]; if (v) q.set(k, v); else q.delete(k); }
    const to = `${path}?${q.toString()}`;
    if (CALENDAR_KEYS.some((k) => (want[k] ?? '') !== (drawn[k] ?? ''))) router.replace(to, { scroll: false });
    // Drawn right already: the address says so too, without asking for the page again.
    else if (q.toString() !== params.toString()) window.history.replaceState(null, '', to);
    // Again when the page arrives: if the filter changed while it was on its way, the newer one is asked for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, drawnKey]);
  const chip = <JournalFilterChip filter={jf} open={open} onToggle={() => setOpen((o) => !o)} />;
  return (
    <>
      <InTitleBar
        merged={<MergedHeader title={title} data="calendar" sub={sub}>{chip}</MergedHeader>}
        inline={
          <header className="mb-4 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>
              <p className="text-[11.5px]" style={{ color: 'var(--text-faint)' }}>{sub}</p>
            </div>
            {chip}
          </header>
        } />
      <JournalFilterPanel filter={jf} accounts={accounts} open={open} unsupported={{ period: 'The calendar moves a month at a time — use Previous and Next.' }} />
    </>
  );
}
