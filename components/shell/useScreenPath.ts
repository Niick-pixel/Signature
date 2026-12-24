'use client';

import { useState } from 'react';
import { usePathname } from 'next/navigation';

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
