'use client';

import { useRouter } from 'next/navigation';
import { Segmented } from '@/components/ui/Segmented';
import { HORIZONS, type Horizon } from '@/lib/horizons';

const LABEL: Record<Horizon, string> = { now: 'Now', next: 'Next', someday: 'Someday', trophies: 'Trophies' };
const TITLE: Record<Horizon, string> = {
  now: 'Today\'s page: the paths you are on',
  next: 'Paths queued to start once the main one is done',
  someday: 'Earned, not bought: what unlocks with payouts and steps',
  trophies: 'Everything done, unlocked and paid, with what you wrote at the time',
};

/** Now · Next · Someday · Trophies. Now is the Path page as it always was. */
export function HorizonTabs({ value }: { value: Horizon }) {
  const router = useRouter();
  return (
    <div className="mb-5 max-w-[30rem]" data-horizon-tabs>
      <Segmented<Horizon> value={value} options={HORIZONS} labelFor={(h) => LABEL[h]} titleFor={(h) => TITLE[h]} compact
        onChange={(h) => router.replace(h === 'now' ? '/path' : `/path?h=${h}`, { scroll: false })} />
    </div>
  );
}
