import { NextResponse } from 'next/server';
import {
  deleteMove, horizonsSummary, markPruned, promote, queueNext, reorderItems, reorderNext, saveItem, savePlan,
  setFundTarget, setHorizonSettings, setItemState, setManualCondition, setSupporting, spend, startNext, unqueue,
} from '@/db/horizons';
import { saveScreenshot } from '@/db/screenshots';

/**
 * Path horizons (059). GET → the whole summary (funds, payouts and their splits, Someday, Next, Trophies).
 * POST by action (JSON, or form data for `manual` with a screenshot):
 *   settings  {living?, parents?}                monthly living costs, parents' monthly expenses
 *   plan      {phase_a, phase_b}                 a new plan version: future payouts only
 *   target    {fund, target}                     a fund's target (not the Buffer's)
 *   spend     {fund, amount, date, note?}        virtual: money that left a fund
 *   unspend   {id}
 *   item      {id?, title, type, why, cost?, will_not?, parent_id?, conditions?}
 *   manual    {condition, done, note?, proof?}
 *   keep | drop | restore {id}
 *   promote   {id}                               the item becomes a Next path
 *   order     {ids}                              Someday order
 *   queue | start | unqueue {path}                Next
 *   supporting {path, on}
 *   next_order {ids}
 *   pruned                                        this month's prune is done
 * Payouts themselves are logged where they always were: POST /api/prop/{id}/payouts.
 */
export async function GET() {
  return NextResponse.json(horizonsSummary());
}

const bad = (error: string) => NextResponse.json({ error }, { status: 400 });
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const optNum = (v: unknown) => (v === '' || v == null ? null : Number(v));

export async function POST(request: Request) {
  let b: Record<string, unknown>;
  let proof: string | null = null;
  if ((request.headers.get('content-type') ?? '').includes('multipart/form-data')) {
    const form = await request.formData();
    b = Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === 'string'));
    const image = form.get('proof');
    if (image instanceof File && image.size > 0) proof = await saveScreenshot(image);
  } else {
    b = (await request.json().catch(() => null) as Record<string, unknown> | null) ?? {};
  }
  const action = str(b.action);
  const id = str(b.id);
  const path = str(b.path);
  const ids = Array.isArray(b.ids) ? (b.ids as unknown[]).filter((x): x is string => typeof x === 'string') : [];

  switch (action) {
    case 'settings': setHorizonSettings({ living: b.living === undefined ? undefined : optNum(b.living), parents: b.parents === undefined ? undefined : optNum(b.parents) }); break;
    case 'plan': {
      const r = savePlan((b.phase_a ?? {}) as Record<string, number>, (b.phase_b ?? {}) as Record<string, number>);
      if (!r.ok) return bad(r.error);
      break;
    }
    case 'target': setFundTarget(str(b.fund), optNum(b.target)); break;
    case 'spend': {
      const r = spend(str(b.fund), Number(b.amount), str(b.date), str(b.note).trim() || null);
      if (!r.ok) return bad(r.error!);
      break;
    }
    case 'unspend': deleteMove(id); break;
    case 'item': {
      const r = saveItem(id || null, {
        title: str(b.title), type: str(b.type), why: str(b.why),
        cost: b.cost === undefined ? undefined : optNum(b.cost),
        will_not: b.will_not === undefined ? undefined : str(b.will_not),
        parent_id: b.parent_id === undefined ? undefined : str(b.parent_id) || null,
      }, b.conditions);
      if (!r.ok) return bad(r.error);
      break;
    }
    case 'manual': {
      const r = setManualCondition(str(b.condition), b.done === true || b.done === 'true', str(b.note).trim() || null, proof);
      if (!r.ok) return bad(r.error!);
      break;
    }
    case 'keep': case 'drop': case 'restore': setItemState(id, action); break;
    case 'promote': {
      const r = promote(id);
      if (!r.ok) return bad(r.error);
      break;
    }
    case 'order': reorderItems(ids); break;
    case 'queue': queueNext(path); break;
    case 'start': {
      const r = startNext(path);
      if (!r.ok) return bad(r.error!);
      break;
    }
    case 'unqueue': unqueue(path); break;
    case 'supporting': setSupporting(path, b.on === true); break;
    case 'next_order': reorderNext(ids); break;
    case 'pruned': markPruned(); break;
    default: return bad('Unknown action.');
  }
  return NextResponse.json(horizonsSummary());
}
