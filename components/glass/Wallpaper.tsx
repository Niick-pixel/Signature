'use client';

import { useEffect, useRef, useState } from 'react';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import { useScreenPath } from '@/components/shell/useScreenPath';
import { localDay } from '@/lib/day';
import { nyMinuteAt } from '@/lib/localTime';
import { JOURNAL_CHANGED } from '@/lib/freshness';
import { currentTier, onTierChange } from '@/lib/glass/tierStore';
import type { GlassTier } from '@/lib/glass/tier';
import { introduceWallpaper, readWallpaper, onWallpaperChange } from '@/lib/glass/wallpaperStore';
import {
  TURN_MS, disciplineTone, formAt, hslToUnit, nextScale, ownPalette, sessionLight, themePalette, wallpaperFps,
  type Hsl, type PlanState, type Wallpaper as Kind,
} from '@/lib/glass/wallpaper';
import { loadKit } from '@/lib/glass/kitSurface';
import { FRAGMENT, type Form } from '@/lib/glass/wallpaperShaders';
import { linkForm as link } from '@/lib/glass/wallpaperStill';
import { drawnSoft } from '@/lib/glass/graphics';
import { carries, report } from '@/lib/glass/power';
import { WALLPAPER_DRAW, wallpaperDrawn } from '@/lib/glass/cardGlass';

/** One turn into the next (Ribbon & Waves). */
const FADE_MS = 1800;
/** How fast the forms wander: at 1 a fold took over two minutes to cross, and read as standing still. */
const TEMPO = 1.7;

/**
 * The living wallpaper behind the screens (lib/glass/wallpaper), for the liquid glass to bend. One WebGL
 * canvas: always at the screen's own sharpness on a real graphics card, and at its pace (lib/glass/power) unless that is too
 * much; else at most 30 frames a second, fewer on the slower glass levels and with fewer pixels on a machine without one, still under Reduce motion, stopped while
 * another program is in front, the window is hidden, or a window of the app is open over it.
 * Not behind your own background, which wins, or in the Glass Lab. Without WebGL
 * it is a still wash of the same colours.
 */
