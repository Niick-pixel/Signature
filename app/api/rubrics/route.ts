import { NextResponse } from 'next/server';
import { activeRubric, createRubric, listRubrics, readRubricInput, setActiveRubric } from '@/db/rubrics';

export const dynamic = 'force-dynamic';

const all = () => ({ rubrics: listRubrics({ archived: true }), active: activeRubric() });

/** Your rubrics, archived ones too, and the one New trade opens with (null: Signature Grade). */
export const GET = async () => NextResponse.json(all());

export async function POST(request: Request) {
  const r = readRubricInput(await request.json().catch(() => null));
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json(createRubric(r.value), { status: 201 });
}

/** { active: id | null } — what New trade opens with. */
export async function PUT(request: Request) {
  const b = await request.json().catch(() => null) as { active?: unknown } | null;
  if (!b || (b.active !== null && typeof b.active !== 'string')) return NextResponse.json({ error: 'active must be a rubric id or null' }, { status: 400 });
  if (setActiveRubric(b.active) !== b.active) return NextResponse.json({ error: 'No such rubric.' }, { status: 404 });
  return NextResponse.json(all());
}
