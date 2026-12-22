import { NextResponse } from 'next/server';
import { deletePayout, listPayouts, listPropAccounts, updatePayoutStatus } from '@/db/prop';
import { listPurchases } from '@/db/path';
import { payoutMoment } from '@/lib/payoutMoment';

/** GET — a paid payout's figures, for its animation: what was received, which one it is, and the total so far. */
export async function GET(_request: Request, ctx: { params: Promise<{ pid: string }> }) {
  const m = payoutMoment((await ctx.params).pid, listPropAccounts(), listPayouts(), listPurchases());
  return m ? NextResponse.json(m) : NextResponse.json({ error: 'No such paid payout.' }, { status: 404 });
}

/** PATCH { status, received? } — a requested payout paid or denied. */
export async function PATCH(request: Request, ctx: { params: Promise<{ pid: string }> }) {
  const { pid } = await ctx.params;
  const b = await request.json().catch(() => ({})) as Record<string, unknown>;
  if (!['requested', 'paid', 'denied'].includes(String(b.status))) return NextResponse.json({ error: 'Status?' }, { status: 400 });
  const rec = b.received == null || b.received === '' ? null : Number(b.received);
  updatePayoutStatus(pid, b.status as 'requested' | 'paid' | 'denied', rec != null && Number.isFinite(rec) ? rec : null);
  return NextResponse.json({ ok: true });
}

export async function DELETE(_request: Request, ctx: { params: Promise<{ pid: string }> }) {
  const { pid } = await ctx.params;
  deletePayout(pid);
  return NextResponse.json({ ok: true });
}
