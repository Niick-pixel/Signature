import { NextResponse } from 'next/server';
import { barsSummary, barsTradingDays, importBarsFile } from '@/db/marketBars';

export const dynamic = 'force-dynamic';

/**
 * POST multipart `file` (one or more): a HistData zip as it came, or CSVs from HistData or Dukascopy's
 * Historical Data Export, split into Replay day files. Signature downloads nothing itself (rule 10): it only reads what was chosen.
 */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const files = (form?.getAll('file') ?? []).filter((f): f is File => typeof f === 'object' && f !== null && 'text' in f);
  if (!files.length) return NextResponse.json({ error: 'Choose the file you downloaded.' }, { status: 400 });
  const results = [];
  for (const f of files) {
    if (f.size > 400 * 1024 * 1024) { results.push({ name: f.name, ok: false as const, error: `${f.name} is over 400 MB: export a shorter range.` }); continue; }
    results.push({ name: f.name, ...importBarsFile(Buffer.from(await f.arrayBuffer()), f.name) });
  }
  return NextResponse.json({ results, ...barsSummary(), days: barsTradingDays() });
}
