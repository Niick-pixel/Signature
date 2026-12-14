'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import { localDay } from '@/lib/day';
import { nyMinuteAt } from '@/lib/localTime';
import { JOURNAL_CHANGED } from '@/lib/freshness';
import { currentTier, onTierChange } from '@/lib/glass/tierStore';
import type { GlassTier } from '@/lib/glass/tier';
import { readWallpaper, onWallpaperChange } from '@/lib/glass/wallpaperStore';
import {
  SHAPE_COLOURS, blobsAt, disciplineTone, hslCss, sessionLight, wallpaperFps,
  type Hsl, type PlanState, type Wallpaper as Kind,
} from '@/lib/glass/wallpaper';

/**
 * The living wallpaper behind the screens (lib/glass/wallpaper), for the
 * liquid glass to bend. One canvas, drawn small and scaled up (soft light
 * needs no pixels; the shapes get half the screen's), at most 30 frames a
 * second, fewer on the slower glass levels, still under Reduce motion,
 * stopped while the window is hidden or the New trade window is open. Not behind the whiteboard (it pans,
 * and is its own ground) or your own background, which wins.
 */
export function Wallpaper() {
  const path = usePathname();
  const { prefs } = usePreferences();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [kind, setKind] = useState<Kind>('plain');
  const [tier, setTier] = useState<GlassTier>('full');
  const [plan, setPlan] = useState<PlanState | null>(null);

  useEffect(() => {
    const sync = () => setKind(readWallpaper());
    sync();
    return onWallpaperChange(sync);
  }, []);
  useEffect(() => {
    const sync = () => setTier(currentTier());
    sync();
    return onTierChange(sync);
  }, []);

  // The New trade window opens over the screen you were on: keep that screen's wallpaper under it.
  const [base, setBase] = useState(path);
  if (path !== '/new' && path !== base) setBase(path);
  const own = !!prefs.background && base !== '/' && (prefs.bgWhere === 'pages' || base === '/dashboard');
  // High contrast: no wallpaper. The system's Reduce motion holds it still, like the app's own setting.
  const [contrast, setContrast] = useState(false);
  const [osStill, setOsStill] = useState(false);
  useEffect(() => {
    const c = window.matchMedia('(prefers-contrast: more), (forced-colors: active)');
    const m = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => { setContrast(c.matches); setOsStill(m.matches); };
    sync();
    c.addEventListener('change', sync); m.addEventListener('change', sync);
    return () => { c.removeEventListener('change', sync); m.removeEventListener('change', sync); };
  }, []);
  const still = prefs.reduceMotion || osStill;
  const on = kind !== 'plain' && prefs.glassStyle === 'liquid' && base !== '/' && !base.startsWith('/lab') && !own && !contrast;

  // The page knows a wallpaper is behind it: content panels turn to paper over it (globals.css, "Layers").
  useEffect(() => {
    const root = document.documentElement;
    if (on) root.dataset.wallpaper = kind; else delete root.dataset.wallpaper;
    return () => { delete root.dataset.wallpaper; };
  }, [on, kind]);

  // The discipline glow reads the plan (prep and rules kept), refreshed when the journal changes.
  useEffect(() => {
    if (!on || kind !== 'discipline') return;
    const load = () => {
      fetch(`/api/today?today=${localDay()}`).then((r) => (r.ok ? r.json() : null)).then((d) => {
        if (!d) return;
        setPlan(d.prep?.started || d.rules?.trades ? { prepDone: d.prep.done, prepTotal: d.prep.total, trades: d.rules.trades, kept: d.rules.kept } : null);
      }).catch(() => {});
    };
    load();
    window.addEventListener(JOURNAL_CHANGED, load);
    const id = window.setInterval(load, 5 * 60_000);
    return () => { window.removeEventListener(JOURNAL_CHANGED, load); window.clearInterval(id); };
  }, [on, kind]);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!on || !el || !ctx) return;
    const root = document.documentElement;
    const fps = wallpaperFps(tier, still);
    const shapes = kind === 'shapes';
    const scale = shapes ? 0.5 : 0.2;
    let frame = 0; let raf = 0; let last = 0;
    const t0 = performance.now() - (Date.now() % 600_000);

    const size = () => {
      el.width = Math.max(1, Math.round(window.innerWidth * scale));
      el.height = Math.max(1, Math.round(window.innerHeight * scale));
    };
    const draw = (now: number) => {
      const W = el.width; const H = el.height; const s = Math.min(W, H);
      const dark = root.dataset.mode === 'dark';
      const tone = (c: Hsl): Hsl => (dark ? [c[0], c[1] * 0.85, c[2] - 12] : c);
      const sec = (now - t0) / 1000;
      ctx.clearRect(0, 0, W, H);
      if (shapes) {
        for (const b of blobsAt(sec, 6, W / s, 7)) {
          const r = b.r * s; const x = b.x * s; const y = b.y * s;
          ctx.fillStyle = hslCss(tone(SHAPE_COLOURS[b.colour]), dark ? 0.5 : 0.45);
          ctx.beginPath();
          ctx.roundRect(x - r, y - r, r * 2, r * 2, r * b.round);
          ctx.fill();
        }
      } else {
        const d = kind === 'session' ? { colours: sessionLight(nyMinuteAt()).colours, energy: 0.7 } : disciplineTone(plan);
        for (const [i, b] of blobsAt(sec, 3, W / s, 11, 0.6 + d.energy).entries()) {
          const r = (b.r + 0.3) * s; const x = b.x * s; const y = b.y * s;
          const g = ctx.createRadialGradient(x, y, 0, x, y, r);
          const c = tone(d.colours[i % 3]);
          g.addColorStop(0, hslCss(c, (dark ? 0.5 : 0.55) * (0.5 + d.energy * 0.6)));
          g.addColorStop(1, hslCss(c, 0));
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, W, H);
        }
      }
      frame += 1;
      el.dataset.wallpaperFrame = String(frame);
    };
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      // Still while the New trade window is open: nothing should move behind a form you are filling in.
      if (now - last < 1000 / fps - 2 || root.dataset.capture !== undefined) return;
      last = now;
      draw(now);
    };
    const start = () => {
      cancelAnimationFrame(raf);
      if (document.hidden) return;
      if (fps > 0) raf = requestAnimationFrame(tick);
      else draw(performance.now());
    };
    const resize = () => { size(); draw(performance.now()); };
    size();
    draw(performance.now());
    start();
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', start);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', start);
    };
  }, [on, kind, tier, plan, still]);

  if (!on) return null;
  return (
    <canvas ref={canvas} aria-hidden data-wallpaper={kind} data-wallpaper-fps={wallpaperFps(tier, still)}
      className="pointer-events-none fixed inset-0 z-[-1] size-full print:hidden" />
  );
}
