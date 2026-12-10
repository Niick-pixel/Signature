import { NextResponse } from 'next/server';
import { listTrades } from '@/db/trades';
import { EMPTY_FIGURES, welcomeFigures } from '@/lib/welcome';

/** GET ?today=YYYY-MM-DD — the daily welcome's figures (real accounts, taken trades). */
export async function GET(request: Request) {
  const today = new URL(request.url).searchParams.get('today') ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) return NextResponse.json({ error: 'Expected ?today=YYYY-MM-DD.' }, { status: 400 });
  try {
    return NextResponse.json(welcomeFigures(listTrades(), today));
  } catch (e) {
    // A bad row must never cost the day its welcome: the screen opens without the figures, and says so.
    console.error('[welcome] figures failed:', e);
    return NextResponse.json({ ...EMPTY_FIGURES, unavailable: true });
  }
}
