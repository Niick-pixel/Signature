import { NextResponse } from 'next/server';
import { flawDeck } from '@/db/flaws';
import { groupTest } from '@/lib/edge/flaws';
import { focusRun, type FocusCard } from '@/lib/focusRun';

/** GET — Home's focus card: the mistake being worked on and its 20 trades, or the one to start. Started with POST /api/flaws. */
export async function GET() {
  const deck = flawDeck('all');
  const a = deck.active;
  // A mistake seen only over many trades (the grade says yes to everything) has no trade-by-trade run to show.
  const next = deck.flaws.find((f) => !groupTest(f.key)) ?? null;
  const last = deck.done.find((d) => d.status === 'fixed') ?? null;
  const card: FocusCard = {
    active: a && {
      id: a.work.id, key: a.work.flaw_key, title: a.title, drill: a.work.drill_text,
      run: focusRun(a.run, { rate: a.work.baseline_rate, n: a.work.baseline_n }),
    },
    next: next && { key: next.key, title: next.title, drill: next.drillText, costPer: next.costPer, n: next.n, recent: next.recent, sure: next.level !== 'too-early' && !next.processOnly },
    last: last && { title: last.title, before: last.before, after: last.after },
    settled: deck.settledCount,
  };
  return NextResponse.json(card);
}
