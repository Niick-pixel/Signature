'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import type { ShareOptions } from '@/lib/shareCard';

/** Your wallpaper as something a canvas can draw: the picture, or the video paused a second in. */
function loadArt(src: string, kind: 'image' | 'video'): Promise<CanvasImageSource | null> {
  return new Promise((resolve) => {
    if (kind === 'image') {
      const img = new Image(); img.onload = () => resolve(img); img.onerror = () => resolve(null); img.src = src;
    } else {
      const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.src = src;
      v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 2); };
      v.onseeked = () => resolve(v); v.onerror = () => resolve(null);
    }
  });
}

function themeColours() {
  const cs = getComputedStyle(document.documentElement);
  return { bg: cs.getPropertyValue('--bg').trim() || '#e9e2d4', accent: cs.getPropertyValue('--accent').trim() || '138 82 5', dark: document.documentElement.dataset.mode === 'dark' };
}

/** How the card is drawn, from the choices kept in the preferences: everything but its figures. */
export function useShareArt(open: boolean, money: boolean): ShareOptions | null {
  const { prefs } = usePreferences();
  const { shareBackground: background, shareFormat: format, sharePicture } = prefs;
  const wall = prefs.background;
  const art = background === 'wallpaper' && wall ? { src: `/api/backgrounds/${wall.name}`, kind: wall.kind }
    : background === 'picture' && sharePicture ? { src: `/api/share/pictures/${sharePicture}`, kind: 'image' as const } : null;
  const src = art?.src ?? null; const kind = art?.kind ?? 'image';
  const [loaded, setLoaded] = useState<{ src: string; image: CanvasImageSource | null } | null>(null);
  const [fonts, setFonts] = useState(false);
  useEffect(() => {
    if (!open || !src) return;
    let alive = true;
    void loadArt(src, kind).then((image) => { if (alive) setLoaded({ src, image }); });
    return () => { alive = false; };
  }, [open, src, kind]);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    void (document.fonts?.ready ?? Promise.resolve()).then(() => { if (alive) setFonts(true); });
    return () => { alive = false; };
  }, [open]);
  const image = loaded && loaded.src === src ? loaded.image : null;
  return useMemo(() => (open ? {
    background, format, money, account: '', wallpaper: image, theme: themeColours(), font: getComputedStyle(document.body).fontFamily,
  } : null),
  // `fonts` is not read: it redraws the card once the type is ready.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [open, background, format, money, image, fonts]);
}

/** Save, copy, and the word that says it happened. */
export function useDelivery() {
  const [done, setDone] = useState<string | null>(null);
  const timer = useRef(0);
  const say = (s: string) => { setDone(s); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setDone(null), 2400); };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const download = (b: Blob, name: string) => {
    const url = URL.createObjectURL(b);
    const a = document.createElement('a'); a.href = url; a.download = name; a.dataset.noTransition = '';
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };
  const png = (c: HTMLCanvasElement | null) => new Promise<Blob | null>((res) => (c ? c.toBlob(res, 'image/png') : res(null)));
  return {
    done, say, download,
    save: async (c: HTMLCanvasElement | null, name: string) => { const b = await png(c); if (b) { download(b, name); say('Saved'); } },
    copy: async (c: HTMLCanvasElement | null) => {
      const b = await png(c); if (!b) return;
      try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]); say('Copied'); }
      catch { say('Could not copy — use Save instead'); }
    },
  };
}
