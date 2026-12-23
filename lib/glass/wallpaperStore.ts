/**
 * The wallpaper chosen on this machine (lib/glass/wallpaper), in localStorage like the glass level:
 * it is how this screen looks, not part of the journal or its export.
 */
import { WALLPAPER_EVENT, WALLPAPER_KEY, isWallpaper, type Wallpaper } from './wallpaper';

export function readWallpaper(): Wallpaper {
  try { const v = localStorage.getItem(WALLPAPER_KEY); return isWallpaper(v) ? v : 'ribbon'; } catch { return 'ribbon'; }
}

/*
  Plain was picked while the wallpapers were soft balls of colour. The ones that replaced them were asked for by
  name (Ribbon and Waves), so a Plain from before is changed once; a Plain picked from now on is kept.
*/
const SEEN_KEY = 'signature:wallpaper-both';
export function introduceWallpaper() {
  try {
    if (localStorage.getItem(SEEN_KEY)) return;
    localStorage.setItem(SEEN_KEY, '1');
    if (localStorage.getItem(WALLPAPER_KEY) === 'plain') setWallpaper('both');
  } catch { /* this machine keeps nothing: the default shows */ }
}

export function setWallpaper(w: Wallpaper) {
  try { localStorage.setItem(SEEN_KEY, '1'); localStorage.setItem(WALLPAPER_KEY, w); } catch {}
  window.dispatchEvent(new Event(WALLPAPER_EVENT));
}

export function onWallpaperChange(fn: () => void): () => void {
  const storage = (e: StorageEvent) => { if (e.key === WALLPAPER_KEY) fn(); };
  window.addEventListener(WALLPAPER_EVENT, fn);
  window.addEventListener('storage', storage);
  return () => { window.removeEventListener(WALLPAPER_EVENT, fn); window.removeEventListener('storage', storage); };
}
