import { onAccounts, recordedAll } from '@/lib/tradeCopies';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { accountCookie } from '@/lib/account-pref';
import { listTrades } from '@/db/trades';
import { listCashEvents } from '@/db/cash';
import { journalDays } from '@/db/journal';
import { listDailyReviews } from '@/db/reviews';
import { listNoTradeDays } from '@/db/noTrade';
import { standing } from '@/lib/noTrade';
import { ACCOUNT_VALUES, MONEY_ACCOUNTS, isBacktest, isDated, isHypothetical, isReal, isTaken, type Account } from '@/lib/domain';
import { adherenceOf } from '@/lib/adherence';
import { balanceFor } from '@/lib/balance';
import { accountsInUse, forAccount } from '@/lib/stats';
import { cellsByDay, dayKey, monthApart, monthGrid, summarise, type DayCell } from '@/lib/calendar';
import { MonthApart } from '@/components/money/MonthApart';
import { effectiveGrade } from '@/lib/path';
import { SESSIONS } from '@/lib/domain';
import { TitleBarSpace } from '@/components/shell/TitleBar';
import { CalendarFilters } from '@/components/money/CalendarFilters';
import { filterAccounts } from '@/lib/dashboard';
import { Panel, Stat } from '@/components/stats/Bars';
import { BalanceCard } from '@/components/money/BalanceCard';
import { HypotheticalNote, MissedCard } from '@/components/money/MissedCard';
import { ReviewExport } from '@/components/money/ReviewExport';
import { ShareButton } from '@/components/share/ShareButton';
import { MonthPlay } from '@/components/money/MonthPlay';
import { KeyNav } from '@/components/ui/KeyNav';
import { Calendar } from '@/components/money/Calendar';
import { Mornings } from '@/components/money/Mornings';
import { conditions } from '@/lib/conditions';
import { BacktestCard, BacktestNote } from '@/components/money/BacktestCard';
import { CALENDAR_FILTER_COOKIE, drawnFilter } from '@/lib/calendarFilter';
import { localDay } from '@/lib/day';
import { signed } from '@/lib/signed';

export const dynamic = 'force-dynamic';

const usd = (v: number) =>
  `${v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString(undefined, {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  })}`;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * The month, and where the account actually is.
 *
 * A calendar is the one view that makes a bad run visible as a shape rather
 * than as an average. Four red squares in a row is a thing you can point at;
 * the same four trades inside a −3.2R month are invisible.
 */
