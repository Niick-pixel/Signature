'use client';

import { signed } from '@/lib/signed';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { usePreferences } from './PreferencesProvider';
import { localDay } from '@/lib/day';
import { navigate } from '@/lib/nav';
import { EMPTY_FIGURES, type WelcomeFigures } from '@/lib/welcome';
import { readPreferences } from '@/lib/preferences';
import { WELCOME_KEY } from '@/lib/welcomeCover';
import { RichRisk, type Ending } from './RichRisk';
import { WelcomeIntro } from './WelcomeIntro';

/*
  The daily welcome: once a day, the first time the app is the window in use, a slow, unhurried
  screen. The logo signs itself (WelcomeIntro); then RICH / RISK stands clear over one pane: your P&L counting up
  from zero, the month and the week, the line of the last 30 days drawing itself — and one way in: Start trading,
  which opens Home. A glass lens moves between the two endings by itself: on RICH the pane reads your results, on RISK
  the limits that protect them (Settings → Appearance: the lens, or the word at rest). Nothing to answer, nothing to
  click; Escape closes it too. On the first start of the day Home never shows before it (lib/welcomeCover).

  Everything here is deliberately slow (seconds, not the app's usual quarter-second): it is the one
  screen meant to be watched, not worked through.
*/

export { WELCOME_KEY };
export const WELCOME_LOG_KEY = 'signature:welcome-log';

/** One line of the welcome's own log (Settings → Appearance → Daily welcome shows the last ones). */
export interface WelcomeLogLine { at: string; why: string; where: string }

/*
  What the welcome decided, and when: the last 40 changes (the same answer twice in a row is one line). It never
  showed on one machine for days while every test here passed; this is what that machine saw.
*/
function note(why: string) {
  try {
    const log = JSON.parse(window.localStorage.getItem(WELCOME_LOG_KEY) ?? '[]') as WelcomeLogLine[];
    if (log[0]?.why === why) return;
    const line: WelcomeLogLine = { at: new Date().toISOString(), why, where: `${window.location.pathname} · ${window.innerWidth}×${window.innerHeight}` };
    window.localStorage.setItem(WELCOME_LOG_KEY, JSON.stringify([line, ...log].slice(0, 40)));
  } catch { /* the log is a convenience */ }
}
export function readWelcomeLog(): WelcomeLogLine[] {
  try { return JSON.parse(window.localStorage.getItem(WELCOME_LOG_KEY) ?? '[]') as WelcomeLogLine[]; } catch { return []; }
}
/** On screen this long, the welcome counts as seen for the day. */
const SEEN_MS = 5000;
/** The lens: from RISK up to RICH as the figures count, there until they are read, then to the other ending every four seconds. */
const LENS_UP_MS = 900, LENS_FIRST_MS = 7000, LENS_MS = 4000;
/** Under the page's cover, how long it waits for the window to be on screen before it lets Home show (ms). */
const COVERED_MS = 6000;
const due = () => typeof document !== 'undefined' && document.documentElement.dataset.welcomeDue != null;
const uncover = () => { delete document.documentElement.dataset.welcomeDue; };
/** Start trading, from the press until Home is uncovered (globals.css: welcome-part, rr-*). */
const PART_MS = 1500;
const SLOW = [0.16, 1, 0.3, 1] as const; // a long, soft ease-out

/** A number that counts from 0 to `to` over `ms`, starting after `delay`. */
function useCountUp(to: number | null, ms: number, delay: number, run: boolean) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!run || to == null) return;
    let raf = 0; let start = 0;
    const t0 = window.setTimeout(() => {
      const step = (now: number) => {
        if (!start) start = now;
        const p = Math.min(1, (now - start) / ms);
        setV(to * (1 - Math.pow(1 - p, 4)));
        if (p < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }, delay);
    return () => { window.clearTimeout(t0); cancelAnimationFrame(raf); };
  }, [to, ms, delay, run]);
  return v;
}

