'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import { localDay } from '@/lib/day';
import { readPreferences } from '@/lib/preferences';
import { isRecentPayout, ordinal, type PayoutMoment as Moment } from '@/lib/payoutMoment';

/*
  A payout has been paid: one screen for it. The amount counts up, a ring of light opens behind it and slips of
  paper drift down past it, then it waits for you to close it. Shown when a payout is marked paid; Settings →
  Prop turns it off, and Play on a paid payout shows it again.
*/

const OPEN = 'signature:payout-moment';
const show = (m: Moment) => window.dispatchEvent(new CustomEvent<Moment>(OPEN, { detail: m }));

/** Plays a payout's animation. */
export async function playPayout(id: string): Promise<void> {
  try { const r = await fetch(`/api/prop/payouts/${id}`); if (r.ok) show(await r.json() as Moment); } catch { /* the payout is saved either way */ }
}
/** The same, when a payout has just been marked paid: not when it is turned off, nor for old ones being typed in. */
export async function celebratePayout(id: string, date: string): Promise<void> {
  if (readPreferences().payoutMoment && isRecentPayout(date, localDay())) await playPayout(id);
}
export const playSample = () => show({ received: 1250, gross: null, account: 'An example account', date: localDay(), nth: 1, total: 1250, net: 850, sample: true });

const SOFT = [0.16, 1, 0.3, 1] as const;
const COUNT_FROM = 450; const COUNT_MS = 1900;
const usd = (v: number, cents = true) => `${v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 })}`;

/*
  The ring of light: a 30rem ring that opens to 2.6 times its size. It is drawn once, at the size it ends with, and only
  made smaller before that: growing, it was drawn again on every frame, glow and all (1250px of it).
*/
const RING = 2.6;
const ringLine = () => { const k = window.devicePixelRatio || 1; return (Math.max(1, Math.floor(1.5 * k)) / k) * RING; };
const ringLook = () => ({
  width: `${30 * RING}rem`, height: `${30 * RING}rem`, margin: `${-15 * RING}rem 0 0 ${-15 * RING}rem`,
  boxShadow: `inset 0 0 0 ${ringLine()}px rgb(var(--outcome-win) / 0.55), 0 0 ${40 * RING}px rgb(var(--outcome-win) / 0.3)`,
});

/** Slips of paper falling past the figure: drawn on one canvas, and gone after a few seconds. */
function Slips() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current; const ctx = c?.getContext('2d'); if (!c || !ctx) return;
    const k = Math.min(2, window.devicePixelRatio || 1);
    const W = window.innerWidth; const H = window.innerHeight;
    c.width = W * k; c.height = H * k; ctx.scale(k, k);
    const cs = getComputedStyle(document.documentElement);
    const rgb = (name: string) => (cs.getPropertyValue(name).trim() || '120 160 130').split(/\s+/).join(',');
    const inks = [rgb('--outcome-win'), rgb('--accent'), rgb('--outcome-win')];
    const R = (a: number, b: number) => a + Math.random() * (b - a);
    const slips = Array.from({ length: Math.round(Math.min(90, W / 16)) }, () => ({
      x: R(0, W), y: R(-H * 0.9, -30), w: R(16, 30), v: R(H * 0.16, H * 0.3), sway: R(12, 38), hz: R(0.25, 0.6), at: R(0, 6.3),
      turn: R(0, 6.3), spin: R(0.6, 2), tilt: R(-0.6, 0.6), a: R(0.25, 0.75), ink: inks[Math.floor(Math.random() * inks.length)],
    }));
    let raf = 0; const t0 = performance.now(); const LIFE = 7;
    const draw = (now: number) => {
      const t = (now - t0) / 1000;
      ctx.clearRect(0, 0, W, H);
      if (t > LIFE) return;
      const fade = Math.min(1, t / 0.5) * Math.min(1, (LIFE - t) / 2);
      for (const s of slips) {
        const y = s.y + s.v * t; if (y > H + 30 || y < -30) continue;
        const x = s.x + Math.sin(s.at + t * s.hz * 6.283) * s.sway;
        // Turning in the air: its width closes and opens, and its lit side changes.
        const face = Math.cos(s.turn + t * s.spin * 3); const h = s.w * 0.46;
        ctx.save(); ctx.translate(x, y); ctx.rotate(s.tilt + Math.sin(s.at + t) * 0.25); ctx.scale(1, Math.max(0.08, Math.abs(face)));
        ctx.globalAlpha = fade * s.a * (0.55 + 0.45 * Math.abs(face));
        ctx.beginPath(); ctx.roundRect(-s.w / 2, -h / 2, s.w, h, 3);
        ctx.fillStyle = `rgba(${s.ink},0.5)`; ctx.fill();
        ctx.lineWidth = 1; ctx.strokeStyle = `rgba(${s.ink},0.95)`; ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, h * 0.24, 0, 6.283); ctx.stroke();
        ctx.restore();
      }
      raf = window.requestAnimationFrame(draw);
    };
    raf = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} aria-hidden className="pointer-events-none absolute inset-0 size-full" data-payout-slips />;
}

