import { TitleBarSpace } from '@/components/shell/TitleBar';
import { StrategyGallery } from '@/components/strategy/StrategyGallery';
import { strategyCards } from '@/db/strategies';

export const dynamic = 'force-dynamic';

/** Strategies: one page for each, from the idea to the test. */
export default function StrategiesRoute() {
  return (
    <div className="flex h-dvh flex-col">
      <TitleBarSpace />
      <div className="signature-enter min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[var(--page-wide)] px-6 pb-6 pt-4"><StrategyGallery cards={strategyCards()} /></div>
      </div>
    </div>
  );
}
