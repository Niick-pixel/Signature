/*
  Where the desktop app opens. It loads /?launch=1; the root page asks this, before anything is drawn,
  where "Settings → Open the app on" wants to be. Doing it on the server means no Trades screen first and
  no page change a second later — that change used to wipe the daily welcome off the screen after it had
  already counted the day as welcomed.
*/

/** The preferences cookie (lib/preferences writes it; a server page cannot import from that client module). */
export const PREFERENCES_COOKIE = 'signature_prefs';

/** Just the start screen ('dashboard' or 'board'), small enough to always be kept. */
export const START_COOKIE = 'signature_start';

/** The page to open on: the start cookie when there is one, else the preferences cookie's raw value. Anything unreadable opens the board. */
export function launchTarget(cookie: string | undefined, start?: string): '/' | '/dashboard' {
  if (start === 'dashboard') return '/dashboard';
  if (start === 'board') return '/';
  if (!cookie) return '/';
  // The browser stores it URI-encoded; the server may hand it over decoded or not.
  for (const raw of [cookie, (() => { try { return decodeURIComponent(cookie); } catch { return ''; } })()]) {
    try {
      const prefs = JSON.parse(raw) as { startScreen?: unknown };
      return prefs?.startScreen === 'dashboard' ? '/dashboard' : '/';
    } catch { /* the other form */ }
  }
  return '/';
}
