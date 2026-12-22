import { onAccounts } from '@/lib/tradeCopies';
import { NextResponse } from 'next/server';
import { listTrades } from '@/db/trades';
import { ACCOUNT_VALUES, accountLabel, countsInStats, isReal, type Account } from '@/lib/domain';
import { SHARE_PERIODS, shareFigures, type SharePeriod } from '@/lib/share';

/**
 * GET ?period=day|week|month&day=YYYY-MM-DD[&account=…] — a share card's figures.
 *
 * Real accounts together unless one account is named: a backtest month is only ever shown as itself, never
 * summed into a real one (lib/domain SEPARATE_ACCOUNTS).
 */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const period = q.get('period') as SharePeriod;
  const day = q.get('day') ?? '';
  if (!SHARE_PERIODS.includes(period) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    return NextResponse.json({ error: 'Expected ?period=day|week|month&day=YYYY-MM-DD.' }, { status: 400 });
  }
  const asked = q.get('account') ?? '';
  const one = (ACCOUNT_VALUES as readonly string[]).includes(asked) ? (asked as Account) : null;
  const trades = onAccounts(listTrades().filter(countsInStats), (t) => (one ? t.account === one : isReal(t.account)));
  return NextResponse.json({ ...shareFigures(trades, period, day), account: one ? accountLabel(one) : 'Real accounts' });
}
