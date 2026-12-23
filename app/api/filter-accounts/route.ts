import { NextResponse } from 'next/server';
import { listCashEvents } from '@/db/cash';
import { listTrades } from '@/db/trades';
import { filterAccounts } from '@/lib/dashboard';

export const dynamic = 'force-dynamic';

/** GET: the accounts the title bar's menu offers, each with its trades, and any account with money but no trades yet. */
export async function GET() {
  const listed = filterAccounts(listTrades());
  const funded = [...new Set(listCashEvents().map((e) => String(e.account)))].filter((a) => !listed.some((o) => o.key === a));
  return NextResponse.json([...listed, ...funded.map((a) => ({ key: a, label: a, n: 0 }))]);
}
