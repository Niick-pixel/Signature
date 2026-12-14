'use client';

import { useEffect } from 'react';
import { readPreferences } from '@/lib/preferences';
import { navigate } from '@/lib/nav';
import { START_COOKIE } from '@/lib/launch';

const DONE = 'signature:start-screen-done';

/** Settings → Open the app on: once per launch, from the board to the Dashboard. */
export function StartScreen() {
  useEffect(() => {
    // For the next launch: the server opens straight on this (lib/launch), so there is no board-then-Home jump.
    try { document.cookie = `${START_COOKIE}=${readPreferences().startScreen === 'dashboard' ? 'dashboard' : 'board'}; path=/; max-age=31536000; samesite=lax`; } catch { /* fine */ }
    try {
      if (window.sessionStorage.getItem(DONE)) return;
      window.sessionStorage.setItem(DONE, '1');
    } catch { return; }
    if (readPreferences().startScreen === 'dashboard' && window.location.pathname === '/') navigate('/dashboard');
  }, []);
  return null;
}
