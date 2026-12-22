'use client';

import { signed } from '@/lib/signed';
import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import { CloseX } from '@/components/review/CloseX';
import { NoTrade } from '@/components/review/NoTrade';
import { TodayNotifications } from './TodayNotifications';
import { openTrade } from '@/components/trade/openTrade';
import { PropMini } from '@/components/prop/PropMini';
import { BOARD_SHOWN } from '@/lib/keys';
import { JOURNAL_CHANGED } from '@/lib/freshness';
import { localDay } from '@/lib/day';
import { RecentForm } from '@/components/stats/RecentForm';
import { ReadinessShape } from '@/components/shell/ReadinessShape';
import { readinessLine, type Readiness } from '@/lib/readiness';
import type { RecentFormData } from '@/lib/recentForm';
import { navigate } from '@/lib/nav';
import { openGoals } from '@/components/goals/GoalsSheet';
import type { Goal, GoalProgress } from '@/lib/goals';
import { springSoft, exitQuick } from '@/lib/motion';
import { RingLegend, Rings } from '@/components/consistency/Rings';
import type { ProcessOverview } from '@/db/consistency';

interface TodayData {
  tilt?: { lossAt: string; lossR: number; minutesSince: number | null; fastUnder: number; usualWait: number | null; tiltedAvg: number | null; patientAvg: number | null; flaggedToday: number } | null;
  grade?: { score: number | null; letter: string | null; trades: number; parts: Array<{ id: string; label: string; kept: boolean | null; detail: string }> };
  pastGrades?: Array<{ day: string; score: number | null; letter: string | null }>;
  form?: RecentFormData;
  intention?: string | null;
  readiness?: Readiness | null;
  plan: Array<{ label: string; value: string }>;
  prep: { done: number; total: number; started: boolean };
  rules: { trades: number; kept: number; broken: Array<{ short: string; count: number }> };
  recent: Array<{ id: string; at: string; undated?: boolean; account: string; setup: string; direction: string; outcome: string; r: number | null; money: number | null }>;
}

