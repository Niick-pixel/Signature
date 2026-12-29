import { NextResponse } from 'next/server';
import { endedReplayDay, endSession, getSession, lockSessionPlan, linkTrade, olderBars, recordFill, saveSession, sessionBars, sessionTrades, type Fill } from '@/db/barSessions';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** A session, its bars (ten days of history and the day itself) and its trades. No date until it has ended. ?older=1: every loaded day before those, as 5-minute bars. */
export async function GET(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  if (new URL(request.url).searchParams.get('older')) {
    const older = olderBars(id);
    return older ? NextResponse.json({ older }) : NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  const session = getSession(id);
  if (!session) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({ session, bars: sessionBars(id), trades: sessionTrades(id), replayDay: endedReplayDay(id) });
}

/** Saves the plan, the cursor (forward only), the timeframe and the drawings. */
export async function PATCH(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const b = await request.json().catch(() => null) as Record<string, unknown> | null;
  const s = saveSession(id, b ?? {});
  return s ? NextResponse.json(s) : NextResponse.json({ error: 'Not found' }, { status: 404 });
}

/**
 * { action: 'link', tradeId, entryType }  a trade Step 1 just saved belongs to this session
 * { action: 'fill', tradeId, fill }        what happened to it on the bars
 * { action: 'end' }                        the session is over: its day is shown
 * { action: 'plan', context, scenarios }    the plan from the existing builder, locked as a replay day (date kept here)
 */
export async function POST(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const b = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (b?.action === 'link') {
    const ok = typeof b.tradeId === 'string' && linkTrade(b.tradeId, id, typeof b.entryType === 'string' ? b.entryType : null);
    return ok ? NextResponse.json({ ok }) : NextResponse.json({ error: 'Could not link the trade.' }, { status: 400 });
  }
  if (b?.action === 'fill') {
    const ok = typeof b.tradeId === 'string' && b.fill != null && typeof b.fill === 'object' && recordFill(b.tradeId, id, b.fill as Fill);
    return ok ? NextResponse.json({ ok, trades: sessionTrades(id) }) : NextResponse.json({ error: 'Could not record the fill.' }, { status: 400 });
  }
  if (b?.action === 'plan') {
    const r = lockSessionPlan(id, b);
    return r.ok ? NextResponse.json(r.session) : NextResponse.json({ error: r.why }, { status: 400 });
  }
  if (b?.action === 'end') {
    const r = endSession(id);
    return r ? NextResponse.json(r) : NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
}
