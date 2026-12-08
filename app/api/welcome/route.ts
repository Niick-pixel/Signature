import { NextResponse } from 'next/server';
import { listTrades } from '@/db/trades';
import { welcomeFigures } from '@/lib/welcome';

/** GET ?today=YYYY-MM-DD — the daily welcome's figures (real accounts, taken trades). */
export async function GET(request: Request) {
  const today = new URL(request.url).searchParams.get('today') ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) return NextResponse.json({ error: 'Expected ?today=YYYY-MM-DD.' }, { status: 400 });
  return NextResponse.json(welcomeFigures(listTrades(), today));
}
