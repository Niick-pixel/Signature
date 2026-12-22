import { reviewInputs } from '@/db/review';
import { listDailyReviews, getWeeklyReview } from '@/db/reviews';
import { listNoTradeDays } from '@/db/noTrade';
import { noTradeLine, standing } from '@/lib/noTrade';
import { listTrades } from '@/db/trades';
import { discussionText, shortDay } from '@/lib/discussion';
import { loggedDay, mondayOfDay } from '@/lib/review';
import { weekReview } from '@/lib/weekly';
import { rulesBrokenByTrade } from '@/lib/weeklyReport';

/**
 * Copy for discussion (lib/discussion): the text, for the page to put on the
 * clipboard. Nothing is sent anywhere; the page copies, you paste.
 *
 * GET ?week=YYYY-MM-DD — that week, as the weekly review reads it.
 * POST { week, note? } — the same, with the paragraph as it is on screen (it saves a moment after you stop typing).
 * POST { ids, view? } — the trades a list is showing (its filters live in the browser).
 */
export async function GET(request: Request) {
  return weekDoc(new URL(request.url).searchParams.get('week') ?? '', undefined);
}

function weekDoc(asked: string, note: string | undefined) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asked)) return Response.json({ error: 'Expected a week as YYYY-MM-DD.' }, { status: 400 });
  const monday = mondayOfDay(asked);
  const { trades, ctxFor, cfg } = reviewInputs();
  const base = weekReview(trades, monday, ctxFor, cfg);
  const week = trades.filter((t) => { const d = loggedDay(t); return d >= monday && d <= base.sunday; });
  const days = listDailyReviews().filter((r) => r.day >= monday && r.day <= base.sunday).sort((a, b) => a.day.localeCompare(b.day))
    .map((r) => ({ day: r.day, text: [r.what_happened, r.notes].filter((s) => s?.trim()).join(' — ') }));
  // A no-trade day is a line of its own, before what was written that day.
  for (const e of standing(listNoTradeDays(), listTrades()).filter((x) => x.day >= monday && x.day <= base.sunday)) {
    const d = days.find((x) => x.day === e.day);
    if (d) d.text = [noTradeLine(e), d.text].filter(Boolean).join(' — '); else days.push({ day: e.day, text: noTradeLine(e) });
  }
  days.sort((a, b) => a.day.localeCompare(b.day));
  const doc = discussionText({
    kind: 'week',
    title: `My trading week: ${shortDay(monday)} – ${shortDay(base.sunday)} ${base.sunday.slice(0, 4)}`,
    scope: `Every trade logged from ${shortDay(monday)} to ${shortDay(base.sunday)}, real money and backtests kept apart`,
    trades: week,
    brokenOf: rulesBrokenByTrade(trades, week, ctxFor, cfg),
    note: note ?? getWeeklyReview(monday)?.summary ?? null,
    days,
    focus: base.next.ruleText ? `${base.next.ruleText}${base.next.ifThen ? ` (${base.next.ifThen})` : ''}` : null,
  });
  return Response.json(doc, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { ids?: unknown; view?: unknown; week?: unknown; note?: unknown } | null;
  if (typeof body?.week === 'string') return weekDoc(body.week, typeof body.note === 'string' ? body.note.slice(0, 20_000) : undefined);
  const ids = Array.isArray(body?.ids) ? body.ids.filter((x): x is string => typeof x === 'string').slice(0, 5000) : null;
  if (!ids) return Response.json({ error: 'Expected { ids: string[] }.' }, { status: 400 });
  const want = new Set(ids);
  const { trades: all, ctxFor, cfg } = reviewInputs();
  // The list may show trades the stats leave out (a Hindsight miss): those come along, as the list shows them.
  const trades = listTrades().filter((t) => want.has(t.id) && !t.deleted_at);
  const view = typeof body?.view === 'string' && body.view.trim() ? body.view.trim().slice(0, 200) : null;
  const n = trades.length;
  const doc = discussionText({
    kind: 'trades',
    title: `${n} trade${n === 1 ? '' : 's'} from my journal`,
    scope: view ? `The trades my list shows: ${view}` : 'The trades my list shows',
    trades,
    brokenOf: rulesBrokenByTrade(all, trades, ctxFor, cfg),
  });
  return Response.json(doc, { headers: { 'Cache-Control': 'no-store' } });
}
