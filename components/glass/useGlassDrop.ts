'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { CLOSE_MS, WINDOW_LIQUID, dropClose, dropOpen, dropsAllowed, lastPressed } from '@/lib/glass/dropPlayer';
import { pickCloseMs } from '@/lib/glass/motionPrefs';

/**
 * A panel (a dialog, a menu) that opens as a drop of liquid glass out of what opened it and closes back
 * into it (lib/glass/dropPlayer), when Liquid glass is on at the Full or Lens level and motion is on.
 * Whether it does is decided as it opens and kept through the close. Spread `liquidProps` on the panel,
 * pass `attach` as the ref, and when `liquid` is true skip the panel's own entrance and use `exit`, which keeps
 * it mounted for its flight back. The panel itself is the drop: it moves by transform alone.
 */
export function useGlassDrop(open: boolean, { kind = 'window', solid = false, from }: {
  kind?: 'window' | 'menu'; solid?: boolean; from?: { readonly current: Element | null };
}) {
  const [el, attach] = useState<HTMLElement | null>(null);
  const origin = useRef<Element | null>(null);
  const [liquid, setLiquid] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setLiquid(!solid && typeof window !== 'undefined' && dropsAllowed());
  }
  useLayoutEffect(() => {
    if (!liquid || !el) return;
    if (open) {
      origin.current = from?.current ?? lastPressed() ?? document.activeElement;
      return dropOpen(el, origin.current, kind);
    }
    void dropClose(el, origin.current);
  }, [el, open, liquid, kind, from]);
  return {
    attach,
    liquid,
    liquidProps: liquid ? { 'data-liquid': WINDOW_LIQUID } : {},
    // Mounted for as long as the close takes: the built-in drop's, or a slower Motion Lab pick's.
    exit: { opacity: 1, transition: { duration: Math.max(CLOSE_MS, liquid ? (kind === 'menu' ? pickCloseMs('menu') : Math.max(pickCloseMs('window'), pickCloseMs('popover'))) : 0) / 1000 } },
  };
}
