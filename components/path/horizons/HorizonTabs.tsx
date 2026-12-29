'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { GlassStrip } from '@/components/glass/GlassStrip';
import { LensPill } from '@/components/glass/LensPill';
import { springSnappy } from '@/lib/motion';
import { HORIZONS, type Horizon } from '@/lib/horizons';

const LABEL: Record<Horizon, string> = { now: 'Now', next: 'Next', someday: 'Someday', trophies: 'Trophies' };
const TITLE: Record<Horizon, string> = {
  now: 'Today\'s page: the paths you are on',
  next: 'Paths queued to start once the main one is done',
  someday: 'Earned, not bought: what unlocks with payouts and steps',
  trophies: 'Everything done, unlocked and paid, with what you wrote at the time',
};

/** One choice on the Path's strips: the shape, the words and the moving pill of the tabs above. */
export function StripTab({ on, group, children, ...rest }: { on: boolean; group: string; children: React.ReactNode } & React.ComponentProps<'button'>) {
  return (
    <button type="button" aria-current={on ? 'page' : undefined} {...rest}
      className="relative inline-flex h-[28px] shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-[12px] font-medium" style={{ color: 'var(--text)', zIndex: on ? 1 : undefined }}>
      {on && <LensPill id={group} drawn="bar" transition={springSnappy} />}
      {children}
    </button>
  );
}

/** Now · Next · Someday · Trophies, on one strip of glass with a finger's space round it. `children` stand on the same strip after a line: the paths themselves. */
export function HorizonTabs({ value, children }: { value: Horizon; children?: React.ReactNode }) {
  const router = useRouter();
  // The pill leaves at once; the page it goes to comes from the server a moment later, and takes it over where it is.
  const [going, setGoing] = useState<Horizon | null>(null);
  const at = going ?? value;
  return (
    <div className="flex items-center px-[4px] pb-[4px] pt-3">
      <GlassStrip className="flex min-w-0 items-center gap-0.5" data-horizon-tabs="">
        {HORIZONS.map((h) => (
          <StripTab key={h} on={h === at} group="horizon-tab" title={TITLE[h]} data-option={h}
            onClick={() => { if (h === at) return; setGoing(h); router.replace(h === 'now' ? '/path' : `/path?h=${h}`, { scroll: false }); }}>
            <span className="relative">{LABEL[h]}</span>
          </StripTab>
        ))}
        {children && <span aria-hidden className="mx-2 h-4 w-px shrink-0" style={{ background: 'var(--glass-stroke)' }} />}
        {children}
      </GlassStrip>
    </div>
  );
}
