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

/** The strip opening from the eye to the whole filter and folding back (ms): the tabs' fold (globals.css, [data-tab-capsule][data-bending]), a little quicker. */
const OPEN = 360, FOLD = 300;
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
/** The new screen is built while the strip opens. A frame that took longer than this holds the move back instead of skipping part of it (ms), up to so many times its length. */
const FRAME = 28, LIMIT = 3;

/** Plays these together, frame by frame, and says when they are done. Cancelled from outside, it stops. */
function play(moves: Animation[], ms: number, done: () => void) {
  moves.forEach((m) => { m.pause(); m.currentTime = 0; });
  let at = 0, last = performance.now();
  const start = last;
  const step = (now: number) => {
    if (moves[0].playState === 'idle') return;
    at = now - start > ms * LIMIT ? ms : at + Math.min(FRAME, Math.max(0, now - last));
    last = now;
    if (at >= ms) { done(); return; }
    moves.forEach((m) => { m.currentTime = at; });
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/**
 * One group of the strip. Where the screen has no use for it, it folds: its width goes to nothing, the eye and the end of the
 * glass come along, and only then is it taken out. It opens the same way, from wherever it was. Its contents never move:
 * they are uncovered from the left, and only the words fade (faded, a pill has no glass and no shadow).
 */
function Group({ name, on, children }: { name: 'which' | 'units'; on: boolean; children: React.ReactNode }) {
  const [held, setHeld] = useState(on);
  if (on && !held) setHeld(true);
  const box = useRef<HTMLDivElement>(null), was = useRef(on);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || was.current === on) return;
    was.current = on;
    if (document.documentElement.dataset.reduceMotion === 'true') { if (!on) setHeld(false); return; }
    const mine = el.getAnimations({ subtree: true }).filter((a) => a.id === 'bar-group');
    // Just put in, it comes from nothing; turned round half-way, from the width it had.
    const from = mine.length || !on ? el.getBoundingClientRect().width : 0;
    const words = [...el.querySelectorAll<HTMLElement>('button > *, button:not(:has(> *))')].filter((w) => !w.matches('[data-pill]'));
    const seen = mine.length || !on ? words.map((w) => Number(getComputedStyle(w).opacity)) : words.map(() => 0);
    mine.forEach((a) => a.cancel());
    const ms = on ? OPEN : FOLD, o: KeyframeAnimationOptions = { duration: ms, easing: EASE, fill: 'both', id: 'bar-group' };
    const moves = [el.animate([{ width: `${from}px` }, { width: `${on ? (el.firstElementChild as HTMLElement).offsetWidth : 0}px` }], o),
      ...words.map((w, i) => w.animate([{ opacity: seen[i] }, { opacity: on ? getComputedStyle(w).opacity : 0 }], { ...o, duration: on ? ms : ms / 2, easing: 'ease-out' }))];
    // Folding, the pill goes the way the tabs' does under New trade, before the end of the glass gets to it.
    if (!on) el.querySelectorAll<HTMLElement>('[data-pill]').forEach((p) => moves.push(p.animate([{ opacity: 1, scale: 1 }, { opacity: 0, scale: 0.6 }], { ...o, duration: ms * 0.3, easing: 'ease-out' })));
    // Cut off sideways only while it moves, and by overflow (a clip or a fade here would blind the pill's glass): at rest the accounts' panel hangs out of it.
    el.style.overflowX = 'clip';
    play(moves, ms, () => { if (was.current) { moves.forEach((m) => m.cancel()); el.style.overflowX = ''; } else setHeld(false); });
  }, [on]);
  if (!held) return null;
  return <div ref={box} data-bar-group={name} inert={!on} aria-hidden={!on || undefined} className="shrink-0"><div className="flex w-max items-center pr-1.5">{children}</div></div>;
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
  return (
    <GlassStrip className="flex shrink-0 items-center" data-bar-switches="">
      <Group name="which" on={scoped}>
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
      </Group>
      <Group name="units" on={units}>
        <motion.button type="button" whileTap={press} transition={spring} onClick={() => update({ dashUnit: money ? 'r' : 'money' })} data-bar="action" data-bar-unit={prefs.dashUnit}
          className="bar-ctl" title={money ? 'In dollars. Tap for R.' : 'In R. Tap for dollars.'} aria-label={money ? 'Showing dollars, switch to R' : 'Showing R, switch to dollars'}>
          <span style={{ opacity: money ? 0.88 : 1, fontWeight: money ? 400 : 700 }}>R</span><span aria-hidden style={{ opacity: 0.6 }}>/</span><span style={{ opacity: money ? 1 : 0.88, fontWeight: money ? 700 : 400 }}>$</span>
        </motion.button>
      </Group>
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
