import { NextResponse } from 'next/server';
import { answerColdRead, coldOverview, nextColdItem } from '@/db/coldRead';

export const dynamic = 'force-dynamic';

/** Cold Read: the stats and the pool. */
export async function GET() {
  return NextResponse.json(coldOverview());
}

/**
 * { action: 'next' }                                   the next item (nothing dated), its clock starting now
 * { action: 'answer', readId, rows, choice, target, limit }   the answer; returns the reveal
 */
export async function POST(request: Request) {
  const b = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (b?.action === 'next') {
    const item = nextColdItem();
    return item ? NextResponse.json(item) : NextResponse.json({ error: 'Nothing to read: every item was shown in the last 30 days, or there are none yet.' }, { status: 404 });
  }
  if (b?.action === 'answer' && typeof b.readId === 'string') {
    const r = answerColdRead(b.readId, b);
    return r.ok ? NextResponse.json(r.reveal) : NextResponse.json({ error: r.why }, { status: 400 });
  }
  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
}
