'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { LensPill } from '@/components/glass/LensPill';
import { press, spring, springSnappy } from '@/lib/motion';

/*
  One way to filter: rows of taps — a label beside its choices, never a dropdown — with Clear at the foot, in the
  title bar's Accounts menu; and on the page what is filtered as tokens, each removable on its own.
*/

/** The rows, and Clear when anything is filtered. */
export function FilterRows({ onClear, count, children }: { onClear: () => void; count: number; children: React.ReactNode }) {
  return (
    <div className="grid content-start gap-x-4 gap-y-2 px-3 pb-2.5 pt-3 sm:grid-cols-[auto_1fr]">
      {children}
      <div className="mt-0.5 flex items-center justify-between gap-3 border-t px-1 pt-2 sm:col-span-2" style={{ borderColor: 'var(--glass-stroke)' }}>
        <span className="text-[11px]" style={{ color: 'var(--text-faint)' }}>{count ? `${count} filter${count === 1 ? '' : 's'} on` : 'Showing everything'}</span>
        {count > 0 && <button type="button" onClick={onClear} className="text-[11.5px] font-medium underline-offset-2 hover:underline" style={{ color: 'rgb(var(--accent))' }} data-filter-clear>Clear filters</button>}
      </div>
    </div>
  );
}

/** One question: its label beside its taps, on one line. As wide as every other row, so the grooves line up; only a long list of accounts goes on to a second. */
export function FilterRow({ label, hint, also, children }: { label: string; hint?: string; /** A second, short question on the same line. */ also?: React.ReactNode; children: React.ReactNode }) {
  return (
    <>
      <span className="flex h-9 items-center self-start pl-1 text-[10.5px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }} title={hint}>{label}</span>
      {/* A groove the picks float in, as every choice row (Liquid glass: globals.css, grooves). */}
      <div className="flex min-w-0 items-center gap-4">
        <div className="flex min-w-0 flex-auto flex-wrap items-center gap-1 rounded-[calc(18px*var(--rk))] p-1" data-track data-filter-row={label}>{children}</div>
        {also}
      </div>
    </>
  );
}

/** One tap: a tinted pill when on, as everywhere else in the app. */
export function FilterPill({ on, onClick, title, disabled, dim = false, slide, children }: { /** One choice of a row: the pill slides here from the one before. */ slide?: string; on: boolean; onClick: () => void; title?: string; disabled?: boolean;
  /** Offered but empty for now (an account with no trades yet): still pickable, quieter. */
  dim?: boolean; children: React.ReactNode }) {
  return (
    <motion.button type="button" onClick={onClick} title={title} disabled={disabled} aria-pressed={on} whileTap={press} transition={springSnappy}
      data-filter-pill
      className="relative inline-flex h-7 flex-auto items-center justify-center whitespace-nowrap rounded-full border px-3 text-[11.5px] font-medium transition-colors hover:border-[rgb(var(--accent)/0.4)] disabled:pointer-events-none disabled:opacity-40"
      style={{
        borderColor: on ? 'transparent' : 'var(--glass-stroke)', background: 'transparent',
        color: on ? 'var(--text)' : 'var(--text-dim)', fontWeight: on ? 600 : undefined, borderStyle: dim && !on ? 'dashed' : 'solid',
      }}>
      {/* Picked, it is a pill of glass: sliding over in a row of one choice, growing in place where several can be on. */}
      {on && slide && <LensPill id={slide} drawn="window" className="-inset-px rounded-full" transition={springSnappy} />}
      {!slide && (
        <AnimatePresence initial={false}>
          {on && <motion.span key="on" aria-hidden data-pill="window" className="absolute -inset-px rounded-full" initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }} transition={springSnappy} />}
        </AnimatePresence>
      )}
      <span className="relative">{children}</span>
    </motion.button>
  );
}

/** What is filtered, while the panel is closed: one token each, × lets it go. */
export function ActiveFilters({ items, open }: { items: Array<{ id: string; label: string; onRemove: () => void }>; open: boolean }) {
  return (
    <AnimatePresence initial={false}>
      {!open && items.length > 0 && (
        <motion.div key="active" className="mb-2 flex flex-wrap items-center gap-1.5 text-[11px]" data-active-filters={items.length}
          initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }} transition={spring}>
          <span style={{ color: 'var(--text-faint)' }}>Filtered:</span>
          <AnimatePresence initial={false}>
            {items.map((it) => (
              <motion.button key={it.id} type="button" onClick={it.onRemove} title={`Remove: ${it.label}`} layout data-active-filter={it.id}
                initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.1 } }} transition={springSnappy}
                className="flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-medium"
                style={{ borderColor: 'rgb(var(--accent) / 0.35)', background: 'rgb(var(--accent) / 0.08)', color: 'rgb(var(--accent))' }}>
                {it.label}<span aria-hidden className="opacity-70">×</span>
              </motion.button>
            ))}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
