import { NextResponse } from 'next/server';
import { deleteNoTradeDay, getNoTradeDay, saveNoTradeDay } from '@/db/noTrade';
import { getPrep } from '@/db/prep';
import { listTrades } from '@/db/trades';
import { isNoTradeReason, tradedDays } from '@/lib/noTrade';

const dayOf = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const bad = (error: string) => NextResponse.json({ error }, { status: 400 });

/** GET ?day= — the day's entry if it has one, whether a trade was taken that day, and whether the morning's plan said no trade. */
export async function GET(request: Request) {
  const day = dayOf(new URL(request.url).searchParams.get('day'));
  if (!day) return bad('Expected ?day=YYYY-MM-DD.');
  return NextResponse.json({
    entry: getNoTradeDay(day), traded: tradedDays(listTrades()).has(day),
    planned: getPrep(day)?.data.answers['draw.side'] === 'No trade today',
  });
}

/** PUT { day, reason, note? } — the day marked as a no-trade day, or its entry changed. */
export async function PUT(request: Request) {
  const b = await request.json().catch(() => ({})) as Record<string, unknown>;
  const day = dayOf(b.day);
  if (!day) return bad('Expected a day as YYYY-MM-DD.');
  if (!isNoTradeReason(b.reason)) return bad('Pick a reason.');
  return NextResponse.json({ entry: saveNoTradeDay(day, b.reason, typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 1000) : null) });
}

export async function DELETE(request: Request) {
  const day = dayOf(new URL(request.url).searchParams.get('day'));
  if (!day) return bad('Expected ?day=YYYY-MM-DD.');
  deleteNoTradeDay(day);
  return NextResponse.json({ ok: true });
}
