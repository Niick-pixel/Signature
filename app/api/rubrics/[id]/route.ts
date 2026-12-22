import { NextResponse } from 'next/server';
import { archiveRubric, deleteRubric, readRubricInput, updateRubric } from '@/db/rubrics';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };
const none = () => NextResponse.json({ error: 'No such rubric.' }, { status: 404 });

/** The whole rubric. A change to its steps after a trade was graded on it is a new revision. */
export async function PUT(request: Request, { params }: Ctx) {
  const r = readRubricInput(await request.json().catch(() => null));
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  const saved = updateRubric((await params).id, r.value);
  return saved ? NextResponse.json(saved) : none();
}

/** { archived } — out of New trade, or back in it. */
export async function PATCH(request: Request, { params }: Ctx) {
  const b = await request.json().catch(() => null) as { archived?: unknown } | null;
  if (typeof b?.archived !== 'boolean') return NextResponse.json({ error: 'archived must be true or false' }, { status: 400 });
  const saved = archiveRubric((await params).id, b.archived);
  return saved ? NextResponse.json(saved) : none();
}

export async function DELETE(_: Request, { params }: Ctx) {
  const r = deleteRubric((await params).id);
  return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.error.startsWith('Trades') ? 409 : 404 });
}
