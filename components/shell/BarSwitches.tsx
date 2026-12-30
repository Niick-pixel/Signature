'use client';

import { motion } from 'framer-motion';
import { press, spring, springSnappy } from '@/lib/motion';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GlassStrip } from '@/components/glass/GlassStrip';
import { LensPill } from '@/components/glass/LensPill';
import type { Preferences } from '@/lib/preferences';
import { AccountsMenu } from './AccountsMenu';
import { usePreferences } from './PreferencesProvider';
import { useLitPath } from './useScreenPath';

type World = Preferences['dashWorld'];
const WORLDS: ReadonlyArray<readonly [World, string, string]> = [
  ['all', 'All', 'Every account, real and backtest'],
  ['real', 'Live', 'Live, Demo, Eval and Funded: no backtests'],
  ['backtest', 'Backtests', 'Backtests only'],
];
/** The screens the journal's one filter applies to (components/filters/JournalFilters). */
const SCOPED = ['/dashboard', '/analytics', '/calendar'];

/** How long the strip takes to become another screen's (ms), and how far its new pieces come (px). */
const ARRIVE = 220, STEP = 12;
/** As far as this the eye is moved to its new place; further, it would run across the buttons that came. */
const SLIDE = 90;

/**
 * The strip is another screen's: its glass has its size and is clear from the first frame, and what is new comes in as one,
 * not one button after the other. Only the words fade: faded, a pill has no glass and no shadow.
 */
