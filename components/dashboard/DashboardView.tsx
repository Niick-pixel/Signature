'use client';

import Link from 'next/link';
import { InTitleBar, MergedHeader, useMergedHeader } from '@/components/shell/TitleSlot';
import { ReplayDayControl } from '@/components/replay/ReplayPlan';
import { BarButton } from '@/components/ui/BarButton';
import { Half } from '@/components/ui/FilterBar';
import { DropReveal } from '@/components/ui/Motion';
import { JournalFilterChip, JournalFilterPanel, useJournalFilter } from '@/components/filters/JournalFilters';
import { useEffect, useState } from 'react';
import { QuoteOfDay } from '@/components/personal/QuoteOfDay';
import { GlassStrip } from '@/components/glass/GlassStrip';
import { Card } from './Card';
import { useLiveTick } from '@/lib/useLive';
import { DashRow, DashRowEditor } from './DashRow';
import { PropMini } from '@/components/prop/PropMini';
import { navigate } from '@/lib/nav';
import { ShareButton } from '@/components/share/ShareButton';
import { BACKTEST } from '@/lib/domain';
import { motion } from 'framer-motion';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import { SETTINGS_TOGGLE } from '@/components/shell/Shortcuts';
import { springSoft } from '@/lib/motion';
import { openTrade } from '@/components/trade/openTrade';
import { type DashboardData, type DashWorld } from '@/lib/dashboard';
import { DailyCurve, NetPnl, STEP, Score, Tiles, rr, tone, usd } from './Panels';

/*
  The Dashboard (Phase 1). Every block, the world it counts, dollars or R,
  and the score's axes come from Settings → Dashboard.
*/


export interface AccountOption { key: string; label: string; n: number }

