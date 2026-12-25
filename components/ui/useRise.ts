'use client';

import { useCallback, useState } from 'react';
import type { Transition } from 'framer-motion';
import { springEasing } from '@/lib/motion';

/** A tween's own curve in Framer, when none is named. */
const TWEEN = 'cubic-bezier(0.42, 0, 0.58, 1)';

/**
 * The move of an entrance (a card rising in), on the compositor: give the ref to a motion element that starts at
 * opacity 0. Framer hands an opacity over, but steps `y` and `scale` itself: a dozen cards were styled again on every
 * frame of a tab switch, and each drawn anew at each size on its way to full size. Same start, same spring, same delay.
 * Nothing plays on an element Framer shows at once (initial={false}), or with Reduce motion.
 */
export function useRise(from: string, transition: Transition, delay = 0): (el: HTMLElement | null) => void {
  // As it first was: a card rises once, when it comes.
  const [move] = useState(() => {
    const t = transition as { type?: string; duration?: number };
    return { ...(t.type === 'spring' ? springEasing(transition as Parameters<typeof springEasing>[0]) : { easing: TWEEN, duration: (t.duration ?? 0.3) * 1000 }), delay: delay * 1000 };
  });
  return useCallback((el: HTMLElement | null) => {
    if (!el || el.style.opacity !== '0' || document.documentElement.dataset.reduceMotion === 'true') return;
    const rise = el.animate([{ transform: from }, { transform: 'none' }], { ...move, fill: 'backwards', id: 'rise' });
    // One clock for both: left alone, each starts when the browser gets to it, and the move trails behind the fade.
    const join = (tries: number) => requestAnimationFrame(() => {
      const fade = el.getAnimations().find((a) => a !== rise && a.effect instanceof KeyframeEffect && a.effect.getKeyframes().some((k) => 'opacity' in k));
      if (!fade) { if (tries > 0) join(tries - 1); return; }
      void fade.ready.then(() => { if (fade.startTime !== null && rise.playState !== 'finished') rise.startTime = fade.startTime; }).catch(() => {});
    });
    join(4);
  }, [from, move]);
}
