'use client';

import { useEffect } from 'react';
import { DEFAULT_PARAMS, GlassSurface, type GlassParams } from '@/lib/glass/client';
import { currentTier, onTierChange } from '@/lib/glass/tierStore';
import { initFlyFrost } from '@/lib/glass/flightWatch';

/** The windows whose rim bend pauses while you type into them (globals.css, [data-typing]). */
const TYPED_IN = "[data-sheet], [role='dialog'], [data-settings-window]";
/** How long after the last key the rim bends again (ms). */
export const TYPING_IDLE = 800;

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
 * The rims are lit from one fixed room light (top left), drawn in CSS. They used to follow the pointer in
 * eight steps, and moving near the title bar walked the highlight round every control — it read as the
 * border spinning.
 */
/* Every toolbar control, wherever it sits (the title bar and each page's own toolbar), and anything marked. */
// Not inside a widget's scroll box: its edge fade is a mask, which would cut the lens off from what is
// behind it (the backdrop-root rule). Those controls get the shadow-drawn rim instead (globals.css).
const TARGETS = '.bar-ctl, [data-liquid]';
/** After the last scroll event, how long until the lenses in that scroller bend again (ms). */
const SCROLL_IDLE = 150;

function paramsFor(el: HTMLElement, h: number): GlassParams {
  const [bezel, refraction, frost] = (el.dataset.liquid ?? '').split(',').map((v) => (v === '' ? NaN : Number(v)));
  return {
    ...DEFAULT_PARAMS,
    // A capsule curves all the way across its height, as a drop does: the bezel is half of it.
    bezel: Number.isFinite(bezel) && bezel > 0 ? bezel : Math.max(6, Math.min(20, h * 0.5)),
    refraction: Number.isFinite(refraction) && refraction >= 0 ? refraction : DEFAULT_PARAMS.refraction,
    frost: Number.isFinite(frost) && frost >= 0 ? frost : DEFAULT_PARAMS.frost,
  };
}

function radiusOf(el: HTMLElement, w: number, h: number): number {
  // In flight the corner is animated (huge while the window is a droplet): a map built then from the
  // computed corner was a stadium, its rim a big arc across the landed window. The player keeps the
  // resting corner on the element for the flight (data-lg-radius).
  const resting = el.dataset.glassDrop != null ? Number(el.dataset.lgRadius) : NaN;
  const r = Number.isFinite(resting) ? resting : parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
  return Math.min(r, w / 2, h / 2);
}

export function LiquidEngine() {
  useEffect(() => {
    const root = document.documentElement;
    const surfaces = new Map<HTMLElement, GlassSurface>();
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
      s.set(w, h, tier, paramsFor(el, h), undefined, radiusOf(el, w, h));
    };

    const resize = new ResizeObserver((entries) => { for (const e of entries) fit(e.target as HTMLElement); });

    const scan = () => {
      const want = on() ? new Set(Array.from(document.querySelectorAll<HTMLElement>(TARGETS)).filter((el) => !el.closest('[data-scrollbox]'))) : new Set<HTMLElement>();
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
    initFlyFrost();

    // Typing: the window being typed into pauses its rim bend until the keys stop.
    const typing = new Map<HTMLElement, number>();
    const onInput = (e: Event) => {
      const w = (e.target as Element | null)?.closest?.<HTMLElement>(TYPED_IN);
      if (!w) return;
      clearTimeout(typing.get(w));
      w.dataset.typing = '';
      typing.set(w, window.setTimeout(() => { delete w.dataset.typing; typing.delete(w); }, TYPING_IDLE));
    };
    document.addEventListener('input', onInput, true);

    /*
      Scrolling: the lenses inside whatever is scrolling frost until it stops. The bend is an SVG filter
      run on the CPU; the scroll itself runs on the compositor, so mid-scroll every lens was redrawn a beat
      behind the text around it (Settings showed it most: buttons and labels sliding apart). Frost runs on
      the compositor too, so the two move as one; the bend comes back 150 ms after the last scroll.
    */
    const scrolling = new Map<Element, number>();
    const onScroll = (e: Event) => {
      const t = e.target;
      const el = t instanceof Element ? t : t === document ? root : null;
      if (!el || !surfaces.size) return;
      const known = scrolling.get(el);
      if (known != null) clearTimeout(known);
      else el.setAttribute('data-lg-scrolling', '');
      scrolling.set(el, window.setTimeout(() => { el.removeAttribute('data-lg-scrolling'); scrolling.delete(el); }, SCROLL_IDLE));
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });

    return () => {
      document.removeEventListener('input', onInput, true);
      document.removeEventListener('scroll', onScroll, true);
      for (const [el, id] of scrolling) { clearTimeout(id); el.removeAttribute('data-lg-scrolling'); }
      for (const [w, id] of typing) { clearTimeout(id); delete w.dataset.typing; }
      if (frame) cancelAnimationFrame(frame);
      dom.disconnect(); attrs.disconnect(); resize.disconnect(); offTier();
      dpr?.removeEventListener('change', onDpr); contrast.removeEventListener('change', rebuildAll);
      for (const s of surfaces.values()) s.dispose();
      surfaces.clear();
    };
  }, []);
  return null;
}
