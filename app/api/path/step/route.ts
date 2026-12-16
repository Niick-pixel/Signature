import { NextResponse } from 'next/server';
import { completeStep, listSteps, reopenStep, syncPath } from '@/db/path';

/** Mark a step done by hand ({id, done: true, note?}) or reopen it ({id, done: false}). */
export async function POST(request: Request) {
  const b = await request.json().catch(() => null) as { id?: unknown; done?: unknown; note?: unknown } | null;
  if (typeof b?.id !== 'string') return NextResponse.json({ error: 'Which step?' }, { status: 400 });
  if (b.done === false) reopenStep(b.id);
  else {
    const r = completeStep(b.id, typeof b.note === 'string' ? b.note : null);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  }
  const pathId = listSteps().find((s) => s.id === b.id)?.path_id;
  return NextResponse.json({ steps: syncPath(pathId) });
}
