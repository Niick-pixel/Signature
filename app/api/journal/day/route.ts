import { NextResponse } from 'next/server';
import { journalDay } from '@/db/journalDay';

/** GET ?day= — the trades and the no-trade line of a journal page's day. */
export async function GET(request: Request) {
  const day = new URL(request.url).searchParams.get('day') ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return NextResponse.json({ error: 'Which day?' }, { status: 400 });
  return NextResponse.json(journalDay(day));
}
