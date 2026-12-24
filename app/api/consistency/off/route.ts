import { NextResponse } from 'next/server';
import { getBreaks, setBreaks } from '@/db/consistency';
import { parseBreaks } from '@/lib/daysOff';

export async function GET() { return NextResponse.json({ breaks: getBreaks() }); }

/** { breaks: [{ from, to, name }] }: the whole list. One that is not a real range is refused, not dropped. */
export async function PUT(request: Request) {
  const b = await request.json().catch(() => null) as { breaks?: unknown } | null;
  if (!Array.isArray(b?.breaks) || b.breaks.length > 500 || parseBreaks(b.breaks).length !== b.breaks.length) {
    return NextResponse.json({ error: 'Each break needs a first and a last day, in that order.' }, { status: 400 });
  }
  return NextResponse.json({ breaks: setBreaks(parseBreaks(b.breaks)) });
}