function Count({ to, still }: { to: number; still: boolean }) {
  const [v, setV] = useState(still ? to : 0);
  useEffect(() => {
    if (still) return;
    let raf = 0; const t0 = performance.now() + COUNT_FROM;
    const step = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - t0) / COUNT_MS));
      setV(to * (1 - (1 - p) ** 4));
      if (p < 1) raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [to, still]);
  return <>{usd(v)}</>;
}

export function PayoutMoment() {
  const { prefs } = usePreferences();
  const [m, setM] = useState<Moment | null>(null);
  const close = useCallback(() => setM(null), []);
  useEffect(() => {
    const on = (e: Event) => setM((e as CustomEvent<Moment>).detail);
    window.addEventListener(OPEN, on);
    return () => window.removeEventListener(OPEN, on);
  }, []);
  useEffect(() => {
    if (!m) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [m, close]);

  const still = prefs.reduceMotion;
  const liquid = prefs.glassStyle === 'liquid';
  const s = still ? 0.01 : 1;
  const rise = (i: number) => ({ initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.9 * s, delay: (0.15 + i * 0.12) * s, ease: SOFT } });
  const facts = m ? [
    [`${ordinal(m.nth)} payout`, m.nth === 1 ? 'your first' : 'so far'],
    [usd(m.total, false), 'received in all'],
    ...(m.net != null ? [[usd(m.net, false), 'after what the accounts cost']] : []),
  ] : [];

  return (
    <AnimatePresence>
      {m && (
        <motion.div key="payout" role="dialog" aria-modal="true" aria-label="Payout received" data-payout-moment onClick={close}
          className="fixed inset-0 z-[96] grid cursor-default place-items-center overflow-hidden p-6"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.45 * s } }} transition={{ duration: 0.5 * s, ease: SOFT }}
          style={{ background: 'var(--bg)' }}>
          {/* The light behind the figure, and one ring opening out of it. */}
          <motion.div aria-hidden className="pointer-events-none absolute size-[52rem] rounded-full" style={{ background: 'radial-gradient(circle, rgb(var(--outcome-win) / 0.26), rgb(var(--accent) / 0.08) 45%, transparent 66%)', willChange: 'transform' }}
            initial={{ scale: 0.3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 1.9 * s, ease: SOFT }} />
          {!still && [0, 0.35].map((d) => (
            <motion.div key={d} aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 rounded-full" style={{ ...ringLook(), willChange: 'transform' }}
              initial={{ scale: 0.2 / RING, opacity: 0 }} animate={{ scale: 1, opacity: [0, 0.8, 0] }} transition={{ duration: 2.4, delay: 0.25 + d, ease: SOFT }}>
              <span className="absolute rounded-full" style={{ inset: ringLine(), boxShadow: `inset 0 0 ${40 * RING}px rgb(var(--outcome-win) / 0.18)` }} />
            </motion.div>
          ))}
          {!still && <Slips />}

          <div className="relative w-[min(46rem,calc(100vw-3rem))] text-center">
            <motion.p {...rise(0)} className="text-[13px] font-semibold uppercase tracking-[0.22em]" style={{ color: 'var(--text-dim)' }}>{m.sample ? 'Paid out · an example' : 'Paid out'}</motion.p>
            <motion.div data-payout-amount-shown data-money="" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }}
              transition={still ? { duration: 0.01 } : { type: 'spring', stiffness: 120, damping: 15, delay: 0.3 }}
              className="mt-3 text-[clamp(56px,9vw,124px)] font-semibold leading-none tracking-tight tabular-nums"
              style={{ color: 'rgb(var(--outcome-win))', textShadow: '0 0 44px rgb(var(--outcome-win) / 0.35)' }}>
              <Count key={`${m.date}-${m.received}-${m.nth}`} to={m.received} still={still} />
            </motion.div>
            <motion.p {...rise(3)} className="mt-5 text-[15px]" style={{ color: 'var(--text-dim)' }}>
              {m.account} · {new Date(`${m.date}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}
              {m.gross != null && <span data-money=""> · {usd(m.gross)} before the split</span>}
            </motion.p>
            <motion.div {...rise(5)} className={`mx-auto mt-[5vh] grid w-fit max-w-full rounded-[calc(24px*var(--rk))] ${liquid ? '' : 'glass'}`} data-payout-pane={liquid ? '' : undefined} data-liquid={liquid ? '18,1.6' : undefined} data-payout-facts
              style={{ gridTemplateColumns: `repeat(${facts.length}, minmax(0, 1fr))` }}>
              {facts.map(([v, l], i) => (
                <div key={l} className="px-7 py-4" style={{ borderLeft: i ? '1px solid var(--glass-stroke)' : undefined }}>
                  <div className="text-[clamp(18px,2vw,24px)] font-semibold tabular-nums" data-money={i ? '' : undefined}>{v}</div>
                  <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--text-dim)' }}>{l}</div>
                </div>
              ))}
            </motion.div>
            <motion.div {...rise(8)} className="mt-[5vh] flex justify-center">
              <button type="button" autoFocus onClick={close} data-payout-close className="bar-ctl" data-bar="primary">Back to work</button>
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
