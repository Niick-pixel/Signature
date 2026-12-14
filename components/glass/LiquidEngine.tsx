'use client';

import { useEffect } from 'react';
import { DEFAULT_PARAMS, GlassSurface, type GlassParams } from '@/lib/glass/client';
import { currentTier, onTierChange } from '@/lib/glass/tierStore';
import { lightFrom, lightKey } from '@/lib/glass/light';

/**
 * Liquid glass on the controls (docs/liquid-glass.md, Phase 1). Every element matching TARGETS gets a
 * GlassSurface sized to it, kept in step by a ResizeObserver; it only rebuilds when its size or corner
 * changes, never when it moves. All of it only while Settings → Appearance → Glass is Liquid and this
 * machine's level (lib/glass/tier) is Full or Lens — otherwise the controls are exactly as they were.
 *
 * Also writes html[data-glass-tier], which the stylesheet reads for the Frost and Solid levels.
 *
 * An element can tune its glass with data-liquid="bezel,refraction,frost" (each optional), e.g. data-liquid="18,1.2"
 * or, for a window you read through, data-liquid="22,1,7".
 *
 * The title bar's rims are lit from the pointer when it comes near (lib/glass/light), in eight directions,
 * so moving across the bar walks the light round each control; far away, and everywhere else, the room.
 */
const TARGETS = 'header.titlebar-drag .bar-ctl, [data-liquid]';

function paramsFor(el: HTMLElement, h: number): GlassParams {
  const [bezel, refraction, frost] = (el.dataset.liquid ?? '').split(',').map((v) => (v === '' ? NaN : Number(v)));
  return {
    ...DEFAULT_PARAMS,
    bezel: Number.isFinite(bezel) && bezel > 0 ? bezel : Math.max(6, Math.min(16, h * 0.45)),
    refraction: Number.isFinite(refraction) && refraction >= 0 ? refraction : DEFAULT_PARAMS.refraction,
    frost: Number.isFinite(frost) && frost >= 0 ? frost : DEFAULT_PARAMS.frost,
  };
}

function radiusOf(el: HTMLElement, w: number, h: number): number {
  const r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
  return Math.min(r, w / 2, h / 2);
}

export function LiquidEngine() {
  useEffect(() => {
    const root = document.documentElement;
    const surfaces = new Map<HTMLElement, GlassSurface>();
    const lit = new Map<HTMLElement, string>();
    let px: number | null = null; let py: number | null = null;
    // Only the title bar's glass follows the pointer: a dozen controls, each re-lit once per eighth. On
    // every pill of a busy screen the first pass in each direction meant dozens of rebuilds at once, and
    // the decoding held up the screen under the cursor (a chart's tooltip).
    const lightOf = (el: HTMLElement) => {
      if (!el.closest('header.titlebar-drag')) return null;
      const r = el.getBoundingClientRect();
      return lightFrom(r.left + r.width / 2, r.top + r.height / 2, px, py, Math.max(220, r.width * 1.5));
    };
    let tier = currentTier();
    root.dataset.glassTier = tier;

    // High contrast and forced colours (Windows contrast themes) want plain, solid surfaces: no glass at all.
    const contrast = window.matchMedia('(prefers-contrast: more), (forced-colors: active)');
    const on = () => root.dataset.glass === 'liquid' && (tier === 'full' || tier === 'lens') && !contrast.matches;

    const fit = (el: HTMLElement) => {
      const s = surfaces.get(el);
      if (!s) return;
      // offsetWidth, not getBoundingClientRect: the size before transforms, so a press (scale) or the
      // sliding tab pill never rebuilds anything.
      const w = el.offsetWidth, h = el.offsetHeight;
      if (!w || !h) return;
      if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
      const light = lightOf(el);
      lit.set(el, lightKey(light));
      s.set(w, h, tier, { ...paramsFor(el, h), ...(light ? { light } : {}) }, undefined, radiusOf(el, w, h));
    };

    // The pointer's light: on a move, re-light only the glass whose eighth changed (once a frame at most).
    let lightFrame = 0;
    const relight = () => {
      lightFrame = 0;
      for (const el of surfaces.keys()) if (lit.get(el) !== lightKey(lightOf(el))) fit(el);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      px = e.clientX; py = e.clientY;
      if (!lightFrame) lightFrame = requestAnimationFrame(relight);
    };
    const leave = () => { px = py = null; if (!lightFrame) lightFrame = requestAnimationFrame(relight); };
    window.addEventListener('pointermove', move, { passive: true });
    document.documentElement.addEventListener('pointerleave', leave);

    const resize = new ResizeObserver((entries) => { for (const e of entries) fit(e.target as HTMLElement); });

    const scan = () => {
      const want = on() ? new Set(Array.from(document.querySelectorAll<HTMLElement>(TARGETS))) : new Set<HTMLElement>();
      for (const [el, s] of surfaces) {
        if (!want.has(el) || !el.isConnected) { s.dispose(); surfaces.delete(el); lit.delete(el); resize.unobserve(el); }
      }
      for (const el of want) {
        if (surfaces.has(el)) continue;
        surfaces.set(el, new GlassSurface(el));
        resize.observe(el);
        fit(el);
      }
    };

    let frame = 0;
    const later = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; scan(); }); };
    const dom = new MutationObserver(later);
    dom.observe(document.body, { childList: true, subtree: true });
    const attrs = new MutationObserver(() => {
      // A theme or glass change: drop every surface and rebuild (corners and sizes may have changed too).
      for (const s of surfaces.values()) s.dispose();
      surfaces.clear();
      later();
    });
    attrs.observe(root, { attributes: true, attributeFilter: ['data-glass', 'data-theme', 'data-mode', 'data-text-scale'] });
    // Moved to a screen of another pixel density (or zoomed): the maps were built for the old one.
    let dpr: MediaQueryList | null = null;
    const rebuildAll = () => { for (const s of surfaces.values()) s.dispose(); surfaces.clear(); later(); };
    const watchDpr = () => {
      dpr?.removeEventListener('change', onDpr);
      dpr = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      dpr.addEventListener('change', onDpr);
    };
    function onDpr() { watchDpr(); rebuildAll(); }
    watchDpr();
    contrast.addEventListener('change', rebuildAll);
    const offTier = onTierChange(() => {
      tier = currentTier();
      root.dataset.glassTier = tier;
      for (const s of surfaces.values()) s.dispose();
      surfaces.clear();
      later();
    });
    scan();

    return () => {
      if (frame) cancelAnimationFrame(frame);
      if (lightFrame) cancelAnimationFrame(lightFrame);
      window.removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('pointerleave', leave);
      dom.disconnect(); attrs.disconnect(); resize.disconnect(); offTier();
      dpr?.removeEventListener('change', onDpr); contrast.removeEventListener('change', rebuildAll);
      for (const s of surfaces.values()) s.dispose();
      surfaces.clear();
    };
  }, []);
  return null;
}