export default async function CalendarPage(
  { searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> },
) {
  const asParams = await searchParams;
  const jar = await cookies();
  // The saved filter when the address carries none, so the page is drawn once, right (lib/calendarFilter).
  const drawn = drawnFilter(asParams, jar.get(CALENDAR_FILTER_COOKIE)?.value);
  const params: Record<string, string | string[] | undefined> = { month: asParams.month, ...drawn };
  const remembered = jar.get(accountCookie('calendar'))?.value ?? null;
  const asked = typeof params.account === 'string' ? params.account : remembered;

  const all = listTrades();
  const events = listCashEvents();

  /*
    Accounts you can switch to: any with trades, plus any you have put money
    into. A freshly funded account has no trades yet and would otherwise be
    unreachable from here — which is exactly the moment you want to look at it.
  */
  const traded = accountsInUse(all);
  const funded = [...new Set(events.map((e) => e.account))]
    .filter((a) => !traded.some((t) => t.account === a))
    .map((account) => ({ account, count: 0 }));
  const accounts = [...traded, ...funded];
  // The journal's filter offers the same accounts as the Dashboard and Stats, and any account with money but no trades.
  // Every account type is offered already (lib/dashboard filterAccounts); one with money but no trades is not listed twice.
  const listed = filterAccounts(all);
  const filterOptions = [...listed, ...funded.filter((f) => !listed.some((o) => o.key === f.account)).map((f) => ({ key: f.account, label: f.account, n: 0 }))];

  /*
    Opens on a real account rather than on 'All'.

    'All' has no balance — backtest dollars and live dollars are not the same
    dollars — so defaulting to it meant the first thing this page ever showed
    was an empty card explaining why it could not answer. It now opens on the
    busiest account that is still OFFERED — landing on a retired backtest
    account because it happens to hold the most history is the same mistake in
    a different direction — then on wherever the money is, and only on 'All'
    when that is explicitly asked for.
  */
  // A real account, never Missed: the calendar opens on money that moved.
  const offered = accounts.find((a) => MONEY_ACCOUNTS.includes(a.account));
  const fallback: Account = offered?.account
    ?? events[0]?.account
    ?? accounts[0]?.account
    ?? 'Live';
  // "real" (the filter's Real only, no account picked): every real account together, as All without the backtests.
  const realOnly = asked === 'real';
  const account: Account | 'All' = asked === 'All' || realOnly
    ? 'All'
    : asked && (ACCOUNT_VALUES as readonly string[]).includes(asked)
      ? (asked as Account)
      : fallback;
  // On its own, Backtest has a calendar like any account — each backtest on
  // the day it was logged (the form's default) — but never in All, and never
  // an undated one, which has no day.
  // The journal's filter (components/money/CalendarFilters): a label under the account, sessions, directions, pre-graded.
  const one = (k: string) => (typeof params[k] === 'string' ? params[k] as string : '');
  // Several accounts picked (accts=Backtest,Demo|eval 2,Live): their days added together, each backtest on its replay day.
  const several = one('accts').split(',').filter(Boolean)
    .map((k) => ({ key: k, account: k.split('|')[0] as Account, label: (k.split('|')[1] ?? '').trim().toLowerCase() }))
    .filter((x) => (ACCOUNT_VALUES as readonly string[]).includes(x.account));
  const multi = several.length > 1 ? several : null;
  const backtest = !multi && account !== 'All' && isBacktest(account);
  const label = one('label').trim().toLowerCase();
  const sessions = one('session').split(',').filter(Boolean);
  const dirs = one('dir').split(',').filter(Boolean);
  const pregraded = one('pregraded') === '1';
  const keep = (t: (typeof all)[number]) => (!realOnly || isReal(t.account))
    && (!label || (t.account_label ?? '').trim().toLowerCase() === label)
    && (!sessions.length || sessions.includes(t.session ?? '')) && (!dirs.length || dirs.includes(t.direction))
    && (!pregraded || !t.graded_post_hoc);
  const labelled = (ts: typeof all) => (label ? onAccounts(ts, (t) => (t.account_label ?? '').trim().toLowerCase() === label) : ts);
  const inPicked = (t: (typeof all)[number]) => multi!.some((m) => m.account === t.account && (!m.label || (t.account_label ?? '').trim().toLowerCase() === m.label))
    && (!isBacktest(t.account) || isDated(t));
  const scoped = multi ? onAccounts(all, inPicked).filter(keep)
    : labelled(backtest ? forAccount(all, account).filter(isDated) : forAccount(all, account)).filter(keep);
  const balance = balanceFor(all, events, account);
  const visibleEvents = account === 'All' ? events : events.filter((e) => e.account === account);

  const now = new Date();
  const asMonth = typeof params.month === 'string' && /^\d{4}-\d{2}$/.test(params.month)
    ? params.month
    : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const year = Number(asMonth.slice(0, 4));
  const month = Number(asMonth.slice(5, 7)) - 1;

  /*
    Rule breaks are derived from the checklist, the same as everywhere else, so
    the marker on a square means what the Adherence panel means.
  */
  const broken = new Set(scoped.filter((t) => adherenceOf(t) === 'broken').map((t) => t.id));
  const cells = cellsByDay(scoped, broken);

  const grid = monthGrid(year, month);
  const inMonth: DayCell[] = grid
    .filter((d): d is string => d !== null)
    .map((d) => cells.get(d))
    .filter((c): c is DayCell => c !== undefined);
  const summary = summarise(inMonth);

  // Intensity is scaled to this month's own biggest day, so a quiet month is
  // still readable and a brutal one does not saturate into one block of red.
  const scale = Math.max(
    ...inMonth.map((c) => Math.abs(c.pnl ?? c.totalR)),
    0.0001,
  );

  const shift = (by: number) => {
    const d = new Date(Date.UTC(year, month + by, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  };
  // Month links keep the filter (account, label, session, direction, grading).
  const carried = Object.fromEntries(['account', 'accts', 'label', 'session', 'dir', 'pregraded'].map((k) => [k, one(k)]).filter(([, v]) => v));
  const href = (m: string) => `/calendar?${new URLSearchParams({ ...carried, month: m })}`;
  const today = localDay();

  // A day counts as written on if it has a journal page or a daily review.
  const reviews = listDailyReviews();
  const written = new Set([
    ...journalDays(),
    ...reviews.map((r) => r.day),
  ]);

  // Days marked as no-trade days and not traded on any real account since; a replayed calendar has none.
  const satOut = backtest || (multi && multi.every((m) => isBacktest(m.account))) ? new Map<string, string>()
    : new Map(standing(listNoTradeDays(), all).map((e) => [e.day, e.reason]));
  const satOutHere = grid.filter((d) => d && satOut.has(d) && !cells.has(d)).length;

  // The month taken apart: weekday, session, grade, streaks — the trades inside this month's grid.
  const monthTrades = scoped.filter((t) => grid.includes(dayKey(t.date)));
  const apart = monthApart(monthTrades, inMonth, (t) => effectiveGrade(t) || null, SESSIONS);

  // Every morning ever reviewed, against this account's trades on those days.
  const mornings = conditions(reviews, scoped);

  return (
    <div className="flex h-dvh flex-col">
      <TitleBarSpace />
      <div className="signature-enter min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[var(--page-wide)] px-6 pb-3 pt-3">
          <CalendarFilters accounts={filterOptions} drawn={drawn} title="Calendar"
            sub={`${MONTHS[month]} ${year} · ${multi ? multi.map((m) => m.key.replace('|', ' · ')).join(' + ') : account === 'All' ? (realOnly ? 'Real accounts' : 'All accounts (mixed)') : account}${label && !multi ? ` · ${one('label')}` : ''}`} />

          <div className="space-y-3">
            {/* Wide: the month on the left, the money and the month's figures in a column beside it — no margins, no scroll for the grid. */}
            <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(19rem,25rem)] xl:items-start">
              <div className="min-w-0">
            <Panel tight
              title={`${MONTHS[month]} ${year}`}
              note="One square per day, coloured by what the day made or lost. A day whose trades were logged before the P&L started saving shows a dash with its R underneath — it has a direction but cannot state an amount. An amber ✕ marks rule breaks, because a red day traded properly and a green day traded badly are not the same day."
            >
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <NavLink href={href(shift(-1))} label="← Previous" />
                <NavLink href={href(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`)} label="This month" />
                <NavLink href={href(shift(1))} label="Next →" />
                <MonthPlay />
                <ReviewExport month={asMonth} label={MONTHS[month]} />
                <ShareButton period="month" day={`${asMonth}-01`} account={!multi && account !== 'All' ? account : undefined} label="Share month" />
                <NavLink href="/consistency" label="Process calendar →" />
                <KeyNav prev={href(shift(-1))} next={href(shift(1))}
                  home={href(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`)} />
              </div>

              <Calendar grid={grid} cells={cells} today={today} scale={scale} written={written} satOut={satOut}
                dayQuery={multi ? `&accts=${encodeURIComponent(multi.map((m) => m.key).join(','))}` : backtest ? `&account=${encodeURIComponent(account)}` : ''} />
            </Panel>

              </div>
              <div className="min-w-0 space-y-5">
            {multi ? (
              <SeveralCard rows={multi.map((m) => {
                const ts = onAccounts(scoped, (t) => t.account === m.account && (!m.label || (t.account_label ?? '').trim().toLowerCase() === m.label)).filter((t) => !t.deleted_at && isTaken(t.outcome) && grid.includes(dayKey(t.date)));
                return { key: m.key, n: ts.length, r: ts.reduce((a, t) => a + (t.r_multiple ?? 0), 0),
                  usd: ts.some((t) => recordedAll(t) != null) ? ts.reduce((a, t) => a + (recordedAll(t) ?? 0), 0) : null, backtest: isBacktest(m.account) };
              })} month={MONTHS[month]} />
            ) : account !== 'All' && isHypothetical(account) ? (
              <>
                <HypotheticalNote />
                <MissedCard trades={scoped} />
              </>
            ) : account !== 'All' && isBacktest(account) ? (
              <>
                <BacktestNote undated={forAccount(all, account).filter((t) => !isDated(t)).length} where="calendar" />
                <BacktestCard trades={forAccount(all, account)} />
              </>
            ) : (
              <BalanceCard balance={balance} account={account} events={visibleEvents} />
            )}

            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6 xl:grid-cols-3" data-month-figures>
              <Stat
                label="Month P&L"
                value={summary.net == null ? '—' : usd(summary.net)}
                sub={summary.unpriced > 0
                  ? `${summary.unpriced} with no $ recorded`
                  : `${summary.taken} taken`}
                tone={(summary.net ?? 0) > 0 ? 'win' : (summary.net ?? 0) < 0 ? 'loss' : null}
              />
              <Stat
                label="Month R"
                value={summary.taken ? `${signed(summary.totalR, 1)}R` : '—'}
                sub={summary.taken ? 'R, whatever the size' : 'Nothing traded'}
                tone={summary.totalR > 0 ? 'win' : summary.totalR < 0 ? 'loss' : null}
              />
              <Stat
                label="Green / red"
                value={`${summary.greenDays} / ${summary.redDays}`}
                sub={summary.tradedDays ? `${summary.tradedDays} day${summary.tradedDays === 1 ? '' : 's'} traded${satOutHere ? ` · ${satOutHere} no-trade` : ''}` : satOutHere ? `${satOutHere} no-trade day${satOutHere === 1 ? '' : 's'}` : 'Nothing traded'}
              />
              <Stat
                label="Best day"
                value={summary.best?.pnl != null && summary.best.pnl > 0 ? usd(summary.best.pnl) : '—'}
                sub={summary.best?.pnl != null && summary.best.pnl > 0 ? `${summary.best.day} · ${summary.best.taken} taken` : 'No green day with $'}
                tone={summary.best?.pnl != null && summary.best.pnl > 0 ? 'win' : null}
              />
              <Stat
                label="Win rate"
                value={summary.taken ? `${Math.round((inMonth.reduce((a, c) => a + c.wins, 0) / Math.max(1, inMonth.reduce((a, c) => a + c.wins + c.losses, 0))) * 100)}%` : '—'}
                sub={summary.taken ? `${inMonth.reduce((a, c) => a + c.wins, 0)} won · ${inMonth.reduce((a, c) => a + c.losses, 0)} lost` : 'Nothing decided'}
              />
              <Stat
                label="Worst day"
                value={summary.worstDayLoss == null ? '—' : usd(-summary.worstDayLoss)}
                sub={summary.worst ? `${summary.worst.day} · ${summary.worst.taken} taken` : 'No red day with $'}
                tone={summary.worstDayLoss ? 'loss' : null}
              />
            </div>

              </div>
            </div>

            {/* Full width under the month: three questions side by side, so the page does not run on down a narrow column. */}
            <Panel tight
              title="Your mornings, against your trading"
              note={`Every daily review you have written, not only this month's — a pattern needs more mornings than one month holds. The trades are ${multi ? multi.map((m) => m.key.replace('|', ' · ')).join(', ') : account === 'All' ? 'every account' : `the ${account} account`}'s on those days. A bucket with fewer than five mornings is faded: that is an anecdote, not a pattern.`}
            >
              <Mornings data={mornings} />
            </Panel>

            {/* Under the mornings: where the month's R came from — four cards, no frame around them. */}
            <MonthApart data={apart} month={MONTHS[month]} />

          </div>
        </div>
      </div>
    </div>
  );
}

function NavLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} prefetch={false} className="bar-ctl" data-bar="action">
      {label}
    </Link>
  );
}

