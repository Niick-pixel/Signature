import { TitleBarSpace } from '@/components/shell/TitleBar';
import { PathView, type EventTrade } from '@/components/path/PathView';
import { getPath, listEvents, listPurchases, primaryPath, syncAllPaths } from '@/db/path';
import { pathProgress } from '@/lib/path';
import { listTrades } from '@/db/trades';
import { redDayStatus } from '@/db/redDays';

export const dynamic = 'force-dynamic';

/** The Path: the steps toward a funded account, and the promises that hold until each is done. */
export default async function PathRoute({ searchParams }: { searchParams: Promise<{ edit?: string; p?: string }> }) {
  const { edit, p } = await searchParams;
  const all = syncAllPaths();
  const meta = (p && getPath(p)) || primaryPath();
  const steps = all.find((x) => x.path.id === meta.id)?.steps ?? [];
  const tabs = all.map((x) => ({ meta: x.path, progress: pathProgress(x.steps), done: x.steps.filter((s) => s.status === 'done').length, total: x.steps.length }));
  // The record on each path is its own steps'; the main (trading) path also keeps the day's loss limits and anything unplaced.
  const elsewhere = new Set(all.filter((x) => x.path.id !== meta.id).flatMap((x) => x.steps.map((s) => s.id)));
  const events = listEvents().filter((e) => (e.step_id ? !elsewhere.has(e.step_id) : meta.id === 'main'));
  const ids = new Set(events.map((e) => e.trade_id).filter(Boolean));
  const eventTrades: Record<string, EventTrade> = {};
  for (const t of listTrades()) {
    if (ids.has(t.id)) eventTrades[t.id] = { date: t.date, account: t.account, outcome: t.outcome, setup_type: t.setup_type };
  }
  return (
    <div className="flex h-dvh flex-col">
      <TitleBarSpace />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[var(--page-wide)] px-6 pb-20 pt-4">
          <PathView key={meta.id} path={meta} tabs={tabs} steps={steps} events={events} purchases={listPurchases()} eventTrades={eventTrades} startEditing={edit === '1'}
            redDays={(() => { const r = redDayStatus(); return { withPage: r.withPage, without: r.without, skipped: r.skipped, since: r.since }; })()} />
        </div>
      </div>
    </div>
  );
}
