import { NextResponse } from 'next/server';
import { deleteStrategy, strategyPage, updateStrategy } from '@/db/strategies';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };
const none = () => NextResponse.json({ error: 'No such strategy.' }, { status: 404 });

export async function GET(_: Request, { params }: Ctx) {
  const page = strategyPage((await params).id);
  return page ? NextResponse.json(page) : none();
}
/** Any of { name, summary, status, doc, rubric_id }: what is not sent stays. */
export async function PATCH(request: Request, { params }: Ctx) {
  const b = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!b || typeof b !== 'object') return NextResponse.json({ error: 'Nothing to save.' }, { status: 400 });
  const r = updateStrategy((await params).id, b);
  return r.ok ? NextResponse.json(r.value) : NextResponse.json({ error: r.error }, { status: r.error === 'No such strategy.' ? 404 : 409 });
}
export async function DELETE(_: Request, { params }: Ctx) {
  return deleteStrategy((await params).id) ? NextResponse.json({ ok: true }) : none();
}