/** Several accounts at once: each one's month beside the others. Backtest R is replayed, never added to real money. */
function SeveralCard({ rows, month }: { rows: Array<{ key: string; n: number; r: number; usd: number | null; backtest: boolean }>; month: string }) {
  const tone = (v: number) => (v > 0 ? 'rgb(var(--outcome-win))' : v < 0 ? 'rgb(var(--outcome-loss))' : 'var(--text-dim)');
  return (
    <div className="glass lg-card rounded-[calc(22px*var(--rk))] p-5" data-several-accounts>
      <div className="text-[11px] font-medium uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }}>{month} · {rows.length} accounts together</div>
      <ul className="mt-3 space-y-2">
        {rows.map((x) => (
          <li key={x.key} className="flex items-baseline justify-between gap-3 border-b pb-2 text-[13px] last:border-0" style={{ borderColor: 'var(--glass-stroke)' }} data-several-row={x.key}>
            <span className="min-w-0 truncate font-medium">{x.key.replace('|', ' · ')}{x.backtest && <span className="ml-1.5 text-[11px] font-normal" style={{ color: 'var(--text-faint)' }}>replayed</span>}</span>
            <span className="shrink-0 tabular-nums" style={{ color: 'var(--text-dim)' }}>{x.n} trade{x.n === 1 ? '' : 's'}</span>
            <span className="w-16 shrink-0 text-right font-semibold tabular-nums" style={{ color: tone(x.r) }}>{signed(x.r, 1)}R</span>
            <span className="w-20 shrink-0 text-right tabular-nums" style={{ color: x.usd == null ? 'var(--text-faint)' : tone(x.usd) }}>{x.usd == null ? '—' : usd(x.usd)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11.5px] leading-snug" style={{ color: 'var(--text-faint)' }}>The squares add these accounts up day by day. Balances stay per account: pick one to see its money.</p>
    </div>
  );
}
