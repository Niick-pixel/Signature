import { NextResponse } from 'next/server';
import { saveReview, todaysReview } from '@/db/tradeReview';

const dayOf = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : new Date().toLocaleDateString('en-CA'));

/** GET ?today — the day's trade to review, its questions, the stats and the last week's reviews. */
export async function GET(request: Request) {
  return NextResponse.json(todaysReview(dayOf(new URL(request.url).searchParams.get('today'))));
}

/** POST { today, trade_id, answers, note } — the day's one review. */
export async function POST(request: Request) {
  const b = await request.json().catch(() => null) as { today?: unknown; trade_id?: unknown; answers?: unknown; note?: unknown } | null;
  try {
    const day = dayOf(b?.today);
    saveReview(day, String(b?.trade_id ?? ''), (b?.answers ?? {}) as Record<string, unknown>, b?.note);
    return NextResponse.json(todaysReview(day));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not save the review.' }, { status: 400 });
  }
}
