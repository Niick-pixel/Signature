import { NextResponse } from 'next/server';
import { getPath, listEvents, listPaths, listPurchases, pathSummaryNow, primaryPath, saveSteps, syncPath, updatePath } from '@/db/path';
import { listTrades } from '@/db/trades';
import { V2_SAMPLE_TARGET, v2EditedOutCount, v2PendingCount, v2SampleCount } from '@/lib/decision';
import { cleanPathMeta, cleanSteps } from '@/lib/pathInput';

// Waiting on Step 2 counts beside the sample: listed with the pending records, which the default list leaves out.
const v2Sample = () => {
  const written = listTrades();
  return { n: v2SampleCount(written), target: V2_SAMPLE_TARGET, pending: v2PendingCount(listTrades({ pending: true })), edited: v2EditedOutCount(written) };
};

/** The path, settled. ?summary=1 for the banner's few fields; ?path=<id> for a path other than the main one. */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  if (params.get('summary')) return NextResponse.json(pathSummaryNow(v2Sample()));
  const path = getPath(params.get('path') ?? '') ?? primaryPath();
  const views = syncPath(path.id);
  return NextResponse.json({ paths: listPaths(), path, steps: views, events: listEvents(), purchases: listPurchases(), summary: pathSummaryNow(v2Sample()) });
}

/** Replace a path's steps with edited ones (and its name, why, mode, date). Progress travels with each step's id. */
export async function PUT(request: Request) {
  const body = await request.json().catch(() => null) as { steps?: unknown; path_id?: unknown; path?: unknown } | null;
  if (!Array.isArray(body?.steps) || body.steps.length === 0) {
    return NextResponse.json({ error: 'A path needs at least one step.' }, { status: 400 });
  }
  const path = typeof body.path_id === 'string' ? getPath(body.path_id) : primaryPath();
  if (!path) return NextResponse.json({ error: 'No such path.' }, { status: 404 });
  if (body.path) updatePath(path.id, cleanPathMeta(body.path));
  saveSteps(cleanSteps(body.steps), path.id);
  const views = syncPath(path.id);
  return NextResponse.json({ steps: views, summary: pathSummaryNow() });
}
