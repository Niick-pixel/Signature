import { NextResponse } from 'next/server';
import { breakevenBand, saveBreakevenBand } from '@/db/breakeven';

export const dynamic = 'force-dynamic';

/** The breakeven band's top (Settings → Analytics). */
export async function GET() {
  return NextResponse.json({ upTo: breakevenBand() });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { upTo?: unknown } | null;
  const v = Number(body?.upTo);
  if (!Number.isFinite(v)) return NextResponse.json({ error: 'upTo must be a number' }, { status: 400 });
  return NextResponse.json({ upTo: saveBreakevenBand(v) });
}