const FOLD_KEY = 'signature:today-folded';
const usd = (v: number) => `${v < 0 ? '−' : '+'}$${Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const rr = (v: number | null) => (v == null ? '—' : `${signed(v, 2)}R`);

/**
 * The Today panel, on the right: the process rings, the notifications (they
 * stay here until done — each clears itself once its thing is done), goals,
 * the rules kept today, and the last trades. Where it shows, and every section, is in Settings →
 * Today panel; it folds to a thin tab at any time.
 */
export function TodayPanel() {
  const path = usePathname();
  const { prefs } = usePreferences();
  const [data, setData] = useState<TodayData | null>(null);
  const [folded, setFolded] = useState(false);
  const [goals, setGoals] = useState<Array<{ goal: Goal; progress: GoalProgress }>>([]);
  const [process, setProcess] = useState<ProcessOverview | null>(null);

  const load = useCallback(() => {
    const today = localDay();
    fetch(`/api/today?today=${today}`).then((r) => (r.ok ? r.json() : null)).then(setData).catch(() => {});
    fetch(`/api/consistency?today=${today}&from=${today}`).then((r) => (r.ok ? r.json() : null)).then(setProcess).catch(() => {});
    fetch(`/api/goals?today=${today}`).then((r) => (r.ok ? r.json() : null)).then((d) => setGoals((d?.goals ?? []).filter((g: { goal: Goal }) => !g.goal.archived))).catch(() => {});
  }, []);
  useEffect(() => {
    try {
      setFolded(window.localStorage.getItem(FOLD_KEY) === '1');
    } catch { /* fresh */ }
  }, []);
  const where = prefs.sidebar;
  const shown = where === 'everywhere' || (where === 'dashboard' && path === '/dashboard');
  useEffect(() => {
    if (!shown) return;
    load();
    // 'signature:prep' is PREP_SAVED: a plan saved ticks the Prep ring at once.
    const events = [BOARD_SHOWN, JOURNAL_CHANGED, 'signature:prep', 'signature:checkin', 'focus'];
    for (const e of events) window.addEventListener(e, load);
    return () => { for (const e of events) window.removeEventListener(e, load); };
  }, [shown, load]);

  // The tilt line counts minutes since the loss: keep it current while it shows.
  useEffect(() => {
    if (!shown || !data?.tilt) return;
    const id = window.setInterval(load, 60_000);
    return () => window.clearInterval(id);
  }, [shown, data?.tilt, load]);

  const open = shown && path !== '/new' && !folded;
  // Tells the page to leave room on the right for the panel.
  useEffect(() => {
    const root = document.documentElement;
    if (open) root.dataset.todayOpen = 'true'; else delete root.dataset.todayOpen;
    return () => { delete root.dataset.todayOpen; };
  }, [open]);

  if (!shown || path === '/new') return null;
  const fold = (v: boolean) => { setFolded(v); try { window.localStorage.setItem(FOLD_KEY, v ? '1' : '0'); } catch { /* fine */ } };
  const s = prefs.sidebarSections;

  return (
    <AnimatePresence initial={false}>
      {folded ? (
        <motion.button key="tab" type="button" onClick={() => fold(false)} data-today="folded"
          initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, transition: exitQuick }} transition={springSoft}
          className="fixed right-0 top-1/3 z-[40] rounded-l-[12px] border border-r-0 px-1.5 py-3 text-[11px] font-medium [writing-mode:vertical-rl]"
          style={{ background: 'var(--bg-raised)', borderColor: 'var(--glass-stroke)', color: 'rgb(var(--accent))', boxShadow: 'var(--shadow-card)' }}>
          Today
        </motion.button>
      ) : (
        <motion.aside key="panel" data-today="open"
          initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 12, transition: exitQuick }} transition={springSoft}
          className="fixed bottom-4 right-4 top-[3.4rem] z-[40] flex w-[19rem] flex-col overflow-hidden rounded-[calc(22px*var(--rk))] border"
          style={{ background: 'color-mix(in srgb, var(--bg-raised) 97%, transparent)', borderColor: 'var(--glass-stroke)', boxShadow: 'var(--shadow-panel)' }}>
          <div className="flex items-center justify-between px-4 pb-1 pt-3.5">
            <h2 className="text-[13px] font-semibold tracking-tight">Today</h2>
            <CloseX kind="minimize" onClick={() => fold(true)} label="Fold to the edge" />
          </div>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-4 pt-2 text-[12px]">
            {prefs.tiltWatch && data?.tilt && <TiltLine t={data.tilt} />}
            {data?.intention && (
              <Section title="Today I’m working on">
                <p className="leading-snug" style={{ color: 'var(--text)' }} data-today-intention>{data.intention}</p>
              </Section>
            )}
            {data?.readiness && (
              <Section title="This morning">
                <div className="flex items-center gap-3" data-today-readiness>
                  <ReadinessShape value={data.readiness} size={58} />
                  <p className="min-w-0 flex-1 leading-snug first-letter:uppercase" style={{ color: 'var(--text-dim)' }}>{readinessLine(data.readiness)}</p>
                </div>
              </Section>
            )}
            {s.rings && process && (
              <Section title="Process" right={process.streak.current ? `${process.streak.current} day${process.streak.current === 1 ? '' : 's'} in a row` : undefined}>
                <button type="button" onClick={() => navigate('/consistency')} data-today-rings className="flex w-full items-center gap-3 text-left" title="Your week in process">
                  <Rings day={process.today} size={64} />
                  <div className="min-w-0 flex-1"><RingLegend day={process.today} /></div>
                </button>
                {!process.today.tradingDay && <Faint>{process.today.holiday ? `${process.today.holiday} — markets closed.` : 'Not a trading day — the streak waits.'}</Faint>}
              </Section>
            )}
            {s.notifications && <TodayNotifications />}
            {s.goals && goals.length > 0 && (
              <Section title="Goals" right={`${goals.filter((g) => g.progress.todayOk).length}/${goals.filter((g) => g.progress.todayOk != null).length} today`}>
                <ul className="space-y-1" data-today-goals>
                  {goals.slice(0, 5).map(({ goal, progress: p }) => (
                    <li key={goal.id}>
                      <button type="button" onClick={openGoals} className="flex w-full items-start gap-2 text-left hover:opacity-80"
                        title={p.lastBroken ? `Last broken ${p.lastBroken.day}: ${p.lastBroken.why}` : 'Not broken yet'}>
                        <span className="mt-[1px] text-[11px]" style={{ color: p.todayOk == null ? 'var(--text-faint)' : p.todayOk ? 'rgb(var(--outcome-win))' : 'rgb(var(--outcome-loss))' }}>
                          {p.todayOk == null ? '·' : p.todayOk ? '✓' : '✗'}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{goal.title}</span>
                        <span className="shrink-0 tabular-nums" style={{ color: 'var(--text-faint)' }}>{p.streak}{p.unit === 'week' ? 'w' : 'd'}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </Section>
            )}
            {s.rules && (
              <Section title="Rules today" right={data?.rules.trades ? `${data.rules.kept}/${data.rules.trades} kept` : undefined}>
                {!data?.rules.trades ? <><Faint>No trades logged today.</Faint>{/* Only once the day is read: offered before, it went away under the pointer on a day with trades. */}{data && <div className="mt-2 empty:hidden"><NoTrade day={localDay()} compact /></div>}</>
                  : data.rules.broken.length === 0 ? <p style={{ color: 'rgb(var(--outcome-win))' }}>Every rule kept.</p>
                  : <div className="flex flex-wrap gap-1">{data.rules.broken.map((b) => (
                      <span key={b.short} className="rounded-full border px-2 py-0.5 text-[11px]" style={{ borderColor: 'rgb(var(--outcome-loss) / 0.3)', color: 'rgb(var(--outcome-loss))' }}>
                        {b.short}{b.count > 1 ? ` ×${b.count}` : ''}
                      </span>))}</div>}
              </Section>
            )}
            {s.rules && data?.form && data.form.squares.length > 0 && (
              <Section title="Recent form" right={`${data.form.kept}/${data.form.squares.length} by the rules`}>
                <RecentForm form={data.form} />
              </Section>
            )}
            {s.prop && <PropSection />}
            {s.recent && (
              <Section title="Recent trades">
                {!data?.recent.length ? <Faint>Nothing logged yet.</Faint> : (
                  <ul className="space-y-1.5">
                    {data.recent.map((t) => (
                      <li key={t.id}>
                        <button type="button" className="flex w-full items-baseline justify-between gap-2 text-left hover:opacity-80" title={prefs.openTradeIn === 'page' ? 'Open the trade' : 'Open on the board'}
                          onClick={() => openTrade(t.id, prefs.openTradeIn)}>
                          <span className="min-w-0 truncate">
                            <b className="font-medium">{t.setup} {t.direction === 'Long' ? '↗' : '↘'}</b>
                            <span style={{ color: 'var(--text-faint)' }}> · {t.undated ? 'Undated' : new Date(`${t.at.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} · {t.account.replace(' (FX Replay)', '')}</span>
                          </span>
                          <span className="shrink-0 font-semibold tabular-nums"
                            style={{ color: (t.r ?? 0) > 0 ? 'rgb(var(--outcome-win))' : (t.r ?? 0) < 0 ? 'rgb(var(--outcome-loss))' : 'var(--text-dim)' }}
                            data-money={prefs.dashUnit === 'money' && t.money != null ? '' : undefined}>
                            {prefs.dashUnit === 'money' && t.money != null ? usd(t.money) : rr(t.r)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            )}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

