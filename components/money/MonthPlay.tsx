'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BarInner, barAttrs } from '@/components/ui/BarButton';
import { CountUp } from '@/components/ui/CountUp';
import { press, spring, springSnappy } from '@/lib/motion';

const usd = (v: number) => `${v < 0 ? '−' : '+'}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const r1 = (v: number) => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(1)}R`;

/** Puts the month back: no square dimmed, none marked lit. */
function settle(grid: HTMLElement | null) {
  if (!grid) return;
  grid.removeAttribute('data-playing');
  grid.querySelectorAll('[data-lit]').forEach((e) => e.removeAttribute('data-lit'));
}

/**
 * Play the month: the squares go dim, then light up one traded day after another in order while the month's
 * running total counts beside the button — the month as it was lived, not as a finished sheet. Each week's total
 * lights once its row is done. Reads the calendar on screen (components/money/Calendar's data-cal-* marks), so it
 * plays exactly what the filter shows. Esc or Stop puts the month back.
 */
export function MonthPlay() {
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState<{ text: string; value: number; day: string } | null>(null);
  const timers = useRef<number[]>([]);

  const clear = () => { timers.current.forEach((t) => window.clearTimeout(t)); timers.current = []; };
  const stop = useCallback(() => {
    clear();
    settle(document.querySelector<HTMLElement>('[data-cal-grid]'));
    setPlaying(false);
    timers.current.push(window.setTimeout(() => setNow(null), 2600));
  }, []);

  useEffect(() => () => { clear(); settle(document.querySelector<HTMLElement>('[data-cal-grid]')); }, []);
  useEffect(() => {
    if (!playing) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); stop(); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [playing, stop]);

  const play = () => {
    const grid = document.querySelector<HTMLElement>('[data-cal-grid]');
    if (!grid) return;
    clear();
    const kids = [...grid.children] as HTMLElement[];
    const days = kids.filter((e) => e.dataset.calDay).sort((a, b) => a.dataset.calDay!.localeCompare(b.dataset.calDay!));
    if (!days.length) return;
    const money = days.every((e) => e.dataset.calPnl !== undefined);
    const valueOf = (e: HTMLElement) => Number(money ? e.dataset.calPnl : e.dataset.calR) || 0;
    const fmt = money ? usd : r1;
    // Seven days and the week's total per row.
    const rowOf = (e: HTMLElement) => Math.floor(kids.indexOf(e) / 8);
    const weekEl = (row: number) => grid.querySelector<HTMLElement>(`[data-cal-week="${row}"]`);
    const label = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

    if (document.documentElement.dataset.reduceMotion === 'true') {
      const total = days.reduce((a, e) => a + valueOf(e), 0);
      setNow({ text: fmt(total), value: total, day: label(days[days.length - 1].dataset.calDay!) });
      timers.current.push(window.setTimeout(() => setNow(null), 3200));
      return;
    }

    settle(grid);
    grid.dataset.playing = '';
    setPlaying(true);
    setNow({ text: fmt(0), value: 0, day: 'Starting' });
    // About eight seconds for a full month, never so quick a day can't be seen.
    const per = Math.max(150, Math.min(420, 8000 / days.length));
    let run = 0;
    days.forEach((e, i) => {
      timers.current.push(window.setTimeout(() => {
        e.dataset.lit = '';
        run += valueOf(e);
        setNow({ text: fmt(run), value: run, day: label(e.dataset.calDay!) });
        const row = rowOf(e);
        if (!days.slice(i + 1).some((n) => rowOf(n) === row)) { const w = weekEl(row); if (w) w.dataset.lit = ''; }
      }, 450 + i * per));
    });
    timers.current.push(window.setTimeout(() => {
      grid.querySelectorAll<HTMLElement>('[data-cal-week]').forEach((w) => { w.dataset.lit = ''; });
      timers.current.push(window.setTimeout(() => {
        settle(grid);
        setPlaying(false);
        timers.current.push(window.setTimeout(() => setNow(null), 3200));
      }, 900));
    }, 450 + days.length * per + 300));
  };

  return (
    <div className="relative flex items-center" data-month-play>
      <motion.button type="button" whileTap={press} whileHover={{ y: -1 }} transition={spring}
        onClick={() => (playing ? stop() : play())} title={playing ? 'Stop (Esc)' : 'Replay the month day by day, its total counting as it goes'}
        aria-pressed={playing} data-month-play-button {...barAttrs('action', playing)}>
        <BarInner kind="action">
          <span className="inline-flex items-center gap-1.5">
            {playing
              ? <svg width="9" height="9" viewBox="0 0 10 10" aria-hidden><rect x="1.5" y="1.5" width="7" height="7" rx="1.5" fill="currentColor" /></svg>
              : <svg width="9" height="9" viewBox="0 0 10 10" aria-hidden><path d="M2.5 1.5v7l6-3.5z" fill="currentColor" /></svg>}
            {playing ? 'Stop' : 'Play'}
          </span>
        </BarInner>
      </motion.button>
      <AnimatePresence>
        {now && (
          <motion.span key="total" initial={{ opacity: 0, y: -6, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4 }} transition={springSnappy}
            // Floats under the button, over the weekday names, so the bar never reflows while the month plays.
            className="glass absolute left-0 top-full z-20 mt-1.5 inline-flex items-baseline gap-2 whitespace-nowrap rounded-full px-3 py-1 text-[12px] shadow-lg" data-month-play-total>
            <span style={{ color: 'var(--text-faint)' }}>{now.day}</span>
            <span className="font-semibold tabular-nums" style={{ color: now.value > 0 ? 'rgb(var(--outcome-win))' : now.value < 0 ? 'rgb(var(--outcome-loss))' : 'var(--text-dim)' }} data-money="">
              <CountUp text={now.text} duration={300} />
            </span>
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}
