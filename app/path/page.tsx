import { setupName } from '@/lib/decision';
import { TitleBarSpace } from '@/components/shell/TitleBar';
import { PathView, type EventTrade } from '@/components/path/PathView';
import { getPath, listEvents, listPurchases, primaryPath, syncAllPaths } from '@/db/path';
import { pathProgress } from '@/lib/path';
import { listTrades } from '@/db/trades';
import { redDayStatus } from '@/db/redDays';
import { horizonsSummary, nextPathIds } from '@/db/horizons';
import { HorizonTabs } from '@/components/path/horizons/HorizonTabs';
import { HORIZONS, type Horizon } from '@/lib/horizons';
import { HorizonsView } from '@/components/path/horizons/HorizonsView';

export const dynamic = 'force-dynamic';

/** The Path: the steps toward a funded account, and the promises that hold until each is done. */
export default async function PathRoute({ searchParams }: { searchParams: Promise<{ edit?: string; p?: string; h?: string }> }) {
  const { edit, p, h } = await searchParams;
  // Next, Someday and Trophies (059) sit beside today's page; Now is that page, as it was.
  const horizon: Horizon = (HORIZONS as readonly string[]).includes(h ?? '') ? h as Horizon : 'now';
  if (horizon !== 'now') {
    return (
      <div className="flex h-dvh flex-col">
        <TitleBarSpace />
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[var(--page-wide)] px-6 pb-20 pt-4">
            <HorizonTabs value={horizon} />
            <HorizonsView key={horizon} tab={horizon} initial={horizonsSummary()} />
          </div>
        </div>
      </div>
    );
  }
  const all = syncAllPaths();
  const meta = (p && getPath(p)) || primaryPath();
  const steps = all.find((x) => x.path.id === meta.id)?.steps ?? [];
  // A path waiting on Next is not one of today's tabs (unless opened by its own link).
  const waiting = nextPathIds();
  const tabs = all.filter((x) => !waiting.has(x.path.id) || x.path.id === meta.id).map((x) => ({ meta: x.path, progress: pathProgress(x.steps), done: x.steps.filter((s) => s.status === 'done').length, total: x.steps.length }));
  // The record on each path is its own steps'; the main (trading) path also keeps the day's loss limits and anything unplaced.
  const elsewhere = new Set(all.filter((x) => x.path.id !== meta.id).flatMap((x) => x.steps.map((s) => s.id)));
  const events = listEvents().filter((e) => (e.step_id ? !elsewhere.has(e.step_id) : meta.id === 'main'));
  const ids = new Set(events.map((e) => e.trade_id).filter(Boolean));
  const eventTrades: Record<string, EventTrade> = {};
  for (const t of listTrades()) {
    if (ids.has(t.id)) eventTrades[t.id] = { date: t.date, account: t.account, outcome: t.outcome, setup_type: setupName(t) };
  }
  return (
    <div className="flex h-dvh flex-col">
      <TitleBarSpace />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[var(--page-wide)] px-6 pb-20 pt-4">
          <HorizonTabs value="now" />
          <PathView key={meta.id} path={meta} tabs={tabs} steps={steps} events={events} purchases={listPurchases()} eventTrades={eventTrades} startEditing={edit === '1'}
            redDays={(() => { const r = redDayStatus(); return { withPage: r.withPage, without: r.without, skipped: r.skipped, since: r.since }; })()} />
        </div>
      </div>
    </div>
  );
}
