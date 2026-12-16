import { NextResponse } from 'next/server';
import { createPath, deletePath, getPath, listPaths, listSteps, reorderPaths, setPrimaryPath, updatePath } from '@/db/path';
import { duplicateSteps, templateById } from '@/lib/pathTemplates';
import { cleanPathMeta } from '@/lib/pathInput';

/**
 * Paths themselves (056). One POST, by action:
 *   create  {template | from, name?, why?, mode?, target_date?}  → {path}
 *   update  {id, name?, why?, mode?, target_date?}
 *   primary {id}            the one the banner follows
 *   delete  {id}            not the primary one
 *   order   {ids}
 */
export async function POST(request: Request) {
  const b = await request.json().catch(() => null) as Record<string, unknown> | null;
  const action = String(b?.action ?? '');
  const id = typeof b?.id === 'string' ? b.id : '';
  if (action === 'create') {
    const meta = cleanPathMeta(b);
    const from = typeof b?.from === 'string' ? getPath(b.from) : null;
    if (from) {
      const path = createPath({ name: meta.name || `${from.name} (copy)`, why: meta.why ?? from.why, mode: meta.mode ?? from.mode, target_date: meta.target_date ?? from.target_date },
        duplicateSteps(listSteps(from.id)));
      return NextResponse.json({ path }, { status: 201 });
    }
    const t = templateById(String(b?.template ?? 'blank')) ?? templateById('blank')!;
    const path = createPath({ name: meta.name || t.name, why: meta.why ?? t.why, mode: meta.mode ?? t.mode, target_date: meta.target_date ?? null }, t.steps());
    return NextResponse.json({ path }, { status: 201 });
  }
  if (action === 'order') {
    if (!Array.isArray(b?.ids)) return NextResponse.json({ error: 'Which order?' }, { status: 400 });
    reorderPaths((b.ids as unknown[]).filter((x): x is string => typeof x === 'string'));
    return NextResponse.json({ paths: listPaths() });
  }
  if (!getPath(id)) return NextResponse.json({ error: 'No such path.' }, { status: 404 });
  if (action === 'update') updatePath(id, cleanPathMeta(b));
  else if (action === 'primary') setPrimaryPath(id);
  else if (action === 'delete') {
    const r = deletePath(id);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
  } else return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
  return NextResponse.json({ paths: listPaths() });
}
