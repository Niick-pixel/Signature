'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { movePill } from '@/lib/glass/pill';
import { GlassTrack } from '@/components/glass/GlassTrack';
import type { Rect } from '@/lib/glass/slide';
import { InTitleBar, MergedHeader } from './TitleSlot';

/** Where each switch's pill lies, from the switch's own corner, and the slide it is on: the next screen draws its own switch and carries that on. */
const places = new Map<string, { at: Rect; from: Rect | null; since: number }>();

/**
 * One screen with several views, each still at its own address: the switch at the start of the page's bar.
 * The week's three read the same week, so changing view never changes what you are looking at. The pill sets off as a view
 * is pressed and lands on the next screen, whose switch is in the same place (lib/nav, VIEWS: nothing but the page under it changes).
 */
export function PageViews({ label, views }: { label: string; views: Array<{ href: string; label: string; on?: boolean; title?: string }> }) {
  const router = useRouter(), path = usePathname();
  const box = useRef<HTMLElement>(null), pill = useRef<HTMLSpanElement>(null);
  const [going, setGoing] = useState<string | null>(null);
  const lit = going ?? views.find((v) => v.on)?.label;
  const press = (v: string) => {
    setGoing(v);
    // The move never landed: back to where you are.
    window.setTimeout(() => setGoing(null), 4000);
  };
  useLayoutEffect(() => {
    const el = pill.current, home = box.current?.getBoundingClientRect();
    if (!el || !home?.width) return;
    const r = el.getBoundingClientRect();
    const at: Rect = { left: r.left - home.left, top: r.top - home.top, width: r.width, height: r.height };
    const was = places.get(label), now = performance.now();
    const on = (x: Rect): Rect => ({ ...x, left: x.left + home.left, top: x.top + home.top });
    const same = was && Math.abs(was.at.left - at.left) < 0.5;
    const from = same ? was.from : was?.at ?? null, since = same ? was.since : now;
    places.set(label, { at, from, since });
    if (!from || now - since > 900) return;
    const move = movePill(el, on(from), on(at));
    if (move && same) move.currentTime = now - since;
  }, [lit, label]);
  // Come back later, by another way: it is simply there.
  useLayoutEffect(() => () => { const p = places.get(label); if (p && performance.now() - p.since > 900) places.delete(label); }, [label]);
  return (
    <nav ref={box} className="bar-seg shrink-0" aria-label={label} data-page-views="" data-noprint="">
      <GlassTrack />
      {views.map((v) => (
        <Link key={v.label} href={v.href} prefetch={false} className="bar-seg-opt relative" aria-current={v.label === lit ? 'page' : undefined} title={v.title}
          onMouseEnter={() => { if (!v.on) router.prefetch(v.href); }}
          onClick={(e) => { if (!v.on && !e.metaKey && !e.ctrlKey && !e.shiftKey && path !== v.href.split('?')[0]) press(v.label); }} style={{ zIndex: v.label === lit ? 1 : undefined }}>
          {v.label === lit && <span ref={pill} aria-hidden data-liquid="" data-lg-sel="" data-lg-rest="" data-pill="bar" className="absolute inset-0 rounded-full" style={{ transformOrigin: '0 0' }} />}
          <span className="relative">{v.label}</span>
        </Link>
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

/** The button beside the switch, one width whatever it says, so the switch stays where it is. */
export const VIEW_ACTION = 'w-[8.25rem] justify-center';

/** The head of both: the name, its line, the switch and the one button lie in the same places. */
export function StrategyHead({ on, title, sub, action }: { on: 'strategies' | 'playbook'; title: string; sub: string; action: React.ReactNode }) {
  const right = <><StrategyViews on={on} /><div className="flex w-[8.25rem] shrink-0 justify-end">{action}</div></>;
  return (
    <InTitleBar merged={<MergedHeader data={on} title={title} sub={sub}>{right}</MergedHeader>}
      inline={<div className="mb-5 flex items-end justify-between gap-4">
        <div className="min-w-0"><h1 className="text-[22px] font-semibold tracking-tight">{title}</h1><p className="mt-0.5 truncate text-[12.5px]" style={{ color: 'var(--text-dim)' }}>{sub}</p></div>
        <div className="flex shrink-0 items-center gap-2">{right}</div>
      </div>} />
  );
}
