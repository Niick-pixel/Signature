import { TitleBarSpace } from '@/components/shell/TitleBar';
import { analyticsPage, boardPage } from '@/db/statsBoard';
import { AnalyticsHub } from '@/components/analytics/AnalyticsHub';
import { StatsBoard } from '@/components/dashboard/stats/StatsBoard';
import { shownTabFor } from '@/lib/dashboard/hub';

export const dynamic = 'force-dynamic';

/**
 * Analytics in one place. Overview is your own board (db/statsBoard boardPage):
 * move, stack, add from the gallery, open any widget full size. Time is a fixed
 * board to read (lib/dashboard/hub); the other tabs it once had land on Overview. `?tab=` takes the new tabs
 * and the old ones (time, news, psychology, tilt…), and the old Stats address
 * forwards here, so every link written before still lands.
 */
export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const tab = shownTabFor(typeof params.tab === 'string' ? params.tab : undefined);
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <TitleBarSpace />
      <div className="signature-enter flex min-h-0 flex-1 flex-col">
        {tab === 'overview' ? (() => {
          const page = boardPage(params, true);
          return <StatsBoard key={page.board.id} page={page} startEditing={params.edit === '1'} />;
        })() : <AnalyticsHub page={analyticsPage(params, true)} />}
      </div>
    </div>
  );
}
