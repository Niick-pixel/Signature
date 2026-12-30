'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { press, spring, springSnappy } from '@/lib/motion';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { GlassStrip } from '@/components/glass/GlassStrip';
import { LensPill } from '@/components/glass/LensPill';
import type { Preferences } from '@/lib/preferences';
import { AccountsMenu } from './AccountsMenu';
import { usePreferences } from './PreferencesProvider';
import { useScreenPath } from './useScreenPath';

type World = Preferences['dashWorld'];
const WORLDS: ReadonlyArray<readonly [World, string, string]> = [
  ['all', 'All', 'Every account, real and backtest'],
  ['real', 'Live', 'Live, Demo, Eval and Funded: no backtests'],
  ['backtest', 'Backtests', 'Backtests only'],
];
/** The screens the journal's one filter applies to (components/filters/JournalFilters). */
const SCOPED = ['/dashboard', '/analytics', '/calendar'];

const EASE = [0.22, 1, 0.36, 1] as const;
const MOVE_S = 0.36;
/**
 * A group that comes and goes with the screen: the strip opens to it and closes over it, instead of jumping. It is cut at its sides only and never
 * faded: cut all round, its pill had no shadow until the end, and faded, no glass, so it came in three steps. The 6px at its left are for that shadow.
 */
function Comes({ children }: { children: ReactNode }) {
  return (
    <motion.div className="-ml-1.5 flex shrink-0 items-center overflow-y-visible pl-1.5" data-bar-group=""
      initial={{ width: 0, overflowX: 'clip' }}
      animate={{ width: 'auto', overflowX: 'clip', transitionEnd: { overflowX: 'visible' } }}
      exit={{ width: 0, overflowX: 'clip' }}
      transition={{ width: { duration: MOVE_S, ease: EASE }, overflowX: { duration: 0 } }}>
      <div className="shrink-0 pr-1.5">{children}</div>
    </motion.div>
  );
}

/**
 * The title bar's switches: which trades (All, Live, Backtests, or the accounts you pick), R or dollars, and the eye that hides money. The
 * first is the journal's one filter, so it is set for every screen that filters; it shows where it applies, as R
 * or dollars does (Home, and the Today panel wherever that is). The eye is on every screen.
 */
export function BarSwitches({ compact = false }: { compact?: boolean }) {
  const { prefs, update } = usePreferences();
  const path = useScreenPath();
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
  // While the strip changes width its lens rests as plain frost: drawn for one size, it would be redrawn at every step.
  const shape = `${scoped}${units}`, was = useRef(shape);
  useLayoutEffect(() => {
    if (was.current === shape) return;
    was.current = shape;
    const glass = Array.from(document.querySelectorAll<HTMLElement>('[data-bar-switches] > [data-strip-glass]'));
    for (const g of glass) g.dataset.lgSizing = '';
    const id = window.setTimeout(() => { for (const g of glass) delete g.dataset.lgSizing; }, MOVE_S * 1000 + 140);
    return () => window.clearTimeout(id);
  }, [shape]);
  return (
    <GlassStrip className="flex shrink-0 items-center" data-bar-switches="">
      <AnimatePresence initial={false}>
      {scoped && (<Comes key="which">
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
      </Comes>)}
      {units && (<Comes key="units">
        <motion.button type="button" whileTap={press} transition={spring} onClick={() => update({ dashUnit: money ? 'r' : 'money' })} data-bar="action" data-bar-unit={prefs.dashUnit}
          className="bar-ctl" title={money ? 'In dollars. Tap for R.' : 'In R. Tap for dollars.'} aria-label={money ? 'Showing dollars, switch to R' : 'Showing R, switch to dollars'}>
          <span style={{ opacity: money ? 0.88 : 1, fontWeight: money ? 400 : 700 }}>R</span><span aria-hidden style={{ opacity: 0.6 }}>/</span><span style={{ opacity: money ? 1 : 0.88, fontWeight: money ? 700 : 400 }}>$</span>
        </motion.button>
      </Comes>)}
      </AnimatePresence>
      <motion.button type="button" whileTap={press} transition={spring} onClick={() => update({ hidePnl: !prefs.hidePnl })} data-bar="icon" data-on={prefs.hidePnl ? '' : undefined} data-bar-eye
        className="bar-ctl" aria-pressed={prefs.hidePnl} aria-label="Hide money" title={prefs.hidePnl ? 'Money is hidden: hover a figure to peek. Tap to show it.' : 'Hide every money figure'}>
        <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M2.5 10S5.2 4.8 10 4.8 17.5 10 17.5 10 14.8 15.2 10 15.2 2.5 10 2.5 10Z" /><circle cx="10" cy="10" r="2.3" />
          {prefs.hidePnl && <path d="M3.5 16.5 16.5 3.5" />}
        </svg>
      </motion.button>
    </GlassStrip>
  );
}
