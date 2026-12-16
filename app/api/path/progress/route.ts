import { NextResponse } from 'next/server';
import { listSteps, setProgress, syncPath } from '@/db/path';

/** Move a number I track ({value} or {delta}) or tick a checklist item ({item, checked?}). */
export async function POST(request: Request) {
  const b = await request.json().catch(() => null) as Record<string, unknown> | null;
  const stepId = String(b?.step_id ?? ''); const criterionId = String(b?.criterion_id ?? '');
  const num = (v: unknown) => (v == null || v === '' ? undefined : Number(v));
  const r = setProgress(stepId, criterionId, {
    value: num(b?.value), delta: num(b?.delta),
    item: typeof b?.item === 'string' ? b.item : undefined,
    checked: typeof b?.checked === 'boolean' ? b.checked : undefined,
    note: typeof b?.note === 'string' ? b.note : null,
  });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  const pathId = listSteps().find((s) => s.id === stepId)?.path_id;
  return NextResponse.json({ steps: syncPath(pathId) });
}
