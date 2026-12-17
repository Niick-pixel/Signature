import { NextResponse } from 'next/server';
import { resolveScreenshot } from '@/db/screenshots';
import { applyToolFields, toolReadView } from '@/db/toolRead';
import { readPositionTool } from '@/lib/ocr/run';
import { parseApply, toolChips } from '@/lib/ocr/toolChips';

export const dynamic = 'force-dynamic';

/** What the section needs before reading anything: is there a snapshot, and what the trade says now. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const v = toolReadView(id);
  return v ? NextResponse.json(v) : NextResponse.json({ error: 'No such trade.' }, { status: 404 });
}

/**
 * { action: 'read', shot? } — reads the position tool on this machine and returns chips (nothing is saved);
 * { action: 'apply', fields } — writes only the chips that were tapped.
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const v = toolReadView(id);
  if (!v) return NextResponse.json({ error: 'No such trade.' }, { status: 404 });
  const body = await request.json().catch(() => null) as { action?: unknown; shot?: unknown; fields?: unknown } | null;
  if (body?.action === 'read') {
    if (!v.available) return NextResponse.json({ error: v.why }, { status: 400 });
    const shot = typeof body.shot === 'string' && v.shots.includes(body.shot) ? body.shot : v.shots[0];
    try {
      const read = await readPositionTool(resolveScreenshot(shot));
      return NextResponse.json({ shot, read, ...toolChips(read, v.now!) });
    } catch (err) {
      return NextResponse.json({ error: `Could not read the snapshot: ${err instanceof Error ? err.message : String(err)}` }, { status: 500 });
    }
  }
  if (body?.action === 'apply') {
    const fields = parseApply(body.fields);
    if (!fields) return NextResponse.json({ error: 'Nothing to apply.' }, { status: 400 });
    return NextResponse.json({ now: applyToolFields(id, fields) });
  }
  return NextResponse.json({ error: 'action: read or apply.' }, { status: 400 });
}