function Section({ title, right, children }: { title: string; right?: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-1.5 flex items-baseline justify-between">
        <span className="text-[10px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>{title}</span>
        {right && <span className="text-[10.5px] tabular-nums" style={{ color: 'var(--text-faint)' }}>{right}</span>}
      </div>
      {children}
    </section>
  );
}

/** Prop accounts: shown only when there are active ones. */
function PropSection() {
  return <PropMini frame={(list) => <Section title="Prop accounts">{list}</Section>} />;
}

/** After a loss: how long ago, and what waiting has been worth. A line to read, never a lock. */
function TiltLine({ t }: { t: NonNullable<TodayData['tilt']> }) {
  const wait = t.usualWait ?? t.fastUnder;
  const left = t.minutesSince != null ? Math.max(0, t.fastUnder - t.minutesSince) : null;
  return (
    <div className="rounded-[calc(14px*var(--rk))] border px-3 py-2.5" data-today-tilt
      style={{ borderColor: 'rgb(var(--outcome-loss) / 0.3)', background: 'rgb(var(--outcome-loss) / 0.06)' }}>
      <div className="text-[10px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'rgb(var(--outcome-loss))' }}>Tilt watch</div>
      <p className="mt-1 leading-snug">
        Last trade a {rr(t.lossR)} loss at {t.lossAt}{t.minutesSince != null ? `, ${t.minutesSince} min ago` : ''}.
        {left ? ` Your usual wait is ${wait} min — ${left} more before it is not a fast re-entry.` : ` Your usual wait (${wait} min) has passed.`}
      </p>
      {t.tiltedAvg != null && t.patientAvg != null && (
        <p className="mt-1 text-[11px]" style={{ color: 'var(--text-dim)' }}>Fast or sized-up re-entries: {rr(t.tiltedAvg)} each. Patient ones: {rr(t.patientAvg)}.</p>
      )}
      {t.flaggedToday > 0 && <p className="mt-1 text-[11px]" style={{ color: 'rgb(var(--outcome-loss))' }}>{t.flaggedToday} tilted re-entr{t.flaggedToday === 1 ? 'y' : 'ies'} already today.</p>}
    </div>
  );
}

const Faint = ({ children }: { children: React.ReactNode }) => <p style={{ color: 'var(--text-faint)' }}>{children}</p>;
