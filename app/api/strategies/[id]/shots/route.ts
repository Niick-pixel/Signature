import { NextResponse } from 'next/server';
import { addStrategyShot, editStrategyShot, getStrategy, removeStrategyShot } from '@/db/strategies';
import { saveScreenshot } from '@/db/screenshots';
import { getTrade } from '@/db/trades';
import { readPlace, type ExampleKind } from '@/lib/strategy';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });
const readKind = (v: unknown): ExampleKind | null => (v === 'textbook' || v === 'failed' ? v : null);

/** An image (form: screenshot, place), or a trade's own chart as an example (JSON: trade_id). */
export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params;
  if (!getStrategy(id)) return bad('No such strategy.', 404);
  if (request.headers.get('content-type')?.includes('application/json')) {
    const b = await request.json().catch(() => null) as { trade_id?: unknown } | null;
    const t = typeof b?.trade_id === 'string' ? getTrade(b.trade_id) : null;
    if (!t?.screenshot_path) return bad('That trade has no chart.');
    // The same file, not a copy: neither goes while the other shows it. Not called textbook or failed for you.
    return NextResponse.json(addStrategyShot(id, 'example', t.screenshot_path, null, t.date.slice(0, 10)), { status: 201 });
  }
  try {
    const form = await request.formData();
    const image = form.get('screenshot'); const place = readPlace(form.get('place'));
    if (!(image instanceof File) || image.size === 0) return bad('No image supplied.');
    if (!place) return bad('No place on the page for it.');
    return NextResponse.json(addStrategyShot(id, place, await saveScreenshot(image), readKind(form.get('kind'))), { status: 201 });
  } catch (err) {
    return bad(err instanceof Error ? err.message : 'Could not add the image.');
  }
}
/** { id, caption?, kind? } */
export async function PATCH(request: Request, { params }: Ctx) {
  const b = await request.json().catch(() => null) as { id?: unknown; caption?: unknown; kind?: unknown } | null;
  const s = typeof b?.id === 'string' ? editStrategyShot((await params).id, b.id, b) : null;
  return s ? NextResponse.json(s) : bad('No such chart.', 404);
}
export async function DELETE(request: Request, { params }: Ctx) {
  const shot = new URL(request.url).searchParams.get('shot');
  return shot && removeStrategyShot((await params).id, shot) ? NextResponse.json({ ok: true }) : bad('No such chart.', 404);
}
