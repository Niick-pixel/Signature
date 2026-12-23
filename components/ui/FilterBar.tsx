'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { press, spring, springSnappy } from '@/lib/motion';

/*
  One way to filter: rows of taps — a label beside its choices, never a dropdown — with Clear at the foot, in the
  title bar's Accounts menu; and on the page what is filtered as tokens, each removable on its own.
*/

/** The rows, and Clear when anything is filtered. */
export function FilterRows({ onClear, count, children }: { onClear: () => void; count: number; children: React.ReactNode }) {
  return (
    <div className="grid content-start gap-x-4 gap-y-2.5 px-4 py-3 sm:grid-cols-[auto_1fr]">
      {children}
      <div className="flex items-center justify-between gap-3 border-t pt-2 sm:col-span-2" style={{ borderColor: 'var(--glass-stroke)' }}>
        <span className="text-[11px]" style={{ color: 'var(--text-faint)' }}>{count ? `${count} filter${count === 1 ? '' : 's'} on` : 'Showing everything'}</span>
        {count > 0 && <button type="button" onClick={onClear} className="text-[11.5px] font-medium underline-offset-2 hover:underline" style={{ color: 'rgb(var(--accent))' }} data-filter-clear>Clear filters</button>}
      </div>
    </div>
  );
}

/** One question: its label beside its taps. */
export function FilterRow({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <>
      <span className="pt-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em]" style={{ color: 'var(--text-faint)' }} title={hint}>{label}</span>
      {/* A groove the picks float in, as every choice row (Liquid glass: globals.css, grooves). */}
      <div className="flex w-fit max-w-full flex-wrap items-center gap-1 rounded-[calc(16px*var(--rk))] p-1" data-track data-filter-row={label}>{children}</div>
    </>
  );
}

/** One tap: a tinted pill when on, as everywhere else in the app. */
export function FilterPill({ on, onClick, title, disabled, dim = false, children }: { on: boolean; onClick: () => void; title?: string; disabled?: boolean;
  /** Offered but empty for now (an account with no trades yet): still pickable, quieter. */
  dim?: boolean; children: React.ReactNode }) {
  return (
    <motion.button type="button" onClick={onClick} title={title} disabled={disabled} aria-pressed={on} whileTap={press} transition={springSnappy}
      // Picked, it is a lens tinted with the accent (Liquid glass); not picked, it lies flat in its groove.
      data-liquid={on ? '8' : undefined} data-filter-pill
      className="rounded-full border px-3 py-1 text-[11.5px] font-medium transition-colors hover:border-[rgb(var(--accent)/0.4)] disabled:pointer-events-none disabled:opacity-40"
      style={{
        borderColor: on ? 'rgb(var(--accent) / 0.45)' : 'var(--glass-stroke)',
        background: on ? 'rgb(var(--accent) / 0.14)' : 'transparent',
        color: on ? 'rgb(var(--accent))' : dim ? 'var(--text-faint)' : 'var(--text-dim)',
        borderStyle: dim && !on ? 'dashed' : 'solid',
        boxShadow: on ? 'inset 0 0 0 1px rgb(var(--accent) / 0.2)' : 'none',
        ['--lg-tint' as string]: on ? 'rgb(var(--accent) / 0.16)' : undefined,
      }}>
      {children}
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
