import { NextResponse } from 'next/server';
import { answerSetup, spotSetup, todaysSetup } from '@/db/dailySetup';

const dayOf = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : new Date().toLocaleDateString('en-CA'));

/** GET ?today: the day's A+ setup and its questions; the answers, the explanation and the result only once answered. */
export async function GET(request: Request) {
  return NextResponse.json(todaysSetup(dayOf(new URL(request.url).searchParams.get('today'))));
}

/** POST { today, trade_id, answers } the day's answers, or { today, spot } the last question. */
export async function POST(request: Request) {
  const b = await request.json().catch(() => null) as { today?: unknown; trade_id?: unknown; answers?: unknown; spot?: unknown } | null;
  try {
    const day = dayOf(b?.today);
    if (b?.spot !== undefined) spotSetup(day, b.spot); else answerSetup(day, b?.trade_id, b?.answers);
    return NextResponse.json(todaysSetup(day));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not save the answer.' }, { status: 400 });
  }
}
