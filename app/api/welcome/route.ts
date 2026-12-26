import { NextResponse } from 'next/server';
import { listTrades } from '@/db/trades';
import { getPrep } from '@/db/prep';
import { propOverview } from '@/db/prop';
import { getRuleSettings } from '@/db/rules';
import { stopAfterFor } from '@/lib/rules';
import { EMPTY_FIGURES, welcomeFigures, welcomeLimits, type WelcomeLimits } from '@/lib/welcome';
import type { Trade } from '@/lib/types';

/** Your own limits; without them the welcome shows the results alone. */
function limitsFor(trades: Trade[], today: string): WelcomeLimits | undefined {
  try {
    const rules = getRuleSettings();
    const rooms = propOverview(today).filter((p) => p.account.status === 'active' && !p.standing.breachedOn).map((p) => p.standing.room);
    return welcomeLimits(trades, { stopAfter: stopAfterFor(getPrep(today)?.data ?? null, rules), minConfidence: rules.minConfidence }, rooms);
  } catch (e) { console.error('[welcome] limits failed:', e); return undefined; }
}

/** GET ?today=YYYY-MM-DD — the daily welcome's figures (real accounts, taken trades). */
export async function GET(request: Request) {
  const today = new URL(request.url).searchParams.get('today') ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) return NextResponse.json({ error: 'Expected ?today=YYYY-MM-DD.' }, { status: 400 });
  try {
    const trades = listTrades();
    return NextResponse.json({ ...welcomeFigures(trades, today), limits: limitsFor(trades, today) });
  } catch (e) {
    // A bad row must never cost the day its welcome: the screen opens without the figures, and says so.
    console.error('[welcome] figures failed:', e);
    return NextResponse.json({ ...EMPTY_FIGURES, unavailable: true });
  }
}
