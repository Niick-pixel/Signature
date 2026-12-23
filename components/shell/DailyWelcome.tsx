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
import { RichRisk } from './RichRisk';

/*
  The daily welcome: once a day, the first time the app is the window in use, a slow, unhurried
  screen — your P&L counting up from zero, the month and the week beside it, the line of the last
  30 days drawing itself — and one way in: Start trading, which opens Home. Nothing to answer;
  Escape closes it too. Settings → Appearance turns it off.

  Everything here is deliberately slow (seconds, not the app's usual quarter-second): it is the one
  screen meant to be watched, not worked through.
*/

export const WELCOME_KEY = 'signature:welcome-day';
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
  useEffect(() => { openRef.current = open; }, [open]);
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
      if (!readPreferences().dailyWelcome) { note('Off in Settings'); return; }
      const today = localDay();
      let seen: string | null = null;
      try { seen = window.localStorage.getItem(WELCOME_KEY); } catch { /* fresh */ }
      if (seen === today) { note(`Already shown today (${today})`); return; }
      busy.current = true;
      try {
        if (document.visibilityState !== 'visible') { note(`Waiting: the window is hidden (${document.visibilityState})`); return; }
        if (!(await inUse())) { note(window.signature?.windowOnScreen ? 'Waiting: the window is minimized or not shown' : 'Waiting: the window is not focused'); return; }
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
        setData(d); setLeaving(false); setOpen(true);
      } finally { busy.current = false; }
    };
    const run = () => void go();
    const t = window.setTimeout(run, 600); // let the first screen settle under it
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
  }, [path]);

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
  const speed = reduce ? 0.01 : 1;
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

  // No blur in the entrance under liquid glass: a filter left on a lens (even blur(0px)) stops it seeing what is behind.
  const item = (i: number) => ({ initial: liquid ? { opacity: 0, y: 22 } : { opacity: 0, y: 22, filter: 'blur(6px)' }, animate: liquid ? { opacity: 1, y: 0 } : { opacity: 1, y: 0, filter: 'blur(0px)' }, transition: { duration: 1.4 * speed, delay: (0.35 + i * 0.25) * speed, ease: SLOW } });
  /*
    Start trading: Home is asked for at once, behind; the figures step back, the letters come up, and the ground
    parts along the middle — CH going up with one half, SK down with the other. Then the welcome is gone.
    With Reduce motion it closes as it always did.
  */
  const start = (to: string) => {
    if (leaving) return;
    if (reduce) { close(); window.setTimeout(() => navigate(to), 350); return; }
    markSeen('Seen');
    setLeaving(true);
    navigate(to);
    window.setTimeout(close, PART_MS);
  };

  return (
    <AnimatePresence>
      {open && data && (
        <motion.div key="welcome" className="fixed inset-0 z-[95] grid place-items-center p-6" data-daily-welcome data-leaving={leaving || undefined} role="dialog" aria-modal="true" aria-label="Welcome back"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: leaving ? 0.1 : 0.9 * speed, ease: SLOW } }} transition={{ duration: 1.1 * speed, ease: SLOW }}
          // Solid: Home never shows behind it, only the letters or your own wallpaper.
          // No backdrop blur: it would cut the liquid glass inside off from what it bends.
          style={{ background: leaving ? 'transparent' : 'var(--bg)', ...(liquid ? { '--text-faint': 'var(--text-dim)' } : {}) } as React.CSSProperties}>
          <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden" style={{ background: 'var(--bg)' }} data-welcome-ground>
          {/* Full screen: your wallpaper (Settings → Personalization), drifting slowly in, under the theme's veil. */}
          {wall && (
            <motion.div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden" data-welcome-wallpaper-layer>
              <motion.div className="absolute inset-0" initial={{ scale: 1.12, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 9 * speed, ease: SLOW, opacity: { duration: 2.2 * speed } }}>
                {wall.kind === 'video'
                  ? <video src={`/api/backgrounds/${wall.name}`} autoPlay muted loop playsInline className="size-full object-cover" />
                  : <img src={`/api/backgrounds/${wall.name}`} alt="" className="size-full object-cover" />}
              </motion.div>
              <div className="absolute inset-0" style={{ background: `color-mix(in srgb, var(--bg) ${prefs.welcomeDim}%, transparent)` }} />
              <div className="absolute inset-0" style={{ background: 'radial-gradient(60rem 40rem at 50% 50%, color-mix(in srgb, var(--bg) 55%, transparent), transparent 75%)' }} />
            </motion.div>
          )}
          {/* Two slow lights drifting behind the card; the letters stand on a clean ground, without them. */}
          {!reduce && !word && (
            <>
              <motion.div aria-hidden className="pointer-events-none absolute size-[42rem] rounded-full" style={{ background: 'radial-gradient(circle, rgb(var(--accent) / 0.22), transparent 62%)' }}
                initial={{ x: -260, y: -160, opacity: 0 }} animate={{ x: [-260, -120, -260], y: [-160, -60, -160], opacity: 1 }} transition={{ duration: 14, repeat: Infinity, ease: 'easeInOut', opacity: { duration: 2 } }} />
              <motion.div aria-hidden className="pointer-events-none absolute size-[36rem] rounded-full" style={{ background: `radial-gradient(circle, rgb(var(${up ? '--outcome-win' : '--outcome-loss'}) / 0.14), transparent 62%)` }}
                initial={{ x: 280, y: 200, opacity: 0 }} animate={{ x: [280, 160, 280], y: [200, 110, 200], opacity: 1 }} transition={{ duration: 17, repeat: Infinity, ease: 'easeInOut', opacity: { duration: 2.4 } }} />
            </>
          )}
          </div>
          {/* RICH / RISK, large behind it all: it comes up with the screen, then steps back as the figures arrive. */}
          {word && (
            <motion.div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center overflow-hidden" data-welcome-word
              initial={{ opacity: 0 }} animate={{ opacity: leaving ? 0.7 : [0, 0.5, 0.16] }} transition={leaving ? { duration: 0.45, ease: 'easeOut' } : { duration: 3.4 * speed, times: [0, 0.3, 1], ease: 'easeInOut' }}>
              <RichRisk style={{ width: 'min(88vw, 170vh)' }} parting={leaving} />
            </motion.div>
          )}
          <motion.div className="relative w-[min(66rem,calc(100vw-4rem))] text-center" data-welcome-content
            initial={{ opacity: 0, scale: 0.95, y: 40 }} animate={leaving ? { opacity: 0, scale: 0.94, y: 0 } : { opacity: 1, scale: 1, y: 0 }} exit={leaving ? undefined : { opacity: 0, scale: 1.03, y: -24 }}
            transition={leaving ? { duration: 0.42, ease: [0.4, 0, 0.6, 1] } : { duration: 1.8 * speed, ease: SLOW }}>
            <motion.p {...item(0)} className="text-[13px] font-semibold uppercase tracking-[0.22em]" style={{ color: 'var(--text-dim)' }}>
              {new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
            </motion.p>
            <motion.h1 {...item(1)} className="mt-2 text-[clamp(34px,4.2vw,54px)] font-semibold tracking-tight">{greeting()}.</motion.h1>

            {data.unavailable && (
              <motion.p {...item(2)} className="mx-auto mt-[4vh] max-w-[34rem] text-[15px]" style={{ color: 'var(--text-dim)' }} data-welcome-unavailable>
                Your figures couldn’t be read just now. Home has them as usual.
              </motion.p>
            )}
            {/* Liquid glass: the number and its curve read through one pane. */}
            <div className={liquid && !data.unavailable ? 'mx-auto mt-[4vh] rounded-[calc(34px*var(--rk))] px-[clamp(20px,3vw,44px)] pb-[3vh] pt-[3vh]' : ''}
              data-liquid={liquid && !data.unavailable ? '22,1.6,4' : undefined} data-welcome-pane={liquid && !data.unavailable ? '' : undefined}>
            {/* The number: from zero to where you are, slowly. */}
            {!data.unavailable && <motion.div {...item(2)} className={liquid ? '' : 'mt-[4vh]'}>
              <div className="text-[12px] font-semibold uppercase tracking-[0.16em]" style={{ color: 'var(--text-faint)' }}>{money ? 'Your P&L, real accounts' : 'Your R, real accounts'}</div>
              <motion.div className="mt-2 text-[clamp(64px,8.5vw,128px)] font-semibold leading-none tracking-tight tabular-nums" data-welcome-total
                animate={{ color: final == null || Math.abs(big - final) > Math.abs(final) * 0.02 ? 'var(--text)' : tone(final), textShadow: final != null && Math.abs(big - final) <= Math.abs(final) * 0.02 ? `0 0 38px ${final >= 0 ? 'rgb(var(--outcome-win) / 0.35)' : 'rgb(var(--outcome-loss) / 0.35)'}` : '0 0 0 transparent' }}
                transition={{ duration: 1.2 }}>
                {fmt(big)}
              </motion.div>
              {data.lastDay && (
                <p className="mt-3 text-[14px]" style={{ color: 'var(--text-dim)' }}>
                  Last day traded, {new Date(`${data.lastDay.day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}:{' '}
                  <b style={{ color: tone(money ? data.lastDay.pnl : data.lastDay.r) }}>{money && data.lastDay.pnl != null ? usd(data.lastDay.pnl) : sR(data.lastDay.r)}</b>
                </p>
              )}
            </motion.div>}

            {/* The last 30 days, drawn from left to right. */}
            {d && (
              <motion.svg {...item(3)} viewBox="0 0 600 120" className="mx-auto mt-[4vh] h-[clamp(96px,16vh,190px)] w-full" preserveAspectRatio="none" aria-hidden>
                <line x1="0" x2="600" y1={zeroY} y2={zeroY} stroke="var(--glass-stroke)" strokeDasharray="4 6" vectorEffect="non-scaling-stroke" />
                {/* Drawn left to right: a clip sweeping across the line and its shade together, slowly. */}
                <defs>
                  <clipPath id="welcome-reveal">
                    <motion.rect x="0" y="-10" height="140" initial={{ width: 0 }} animate={{ width: 600 }} transition={{ duration: 3.2 * speed, delay: 1.4 * speed, ease: [0.45, 0, 0.2, 1] }} />
                  </clipPath>
                </defs>
                <g clipPath="url(#welcome-reveal)">
                  <path d={`${d}L600,${zeroY}L0,${zeroY}Z`} fill={up ? 'rgb(var(--outcome-win) / 0.10)' : 'rgb(var(--outcome-loss) / 0.10)'} />
                  <path d={d} fill="none" stroke={up ? 'rgb(var(--outcome-win))' : 'rgb(var(--outcome-loss))'} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                </g>
              </motion.svg>
            )}
            </div>

            {/* The month around it. */}
            {!data.unavailable && <div className="mt-[4vh] grid grid-cols-2 gap-3 sm:grid-cols-5" data-welcome-stats>
              {[
                [money ? 'This month' : 'This month', money ? usd(month) : sR(month), tone(money ? data.month : data.monthR)],
                ['This week', money ? usd(week) : '—', tone(money ? data.week : null)],
                ['Win rate', data.winRate == null ? '—' : `${Math.round(win)}%`, 'var(--text)', data.decided ? `last ${data.decided}` : undefined],
                ['Trades', String(Math.round(trades)), 'var(--text)', 'this month'],
                ['Green days', String(Math.round(streak)), data.greenStreak ? 'rgb(var(--outcome-win))' : 'var(--text)', 'in a row'],
              ].map(([label, value, color, sub], i) => (
                <motion.div key={label} {...item(4 + i * 0.6)} className={`rounded-[calc(18px*var(--rk))] px-4 py-3.5 ${liquid ? '' : 'border'}`} data-welcome-tile=""
                  // The small figures are calm: only the big pane and Start trading are glass.
                  style={liquid ? { background: 'color-mix(in srgb, var(--bg-raised) 86%, transparent)', boxShadow: 'var(--lq-rim), var(--lq-lift)' } : { borderColor: 'var(--glass-stroke)', background: 'color-mix(in srgb, var(--bg-raised) 70%, transparent)', backdropFilter: 'blur(14px)' }}>
                  <div className="text-[10px] font-semibold uppercase tracking-[0.1em]" style={{ color: 'var(--text-faint)' }}>{label}</div>
                  <div className="mt-1 text-[clamp(20px,2vw,28px)] font-semibold tabular-nums" style={{ color }}>{value}</div>
                  {sub && <div className="text-[10.5px]" style={{ color: 'var(--text-faint)' }}>{sub}</div>}
                </motion.div>
              ))}
            </div>}

            {/* One way in: Home. Esc closes it too. */}
            <motion.div {...item(8)} className="mt-[5vh] flex justify-center">
              <motion.button type="button" onClick={() => start('/dashboard')} data-welcome-trade whileHover={{ y: -2, scale: 1.03 }} whileTap={{ scale: 0.97 }}
                data-liquid={liquid ? '18,1.6' : undefined} data-lg-sel={liquid ? '' : undefined}
                className="rounded-full px-10 py-4 text-[17px] font-semibold"
                style={liquid
                  ? { '--lg-tint': 'color-mix(in srgb, rgb(var(--accent)) 78%, transparent)', color: 'var(--on-accent)', boxShadow: '0 14px 34px -12px rgb(var(--accent) / 0.7)' } as React.CSSProperties
                  : { background: 'rgb(var(--accent))', color: 'var(--on-accent)', boxShadow: '0 14px 34px -12px rgb(var(--accent) / 0.85)' }}>
                Start trading
              </motion.button>
            </motion.div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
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
