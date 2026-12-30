'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { HEADING } from '@/lib/nav';

/**
 * The screen you are on. New trade opens over it without leaving it, so while that window is open this is still the
 * screen underneath: its tab stays lit, its switches stay, and its background stays.
 */
export function useScreenPath(): string {
  const path = usePathname() ?? '';
  const [screen, setScreen] = useState(path);
  if (path !== '/new' && path !== screen) setScreen(path);
  return path === '/new' ? screen : path;
}

/** The screen you are on, or the one just asked for: the title bar answers the press, not the screen once it has loaded. */
export function useLitPath(): string {
  const path = useScreenPath();
  const [heading, setHeading] = useState<{ to: string; from: string } | null>(null);
  if (heading && heading.from !== path) setHeading(null);
  useEffect(() => {
    let limit = 0;
    const go = (e: Event) => {
      setHeading({ to: (e as CustomEvent<string>).detail, from: window.location.pathname });
      // The move never landed: back to where you are.
      window.clearTimeout(limit); limit = window.setTimeout(() => setHeading(null), 4000);
    };
    window.addEventListener(HEADING, go);
    return () => { window.removeEventListener(HEADING, go); window.clearTimeout(limit); };
  }, []);
  return heading?.to ?? path;
}
