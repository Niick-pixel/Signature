import Link from 'next/link';

/**
 * One screen with several views, each still at its own address: the switch at the start of the page's bar.
 * The week's three read the same week, so changing view never changes what you are looking at.
 */
export function PageViews({ label, views }: { label: string; views: Array<{ href: string; label: string; on?: boolean; title?: string }> }) {
  return (
    <nav className="bar-seg shrink-0" aria-label={label} data-page-views="" data-noprint="">
      {views.map((v) => (
        <Link key={v.label} href={v.href} prefetch={false} className="bar-seg-opt" aria-current={v.on ? 'page' : undefined} title={v.title}>{v.label}</Link>
      ))}
    </nav>
  );
}

/** The week: what happened, the trades worth arguing with, and whether the process was done. `week` is its Monday. */
export function WeekViews({ week, on }: { week: string; on: 'report' | 'trades' | 'process' }) {
  return (
    <PageViews label="The week" views={[
      { href: `/review/week?week=${week}`, label: 'Report', on: on === 'report', title: 'The week on one page' },
      { href: `/review?week=${week}`, label: 'Trades', on: on === 'trades', title: 'The trades worth arguing with, one at a time' },
      { href: `/consistency?week=${week}`, label: 'Process', on: on === 'process', title: 'Prep, rules, journal and review, day by day' },
    ]} />
  );
}

/** Strategies: the written ones, and the older named setups with their figures. */
export function StrategyViews({ on }: { on: 'strategies' | 'playbook' }) {
  return (
    <PageViews label="Strategies" views={[
      { href: '/strategy', label: 'Strategies', on: on === 'strategies' },
      { href: '/playbook', label: 'Playbook', on: on === 'playbook', title: 'Setups you named, and which of them pay' },
    ]} />
  );
}
