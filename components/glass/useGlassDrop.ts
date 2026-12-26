'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { CLOSE_MS, WINDOW_LIQUID, boxOfElement, dropClose, dropOpen, dropsAllowed, lastPressed, stretchCloseMs } from '@/lib/glass/dropPlayer';
import { pickCloseMs } from '@/lib/glass/motionPrefs';

/**
 * A panel (a dialog, a menu) that opens as liquid glass, what opened it stretching into it, and closes back
 * into it (lib/glass/dropPlayer), when Liquid glass is on at the Full or Lens level and motion is on.
 * Whether it does is decided as it opens and kept through the close. Spread `liquidProps` on the panel,
 * pass `attach` as the ref, and when `liquid` is true skip the panel's own entrance and use `exit`, which keeps
 * it mounted for its flight back. The panel itself is what flies: it moves by transform alone.
 */
export function useGlassDrop(open: boolean, { kind = 'window', solid = false, from }: {
  kind?: 'window' | 'menu'; solid?: boolean; from?: { readonly current: Element | null };
}) {
  const [el, attach] = useState<HTMLElement | null>(null);
  const origin = useRef<Element | null>(null);
  const may = () => !solid && typeof window !== 'undefined' && dropsAllowed();
  // It can be mounted open already (the date picker, on the first opening of each field).
  const [liquid, setLiquid] = useState(() => open && may());
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setLiquid(may());
  }
  useLayoutEffect(() => {
    if (!liquid || !el) return;
    if (open) {
      origin.current = from?.current ?? lastPressed();
      return dropOpen(el, origin.current, kind, { box: boxOfElement(origin.current, true) });
    }
    void dropClose(el, origin.current, kind);
  }, [el, open, liquid, kind, from]);
  return {
    attach,
    liquid,
    liquidProps: liquid ? { 'data-liquid': WINDOW_LIQUID } : {},
    // Mounted for as long as the close takes: the built-in one's, or a slower Motion Lab pick's.
    exit: { opacity: 1, transition: { duration: Math.max(CLOSE_MS, liquid ? Math.max(kind === 'menu' ? pickCloseMs('menu') : Math.max(pickCloseMs('window'), pickCloseMs('popover')), stretchCloseMs()) : 0) / 1000 } },
  };
}