function arrive(strip: HTMLElement, was: { width: number; eye: number }) {
  if (document.documentElement.dataset.reduceMotion === 'true') return;
  const o: KeyframeAnimationOptions = { duration: ARRIVE, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' };
  const eye = strip.querySelector<HTMLElement>('[data-bar-eye]'), glass = strip.querySelector<HTMLElement>(':scope > [data-strip-glass]');
  const far = eye ? was.eye - eye.getBoundingClientRect().left : 0;
  const near = Math.abs(far) <= SLIDE;
  const words = (g: Element) => g.querySelectorAll('button > *, button:not(:has(> *))').forEach((w) => { if (!w.matches('[data-pill]')) w.animate([{ opacity: 0 }, { opacity: 1 }], o); });
  for (const g of strip.querySelectorAll('[data-bar-group][data-new]')) words(g);
  if (!near) { strip.animate([{ transform: `translateX(${far < 0 ? -STEP : STEP}px)` }, { transform: 'none' }], o); return; }
  if (far) eye!.animate([{ transform: `translateX(${far}px)` }, { transform: 'none' }], o);
  const by = glass?.offsetWidth ? was.width / glass.offsetWidth : 1;
  if (glass && by !== 1) glass.animate([{ transform: `scaleX(${by})`, transformOrigin: '0 0' }, { transform: 'none', transformOrigin: '0 0' }], o);
}

/**
 * The title bar's switches: which trades (All, Live, Backtests, or the accounts you pick), R or dollars, and the eye that hides money. The
 * first is the journal's one filter, so it is set for every screen that filters; it shows where it applies, as R
 * or dollars does (Home, and the Today panel wherever that is). The eye is on every screen.
 */
export function BarSwitches({ compact = false }: { compact?: boolean }) {
  const { prefs, update } = usePreferences();
  const path = useLitPath();
  const scoped = SCOPED.includes(path);
  const units = path === '/dashboard' || prefs.sidebar === 'everywhere';
  const picked = prefs.dashAccounts.length > 0;
  // Picking a world drops the accounts picked one by one: they would win over it, unseen.
  const pick = (dashWorld: World) => update({ dashWorld, dashAccounts: [] });
  const at = WORLDS.findIndex(([k]) => k === prefs.dashWorld);
  const next = WORLDS[picked ? 0 : (at + 1) % WORLDS.length];
  const money = prefs.dashUnit === 'money';
  // Side by side from 1500px (as the classes below): only there does the pill have somewhere to slide.
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const m = window.matchMedia('(min-width: 1500px)');
    const sync = () => setWide(m.matches);
    sync();
    m.addEventListener('change', sync);
    return () => m.removeEventListener('change', sync);
  }, []);
  const slides = wide && !compact;
  // What each group was at the last screen: one that was not there is new.
  const shape = `${scoped}${units}`, was = useRef({ shape, scoped, units, width: 0, eye: 0 });
  const box = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const strip = box.current?.closest<HTMLElement>('[data-strip]'), before = was.current;
    if (!strip) return;
    if (before.shape !== shape) {
      strip.querySelectorAll<HTMLElement>('[data-bar-group]').forEach((g) => { if (!before[g.dataset.barGroup === 'which' ? 'scoped' : 'units']) g.dataset.new = ''; });
      if (before.width) arrive(strip, before);
      strip.querySelectorAll<HTMLElement>('[data-new]').forEach((g) => delete g.dataset.new);
    }
    const glass = strip.querySelector<HTMLElement>(':scope > [data-strip-glass]');
    const note = () => { was.current = { shape, scoped, units, width: glass?.offsetWidth ?? 0, eye: box.current!.offsetLeft + strip.getBoundingClientRect().left }; };
    was.current = { ...before, shape, scoped, units };
    const seen = new ResizeObserver(note); seen.observe(strip);
    return () => seen.disconnect();
  }, [shape, scoped, units]);
  return (
    <GlassStrip className="flex shrink-0 items-center" data-bar-switches="">
      {scoped && (<div className="mr-1.5 flex shrink-0 items-center" data-bar-group="which">
        {/* Wide: the three side by side. Narrower, or beside the rail: one that steps through them. Then the accounts. */}
        <div className="bar-seg" role="group" aria-label="Which trades">
          {!compact && WORLDS.map(([k, label, title]) => (
            <button key={k} type="button" className="bar-seg-opt relative !hidden min-[1500px]:!inline-flex" aria-pressed={!picked && prefs.dashWorld === k} onClick={() => pick(k)} title={title} data-bar-world={k}>
              {slides && !picked && prefs.dashWorld === k && <LensPill id="bar-world" drawn="bar" transition={springSnappy} />}
              <span className="relative">{label}</span>
            </button>
          ))}
          <motion.button type="button" whileTap={press} transition={spring} onClick={() => pick(next[0])} data-bar-world-next={next[0]} aria-pressed={!picked}
            className={`bar-seg-opt ${compact ? '' : 'min-[1500px]:!hidden'}`}
            title={`Showing ${picked ? 'the accounts picked' : WORLDS[at]?.[2].toLowerCase()}. Tap for ${next[1]}.`}>
            {picked ? 'All' : WORLDS[at]?.[1]}
          </motion.button>
          <AccountsMenu align={compact ? 'right' : 'left'} pill={slides && picked} />
        </div>
      </div>)}
      {units && (<div className="mr-1.5 flex shrink-0 items-center" data-bar-group="units">
        <motion.button type="button" whileTap={press} transition={spring} onClick={() => update({ dashUnit: money ? 'r' : 'money' })} data-bar="action" data-bar-unit={prefs.dashUnit}
          className="bar-ctl" title={money ? 'In dollars. Tap for R.' : 'In R. Tap for dollars.'} aria-label={money ? 'Showing dollars, switch to R' : 'Showing R, switch to dollars'}>
          <span style={{ opacity: money ? 0.88 : 1, fontWeight: money ? 400 : 700 }}>R</span><span aria-hidden style={{ opacity: 0.6 }}>/</span><span style={{ opacity: money ? 1 : 0.88, fontWeight: money ? 700 : 400 }}>$</span>
        </motion.button>
      </div>)}
      <motion.button type="button" whileTap={press} transition={spring} onClick={() => update({ hidePnl: !prefs.hidePnl })} ref={box} data-bar="icon" data-on={prefs.hidePnl ? '' : undefined} data-bar-eye
        className="bar-ctl" aria-pressed={prefs.hidePnl} aria-label="Hide money" title={prefs.hidePnl ? 'Money is hidden: hover a figure to peek. Tap to show it.' : 'Hide every money figure'}>
        <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M2.5 10S5.2 4.8 10 4.8 17.5 10 17.5 10 14.8 15.2 10 15.2 2.5 10 2.5 10Z" /><circle cx="10" cy="10" r="2.3" />
          {prefs.hidePnl && <path d="M3.5 16.5 16.5 3.5" />}
        </svg>
      </motion.button>
    </GlassStrip>
  );
}
