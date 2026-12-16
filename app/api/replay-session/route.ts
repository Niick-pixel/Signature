import { NextResponse } from 'next/server';
import { sessionsOverview, startSession } from '@/db/barSessions';

export const dynamic = 'force-dynamic';

/** The Replay: the session left open (if any), how many have been played and how many days can be. */
export async function GET() {
  return NextResponse.json(sessionsOverview());
}

/** { action: 'start' }: a new blind session on a day not yet played. */
export async function POST(request: Request) {
  const b = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (b?.action !== 'start') return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
  const s = startSession();
  if (!s) return NextResponse.json({ error: 'Not enough Replay data: a session needs ten trading days before it. Settings → Replay data.' }, { status: 400 });
  return NextResponse.json(s);
}
