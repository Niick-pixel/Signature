'use client';

import { useCallback, useEffect, useState } from 'react';
import { Overlay } from '@/components/ui/Overlay';
import type { SharePeriod } from '@/lib/share';
import { PeriodShare } from './PeriodShare';
import { TradeShare } from './TradeShare';

/** Open the share card from anywhere: the calendar, a day, Home, a trade. */
export const SHARE_OPEN = 'signature:share';
export type ShareRequest = { period: SharePeriod; day: string; account?: string } | { trade: string };
export function openShare(req: ShareRequest) { window.dispatchEvent(new CustomEvent<ShareRequest>(SHARE_OPEN, { detail: req })); }

/**
 * The share card: a day, a week, a month or one trade as a picture to save or copy. Drawn on this machine
 * (lib/shareCard, lib/shareTradeCard); nothing is uploaded anywhere — where it goes after that is up to you.
 */
export function ShareSheet() {
  const [open, setOpen] = useState(false);
  // Kept while the sheet closes, so it leaves with its card on it; `n` starts each opening afresh.
  const [req, setReq] = useState<{ n: number; what: ShareRequest } | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const what = (e as CustomEvent<ShareRequest>).detail;
      setReq((r) => ({ n: (r?.n ?? 0) + 1, what })); setOpen(true);
    };
    window.addEventListener(SHARE_OPEN, on);
    return () => window.removeEventListener(SHARE_OPEN, on);
  }, []);
  const close = useCallback(() => setOpen(false), []);
  const what = req?.what;
  return (
    <Overlay open={open} onClose={close} className="flex max-h-[94vh] w-[min(68rem,96vw)] flex-col overflow-y-auto rounded-[calc(26px*var(--rk))] p-5" scrim={{ opacity: 0.55 }}>
      <div data-share-sheet className="flex min-h-0 flex-col gap-3">
        {what && ('trade' in what ? <TradeShare key={req.n} id={what.trade} /> : <PeriodShare key={req.n} start={what} />)}
      </div>
    </Overlay>
  );
}
