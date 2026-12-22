import { NextResponse } from 'next/server';
import { createStrategy, strategyCards } from '@/db/strategies';

export const dynamic = 'force-dynamic';

export const GET = async () => NextResponse.json(strategyCards());

/** { name, summary, doc }: a new page, usually from a starter. */
export async function POST(request: Request) {
  const b = await request.json().catch(() => null) as Record<string, unknown> | null;
  return NextResponse.json(createStrategy(b ?? {}), { status: 201 });
}