const usd = (v: number) => `${v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const sR = (v: number) => `${signed(v, 1)}R`;
const tone = (v: number | null) => (v == null || Math.abs(v) < 0.005 ? 'var(--text)' : v > 0 ? 'rgb(var(--outcome-win))' : 'rgb(var(--outcome-loss))');

function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 5 ? 'Still up' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export function DailyWelcome() {
  const { prefs } = usePreferences();
  const path = usePathname();
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<WelcomeFigures | null>(null);
  /** Start trading was pressed: the screen is parting to show Home. */
  const [leaving, setLeaving] = useState(false);
  /** The logo is signing itself; the welcome follows. */
  const [intro, setIntro] = useState(false);
  const still = Boolean(reduce) || prefs.reduceMotion;
  const introDone = useCallback(() => { setIntro(false); setLeaving(false); setOpen(true); }, []);

  /*
    Once a day, when this window is the one in use (focused and visible) — never in the cockpit's own window.

    Checked afresh every time, not once at load: a window left open overnight (or brought back from the
    taskbar) must still welcome the new day. And the day is marked only once the welcome is actually on
    screen — a failed load of the figures tries again on the next focus instead of losing the day.
  */
  const openRef = useRef(false);
  const fails = useRef(0);
  /** The day this welcome is for, until it has been seen. */
  const shownOn = useRef<string | null>(null);
  const markSeen = useCallback((why: string) => {
    const day = shownOn.current;
    if (!day) return;
    shownOn.current = null;
    try { window.localStorage.setItem(WELCOME_KEY, day); } catch { /* fine */ }
    note(why);
  }, []);
  // Seen: closed, or on screen for a few seconds. Anything that takes it away sooner shows it again.
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => markSeen('Seen'), SEEN_MS);
    return () => window.clearTimeout(t);
  }, [open, markSeen]);
  useEffect(() => { openRef.current = open || intro; }, [open, intro]);
  // Shown at once over the page's cover, which then goes; without the logo's part nothing else would take it away.
  useEffect(() => {
    if (!open) return;
    let raf = requestAnimationFrame(() => { raf = requestAnimationFrame(uncover); });
    return () => cancelAnimationFrame(raf);
  }, [open]);
  useEffect(() => {
    if (path?.startsWith('/cockpit')) return;
    note('Watching for the window');
    let gone = false;
    // Per page, not shared: a check still waiting on the figures when the page changed (the app opening on
    // its last page, then going Home) used to hold the lock and swallow the new page's first checks.
    const busy = { current: false };
    /* In use. In the desktop app: the window is on screen (shown, not minimized), as the OS reports it —
       not "focused": Windows gives no focus to an app it starts at login, and waiting for focus is how the
       welcome kept losing to the morning check-in on every power-on. In a plain browser: visible and focused. */
    const inUse = async () => {
      if (document.visibilityState !== 'visible') return false;
      if (window.signature?.windowOnScreen) {
        try { return Boolean(await window.signature.windowOnScreen()); } catch { /* below */ }
      }
      return document.hasFocus();
    };
    const go = async () => {
      if (gone || busy.current || openRef.current) return;
      if (!readPreferences().dailyWelcome) { note('Off in Settings'); uncover(); return; }
      const today = localDay();
      let seen: string | null = null;
      try { seen = window.localStorage.getItem(WELCOME_KEY); } catch { /* fresh */ }
      if (seen === today) { note(`Already shown today (${today})`); uncover(); return; }
      busy.current = true;
      // Behind the page's cover, the window is a moment from being shown: looked at again at once, not a minute later.
      const wait = (why: string) => { note(why); if (!due()) return; if (performance.now() < COVERED_MS) window.setTimeout(run, 150); else uncover(); };
      try {
        if (document.visibilityState !== 'visible') { wait(`Waiting: the window is hidden (${document.visibilityState})`); return; }
        if (!(await inUse())) { wait(window.signature?.windowOnScreen ? 'Waiting: the window is minimized or not shown' : 'Waiting: the window is not focused'); return; }
        let d: WelcomeFigures | null = null;
        try {
          const r = await fetch(`/api/welcome?today=${today}`);
          d = r.ok ? await r.json() as WelcomeFigures : null;
          if (!r.ok) note(`Figures failed: HTTP ${r.status}`);
        } catch (e) { note(`Figures failed: ${e instanceof Error ? e.message : 'no answer'}`); }
        if (!d) {
          // Once more in a moment; after that the welcome opens anyway, without the figures — never a lost day.
          fails.current += 1;
          if (fails.current < 2) { window.setTimeout(() => void go(), 4000); return; }
          d = { ...EMPTY_FIGURES, unavailable: true };
        }
        if (gone) { note('Left the page before it opened'); return; }
        // Not marked yet: the day counts once it has been seen (below). Marked here, a page load a second
        // later — the app opening on Trades and then going Home — wiped it after it had already counted.
        note(`Shown${d.unavailable ? ' (without the figures)' : ''}`);
        shownOn.current = today;
        setData(d);
        const p = readPreferences();
        if (p.reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches) introDone();
        else { openRef.current = true; setIntro(true); }
      } finally { busy.current = false; }
    };
    const run = () => void go();
    const t = window.setTimeout(run, due() ? 0 : 600); // let the first screen settle under it, unless it is covered
    // Also on the first touch and once a minute: a click or a key means the window is in use, and a day can
    // turn over while it stays focused. In the desktop app, the window itself says when it comes into use.
    const tick = window.setInterval(run, 60_000);
    window.addEventListener('focus', run);
    window.addEventListener('pointerdown', run, true);
    window.addEventListener('keydown', run, true);
    document.addEventListener('visibilitychange', run);
    const off = window.signature?.onWindowFocus?.(() => window.setTimeout(run, 250));
    return () => {
      gone = true;
      window.clearTimeout(t); window.clearInterval(tick);
      window.removeEventListener('focus', run); window.removeEventListener('pointerdown', run, true);
      window.removeEventListener('keydown', run, true);
      document.removeEventListener('visibilitychange', run);
      off?.();
    };
  }, [path, introDone]);

  const close = useCallback(() => { markSeen('Seen'); note('Closed'); setOpen(false); }, [markSeen]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [open, close]);

  const money = !prefs.hidePnl && data?.total != null;
  // Liquid glass: the hero in one glass pane, the stats and Start trading as lenses.
  const liquid = prefs.glassStyle === 'liquid';
  const wall = prefs.welcomeWallpaper;
  const word = !wall && prefs.welcomeWord;
  const speed = still ? 0.01 : 1;
  const limits = data?.limits;
  // The lens has a job only where there are two endings and limits to read.
  const lens = Boolean(word) && prefs.welcomeStyle !== 'still' && !still && limits != null && !data?.unavailable;
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!open || !lens || leaving) return;
    let id = window.setTimeout(function next() { setStep((s) => { id = window.setTimeout(next, s === 0 ? LENS_FIRST_MS - LENS_UP_MS : LENS_MS); return s + 1; }); }, LENS_UP_MS);
    return () => window.clearTimeout(id);
  }, [open, lens, leaving]);
  useEffect(() => { if (!open) setStep(0); }, [open]);
  // It starts on RISK and rises to RICH while the figures count; the pane reads the results from the start.
  const lensOn: Ending = step % 2 ? 'rich' : 'risk';
  const reads: Ending = !lens || step === 0 ? 'rich' : lensOn;
  const big = useCountUp(data ? (money ? data.total : data.totalR) : null, 3200 * speed, 1100 * speed, open);
  const month = useCountUp(data ? (money ? data.month ?? 0 : data.monthR) : null, 2400 * speed, 2300 * speed, open);
  const week = useCountUp(data && money ? data.week ?? 0 : null, 2400 * speed, 2550 * speed, open);
  const win = useCountUp(data?.winRate != null ? data.winRate * 100 : null, 2400 * speed, 2800 * speed, open);
  const trades = useCountUp(data ? data.tradesMonth : null, 1800 * speed, 3050 * speed, open);
  const streak = useCountUp(data ? data.greenStreak : null, 1800 * speed, 3300 * speed, open);
  const fmt = (v: number) => (money ? usd(v) : sR(v));
  const final = data ? (money ? data.total : data.totalR) : null;

  // The curve, scaled into a 600×120 box.
  const pts = data?.curve ?? [];
  const lo = Math.min(0, ...pts); const hi = Math.max(0, ...pts); const span = hi - lo || 1;
  const d = pts.length > 1 ? pts.map((v, i) => `${i ? 'L' : 'M'}${((i / (pts.length - 1)) * 600).toFixed(1)},${(110 - ((v - lo) / span) * 100).toFixed(1)}`).join('') : '';
  const zeroY = 110 - ((0 - lo) / span) * 100;
  const up = (pts[pts.length - 1] ?? 0) >= 0;

  /*
    Start trading: Home is asked for at once, behind; the figures step back, the letters come up, and the ground
    parts along the middle — CH going up with one half, SK down with the other. Then the welcome is gone.
    With Reduce motion it closes as it always did.
  */
  const start = (to: string) => {
    if (leaving) return;
    if (still) { close(); window.setTimeout(() => navigate(to), 350); return; }
    markSeen('Seen');
    setLeaving(true);
    navigate(to);
    window.setTimeout(close, PART_MS);
  };

  const losses = limits ? `${limits.stopAfter} loss${limits.stopAfter === 1 ? '' : 'es'}` : '';
  const side = (on: boolean) => ({ animate: { opacity: on ? 1 : 0, y: on ? 0 : 10 }, transition: { duration: 0.5 * speed, delay: on ? 0.22 * speed : 0, ease: SLOW } });
  const LABEL = 'text-[11px] font-semibold uppercase tracking-[0.1em]';

  return (
    <>
    <AnimatePresence>
      {intro && <WelcomeIntro key="intro" slogan={prefs.welcomeSlogan} onDone={introDone} />}
    </AnimatePresence>
    <AnimatePresence>
      {open && data && (
        <motion.div key="welcome" data-daily-welcome data-leaving={leaving || undefined} role="dialog" aria-modal="true" aria-label="Welcome back"
          className={`fixed inset-0 z-[95] flex flex-col items-center gap-[4vh] px-6 pb-[5vh] pt-[6vh] ${word ? 'justify-between' : wall ? 'justify-end' : 'justify-center'}`}
          // Whole from its first frame: it comes from under the logo, or the page's cover, and Home never shows in between.
          initial={{ opacity: 1 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: leaving ? 0.1 : 0.9 * speed, ease: SLOW } }}
          // Solid: only the letters or your own wallpaper.
          // No backdrop blur: it would cut the liquid glass inside off from what it bends.
          style={{ background: leaving ? 'transparent' : 'var(--bg)', ...(liquid ? { '--text-faint': 'var(--text-dim)' } : {}) } as React.CSSProperties}>
          <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden" style={{ background: 'var(--bg)' }} data-welcome-ground>
          {/* Full screen: your wallpaper (Settings → Personalization), drifting slowly in, under the theme's veil. */}
          {wall && (
            <div className="absolute inset-0 overflow-hidden" data-welcome-wallpaper-layer>
              <motion.div className="absolute inset-0" initial={{ scale: 1.12, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 9 * speed, ease: SLOW, opacity: { duration: 2.2 * speed } }}>
                {wall.kind === 'video'
                  ? <video src={`/api/backgrounds/${wall.name}`} autoPlay muted loop playsInline className="size-full object-cover" />
                  : <img src={`/api/backgrounds/${wall.name}`} alt="" className="size-full object-cover" />}
              </motion.div>
              <div className="absolute inset-0" style={{ background: `color-mix(in srgb, var(--bg) ${prefs.welcomeDim}%, transparent)` }} />
            </div>
          )}
          {/* Two slow lights drifting behind the pane; the letters stand on a clean ground, without them. */}
          {!still && !word && (
            <>
              <motion.div aria-hidden className="pointer-events-none absolute size-[42rem] rounded-full" style={{ background: 'radial-gradient(circle, rgb(var(--accent) / 0.22), transparent 62%)' }}
                initial={{ x: -260, y: -160, opacity: 0 }} animate={{ x: [-260, -120, -260], y: [-160, -60, -160], opacity: 1 }} transition={{ duration: 14, repeat: Infinity, ease: 'easeInOut', opacity: { duration: 2 } }} />
              <motion.div aria-hidden className="pointer-events-none absolute size-[36rem] rounded-full" style={{ background: `radial-gradient(circle, rgb(var(${up ? '--outcome-win' : '--outcome-loss'}) / 0.14), transparent 62%)` }}
                initial={{ x: 280, y: 200, opacity: 0 }} animate={{ x: [280, 160, 280], y: [200, 110, 200], opacity: 1 }} transition={{ duration: 17, repeat: Infinity, ease: 'easeInOut', opacity: { duration: 2.4 } }} />
            </>
          )}
          </div>
          {/* RICH / RISK, clear above the pane and never under it. The box has the letters' own shape, so the lens is placed on them in %. */}
          {word && (
            <div aria-hidden className="pointer-events-none relative aspect-[440/200] shrink-0" style={{ width: 'min(80vw, calc((83vh - 22rem) * 2.2))' }}>
              <motion.div className="absolute inset-0" data-welcome-word initial={{ opacity: 0, y: 26 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 1.5 * speed, delay: 0.15 * speed, ease: SLOW }}>
                <RichRisk className="size-full" style={{ overflow: 'visible' }} strong parting={leaving} ending={lens && !leaving ? lensOn : undefined} />
              </motion.div>
              {lens && (
                <motion.div data-welcome-lens={lensOn} data-liquid={liquid ? '' : undefined} className="absolute left-[48.8%] top-[-5.5%] h-[54%] w-[54%] rounded-[calc(28px*var(--rk))]"
                  style={liquid ? undefined : { border: '1px solid var(--glass-stroke)', background: 'color-mix(in srgb, var(--bg-raised) 40%, transparent)', boxShadow: 'var(--shadow-card)' }}
                  initial={{ opacity: 0, y: '105.55%' }} animate={{ opacity: leaving ? 0 : 1, y: lensOn === 'rich' ? '0%' : '105.55%' }}
                  transition={{ opacity: { duration: leaving ? 0.25 : 0.7, delay: leaving ? 0 : 0.2 }, y: { duration: 1.15, ease: [0.62, 0, 0.18, 1] } }} />
              )}
            </div>
          )}
          <motion.div className="relative w-[min(100rem,calc(100vw-5rem))] shrink-0" data-welcome-content
            initial={{ opacity: 0, y: 60 }} animate={leaving ? { opacity: 0, y: 30 } : { opacity: 1, y: 0 }} exit={leaving ? undefined : { opacity: 0, y: -24 }}
            transition={leaving ? { duration: 0.42, ease: [0.4, 0, 0.6, 1] } : { duration: 1.4 * speed, delay: 0.35 * speed, ease: SLOW }}>
            {/* One pane, and every figure on it. */}
            <div className={`rounded-[calc(28px*var(--rk))] px-[clamp(22px,2.6vw,46px)] py-[clamp(20px,3vh,34px)] ${liquid ? '' : 'border'}`}
              data-liquid={liquid ? '22,1.6,4' : undefined} data-welcome-pane={liquid ? '' : undefined}
              style={liquid ? undefined : { borderColor: 'var(--glass-stroke)', background: 'var(--bg-raised)', boxShadow: 'var(--shadow-card)' }}>
              <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
                <div className="grid min-w-0 flex-1 basis-[36rem]">
                  <motion.div className="col-start-1 row-start-1 min-w-0" aria-hidden={reads !== 'rich'} data-welcome-side="rich" {...side(reads === 'rich')}>
                    <div className="flex items-end gap-[clamp(20px,3vw,56px)]">
                      <div className="shrink-0">
                        <h1 className="text-[clamp(17px,1.5vw,22px)] font-semibold tracking-tight">{greeting()}. <span className="font-normal" style={{ color: 'var(--text-dim)' }}>{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</span></h1>
                        {data.unavailable ? (
                          <p className="mt-3 max-w-[34rem] text-[15px]" style={{ color: 'var(--text-dim)' }} data-welcome-unavailable>Your figures couldn’t be read just now. Home has them as usual.</p>
                        ) : (<>
                          <div className={`mt-[clamp(8px,1.6vh,18px)] ${LABEL}`} style={{ color: 'var(--text-faint)' }}>{money ? 'Your P&L, real accounts' : 'Your R, real accounts'}</div>
                          {/* The number: from zero to where you are, slowly. */}
                          <motion.div className="mt-1 text-[clamp(48px,5.6vw,100px)] font-semibold leading-none tracking-tight tabular-nums" data-welcome-total
                            animate={{ color: final == null || Math.abs(big - final) > Math.abs(final) * 0.02 ? 'var(--text)' : tone(final) }} transition={{ duration: 1.2 }}>
                            {fmt(big)}
                          </motion.div>
                        </>)}
                      </div>
                      {/* The last 30 days, drawn from left to right. */}
                      {d && !data.unavailable && (
                        <div className="hidden min-w-0 flex-1 md:block">
                        <div className={`mb-1 text-right ${LABEL}`} style={{ color: 'var(--text-faint)' }}>{pts.length < 30 ? `The last ${pts.length} days traded` : 'The last 30 days traded'}</div>
                        <svg viewBox="0 0 600 120" className="h-[clamp(76px,12vh,130px)] w-full" preserveAspectRatio="none" aria-hidden>
                          <line x1="0" x2="600" y1={zeroY} y2={zeroY} stroke="var(--glass-stroke)" strokeDasharray="4 6" vectorEffect="non-scaling-stroke" />
                          {/* A clip sweeping across the line and its shade together, slowly. */}
                          <defs>
                            <clipPath id="welcome-reveal">
                              <motion.rect x="0" y="-10" height="140" initial={{ width: 0 }} animate={{ width: 600 }} transition={{ duration: 3.2 * speed, delay: 1.1 * speed, ease: [0.45, 0, 0.2, 1] }} />
                            </clipPath>
                          </defs>
                          <g clipPath="url(#welcome-reveal)">
                            <path d={`${d}L600,${zeroY}L0,${zeroY}Z`} fill={up ? 'rgb(var(--outcome-win) / 0.10)' : 'rgb(var(--outcome-loss) / 0.10)'} />
                            <path d={d} fill="none" stroke={up ? 'rgb(var(--outcome-win))' : 'rgb(var(--outcome-loss))'} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                          </g>
                        </svg>
                        </div>
                      )}
                    </div>
                    {/* The month around it. */}
                    {!data.unavailable && <div className="mt-[clamp(12px,2.4vh,26px)] flex flex-wrap gap-x-[clamp(20px,2.6vw,48px)] gap-y-3 border-t pt-[clamp(12px,2vh,22px)]" style={{ borderColor: 'var(--glass-stroke)' }} data-welcome-stats>
                      {[
                        ['This month', money ? usd(month) : sR(month), tone(money ? data.month : data.monthR)],
                        ['This week', money ? usd(week) : '—', tone(money ? data.week : null)],
                        [data.decided ? `Win rate, last ${data.decided}` : 'Win rate', data.winRate == null ? '—' : `${Math.round(win)}%`, 'var(--text)'],
                        ['Trades this month', String(Math.round(trades)), 'var(--text)'],
                        ['Green days in a row', String(Math.round(streak)), 'var(--text)'],
                      ].map(([label, value, color]) => (
                        <div key={label}>
                          <div className={LABEL} style={{ color: 'var(--text-faint)' }}>{label}</div>
                          <div className="mt-1 text-[clamp(18px,1.6vw,27px)] font-semibold tabular-nums" style={{ color }}>{value}</div>
                        </div>
                      ))}
                    </div>}
                  </motion.div>
                  {/* The other ending: what keeps today small. Your own rules and your own usual size; nothing here is a win or a loss, so no colour. */}
                  {lens && limits && (
                    <motion.div className="col-start-1 row-start-1 flex min-w-0 flex-col justify-between" initial={{ opacity: 0 }} aria-hidden={reads !== 'risk'} data-welcome-side="risk" {...side(reads === 'risk')}>
                      <div>
                        <p className="text-[clamp(17px,1.5vw,22px)] font-semibold tracking-tight">Before you start. <span className="font-normal" style={{ color: 'var(--text-dim)' }}>{limits.stopAfter > 0 ? `${losses[0].toUpperCase()}${losses.slice(1)} and the day is done.` : 'What keeps today small.'}</span></p>
                        <div className={`mt-[clamp(8px,1.6vh,18px)] ${LABEL}`} style={{ color: 'var(--text-faint)' }}>{!prefs.hidePnl && limits.dayCost != null ? 'The most today should cost' : limits.stopAfter > 0 ? 'Your stop for today' : 'Your minimum confidence'}</div>
                        <div className="mt-1 text-[clamp(48px,5.6vw,100px)] font-semibold leading-none tracking-tight tabular-nums" data-welcome-cost>
                          {!prefs.hidePnl && limits.dayCost != null ? usd(limits.dayCost) : limits.stopAfter > 0 ? losses : `${limits.minConfidence} of 5`}
                        </div>
                      </div>
                      <div className="mt-[clamp(12px,2.4vh,26px)] flex flex-wrap gap-x-[clamp(20px,2.6vw,48px)] gap-y-3 border-t pt-[clamp(12px,2vh,22px)]" style={{ borderColor: 'var(--glass-stroke)' }} data-welcome-limits>
                        {([
                          limits.stopAfter > 0 && ['Stop after', losses],
                          !prefs.hidePnl && limits.usualRisk != null && ['Your usual risk', usd(limits.usualRisk)],
                          ['Minimum confidence', `${limits.minConfidence} of 5`],
                          !prefs.hidePnl && limits.room != null && ['Room to drawdown', usd(limits.room)],
                        ].filter(Boolean) as string[][]).map(([label, value]) => (
                          <div key={label}>
                            <div className={LABEL} style={{ color: 'var(--text-faint)' }}>{label}</div>
                            <div className="mt-1 text-[clamp(18px,1.6vw,27px)] font-semibold tabular-nums">{value}</div>
                          </div>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </div>
                {/* One way in: Home. Esc closes it too. */}
                <motion.button type="button" onClick={() => start('/dashboard')} data-welcome-trade whileHover={{ y: -2 }} whileTap={{ scale: 0.97 }}
                  className="ml-auto shrink-0 rounded-full px-10 py-4 text-[17px] font-semibold"
                  // Plain on the pane: glass never lies on glass.
                  style={{ background: 'rgb(var(--accent))', color: 'var(--on-accent)', boxShadow: '0 14px 34px -12px rgb(var(--accent) / 0.7)' }}>
                  Start trading
                </motion.button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
    </>
  );
}

/** Settings → Appearance → Daily welcome: today's answer, and the last decisions, newest first. */
export function WelcomeLog() {
  // Settings opens in the browser only: the log can be read as the panel is made.
  const [log] = useState<WelcomeLogLine[]>(() => (typeof window === 'undefined' ? [] : readWelcomeLog()));
  const today = localDay();
  const shown = log.find((l) => l.why.startsWith('Shown') && localDay(new Date(l.at)) === today);
  const t = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <div className="mt-2.5 w-full text-[12px]" data-welcome-log>
      <p style={{ color: 'var(--text-dim)' }}>
        {shown ? <>Shown today at <b>{new Date(shown.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</b>.</> : 'Not shown yet today.'}
      </p>
      {log.length > 0 && (
        <details className="mt-1.5">
          <summary className="cursor-pointer select-none" style={{ color: 'var(--text-faint)' }}>What it saw — the last {Math.min(log.length, 12)}</summary>
          <ul className="mt-1.5 space-y-0.5 font-mono text-[11px]" style={{ color: 'var(--text-dim)' }}>
            {log.slice(0, 12).map((l, i) => <li key={i} data-welcome-log-line><span style={{ color: 'var(--text-faint)' }}>{t(l.at)}</span> · {l.why} <span style={{ color: 'var(--text-faint)' }}>· {l.where}</span></li>)}
          </ul>
        </details>
      )}
    </div>
  );
}
