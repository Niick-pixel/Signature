import { NextResponse } from 'next/server';
import { barsCheck, barsSummary, barsTradingDays, importBars, readTradingDay } from '@/db/marketBars';
import { TIMEFRAMES, type Timeframe } from '@/lib/bars/bars';

export const dynamic = 'force-dynamic';

/**
 * Replay data (Settings → Replay data). Signature downloads nothing: the bars come from CSVs the trader
 * downloaded from Dukascopy (./csv), or a folder `npm run fetch-bars` wrote.
 *
 * GET                     what is in the folder, and the trading days it can play
 * GET ?check=1            is it all there: missing and short days
 * GET ?day=YYYY-MM-DD&tf= that trading day's bars on a timeframe, padding left out, and its 09:30 New York candle
 */
export async function GET(request: Request) {
  const u = new URL(request.url);
  if (u.searchParams.get('check')) return NextResponse.json(barsCheck());
  const day = u.searchParams.get('day');
  if (day) {
    const tf = (u.searchParams.get('tf') ?? '5m') as Timeframe;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !TIMEFRAMES.includes(tf)) return NextResponse.json({ error: 'Unknown day or timeframe.' }, { status: 400 });
    return NextResponse.json({ day, tf, ...readTradingDay(day, tf) });
  }
  return NextResponse.json({ ...barsSummary(), days: barsTradingDays() });
}

/** { action: 'import', folder }: copy in the bars a fetch wrote to another folder. */
export async function POST(request: Request) {
  const b = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (b?.action !== 'import') return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
  const r = importBars(typeof b.folder === 'string' ? b.folder : '');
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json({ result: r, ...barsSummary(), days: barsTradingDays() });
}
