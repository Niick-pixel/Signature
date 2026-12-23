import { NextResponse } from 'next/server';
import { answerColdRead, coldDays, coldOverview, coldUnmarked, nextColdDay, nextColdItem } from '@/db/coldRead';

export const dynamic = 'force-dynamic';

/** Cold Read: the stats, the pool, how many loaded days can be dealt; ?unmarked=1: the screenshots waiting for their entry line. */
export async function GET(request: Request) {
  if (new URL(request.url).searchParams.get('unmarked')) return NextResponse.json(coldUnmarked());
  return NextResponse.json({ ...coldOverview(), days: coldDays() });
}

/**
 * { action: 'next' }                                   the next item (nothing dated), its clock starting now
 * { action: 'day' }                                    a random moment of a loaded day (nothing dated, never stored)
 * { action: 'answer', readId, rows, choice, target, limit }   the answer; returns the reveal
 */
export async function POST(request: Request) {
  const b = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (b?.action === 'next') {
    const item = nextColdItem();
    return item ? NextResponse.json(item) : NextResponse.json({ error: 'Nothing to read: every item was shown in the last 30 days, or there are none yet.' }, { status: 404 });
  }
  if (b?.action === 'day') {
    const item = nextColdDay();
    return item ? NextResponse.json(item) : NextResponse.json({ error: 'No loaded day is whole enough: add price data in the Replay (eleven trading days or more).' }, { status: 404 });
  }
  if (b?.action === 'answer' && typeof b.readId === 'string') {
    const r = answerColdRead(b.readId, b);
    return r.ok ? NextResponse.json(r.reveal) : NextResponse.json({ error: r.why }, { status: 400 });
  }
  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
}
