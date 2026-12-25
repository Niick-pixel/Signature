import { onAccounts } from '@/lib/tradeCopies';
import { listTrades } from '@/db/trades';
import { getDailyReview } from '@/db/reviews';
import { TitleBarSpace } from '@/components/shell/TitleBar';
import { DailyReviewForm } from '@/components/review/DailyReviewForm';
import { NoTrade } from '@/components/review/NoTrade';
import { DayTrades } from '@/components/review/DayTrades';
import { localDay } from '@/lib/day';
import { BACKTEST, isBacktest } from '@/lib/domain';
import { ShareButton } from '@/components/share/ShareButton';

export const dynamic = 'force-dynamic';


/**
 * One record per trading day, independent of whether anything was traded.
 *
 * The bias and the levels are written before the session; what actually
 * happened is written after. Sleep and state of mind are here as correlation
 * data, not as a diary — the question they answer is whether five hours of
 * sleep is what actually breaks the rules.
 */
export default async function DayPage(
  { searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> },
) {
  const asked = (await searchParams).day;
  // From the Backtest calendar: that day's backtests, and only those.
  const sp = await searchParams;
  const backtests = isBacktest(sp.account as string | undefined);
  // From a calendar of several accounts: exactly those accounts' trades that day (dated backtests included).
  const picked = typeof sp.accts === 'string' ? sp.accts.split(',').map((k) => k.split('|')[0]).filter(Boolean) : [];
  const day = typeof asked === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : localDay();
  // Otherwise never a backtest: a day page is a day traded.
  const onDay = onAccounts(listTrades(), (t) => (picked.length ? picked.includes(t.account) && !(isBacktest(t.account) && t.undated)
      : backtests ? isBacktest(t.account) && !t.undated : !isBacktest(t.account)) && t.date.slice(0, 10) === day)
    .sort((a, b) => a.date.localeCompare(b.date));

  return (
    <div className="flex h-dvh flex-col">
      <TitleBarSpace />
      <div className="signature-enter min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[var(--page-read)] space-y-5 px-6 pb-20 pt-4">
          {/*
            The trades first, the writing second. This page is what a calendar
            square opens into, and the square was showing a P&L — landing on a
            form that does not mention the trades is landing on the wrong page.
          */}
          <div className="glass lg-card rounded-[calc(28px*var(--rk))] p-7 sm:p-9">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-[11px] font-medium uppercase tracking-[0.07em]"
                style={{ color: 'var(--text-faint)' }}>
                {backtests ? 'Backtests on this day' : 'Trades on this day'}
              </h2>
              {!picked.length && onDay.length > 0 && <ShareButton period="day" day={day} account={backtests ? BACKTEST : undefined} label="Share day" />}
            </div>
            <DayTrades trades={onDay} />
            {/* A day with no trade can be an entry of its own: one tap, and why. */}
            {!backtests && day <= localDay() && <div className="mt-5 empty:hidden"><NoTrade key={day} day={day} /></div>}
          </div>

          {/* The daily review is about the day traded, not the day replayed. */}
          {!backtests && <DailyReviewForm key={day} day={day} existing={getDailyReview(day)} tradesOnDay={onDay.length} />}
        </div>
      </div>
    </div>
  );
}
