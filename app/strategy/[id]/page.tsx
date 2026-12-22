import { notFound } from 'next/navigation';
import { TitleBarSpace } from '@/components/shell/TitleBar';
import { StrategyView } from '@/components/strategy/StrategyView';
import { strategyPage } from '@/db/strategies';

export const dynamic = 'force-dynamic';

/** One strategy. `?edit=1`: opened to write (a new one). */
export default async function StrategyRoute({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string }> }) {
  const page = strategyPage((await params).id);
  if (!page) notFound();
  return (
    <div className="flex h-dvh flex-col">
      <TitleBarSpace />
      <div className="min-h-0 flex-1 overflow-y-auto" data-strategy-scroll>
        <div className="mx-auto w-full max-w-[var(--page-wide)] px-6 pb-24 pt-4"><StrategyView key={page.strategy.id} initial={page} startEditing={(await searchParams).edit === '1'} /></div>
      </div>
    </div>
  );
}
