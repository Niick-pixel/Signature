'use client';

import { useEffect } from 'react';
import { DEFAULT_PARAMS, GlassSurface, type GlassParams } from '@/lib/glass/client';
import { currentTier, onTierChange } from '@/lib/glass/tierStore';

/**
 * Liquid glass on the controls (docs/liquid-glass.md, Phase 1). Every element matching TARGETS gets a
 * GlassSurface sized to it, kept in step by a ResizeObserver; it only rebuilds when its size or corner
 * changes, never when it moves. All of it only while Settings → Appearance → Glass is Liquid and this
 * machine's level (lib/glass/tier) is Full or Lens — otherwise the controls are exactly as they were.
 *
 * Also writes html[data-glass-tier], which the stylesheet reads for the Frost and Solid levels.
 *
 * An element can tune its glass with data-liquid="bezel,refraction" (both optional), e.g. data-liquid="18,1.2".
 */
const TARGETS = 'header.titlebar-drag .bar-ctl, [data-liquid]';

function paramsFor(el: HTMLElement, h: number): GlassParams {
  const [bezel, refraction] = (el.dataset.liquid ?? '').split(',').map((v) => Number(v));
  return {
    ...DEFAULT_PARAMS,
    bezel: Number.isFinite(bezel) && bezel > 0 ? bezel : Math.max(6, Math.min(16, h * 0.45)),
    refraction: Number.isFinite(refraction) && refraction >= 0 ? refraction : DEFAULT_PARAMS.refraction,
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
    let tier = currentTier();
    root.dataset.glassTier = tier;

    const on = () => root.dataset.glass === 'liquid' && (tier === 'full' || tier === 'lens');

    const fit = (el: HTMLElement) => {
      const s = surfaces.get(el);
      if (!s) return;
      // offsetWidth, not getBoundingClientRect: the size before transforms, so a press (scale) or the
      // sliding tab pill never rebuilds anything.
      const w = el.offsetWidth, h = el.offsetHeight;
      if (!w || !h) return;
      if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
      s.set(w, h, tier, paramsFor(el, h), undefined, radiusOf(el, w, h));
    };

    const resize = new ResizeObserver((entries) => { for (const e of entries) fit(e.target as HTMLElement); });

    const scan = () => {
      const want = on() ? new Set(Array.from(document.querySelectorAll<HTMLElement>(TARGETS))) : new Set<HTMLElement>();
      for (const [el, s] of surfaces) {
        if (!want.has(el) || !el.isConnected) { s.dispose(); surfaces.delete(el); resize.unobserve(el); }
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
      dom.disconnect(); attrs.disconnect(); resize.disconnect(); offTier();
      for (const s of surfaces.values()) s.dispose();
      surfaces.clear();
    };
  }, []);
  return null;
}
