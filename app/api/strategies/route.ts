import { NextResponse } from 'next/server';
import { createStrategy, duplicateStrategy, strategyCards } from '@/db/strategies';

export const dynamic = 'force-dynamic';

export const GET = async () => NextResponse.json(strategyCards());

/** { name, summary, doc }: a new page, usually from a starter. { from }: a copy of that one. */
export async function POST(request: Request) {
  const b = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (typeof b?.from === 'string') {
    const copy = duplicateStrategy(b.from);
    return copy ? NextResponse.json(copy, { status: 201 }) : NextResponse.json({ error: 'No such strategy.' }, { status: 404 });
  }
  return NextResponse.json(createStrategy(b ?? {}), { status: 201 });
}
