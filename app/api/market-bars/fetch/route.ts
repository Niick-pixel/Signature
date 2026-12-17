import { NextResponse } from 'next/server';
import { canOpenTerminal, daysHere, fetchSource, openFetchTerminal, saveSource, shellFor } from '@/db/barsFetch';
import { planFetch, validDay } from '@/lib/bars/fetchPlan';
import { DATA_DIR } from '@/lib/paths';

export const dynamic = 'force-dynamic';

/**
 * Get bars (Settings → Replay data). Signature downloads nothing: it opens the trader's own terminal on
 * their own copy of fetch-bars, or hands them the command.
 *
 * GET ?from&to                       what that range would fetch, the source folder, and what this computer can open
 * POST { action: 'source', folder }  remember the Signature source folder
 * POST { action: 'open', from, to }  open a terminal running the fetch for that range
 */
export async function GET(request: Request) {
  const u = new URL(request.url);
  const from = u.searchParams.get('from') ?? '', to = u.searchParams.get('to') ?? '';
  const plan = validDay(from) && validDay(to) && from <= to ? planFetch(from, to, daysHere()) : null;
  return NextResponse.json({ plan, source: fetchSource(), dataDir: DATA_DIR, platform: process.platform, shell: shellFor(process.platform), canOpen: canOpenTerminal() });
}

export async function POST(request: Request) {
  const b = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (b?.action === 'source') {
    if (typeof b.folder !== 'string' || !b.folder.trim()) return NextResponse.json({ error: 'No folder given.' }, { status: 400 });
    const c = saveSource(b.folder.trim());
    return NextResponse.json({ source: c }, { status: c.ok ? 200 : 400 });
  }
  if (b?.action === 'open') {
    const { from, to } = b;
    if (!validDay(from) || !validDay(to) || from > to) return NextResponse.json({ error: 'Pick a range: from before to.' }, { status: 400 });
    const src = fetchSource();
    if (!src?.ok) return NextResponse.json({ error: src?.problem ?? 'Choose the Signature source folder first.' }, { status: 400 });
    const r = await openFetchTerminal({ from, to, source: src.folder });
    return NextResponse.json(r, { status: r.ok ? 200 : 500 });
  }
  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
}
