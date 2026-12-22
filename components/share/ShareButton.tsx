'use client';

import { BarButton } from '@/components/ui/BarButton';
import type { SharePeriod } from '@/lib/share';
import { openShare } from './ShareSheet';

/** "Share month", "Share day": opens the share card on this period (components/share/ShareSheet). */
export function ShareButton({ label = 'Share', ...req }: { period: SharePeriod; day: string; account?: string; label?: string }) {
  return (
    <BarButton kind="window" onClick={() => openShare(req)} title="A picture of this period to save or copy — drawn on this computer, never uploaded" data-share-open={req.period}>
      {label}
    </BarButton>
  );
}

/** One trade as a card, its price replayed. */
export function ShareTradeButton({ id }: { id: string }) {
  return (
    <BarButton kind="window" onClick={() => openShare({ trade: id })} title="This trade as a card whose price replays, to save as a picture or a video — made on this computer, never uploaded" data-share-open="trade">
      Share
    </BarButton>
  );
}
