import { NextResponse } from 'next/server';
import { saveCopies } from '@/db/tradeAccounts';
import { getTrade } from '@/db/trades';
import { optionsNow, readCopies } from './shared';

/** GET — the accounts a trade can also be put on: active prop accounts, and those traded lately. */
export async function GET(request: Request) {
  const asked = new URL(request.url).searchParams.get('today') ?? '';
  return NextResponse.json({ options: optionsNow(/^\d{4}-\d{2}-\d{2}$/.test(asked) ? asked : undefined) });
}

/** PUT { id, accounts: [{ account, account_label, contracts?, pnl_dollars? }] } — the other accounts of one trade, all of them. */
export async function PUT(request: Request) {
  const b = await request.json().catch(() => null) as { id?: unknown; accounts?: unknown } | null;
  const trade = typeof b?.id === 'string' ? getTrade(b.id) : null;
  if (!trade || !Array.isArray(b?.accounts)) return NextResponse.json({ error: 'Expected { id, accounts: [] } for a trade in the journal.' }, { status: trade ? 400 : 404 });
  saveCopies(trade.id, trade, readCopies(b.accounts, trade.outcome), optionsNow());
  return NextResponse.json(getTrade(trade.id));
}
