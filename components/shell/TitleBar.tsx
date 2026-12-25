'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useScreenPath } from './useScreenPath';
import { motion } from 'framer-motion';
import { press, spring } from '@/lib/motion';
import { type Rect } from '@/lib/glass/slide';
import { movePill } from '@/lib/glass/pill';
import { CAPTURE_LEAVING, HEADING } from '@/lib/nav';
import { Wordmark } from './Wordmark';
import { GlassStrip } from '@/components/glass/GlassStrip';
import { CheckInChip } from './MorningCheckIn';
import { CockpitButton } from '@/components/cockpit/CockpitLauncher';
import { UpdateChip } from './UpdateChip';
import { NotificationBell, openReminderRoute } from './Reminders';
import { usePreferences } from './PreferencesProvider';
import { setTitleSlot } from './TitleSlot';
import { TAB_ICON } from './tabIcons';
import { BarSwitches } from './BarSwitches';

export const TABS = [
  { href: '/dashboard', label: 'Home' },
  { href: '/', label: 'Trades' },
  { href: '/analytics', label: 'Analytics' },
  { href: '/calendar', label: 'Calendar' },
  { href: '/journal', label: 'Journal' },
  { href: '/path', label: 'Path' },
  { href: '/prop', label: 'Prop' },
  { href: '/study', label: 'Study' },
  { href: '/replay', label: 'Replay' },
  { href: '/strategy', label: 'Strategies' },
] as const;

/**
 * The window's own chrome. Electron hides the native title bar so the glass can
 * run to the edge, which means this strip provides the drag region — and has to
 * leave room for the platform's window buttons, which are drawn over it.
 */
/*
  Where the tab pill was on the previous screen. Every screen draws its own
  title bar, so the pill is a new element after each switch; it reads this to
  slide in from where the old one sat.
*/
let lastPill: Rect | null = null;
/** The tab it sat on: the strip re-centres when it gets crowded, so the slide starts where that tab is now, not where it was measured. */
/** Where each tab's icon was: the current tab is the wide one, so the ones between the old and the new shift over. */
let lastIcons: Map<string, number> = new Map();

/** The capsule folding to its icons and back (globals.css, [data-tab-capsule][data-bending]). */
const FOLD_MS = 460;

