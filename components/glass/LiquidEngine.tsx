'use client';

import { useEffect } from 'react';
import { DEFAULT_PARAMS, GlassSurface, type GlassParams } from '@/lib/glass/client';
import { KitSurface, inLab, isWindow, kitReady, kitRole, loadKit } from '@/lib/glass/kitSurface';
import { currentTier, onTierChange } from '@/lib/glass/tierStore';
import { WINDOW_LIQUID } from '@/lib/glass/dropPlayer';
import { startCardGlass, stopCardGlass } from '@/lib/glass/cardGlass';
import { GLASS_SCAN } from '@/lib/glass/pill';
import { carries, mark, timeRun } from '@/lib/glass/power';

/** The windows whose rim bend pauses while you type into them (globals.css, [data-typing]). */
const TYPED_IN = "[data-sheet], [role='dialog'], [data-settings-window]";
/** How long after the last key the rim bends again (ms). */
export const TYPING_IDLE = 800;
/** How long after the last scroll or press inside a window its lens comes back (ms). */
const QUIET_IDLE = 260;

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
/** A control on a shared strip (GlassStrip) lies flat on the strip's glass: glass never sits on glass. */
const onStrip = (el: HTMLElement) => el.matches(".bar-ctl:not([data-bar='primary'])") && !!el.closest('[data-strip]');
/** What fills the screen. */
const COVERS = '[data-daily-welcome], [data-welcome-intro], [data-payout-moment]';
/** What lies over most of it on a solid ground: an open trade, unless its whiteboard is put away. */
const COVERS_MOST = '[data-trade-window]:not([data-board-layer][data-hidden] *)';
/** The daily welcome and the payout fill the screen: their pane and their one button are the glass there. */
const onItsOwn = (el: HTMLElement) => !!el.closest('[data-daily-welcome], [data-payout-moment]');
/** Whatever sits inside a window or a menu is a plain fill: the window is the glass, and glass never sits on glass. */
/** The pill of a choice is the one exception, and only while it slides: it bends the names it passes over. */
const inWindow = (el: HTMLElement) => !isWindow(el) && !el.matches('[data-pill][data-lg-sel]') && !onItsOwn(el) && !!el.parentElement?.closest(`[data-motion-kind], [data-liquid="${WINDOW_LIQUID}"], [data-settings-window], [role="dialog"]`);
/** A control inside a page's card lies on paper, not above content: drawn too. The bar, the welcome and the payout are not pages. */
const inCard = (el: HTMLElement) => !isWindow(el) && !el.matches('[data-pill][data-lg-sel]') && !!el.parentElement?.closest('.glass:not([data-track]), [data-drop-reveal], [data-today="open"]')
  && !el.closest('header.titlebar-drag') && !onItsOwn(el);
/** A choice in a row of choices is drawn, never a lens at rest: only the pills that say so (data-lg-rest) lift, for the move. */
const isChoice = (el: HTMLElement) => el.matches('[data-track] *') && !el.matches('[data-lg-sel], [data-strip-glass]');
/** A selection pill at rest is drawn; it is a lens only while it moves (TitleBar). */
const atRest = (el: HTMLElement) => el.dataset.lgRest != null;
/**
 * The box this lens scrolls in is moved as one piece (globals.css, [data-lg-scroller]). Left to itself the
 * browser moves the glass and the previews at once and repaints the text around them a frame later, so they
 * slide apart; as one piece the lenses can keep bending what is behind them while it scrolls.
 */
function markScroller(el: HTMLElement) {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (p.dataset.lgScroller != null) return;
    if (/auto|scroll/.test(getComputedStyle(p).overflowY)) { p.dataset.lgScroller = ''; return; }
  }
}

