/**
 * The wallpaper chosen on this machine (lib/glass/wallpaper), in localStorage like the glass level:
 * it is how this screen looks, not part of the journal or its export.
 */
import { WALLPAPER_EVENT, WALLPAPER_KEY, isWallpaper, type Wallpaper } from './wallpaper';

export function readWallpaper(): Wallpaper {
  try { const v = localStorage.getItem(WALLPAPER_KEY); return isWallpaper(v) ? v : 'ribbon'; } catch { return 'ribbon'; }
}

export function setWallpaper(w: Wallpaper) {
  try { localStorage.setItem(WALLPAPER_KEY, w); } catch {}
  window.dispatchEvent(new Event(WALLPAPER_EVENT));
}

export function onWallpaperChange(fn: () => void): () => void {
  const storage = (e: StorageEvent) => { if (e.key === WALLPAPER_KEY) fn(); };
  window.addEventListener(WALLPAPER_EVENT, fn);
  window.addEventListener('storage', storage);
  return () => { window.removeEventListener(WALLPAPER_EVENT, fn); window.removeEventListener('storage', storage); };
}
