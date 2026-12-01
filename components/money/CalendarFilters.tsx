'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { JournalFilterChip, JournalFilterPanel, useAdoptFromUrl, useJournalFilter, type FilterAccount } from '@/components/filters/JournalFilters';
import { InTitleBar, MergedHeader } from '@/components/shell/TitleSlot';

/**
 * The Calendar's header and its filter: the journal's one filter (the same rows as the Dashboard and Stats),
 * carried into the URL the page is drawn from. One account, or several added up day by day (each keeps its
 * own balance); with none picked, All or Real only. Period is greyed: the calendar moves a month at a time.
 */
export function CalendarFilters({ accounts, title, sub }: { accounts: FilterAccount[]; title: string; sub: string }) {
  const params = useSearchParams();
  // A link that opened the calendar on an account (a day's "back to the calendar", a backtest link) wins once.
  const adopting = useAdoptFromUrl(accounts, { accts: params.get('accts'), account: params.get('account'), label: params.get('label'), session: params.get('session'), dir: params.get('dir'), pregraded: params.get('pregraded') });
  const jf = useJournalFilter(accounts);
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const path = usePathname();
  const want: Record<string, string | undefined> = {
    account: jf.chosen.length > 1 ? undefined : jf.chosen.length ? jf.chosen[0].split('|')[0] : jf.world === 'real' ? 'real' : 'All',
    accts: jf.chosen.length > 1 ? jf.chosen.join(',') : undefined,
    label: jf.chosen.length === 1 && jf.chosen[0].includes('|') ? jf.chosen[0].split('|')[1] : undefined,
    session: jf.f.sessions.length ? jf.f.sessions.join(',') : undefined,
    dir: jf.f.dirs.length ? jf.f.dirs.join(',') : undefined,
    pregraded: jf.f.pregraded ? '1' : undefined,
  };
  const key = JSON.stringify(want);
  useEffect(() => {
    if (adopting()) return;
    const differs = Object.keys(want).some((k) => (want[k] ?? '') !== (params.get(k) ?? ''));
    if (!differs) return;
    const q = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(want)) { if (v) q.set(k, v); else q.delete(k); }
    router.replace(`${path}?${q.toString()}`, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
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
