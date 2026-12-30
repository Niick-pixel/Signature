import { NextResponse } from 'next/server';
import { getNewsSettings, listNews, syncForexFactory } from '@/db/news';
import { hhmmToMin, newsAnswer, redOutside, sessionNews } from '@/lib/news';
import { nyMinutes } from '@/lib/planMatch';

/**
 * GET ?day= — the red and orange releases inside the session window that
 * day (New York time), and the chart prep's News answer from them; `outside`:
 * the day's red ones before or after it, with their New York minutes. Pulls
 * ForexFactory first when the feed is on and the last pull is stale.
 */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(q.get('day') ?? '') ? q.get('day')! : new Date().toLocaleDateString('en-CA');
  let s = getNewsSettings();
  let error: string | undefined;
  if (s.ffAuto) { const r = await syncForexFactory(false); error = r.error; s = getNewsSettings(); }
  const all = listNews(day, day);
  const events = sessionNews(all, day, s.currencies, s.window, nyMinutes);
  const from = hhmmToMin(s.window.from) ?? 0;
  const outside = redOutside(all, day, s.currencies, s.window, nyMinutes).map((e) => { const ny = nyMinutes(e.at) ?? 0; return { ...e, ny, before: ny < from }; });
  return NextResponse.json({ events, outside, answer: newsAnswer(events, nyMinutes), window: s.window, currencies: s.currencies, auto: s.ffAuto, syncedAt: s.syncedAt, error });
}
