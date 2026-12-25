'use client';

import { useEffect, useState } from 'react';
import { localDay } from '@/lib/day';
import {
  EMPTY_PREP,
  prepProgress,
  type SessionPrep,
} from '@/lib/prep';

export const PREP_SAVED = 'signature:prep';



/** Today's prep progress, for the check-in chip — kept in step with saves. */
export function usePrepProgress(): { answered: number; total: number; planned: boolean } | null {
  const [prep, setPrep] = useState<SessionPrep | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetch(`/api/prep?day=${localDay()}`).then((r) => r.json()).then((r) => { if (alive) setPrep(r.prep ?? null); })
      .catch(() => { if (alive) setPrep(null); });
    const on = (e: Event) => setPrep((e as CustomEvent<SessionPrep>).detail);
    window.addEventListener(PREP_SAVED, on);
    return () => { alive = false; window.removeEventListener(PREP_SAVED, on); };
  }, []);
  if (prep === undefined) return null;
  const p = prepProgress(prep?.data ?? EMPTY_PREP);
  // Planned: today's plan saved in the plan builder (or an older prep finished every step).
  return { answered: p.answered, total: p.total, planned: Boolean(prep?.data.plan) || p.complete };
}

