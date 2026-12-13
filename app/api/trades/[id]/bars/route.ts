import { NextResponse } from 'next/server';
import { deleteBars, getBars, saveBars } from '@/db/executions';
import { getTrade, listTrades } from '@/db/trades';
import { samePrices } from '@/lib/chart';
import { SOURCE_ZONES, barsAround, parseBars, tradeEntryAt, type SourceZone } from '@/lib/executions';

/**
 * POST { text, zone, name } — price bars for this trade's chart, from a
 * local OHLC file. Only the bars around the trade are kept (two hours
 * either side), so a year of minutes does not land in the database.
 * With `others` (the default), every other trade on the same prices that
 * the file covers and has no chart yet gets its own window of it too.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const trade = getTrade(id);
  if (!trade) return NextResponse.json({ error: 'No such trade.' }, { status: 404 });
  const b = await request.json().catch(() => null) as Record<string, unknown> | null;
  const text = typeof b?.text === 'string' ? b.text : '';
  if (!text.trim() || text.length > 20_000_000) return NextResponse.json({ error: 'Expected a CSV of bars under 20 MB.' }, { status: 400 });
  const zone = (SOURCE_ZONES as readonly string[]).includes(String(b?.zone)) ? b!.zone as SourceZone : 'journal';
  const { bars, skipped } = parseBars(text, zone);
  if (!bars.length) return NextResponse.json({ error: 'No bars found — the file needs time, open, high, low and close columns.' }, { status: 400 });
  const entry = tradeEntryAt(trade);
  const exit = trade.exit_time ? `${trade.date.slice(0, 10)}T${trade.exit_time.slice(0, 5)}:00` : null;
  const kept = barsAround(bars, entry, exit, 120, 120);
  if (!kept.length) {
    return NextResponse.json({ error: `None of the ${bars.length} bars fall near this trade (${entry.replace('T', ' ')}). Check the file's date and its clock.` }, { status: 400 });
  }
  const name = typeof b?.name === 'string' ? b.name.slice(0, 120) : null;
  saveBars(id, kept, name);
  let others = 0;
  if (b?.others !== false) {
    const first = bars[0].t; const last = bars[bars.length - 1].t;
    for (const t of listTrades()) {
      if (t.id === id || t.deleted_at || !samePrices(t.instrument, trade.instrument)) continue;
      const at = tradeEntryAt(t);
      if (at < first || at > last || getBars(t.id)) continue;
      const end = t.exit_time ? `${t.date.slice(0, 10)}T${t.exit_time.slice(0, 5)}:00` : null;
      const theirs = barsAround(bars, at, end, 120, 120);
      if (theirs.length) { saveBars(t.id, theirs, name); others += 1; }
    }
  }
  return NextResponse.json({ kept: kept.length, skipped, others });
}

export async function DELETE(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  deleteBars(id);
  return NextResponse.json({ ok: true });
}
