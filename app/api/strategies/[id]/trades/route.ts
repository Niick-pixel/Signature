import { NextResponse } from 'next/server';
import { linkTrade, strategyPage } from '@/db/strategies';

export const dynamic = 'force-dynamic';

/** { trade_id, on }: put a trade on this strategy by hand, or take it off. Answers with the page read again. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = await request.json().catch(() => null) as { trade_id?: unknown; on?: unknown } | null;
  if (typeof b?.trade_id !== 'string' || typeof b.on !== 'boolean') return NextResponse.json({ error: 'trade_id and on are needed.' }, { status: 400 });
  const r = linkTrade(id, b.trade_id, b.on);
  return r.ok ? NextResponse.json(strategyPage(id)) : NextResponse.json({ error: r.error }, { status: 404 });
}