export function TitleBar() {
  const pathname = useScreenPath();
  const capturing = usePathname() === '/new';
  // A tab lights as it is pressed: the pill sets off then, not when the new screen has loaded.
  const [heading, setHeading] = useState<{ to: string; from: string } | null>(null);
  if (heading && heading.from !== pathname) setHeading(null);
  const lit = heading?.to ?? pathname;
  useEffect(() => {
    let limit = 0;
    const go = (e: Event) => {
      setHeading({ to: (e as CustomEvent<string>).detail, from: window.location.pathname });
      // The move never landed: back to where you are.
      window.clearTimeout(limit); limit = window.setTimeout(() => setHeading(null), 4000);
    };
    window.addEventListener(HEADING, go);
    return () => { window.removeEventListener(HEADING, go); window.clearTimeout(limit); };
  }, []);
  /*
    New trade is not one of these screens: while it is open no tab is lit and the capsule folds to its icons. It opens
    out again as the window sets off back to its button. `bending`: its width is animated only then, never on a tab switch.
  */
  const [leavingNew, setLeavingNew] = useState(false);
  if (leavingNew && !capturing) setLeavingNew(false);
  const folded = capturing && !leavingNew;
  const [bending, setBending] = useState(false);
  if (folded && !bending) setBending(true);
  useEffect(() => {
    if (folded || !bending) return;
    const id = window.setTimeout(() => setBending(false), FOLD_MS + 80);
    return () => window.clearTimeout(id);
  }, [folded, bending]);
  useEffect(() => {
    const go = () => setLeavingNew(true);
    window.addEventListener(CAPTURE_LEAVING, go);
    return () => window.removeEventListener(CAPTURE_LEAVING, go);
  }, []);
  // Its lens is drawn for one size: while the width moves it is plain frost, as the switches' strip is.
  useLayoutEffect(() => {
    const glass = navRef.current?.querySelector<HTMLElement>('[data-strip-glass]');
    if (!glass || !bending) return;
    glass.dataset.lgSizing = '';
    const id = window.setTimeout(() => { delete glass.dataset.lgSizing; }, FOLD_MS + 100);
    return () => { window.clearTimeout(id); delete glass.dataset.lgSizing; };
  }, [folded, bending]);
  const router = useRouter();
  const { prefs } = usePreferences();
  const pill = useRef<HTMLSpanElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLElement>(null);

  // Its height, for the pages that slide under it with Liquid glass (globals.css, "Content under the bar").
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const root = document.documentElement;
    const set = () => root.style.setProperty('--titlebar-h', `${bar.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(bar);
    return () => ro.disconnect();
  }, []);
  /*
    Wide windows centre the tabs on the window — but only while that leaves them clear of the
    wordmark and the chips (an account name, the update chip, the check-in come and go). When it
    would not, they sit in the flow between the two instead, scrolling sideways like a narrow window.
    Measured, not assumed: nine tabs and a full set of chips overlapped at 1280px.
  */
  const [crowded, setCrowded] = useState(false);
  /** The least the check-in chip shrinks to with the tabs still centred: its icons and a few words of the plan line. */
  const CHECKIN_MIN = 150;
  /*
    Whether the tabs overflow and scroll sideways. Only then do the strip's ends fade: the fade is a mask,
    and a masked strip is the backdrop root of the active tab's glass, which then bends nothing.
  */
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const nav = navRef.current; const chips = chipsRef.current; const header = nav?.parentElement;
    if (!nav || !chips || !header) return;
    let set = 0;
    const check = () => {
      const inner = nav.firstElementChild as HTMLElement | null;
      if (!inner) return;
      const box = header.getBoundingClientRect();
      const mark = header.querySelector<HTMLElement>('[data-title-wordmark]')?.getBoundingClientRect();
      const left = mark && mark.width ? mark.right - box.left : 0;
      const side = (box.width - inner.scrollWidth) / 2;
      // The tabs stay centred; the chips get what is right of them and the long ones (the check-in's
      // plan line) truncate into it. Only when even that is too little do the tabs give up the centre.
      const room = side - 12 - (parseFloat(getComputedStyle(header).paddingRight) || 0);
      const limit = Math.max(0, Math.floor(room)), taken = chips.getBoundingClientRect().width;
      // While neither the old limit nor the new one comes near the chips it changes nothing: written with every frame of the
      // capsule's fold, it had the whole bar styled again each time. Chips that grow up to it bring this back here.
      if (Math.min(limit, set) < taken + 24) { header.style.setProperty('--chips-max', `${limit}px`); set = limit; }
      // What the chips need at least: all but the check-in at their size, and a readable stub of its line.
      const ci = chips.querySelector<HTMLElement>('[data-checkin-chip]');
      const need = taken - (ci?.getBoundingClientRect().width ?? 0) + (ci ? CHECKIN_MIN : 0);
      setCrowded(side < left + 12 || room < need);
      setScrolls(nav.scrollWidth > nav.clientWidth + 1);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(header); ro.observe(chips); ro.observe(nav); if (nav.firstElementChild) ro.observe(nav.firstElementChild);
    return () => ro.disconnect();
  }, []);

  /*
    The pill slides between tabs on the compositor (FLIP: measure the old
    place, start there, animate transform to none). It used to be a Framer
    layoutId, stepped by JavaScript — and a switch is exactly when the main
    thread is busiest building the new screen, so it crawled and skipped,
    worst on the long Journal → Whiteboard slide.
  */
  useLayoutEffect(() => {
    const el = pill.current;
    // Places are kept from the capsule's own left edge, so a resized window or a scrolled strip does not matter.
    const home = () => navRef.current?.firstElementChild?.getBoundingClientRect().left ?? 0;
    const at0 = home();
    const icons = new Map<string, number>();
    navRef.current?.querySelectorAll<HTMLElement>('[data-tab-in]').forEach((n) => { n.getAnimations().forEach((a) => a.cancel()); const x = n.getBoundingClientRect().left; if (n.offsetWidth) icons.set(n.dataset.tabIn!, x - at0); });
    const before = lastIcons;
    lastIcons = icons;
    if (!el) { lastPill = null; return; }
    // On a narrow window the tabs scroll sideways: bring the current one into view first.
    const strip = navRef.current;
    if (strip && strip.scrollWidth > strip.clientWidth + 1) {
      const tab = el.parentElement!.getBoundingClientRect(); const box = strip.getBoundingClientRect();
      strip.scrollLeft += tab.left - box.left - (box.width - tab.width) / 2;
    }
    const r = el.getBoundingClientRect();
    const base = home();
    // From where the drop was: the tab it leaves has already shrunk to its icon.
    const from = lastPill && { ...lastPill, left: lastPill.left + base };
    lastPill = { left: r.left - base, top: r.top, width: r.width, height: r.height };
    const still = document.documentElement.dataset.reduceMotion === 'true';
    if (!from || still || (from.left === r.left && from.width === r.width) || r.width === 0) return;
    // The one move every pill in the app makes (lib/glass/pill), played on the compositor.
    movePill(el, { ...from, top: r.top, height: r.height }, { left: r.left, top: r.top, width: r.width, height: r.height });
    // The icons between glide to their new places, and the new tab's name comes out from behind its icon.
    navRef.current?.querySelectorAll<HTMLElement>('[data-tab-in]').forEach((n) => {
      const x = icons.get(n.dataset.tabIn!), was = before.get(n.dataset.tabIn!);
      if (x == null || was == null || Math.abs(was - x) < 0.5) return;
      n.animate([{ transform: `translateX(${was - x}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    });
    el.parentElement?.querySelector('[data-tab-name]')?.animate(
      [{ opacity: 0, transform: 'translateX(-10px)' }, { opacity: 1, transform: 'none' }], { duration: 340, delay: 90, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' });
  }, [lit]);
  const [platform, setPlatform] = useState<string | null>(null);

  useEffect(() => {
    setPlatform(window.signature?.platform ?? null);
    // For full-screen views drawn over the title strip: Windows paints its window buttons there (globals.css, data-wco-*).
    if (window.signature?.platform) document.documentElement.dataset.platform = window.signature.platform;
    // Menu items (Cmd+N and friends) and clicked notifications navigate through the preload bridge.
    return window.signature?.onNavigate?.((route) => openReminderRoute(route));
  }, []);

  const isMac = platform === 'darwin';
  const isWindows = platform === 'win32';

  /*
    How much room Windows' minimise/maximise/close take, in this page's pixels. They are a fixed 138 screen
    pixels, but the page is zoomed to fit the window (display.js): at 0.8, 148 CSS px is only 118 on screen,
    and Morning check-in and New trade slid under the buttons. Measured, not assumed — the overlay's own
    rect where Chromium gives it, and never less than 138 ÷ zoom.
  */
  useEffect(() => {
    if (!isWindows) return;
    const root = document.documentElement;
    let zoom = 1;
    const apply = () => {
      const wco = (navigator as Navigator & { windowControlsOverlay?: { visible: boolean; getTitlebarAreaRect: () => DOMRect } }).windowControlsOverlay;
      let fromRect = 0;
      if (wco?.visible) {
        const r = wco.getTitlebarAreaRect();
        if (r.width > 0) fromRect = window.innerWidth - (r.x + r.width);
      }
      const right = Math.max(fromRect, Math.ceil(138 / (zoom || 1)));
      root.style.setProperty('--wco-right', `${right + 10}px`);
    };
    const read = (st: { zoom?: number } | null | undefined) => { if (st?.zoom) zoom = st.zoom; apply(); };
    void window.signature?.display?.state?.().then(read).catch(() => apply());
    apply();
    const offDisplay = window.signature?.display?.onChange?.(read);
    const wco = (navigator as Navigator & { windowControlsOverlay?: EventTarget }).windowControlsOverlay;
    window.addEventListener('resize', apply);
    wco?.addEventListener?.('geometrychange', apply);
    return () => { window.removeEventListener('resize', apply); wco?.removeEventListener?.('geometrychange', apply); offDisplay?.(); };
  }, [isWindows]);

  return (
    <header
      ref={barRef}
      className="titlebar-drag fixed right-0 top-0 z-[40] flex min-h-11 flex-wrap items-center xl:h-11 xl:flex-nowrap"
      style={{
        // macOS draws its traffic lights on the left; Windows and Linux draw
        // minimise/maximise/close on the right. Either way the buttons sit on
        // top of this strip, so the content has to get out of their way — the
        // theme control was landing underneath the minimise button.
        // With the side rail, the traffic lights sit over the rail, so only what is left of them needs clearing.
        // 24px: the pages' own gutter, so a title sits over the content's edge.
        paddingLeft: isMac ? 'max(24px, calc(88px - var(--rail-w)))' : 24,
        paddingRight: isWindows ? 'var(--wco-right, 148px)' : 16,
        // Pinned, drawn once in the root layout for every screen: a tab switch never rebuilds it. The body's
        // padding (the side rail) does not move a fixed box, so it starts after the rail itself.
        left: 'var(--rail-w, 0px)',
      }}
    >
      {/* With the side rail the mark and the tabs are on the rail (globals.css hides these two). */}
      <div data-title-wordmark className="flex items-center gap-4"><Wordmark />{prefs.nav !== 'side' && <BarSwitches />}</div>

      {/* Wide windows: centred on the window, not on the space left over — so the
          tabs stay put regardless of what sits either side of them. Narrower: in
          the flow between the wordmark and the chips, scrolling sideways if they
          don't fit; on a phone, a full-width row of their own under the wordmark. */}
      <nav ref={navRef} data-tabs
        data-tabs-crowded={crowded || undefined}
        data-tabs-scroll={scrolls || undefined}
        className={`order-last -mx-4 w-[calc(100%+2rem)] overflow-x-auto pb-1.5 sm:order-none sm:mx-2 sm:w-auto sm:min-w-0 sm:flex-1 sm:pb-0 ${scrolls ? '[mask-image:linear-gradient(to_right,transparent,#000_var(--fade),#000_calc(100%-var(--fade)),transparent)]' : ''} ${crowded ? '' : 'xl:pointer-events-none xl:absolute xl:inset-x-0 xl:mx-0 xl:flex xl:justify-center xl:overflow-visible xl:[mask-image:none]'}`}
        style={{ scrollbarWidth: 'none', ['--fade' as string]: '18px' }}>
        {/* A capsule: the tab you are on says its name, the rest are icons (the name on hover). The named one is
            always as wide, so the capsule never changes size and only the icons between slide over. */}
        <div data-track data-tab-capsule data-folded={folded || undefined} data-bending={bending || undefined} className="relative mx-auto flex w-max items-center gap-0.5 rounded-full border p-[3px] xl:pointer-events-auto"
          style={{ background: 'var(--glass-fill)', borderColor: 'var(--glass-stroke)' }}>
          <span aria-hidden data-liquid="" data-strip-glass />
          {TABS.filter((tab) => (tab.href !== '/prop' || prefs.propTab) && (tab.href !== '/study' || prefs.studyTab) && (tab.href !== '/strategy' || prefs.strategyTab)).map((tab) => {
            // A tab stays lit on its own sub-pages (/prop/<id>).
            const active = lit === tab.href || (tab.href === '/prop' && lit.startsWith('/prop/')) || (tab.href === '/strategy' && lit.startsWith('/strategy/')) || (tab.href === '/analytics' && lit.startsWith('/stats/'));
            const here = !folded && (tab.href === pathname || (tab.href !== '/' && pathname.startsWith(`${tab.href}/`)) || (tab.href === '/analytics' && pathname.startsWith('/stats/')));
            return (
              <motion.div key={tab.href} whileTap={press} transition={spring}>
                <Link
                  href={tab.href}
                  // Prefetched on hover, not on sight: after every save the page cache is
                  // cleared (lib/freshness, LiveRefresh), and eight tabs re-rendering on the
                  // server at once — Analytics among them — would compete with the refresh you
                  // are waiting for. A hover is a few hundred ms ahead of the click.
                  prefetch={false}
                  onMouseEnter={() => router.prefetch(tab.href)}
                  onFocus={() => router.prefetch(tab.href)}
                  aria-label={tab.label}
                  aria-current={here ? 'page' : undefined}
                  title={active && !folded ? undefined : tab.label}
                  data-tab-on={active || undefined}
                  data-tab={tab.href}
                  className="tab-item relative flex h-[30px] items-center justify-center rounded-full text-[12px] font-medium outline-none"
                  // Over the others, so its pill passes above their icons whichever way it travels.
                  style={{ width: active && !folded ? 112 : 34, color: active && !folded ? 'var(--text)' : 'var(--text-dim)', zIndex: active ? 1 : undefined }}
                >
                  {active && (
                    // Slides in from the previous tab — see the layout effect above.
                    <span
                      ref={pill}
                      data-liquid=""
                      data-lg-sel
                      data-lg-rest=""
                      data-pill="bar"
                      className="absolute inset-0 rounded-full"
                      style={{ transformOrigin: '0 0' }}
                    />
                  )}
                  <span className="relative flex items-center gap-1.5 whitespace-nowrap" data-tab-in={tab.href}>
                    <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">{TAB_ICON[tab.href]}</svg>
                    {active && <span data-tab-name>{tab.label}</span>}
                  </span>
                </Link>
              </motion.div>
            );
          })}
        </div>
      </nav>

      {/* With the side rail: the page's own header (title, filters, actions) goes here — see TitleSlot. */}
      <div ref={setTitleSlot} data-title-slot className="mr-2 hidden min-w-0 flex-1 items-center" />

      {/* Right-hand side, clear of the window buttons (see the padding above). */}
      <div ref={chipsRef} className={`relative ml-auto flex min-w-0 items-center justify-end ${crowded ? '' : 'xl:max-w-[var(--chips-max)]'}`}>
        {prefs.nav === 'side' && <div className="mr-4"><BarSwitches compact /></div>}
        <GlassStrip className="flex min-w-0 items-center" data-bar-chips="">
          <UpdateChip />
          <NotificationBell />
          <CockpitButton />
          <CheckInChip />
        </GlassStrip>
        {/* New trade, here on every screen with the tabs on top (in the rail otherwise):
            last, so the chips that come and go never move it. */}
        <motion.div whileTap={press} whileHover={{ y: -1 }} transition={spring} className="ml-2 flex items-center" data-titlebar-new>
          <Link href="/new" prefetch={false} data-new-trade data-closes={capturing || undefined} aria-label={capturing ? 'Close New trade' : undefined} className="bar-ctl" data-bar="primary">
            {/* Drawn, not typed: a "+" glyph sits on the font's baseline, a little off the label's centre. */}
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className="shrink-0" data-new-plus>
              <path d="M5 1v8M1 5h8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
            {/* While its window is open it is the way back: the plus turns into a cross and the words change places. */}
            <span className="grid" data-new-words><span>New trade</span><span aria-hidden>Close</span></span>
          </Link>
        </motion.div>
      </div>
    </header>
  );
}

/**
 * The room the pinned title bar takes at the top of a screen (the bar itself is drawn once, in the root
 * layout). Its height follows the bar's (--titlebar-h), which wraps onto two rows on a narrow window.
 */
export function TitleBarSpace() {
  return <div aria-hidden data-titlebar-space className="shrink-0" style={{ height: 'var(--titlebar-h, 44px)' }} />;
}
