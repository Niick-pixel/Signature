import { NextResponse } from 'next/server';
import { measureTradeOnBars, tradeBarsView } from '@/db/tradeBars';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** The trade on the Replay data: its bars around the entry, its levels, and its MFE/MAE on the bars. */
export async function GET(_r: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const v = tradeBarsView(id);
  return v ? NextResponse.json(v) : NextResponse.json({ error: 'Not found' }, { status: 404 });
}

/** { action: 'measure' }: measures MFE/MAE on the bars (approximate) for a trade that wasn't replayed. */
export async function POST(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const b = await request.json().catch(() => null) as { action?: unknown } | null;
  if (b?.action !== 'measure') return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  const r = measureTradeOnBars(id);
  return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.why }, { status: 400 });
}