function paramsFor(el: HTMLElement, h: number): GlassParams {
  const [bezel, refraction, frost, clear] = (el.dataset.liquid ?? '').split(',').map((v) => (v === '' ? NaN : Number(v)));
  return {
    ...DEFAULT_PARAMS,
    // A capsule curves all the way across its height, as a drop does: the bezel is half of it.
    bezel: Number.isFinite(bezel) && bezel > 0 ? Math.min(bezel, h / 2) : Math.max(6, Math.min(20, h * 0.5)),
    refraction: Number.isFinite(refraction) && refraction >= 0 ? refraction : DEFAULT_PARAMS.refraction,
    frost: Number.isFinite(frost) && frost >= 0 ? frost : DEFAULT_PARAMS.frost,
    clearRim: clear === 1,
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
    const surfaces = new Map<HTMLElement, GlassSurface | KitSurface>();
    let tier = currentTier();
    root.dataset.glassTier = tier;
    mark();

    // High contrast and forced colours (Windows contrast themes) want plain, solid surfaces: no glass at all.
    const contrast = window.matchMedia('(prefers-contrast: more), (forced-colors: active)');
    const on = () => root.dataset.glass === 'liquid' && (tier === 'full' || tier === 'lens') && !contrast.matches;

    const measure = (el: HTMLElement) => {
      // offsetWidth, not getBoundingClientRect: the size before transforms, so a press (scale) or the
      // sliding tab pill never rebuilds anything.
      const w = el.offsetWidth, h = el.offsetHeight;
      return w && h ? { w, h, r: radiusOf(el, w, h), still: getComputedStyle(el).position === 'static' } : null;
    };
    const place = (el: HTMLElement, m: ReturnType<typeof measure>) => {
      const s = surfaces.get(el);
      if (!s || !m) return;
      if (m.still) el.style.position = 'relative';
      if (s instanceof KitSurface) { s.fit(m.r, tier); return; }
      s.set(m.w, m.h, tier, paramsFor(el, m.h), undefined, m.r);
    };
    const fit = (el: HTMLElement) => place(el, measure(el));

    const resize = new ResizeObserver((entries) => { for (const e of entries) fit(e.target as HTMLElement); });

    // The cards' glass (lib/glass/cardGlass): at every level but the lightest, whose cards are paper.
    const cards = () => { if (root.dataset.glass === 'liquid' && tier !== 'solid' && !contrast.matches && !plain.matches) startCardGlass(); else stopCardGlass(); };
    const plain = window.matchMedia('(prefers-reduced-transparency: reduce)');

    const scan = () => {
      cards();
      const want = on() ? new Set(Array.from(document.querySelectorAll<HTMLElement>(TARGETS)).filter((el) => (!el.closest('[data-scrollbox]') || el.matches('[data-pill][data-lg-sel]')) && ((inLab(el) && !el.matches('button, a')) || (!onStrip(el) && !inWindow(el) && !inCard(el) && !isChoice(el) && !atRest(el))))) : new Set<HTMLElement>();
      for (const [el, s] of surfaces) {
        if (!want.has(el) || !el.isConnected) { s.dispose(); surfaces.delete(el); resize.unobserve(el); }
      }
      // All of them measured first, then all made: in turns, each one's glass had the page laid out again for the next.
      const fresh: Array<{ el: HTMLElement; role: ReturnType<typeof kitRole>; m: ReturnType<typeof measure> }> = [];
      for (const el of want) {
        if (surfaces.has(el)) continue;
        const role = kitRole(el);
        if (role && !kitReady()) continue; // loading: the scan after it takes these
        markScroller(el);
        fresh.push({ el, role, m: measure(el) });
      }
      for (const { el, role, m } of fresh) {
        surfaces.set(el, role ? new KitSurface(el, role) : new GlassSurface(el));
        resize.observe(el);
        place(el, m);
      }
      // A window is open: what moves behind it holds still, or its lens is drawn again on every frame (Settings crawled).
      if ([...surfaces].some(([el, x]) => x instanceof KitSurface && isWindow(el) && el.offsetWidth >= 460)) {
        root.dataset.underWindow = '';
      } else delete root.dataset.underWindow;
      // The same under what covers the page (the welcome, a payout), at once. Under what covers most of it (an open trade) the wallpaper
      // waits only where it would cost the trade its frames (Wallpaper).
      const covered = document.querySelector(COVERS) ? 'all' : document.querySelector(COVERS_MOST) ? 'most' : null;
      if (covered) root.dataset.covered = covered; else delete root.dataset.covered;
    };

    let frame = 0;
    const later = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; scan(); }); };
    const dom = new MutationObserver(later);
    dom.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-hidden'] }); // data-hidden: the whiteboard put away or back
    window.addEventListener(GLASS_SCAN, scan);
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
      mark();
      for (const s of surfaces.values()) s.dispose();
      surfaces.clear();
      later();
    });
    scan();
    let left = false;
    void loadKit().then(() => { if (!left) scan(); });

    // Typing: the window being typed into pauses its rim bend until the keys stop.
    const typing = new Map<HTMLElement, number>();
    const onInput = (e: Event) => {
      const w = (e.target as Element | null)?.closest?.<HTMLElement>(TYPED_IN);
      if (!w || carries('scroll')) return;
      clearTimeout(typing.get(w));
      w.dataset.typing = '';
      typing.set(w, window.setTimeout(() => { delete w.dataset.typing; typing.delete(w); }, TYPING_IDLE));
    };
    document.addEventListener('input', onInput, true);
    // Scrolling or pressing inside a window redraws it frame after frame. A real graphics card keeps the lens on and is timed
    // while it does (lib/glass/power); elsewhere the lens waits as plain frost until that stops.
    let rolled: (() => void) | null = null, rolledAt = 0;
    const quiet = new Map<HTMLElement, number>();
    const onMove = (e: Event) => {
      const w = (e.target as Element | null)?.closest?.<HTMLElement>('.lg-sheet');
      if (!w) return;
      if (carries('scroll')) {
        if (e.type !== 'scroll') return;
        rolled ??= timeRun('scroll');
        clearTimeout(rolledAt);
        rolledAt = window.setTimeout(() => { rolled?.(); rolled = null; }, 120);
        return;
      }
      clearTimeout(quiet.get(w));
      w.dataset.lgQuiet = '';
      quiet.set(w, window.setTimeout(() => { delete w.dataset.lgQuiet; quiet.delete(w); }, QUIET_IDLE));
    };
    document.addEventListener('scroll', onMove, true);
    document.addEventListener('pointerdown', onMove, true);

    // Another program in front: the glass goes quiet (globals.css, [data-away]).
    const away = () => { root.dataset.away = ''; };
    const back = () => { delete root.dataset.away; };
    window.addEventListener('blur', away); window.addEventListener('focus', back);

    return () => {
      left = true;
      document.removeEventListener('input', onInput, true);
      window.removeEventListener('blur', away); window.removeEventListener('focus', back); back();
      document.removeEventListener('scroll', onMove, true);
      document.removeEventListener('pointerdown', onMove, true);
      delete root.dataset.underWindow; delete root.dataset.covered; stopCardGlass();
      for (const [w, id] of quiet) { clearTimeout(id); delete w.dataset.lgQuiet; }
      for (const [w, id] of typing) { clearTimeout(id); delete w.dataset.typing; }
      clearTimeout(rolledAt); rolled?.();
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener(GLASS_SCAN, scan);
      dom.disconnect(); attrs.disconnect(); resize.disconnect(); offTier();
      dpr?.removeEventListener('change', onDpr); contrast.removeEventListener('change', rebuildAll);
      for (const s of surfaces.values()) s.dispose();
      surfaces.clear();
    };
  }, []);
  return null;
}
