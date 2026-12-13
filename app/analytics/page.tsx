import { TitleBar } from '@/components/shell/TitleBar';
import { analyticsPage } from '@/db/statsBoard';
import { AnalyticsHub } from '@/components/analytics/AnalyticsHub';

export const dynamic = 'force-dynamic';

/**
 * Analytics in one place: seven tabs of Stats widgets (lib/dashboard/hub),
 * each fitted to the window. `?tab=` takes the new tabs and the old ones
 * (time, news, psychology, tilt…), so every link written before still lands.
 */
export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const page = analyticsPage(await searchParams);
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <TitleBar />
      <div className="signature-enter flex min-h-0 flex-1 flex-col">
        <AnalyticsHub page={page} />
      </div>
    </div>
  );
}
