import { listPlaybooks } from '@/db/reviews';
import { listTrades } from '@/db/trades';
import { TitleBarSpace } from '@/components/shell/TitleBar';
import { PlaybookList } from '@/components/review/PlaybookList';
import { aggregate } from '@/lib/stats';

export const dynamic = 'force-dynamic';

/**
 * Named setups, and whether they actually pay.
 *
 * "iFVG" covers a dozen different trades. Naming them individually is the only
 * way to find out that three of them make all the money and the rest are a
 * hobby.
 */
export default function PlaybookPage() {
  const trades = listTrades();
  const books = listPlaybooks().map((book) => {
    const mine = trades.filter((t) => t.playbook_id === book.id);
    return { book, stats: aggregate(mine) };
  });

  return (
    <div className="flex h-dvh flex-col">
      <TitleBarSpace />
      <div className="signature-enter min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[var(--page-wide)] px-6 pb-20 pt-4"><PlaybookList entries={books} /></div>
      </div>
    </div>
  );
}