export function DashboardView({ data, today, accounts = [] }: { data: Record<DashWorld, DashboardData>; today: string; accounts?: AccountOption[] }) {
  const { prefs } = usePreferences();
  // The journal's one filter (components/filters/JournalFilters): the same rows on Stats and the Calendar.
  const jf = useJournalFilter(accounts);
  const { chosen, f, filtered } = jf;
  // One panel at a time: opening Filters closes Cards, and the other way round.
  const [panel, setPanel] = useState<'filters' | 'cards' | null>(null);
  const open = panel === 'filters', arranging = panel === 'cards';
  const toggle = (k: 'filters' | 'cards') => setPanel((p) => (p === k ? null : k));
  const [picked, setPicked] = useState<DashboardData | null>(null);
  // Filtered views are worked out on the server (app/api/dashboard); the three unfiltered worlds come with the page.
  const query = `accounts=${encodeURIComponent(chosen.join(','))}&world=${prefs.dashWorld}&period=${f.period}&session=${encodeURIComponent(f.sessions.join(','))}&dir=${encodeURIComponent(f.dirs.join(','))}&pregraded=${f.pregraded ? 1 : 0}&today=${today}`;
  // A filtered view is fetched here, so it reloads on changes itself (the unfiltered ones come with the refreshed page).
  const live = useLiveTick({ focus: false });
  useEffect(() => {
    if (!filtered) { setPicked(null); return; }
    let alive = true;
    void fetch(`/api/dashboard?${query}`).then((r) => r.json()).then((j) => { if (alive) setPicked(j); }).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, live]);
  const d = (filtered && picked) ? picked : data[prefs.dashWorld] ?? data.real;
  const money = prefs.dashUnit === 'money' && d.total.money != null;
  const merged = useMergedHeader();
  const b = prefs.dashBlocks;
  const scope = jf.scope;
  return (
    <div className="mx-auto flex w-full max-w-[var(--page-wide)] flex-col px-6 pb-6 pt-4 xl:h-full" data-dashboard>
      <InTitleBar
        merged={<MergedHeader title="Home" data="dashboard" sub={<>{new Date(`${today}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })} · {scope}</>}>
          <GlassStrip className="mr-[3px] flex items-center gap-1.5" data-dash-accounts="">
          <JournalFilterChip filter={jf} open={open} onToggle={() => toggle('filters')} />
          <BarButton kind="menu" on={arranging} onClick={() => toggle('cards')} title="Choose and arrange the cards in the bottom row" data-dash-action="cards">Cards</BarButton>
          <BarButton kind="window" onClick={() => window.dispatchEvent(new CustomEvent(SETTINGS_TOGGLE, { detail: { cat: 'dashboard' } }))} title="Settings → Dashboard: blocks, world, dollars or R, the score" data-dash-action="customize">Customize</BarButton>
          <ShareButton period="week" day={today} account={prefs.dashWorld === 'backtest' ? BACKTEST : undefined} />
          {/* A control, not a figure: the filter never hides where backtest days are planned. */}
          <ReplayDayControl />
          </GlassStrip>
        </MergedHeader>}
        inline={
      <header className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[20px] font-semibold leading-tight tracking-tight">Home</h1>
          <p className="truncate text-[11.5px]" style={{ color: 'var(--text-faint)' }}>
            {new Date(`${today}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })} · {scope}
          </p>
          {/* Today's line, in the header — its own place, whatever the cards below show. */}
          {prefs.quoteOnDashboard && <QuoteOfDay inline className="mt-0.5 max-w-[44rem]" />}
        </div>
        <GlassStrip className="flex flex-wrap items-center gap-1.5" data-dash-accounts="">
          <JournalFilterChip filter={jf} open={open} onToggle={() => toggle('filters')} />
          <BarButton kind="menu" on={arranging} onClick={() => toggle('cards')} title="Choose and arrange the cards in the bottom row" data-dash-action="cards">Cards</BarButton>
          <BarButton kind="window" onClick={() => window.dispatchEvent(new CustomEvent(SETTINGS_TOGGLE, { detail: { cat: 'dashboard' } }))} title="Settings → Dashboard: blocks, world, dollars or R, the score" data-dash-action="customize">Customize</BarButton>
          <ShareButton period="week" day={today} account={prefs.dashWorld === 'backtest' ? BACKTEST : undefined} />
          {/* A control, not a figure: the filter never hides where backtest days are planned. */}
          <ReplayDayControl />
        </GlassStrip>
      </header>
        } />
      {/* In the title bar there is no room for the quote of the day: it heads the page instead. */}
      {merged && prefs.quoteOnDashboard && <QuoteOfDay inline className="mb-2 max-w-[44rem]" />}

      <JournalFilterPanel filter={jf} accounts={accounts} open={open} frame={(filters) => (
        // One box for both, always as tall as the taller of the two.
        <DropReveal open={panel !== null} card="mb-3 rounded-[calc(18px*var(--rk))]" inner="grid" data-filter-panel={arranging ? undefined : ''} data-dash-arrange={arranging ? '' : undefined}>
          <Half on={!arranging}>{filters}</Half>
          <Half on={arranging}><div className="px-4 py-3"><DashRowEditor /></div></Half>
        </DropReveal>
      )} />

      {d.total.trades === 0 ? (
        <div className="glass rounded-[calc(24px*var(--rk))] p-10 text-center text-[13px]" style={{ color: 'var(--text-dim)' }} data-dash-empty>
          <p>Nothing logged in this view yet <span style={{ color: 'var(--text-faint)' }}>· {scope}</span></p>
          <Link href="/new" className="mt-2 inline-block text-[12px] font-medium" style={{ color: 'rgb(var(--accent))' }}>Log a trade →</Link>
        </div>
      ) : (
        // One screen: three rows, the middle one takes what is left.
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          {(b.hero || b.tiles) && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {b.hero && <NetPnl d={d} money={money} />}
              {b.tiles && <Tiles d={d} money={money} />}
            </div>
          )}
          {(b.chart || b.week) && (
            <div className="grid min-h-[13rem] flex-1 gap-3 lg:grid-cols-[1.7fr_1fr]">
              {b.chart && <Card title="Daily net cumulative" note={money ? 'P&L at the close of each day traded' : 'R at the close of each day traded'} grow delay={STEP * 4}><DailyCurve d={d} money={money} /></Card>}
              {b.week && <Card title="This week" note="Net per day" grow delay={STEP * 5}><Week d={d} money={money} today={today} /></Card>}
            </div>
          )}
          <DashRow slots={prefs.dashRow} d={d} money={money} builtIn={{
            score: <Card title="Discipline score" note="Hover or tap an axis" delay={STEP * 6}><Score d={d} enabled={prefs.scoreAxes} /></Card>,
            recent: <Card title="Recent trades" delay={STEP * 7}><Recent d={d} money={money} openIn={prefs.openTradeIn} /></Card>,
            prop: <PropMini detail frame={(list) => <Card title="Prop accounts" grow onTitle={() => navigate('/prop')}>{list}</Card>} empty={null} />,
          }} />
        </div>
      )}
    </div>
  );
}