export function Wallpaper() {
  const { prefs } = usePreferences();
  const canvas = useRef<HTMLCanvasElement>(null);
  /** Drawn by the processor: the small picture, which is then stretched onto the canvas (below). */
  const small = useRef<HTMLCanvasElement | null>(null);
  const [kind, setKind] = useState<Kind>('plain');
  const [tier, setTier] = useState<GlassTier>('full');
  const [plan, setPlan] = useState<PlanState | null>(null);
  const [epoch, setEpoch] = useState(0);

  useEffect(() => {
    introduceWallpaper();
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
  const base = useScreenPath();
  const own = !!prefs.background && (prefs.bgWhere === 'pages' || base === '/dashboard');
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
  const on = kind !== 'plain' && prefs.glassStyle === 'liquid' && !base.startsWith('/lab') && !own && !contrast;

  // Its first drawing waits a moment when Liquid glass is switched on: the page has just been styled again for it, and both at once held the press.
  const [go, setGo] = useState(false);
  useEffect(() => {
    if (!on) return;
    const id = window.setTimeout(() => setGo(true), performance.now() < 5000 ? 0 : 120);
    return () => { window.clearTimeout(id); setGo(false); };
  }, [on]);

  // Ribbon and Waves take turns: the canvas fades out, the other is drawn, and it fades in.
  const [form, setForm] = useState<Form>('ribbon');
  const [fading, setFading] = useState(false);
  useEffect(() => {
    if (kind === 'plain' || kind === 'soft') return;
    setForm(formAt(kind, Date.now()));
    if (kind !== 'both') return;
    let next = 0, swap = 0;
    const wait = () => {
      next = window.setTimeout(() => {
        setFading(true);
        swap = window.setTimeout(() => { setForm(formAt('both', Date.now())); setFading(false); wait(); }, FADE_MS);
      }, TURN_MS - (Date.now() % TURN_MS) + 50);
    };
    wait();
    return () => { window.clearTimeout(next); window.clearTimeout(swap); setFading(false); };
  }, [kind]);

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
    if (!on || !go || !el || kind === 'soft') return;
    const root = document.documentElement;
    const fps = wallpaperFps(tier, still);
    const rgb = (name: string): [number, number, number] => {
      const n = (getComputedStyle(root).getPropertyValue(name).match(/[\d.]+/g) ?? []).map(Number);
      return n.length >= 3 ? [n[0], n[1], n[2]] : [120, 120, 120];
    };
    /* The page's own ground, whatever way the theme writes it: asked of the browser. */
    const ground = (): [number, number, number] => {
      const n = (getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g) ?? []).map(Number);
      const dark = root.dataset.mode === 'dark';
      const [r, g, b, a = 1] = n;
      return n.length >= 3 && a > 0.5 ? [r / 255, g / 255, b / 255] : dark ? [0.07, 0.07, 0.08] : [0.95, 0.94, 0.92];
    };
    const palette = (): { c: [Hsl, Hsl, Hsl]; speed: number } => {
      const dark = root.dataset.mode === 'dark';
      const deep = (c: [Hsl, Hsl, Hsl]) => (dark ? c.map((k) => [k[0], k[1] * 0.85, k[2] - 10] as Hsl) as [Hsl, Hsl, Hsl] : c);
      if (kind === 'session') return { c: deep(sessionLight(nyMinuteAt()).colours), speed: 1 };
      if (kind === 'discipline') { const d = disciplineTone(plan); return { c: deep(d.colours), speed: 0.6 + d.energy }; }
      const own = ownPalette(kind, dark);
      return { c: own ?? themePalette(rgb('--accent'), dark), speed: 1 };
    };

    // Without a graphics card the processor puts the screen together too, and it stretched this small picture over the whole
    // window again in every frame anything moved: most of what moving the mouse or scrolling cost there. So it is stretched
    // once, when it is drawn, onto a canvas as sharp as the screen.
    const board = drawnSoft() ? (small.current ??= document.createElement('canvas')) : el;
    const gl = board.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'default' });
    const program = gl && link(gl, FRAGMENT[form]);
    let colours = palette(); let colourAt = 0; let bg = ground();
    const wash = () => {
      const css = (k: Hsl) => `rgb(${hslToUnit(k).map((v) => Math.round(v * 255)).join(' ')} / 0.45)`;
      el.style.background = `linear-gradient(120deg, ${css(colours.c[2])}, ${css(colours.c[0])} 50%, ${css(colours.c[1])})`;
    };
    if (!gl || !program) { wash(); el.dataset.wallpaperFrame = '1'; return; }
    el.style.background = '';
    const at = (n: string) => gl.getUniformLocation(program, n);
    const u = { res: at('u_res'), t: at('u_t'), dark: at('u_dark'), g: at('u_g'), a: at('u_a'), b: at('u_b'), c: at('u_c') };

    // Drawing on the processor (no graphics card, a remote desktop): start small. Otherwise full detail, measured below.
    const soft = board !== el;
    const sheet = soft ? el.getContext('2d', { alpha: false, willReadFrequently: true }) : null;
    // A real card draws every frame the screen shows, at its full sharpness; it is timed, and goes back to 30 if that is too much.
    let strong = fps > 0 && !soft && carries('wallpaper');
    let pace: number[] = [];
    let rate = soft ? Math.min(fps, 8) : fps;
    let scale = soft ? 0.25 : 1;
    let slow = 0;
    let frame = 0; let raf = 0; let last = 0; let lost = false;
    // Where in its wandering it starts: by the clock, so a tab switch or a restart never shows the same opening frame.
    // It is its own clock: it stops when the drawing stops, so what comes back is where it was, never a jump.
    let clock = Date.now() % 3_600_000; let drawnAt = performance.now();
    const size = () => {
      const sharp = soft ? 1 : Math.min(2, Math.max(1, window.devicePixelRatio || 1));
      board.width = Math.max(2, Math.round(window.innerWidth * scale * sharp));
      board.height = Math.max(2, Math.round(window.innerHeight * scale * sharp));
      gl.viewport(0, 0, board.width, board.height);
      if (!sheet) return;
      const w = Math.round(window.innerWidth * window.devicePixelRatio), h = Math.round(window.innerHeight * window.devicePixelRatio);
      if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
    };
    const paint = (now: number) => {
      if (lost) return;
      // The colours are read again now and then: the session moves on.
      if (now - colourAt > 20_000) { colours = palette(); bg = ground(); colourAt = now; }
      gl.uniform2f(u.res, board.width, board.height);
      clock += Math.min(Math.max(now - drawnAt, 0), 250); drawnAt = Math.max(now, drawnAt);
      gl.uniform1f(u.t, (clock / 1000) * colours.speed * TEMPO);
      gl.uniform1f(u.dark, root.dataset.mode === 'dark' ? 1 : 0);
      gl.uniform3fv(u.g, bg);
      gl.uniform3fv(u.a, hslToUnit(colours.c[0])); gl.uniform3fv(u.b, hslToUnit(colours.c[1])); gl.uniform3fv(u.c, hslToUnit(colours.c[2]));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const draw = (now: number) => {
      if (lost) return;
      paint(now);
      put();
    };
    const put = () => {
      sheet?.drawImage(board, 0, 0, el.width, el.height);
      frame += 1;
      el.dataset.wallpaperFrame = String(frame);
      wallpaperDrawn(board);
    };
    /* What a frame really costs: drawn, then waited for. Asked of a few early frames, never all the time. */
    const measured = (now: number) => {
      const a = performance.now();
      if (lost) return;
      paint(now);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      const cost = performance.now() - a;
      put();
      // A real card never loses detail: the finer wallpapers stayed blocky for it. Slow twice running (once is the app starting up), it draws less often.
      if (!soft) { slow = cost > 12 ? slow + 1 : 0; if (slow > 1) { rate = Math.max(12, rate / 2); slow = 0; } return; }
      const next = nextScale(scale, cost);
      if (next !== scale) { scale = next; size(); draw(now); }
    };
    /** Nothing of it shows, or only its edges and this machine has no graphics card to spare for them. */
    const covered = () => root.dataset.covered === 'all' || (root.dataset.covered === 'most' && !strong);
    const tick = (now: number) => {
      // Another program in front (your charts): the graphics card is theirs. It goes on from the same frame when you are back.
      if (root.dataset.away !== undefined) return;
      raf = requestAnimationFrame(tick);
      // Still while the New trade window is open: nothing should move behind a form you are filling in.
      if (!strong && now - last < 1000 / rate - 2 || root.dataset.capture !== undefined || root.dataset.holding !== undefined || covered() || root.dataset.perfOff?.includes('wallpaper')) return;
      // And under any other window: its lens would be drawn again with every frame. One just chosen there shows its first frame, and rests too.
      if (root.dataset.underWindow !== undefined) return;
      if (strong) {
        if (now - last < 200) pace.push(now - last);
        if (pace.length >= 240) { if (report('wallpaper', pace)) { strong = false; size(); } pace = []; }
      }
      last = now;
      // At full strength it is the pace above that judges it: its detail is never taken down.
      if (!strong && frame > 2 && frame < 40 && frame % 4 === 0) measured(now); else draw(now);
    };
    const start = () => {
      cancelAnimationFrame(raf);
      if (document.hidden) return;
      if (rate > 0) raf = requestAnimationFrame(tick);
      else draw(performance.now());
    };
    const resize = () => { size(); draw(performance.now()); };
    // A theme change (its colours, light to dark) shows at once.
    const theme = new MutationObserver(() => { colourAt = 0; colours = palette(); bg = ground(); if (rate <= 0 || covered() || root.dataset.underWindow !== undefined || root.dataset.away !== undefined) draw(performance.now()); });
    theme.observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-mode', 'style', 'class'] });
    // The graphics card can be taken away (sleep, a driver update): draw again once it is back.
    const onLost = (e: Event) => { e.preventDefault(); lost = true; cancelAnimationFrame(raf); };
    const onBack = () => setEpoch((n) => n + 1);
    size();
    draw(performance.now());
    start();
    // The cards ask for its picture (lib/glass/cardGlass).
    const now = () => draw(last || performance.now());
    window.addEventListener(WALLPAPER_DRAW, now);
    window.addEventListener('resize', resize);
    window.addEventListener('focus', start);
    document.addEventListener('visibilitychange', start);
    board.addEventListener('webglcontextlost', onLost);
    board.addEventListener('webglcontextrestored', onBack);
    return () => {
      cancelAnimationFrame(raf);
      theme.disconnect();
      window.removeEventListener('resize', resize); window.removeEventListener('focus', start); window.removeEventListener(WALLPAPER_DRAW, now);
      document.removeEventListener('visibilitychange', start);
      board.removeEventListener('webglcontextlost', onLost);
      board.removeEventListener('webglcontextrestored', onBack);
      gl.deleteProgram(program);
    };
  }, [on, go, kind, form, tier, plan, still, epoch]);

  // Soft colour is the glass kit's backdrop: three pools of the theme's own colours, fainter on a dark theme.
  useEffect(() => {
    if (!on || kind !== 'soft') return;
    const root = document.documentElement;
    let gone = false; let el: HTMLElement | null = null; let was = '';
    const paint = () => void loadKit().then((kit) => {
      if (gone) return;
      const dark = root.dataset.mode === 'dark';
      const n = (getComputedStyle(root).getPropertyValue('--accent').match(/[\d.]+/g) ?? ['120', '120', '120']).map(Number);
      const colours = themePalette([n[0], n[1], n[2]], dark).map((k) => `rgb(${hslToUnit(k).map((v) => Math.round(v * 255)).join(' ')})`);
      const now = `${dark}|${colours.join()}`;
      if (now === was) return;
      was = now;
      el = kit.backdrop(colours, dark ? 0.35 : 0.5);
    });
    paint();
    const theme = new MutationObserver(paint);
    theme.observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-mode', 'style', 'class'] });
    return () => { gone = true; theme.disconnect(); el?.remove(); };
  }, [on, kind]);

  if (!on || kind === 'soft') return null;
  return (
    <canvas ref={canvas} aria-hidden data-wallpaper={kind} data-wallpaper-fps={wallpaperFps(tier, still)}
      data-wallpaper-form={form}
      className="fixed inset-0 z-[-1] size-full transition-opacity ease-in-out print:hidden" style={{ opacity: fading ? 0 : 1, transitionDuration: `${FADE_MS}ms` }} />
  );
}
