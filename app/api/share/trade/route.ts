import { NextResponse } from 'next/server';
import { shareTradeFigures } from '@/db/shareTrade';

/** GET ?id= — one trade as a share card: its result, and the price it moved through when this computer has it. */
export async function GET(request: Request) {
  const f = shareTradeFigures(new URL(request.url).searchParams.get('id') ?? '');
  return f ? NextResponse.json(f) : NextResponse.json({ error: 'No such trade.' }, { status: 404 });
}