function Week({ d, money, today }: { d: DashboardData; money: boolean; today: string }) {
  const vals = d.week.map((w) => (money ? w.money ?? 0 : w.r));
  const max = Math.max(1e-9, ...vals.map(Math.abs));
  const net = vals.reduce((s, v) => s + v, 0);
  return (
    <div className="flex h-full min-h-[9rem] flex-col" data-dash-week>
      {d.week.some((w) => w.trades)
        ? <div className="mb-1 text-[18px] font-semibold tabular-nums" style={{ color: tone(net) }} data-money={money ? '' : undefined}>{money ? usd(net) : rr(net, 1)}</div>
        : <div className="mb-1 text-[12.5px]" style={{ color: 'var(--text-faint)' }}>No trades yet this week.</div>}
      <div className="flex min-h-0 flex-1 items-end gap-2">
        {d.week.map((w, i) => {
          const v = vals[i];
          return (
            <div key={w.day} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${w.day}: ${w.trades} trade${w.trades === 1 ? '' : 's'}, ${money ? usd(v) : rr(v, 1)}`}>
              <motion.div initial={{ height: 0 }} animate={{ height: `${Math.max(w.trades ? 6 : 2, (Math.abs(v) / max) * 85)}%` }} transition={springSoft}
                className="w-full rounded-[6px]"
                style={{ background: !w.trades ? 'var(--glass-stroke)' : v >= 0 ? 'rgb(var(--outcome-win) / 0.75)' : 'rgb(var(--outcome-loss) / 0.75)',
                  outline: w.day === today ? '1.5px solid rgb(var(--accent) / 0.6)' : undefined, outlineOffset: 2 }} />
              <span className="text-[10px]" style={{ color: w.day === today ? 'rgb(var(--accent))' : 'var(--text-faint)' }}>
                {new Date(`${w.day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'narrow' })}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Recent({ d, money, openIn }: { d: DashboardData; money: boolean; openIn: 'page' | 'board' }) {
  return (
    <ul className="divide-y" style={{ borderColor: 'var(--glass-stroke)' }} data-dash-recent>
      {d.recent.slice(0, 5).map((t) => (
        <li key={t.id}>
          <button type="button" className="flex w-full items-center justify-between gap-3 py-1.5 text-left text-[12px] hover:opacity-80"
            onClick={() => openTrade(t.id, openIn)}
            title="Open on the board">
            <span className="min-w-0 truncate">
              <b className="font-medium">{t.setup} {t.direction}</b>
              <span style={{ color: 'var(--text-faint)' }}> · {new Date(`${t.day}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} · {t.account.replace(' (FX Replay)', '')}</span>
            </span>
            <span className="shrink-0 font-semibold tabular-nums" style={{ color: tone(t.r) }} data-money={money && t.money != null ? '' : undefined}>
              {money && t.money != null ? usd(t.money) : rr(t.r)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
