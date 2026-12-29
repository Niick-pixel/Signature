import { NextResponse } from 'next/server';
import { deleteMarketRead, getMarketRead, listMarketReads, saveMarketRead, setMarketOutcome, type ShotChange } from '@/db/marketReads';
import { getNotifySettings } from '@/db/notify';
import { deleteScreenshot, saveScreenshot } from '@/db/screenshots';
import { localDay } from '@/lib/day';
import { isEmpty, nextDue, parseAnswers, readOutcome } from '@/lib/marketRead';

export const dynamic = 'force-dynamic';
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** Every read, newest first, how often one is due, and the day the next one is. */
export async function GET() {
  const reads = listMarketReads();
  const every = getNotifySettings().marketEvery;
  return NextResponse.json({ reads, every, due: reads[0] ? nextDue(reads[0].read_on, every) : null, today: localDay() });
}

/**
 * Save a read. Form: `data` (JSON: id?, answers, last? { id, outcome }, remove? ['weekly', 'daily']),
 * and the charts as files under `weekly` and `daily`.
 */
export async function POST(request: Request) {
  const saved: string[] = [];
  try {
    const form = await request.formData();
    const data = JSON.parse(String(form.get('data') ?? '{}')) as { id?: unknown; answers?: unknown; last?: { id?: unknown; outcome?: unknown }; remove?: unknown };
    const id = typeof data.id === 'string' ? data.id : null;
    const was = id ? getMarketRead(id) : null;
    if (id && !was) return bad('No such read.', 404);
    const shots: ShotChange = {};
    const remove = Array.isArray(data.remove) ? data.remove : [];
    for (const k of ['weekly', 'daily'] as const) {
      const f = form.get(k);
      if (f instanceof File && f.size) { shots[k] = await saveScreenshot(f); saved.push(shots[k]!); } else if (remove.includes(k)) shots[k] = null;
    }
    const answers = parseAnswers(data.answers);
    if (!id && isEmpty(answers) && !saved.length) return bad('Answer something, or paste a chart.');
    const read = saveMarketRead({ id, read_on: localDay(), answers, shots });
    if (typeof data.last?.id === 'string') setMarketOutcome(data.last.id, readOutcome(data.last.outcome));
    return NextResponse.json(read, { status: id ? 200 : 201 });
  } catch (err) {
    for (const f of saved) deleteScreenshot(f);
    return bad(err instanceof Error ? err.message : 'Could not save the read.');
  }
}

export async function DELETE(request: Request) {
  const id = new URL(request.url).searchParams.get('id');
  return id && deleteMarketRead(id) ? NextResponse.json({ ok: true }) : bad('No such read.', 404);
}
