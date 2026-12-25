'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { HEADING } from '@/lib/nav';

/**
 * A menu in the bar outlives the screen it was opened on. This closes it when you go somewhere else: on the move
 * itself (HEADING), and on the new path for the moves that send no HEADING (New trade, or with motion reduced).
 */
export function useCloseOnMove(open: boolean, close: () => void) {
  const path = usePathname();
  const last = useRef(close);
  useEffect(() => { last.current = close; });
  useEffect(() => {
    if (!open) return;
    const go = () => last.current();
    window.addEventListener(HEADING, go);
    return () => window.removeEventListener(HEADING, go);
  }, [open]);
  const at = useRef(path);
  useEffect(() => {
    if (at.current === path) return;
    at.current = path;
    last.current();
  }, [path]);
}
