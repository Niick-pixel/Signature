import { getJournalPage, journalMonthRows, journalMonths, pinnedJournalRows } from '@/db/journal';
import { journalDay } from '@/db/journalDay';
import { monthOf } from '@/lib/journalMonths';
import { TitleBarSpace } from '@/components/shell/TitleBar';
import { InTitleBar, MergedHeader } from '@/components/shell/TitleSlot';
import { JournalBook } from '@/components/journal/JournalBook';
import { ReviewExport } from '@/components/money/ReviewExport';
import { JOURNAL_RANGES } from '@/lib/journalExport';

export const dynamic = 'force-dynamic';

/**
 * The journal proper — writing with no trade attached to it.
 *
 * Wider than the review screens and narrower than the board: a page of prose
 * wants a readable measure, and the spine beside it wants to show enough of
 * each entry to be recognised.
 */
export default async function JournalRoute({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { page: openPage } = await searchParams;
  /*
    A month at a time, and only the open page's text. The whole journal used to come along with every visit, and
    again after every autosave (LiveRefresh), which grows with each page written.
  */
  const months = journalMonths();
  const pinned = pinnedJournalRows();
  const newest = months[0] ? journalMonthRows(months[0].month) : [];
  const asked = openPage ? getJournalPage(openPage) : null;
  const first = asked ?? ((pinned[0] ?? newest[0]) ? getJournalPage((pinned[0] ?? newest[0]).id) : null);
  const other = first && !first.pinned && monthOf(first.day) !== months[0]?.month ? monthOf(first.day) : null;

  return (
    <div className="flex h-dvh flex-col">
      <TitleBarSpace />
      <div className="signature-enter min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[var(--page-wide)] px-6 pb-16 pt-4 lg:pb-6">
          {/* Above the book, so the export menu opens over it: the page's
              entrance animation makes each section its own layer, and a
              later layer would otherwise paint over the menu. */}
          <InTitleBar
            merged={<MergedHeader title="Journal" data="journal" sub="Ideas, a week's summary, something noticed. Nothing required, nothing scored.">
            <ReviewExport
              label="the journal"
              title="Discuss the journal with Claude"
              blurb="Your pages in order, each with the day it was written on — the morning, the chart prep, the trades and their lessons — plus what to look for. Attach it to a new Claude chat."
              options={JOURNAL_RANGES.map((r) => ({ href: `/api/journal-export?range=${r.id}`, title: r.label, note: `.md — ${r.note}` }))}
            />
            </MergedHeader>}
            inline={
          <header className="relative z-20 mb-5 flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-[22px] font-semibold tracking-tight">Journal</h1>
              <p className="mt-1 text-[13px]" style={{ color: 'var(--text-dim)' }}>
                Not about one trade. Ideas, a summary of a week, something noticed on a Tuesday.
                Nothing here is required and nothing is scored.
              </p>
            </div>
            {/* The writing, handed to Claude to talk through — with the days it was written on. */}
            <ReviewExport
              label="the journal"
              title="Discuss the journal with Claude"
              blurb="Your pages in order, each with the day it was written on — the morning, the chart prep, the trades and their lessons — plus what to look for. Attach it to a new Claude chat."
              options={JOURNAL_RANGES.map((r) => ({ href: `/api/journal-export?range=${r.id}`, title: r.label, note: `.md — ${r.note}` }))}
            />
          </header>
            } />

          <JournalBook key={openPage ?? 'latest'} months={months} rows={[...pinned, ...newest, ...(other ? journalMonthRows(other) : [])]}
            loaded={[months[0]?.month, other].filter((m): m is string => !!m)} first={first} firstDay={first ? journalDay(first.day) : null} />
        </div>
      </div>
    </div>
  );
}
