'use client';

import { BarButton } from '@/components/ui/BarButton';
import { openShare, type ShareRequest } from './ShareSheet';

/** "Share month", "Share day": opens the share card on this period (components/share/ShareSheet). */
export function ShareButton({ label = 'Share', ...req }: ShareRequest & { label?: string }) {
  return (
    <BarButton kind="window" onClick={() => openShare(req)} title="A picture of this period to save or copy — drawn on this computer, never uploaded" data-share-open={req.period}>
      {label}
    </BarButton>
  );
}
