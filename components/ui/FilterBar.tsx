'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { DropReveal } from '@/components/ui/Motion';
import { press, spring, springSnappy } from '@/lib/motion';
import { BarInner, barAttrs } from './BarButton';

/*
  One way to filter, on every page that filters (Dashboard, Stats): a "Filters" chip in the header that
  opens a panel of rows — a label beside its taps, never a dropdown — with Clear at the foot; and, while
  the panel is closed, what is filtered as tokens under the header, each removable on its own.
*/

/** The chip in the header: "Filters · 2 ▾". */
export function FilterChip({ open, count, onClick, title = 'Filter what this page shows' }: { open: boolean; count: number; onClick: () => void; title?: string }) {
  const on = open || count > 0;
  return (
    <motion.button type="button" onClick={onClick} title={title} whileTap={press} transition={spring} data-filter-chip={count} aria-expanded={open}
      {...barAttrs('menu', on)}>
      <BarInner kind="menu">Filters{count ? ` · ${count}` : ''}</BarInner>
    </motion.button>
  );
}

/** The panel: rows of taps, and Clear when anything is filtered. */
export function FilterPanel({ open, onClear, count, children, className = '', beside }: { open: boolean; onClear?: () => void; count: number; children: React.ReactNode; className?: string;
  /** Another panel of the same header (Home's Cards): one box holds both, always as tall as the taller, showing one at a time. */
  beside?: { open: boolean; node: React.ReactNode } }) {
  const other = Boolean(beside?.open);
  const filters = (
    <div className={`grid content-start gap-x-6 gap-y-2.5 px-4 py-3 sm:grid-cols-[auto_1fr] ${className}`}>
      {children}
      {onClear && (
        <div className="flex items-center justify-between gap-3 border-t pt-2 sm:col-span-2" style={{ borderColor: 'var(--glass-stroke)' }}>
          <span className="text-[11px]" style={{ color: 'var(--text-faint)' }}>{count ? `${count} filter${count === 1 ? '' : 's'} on` : 'Showing everything'}</span>
          {count > 0 && <button type="button" onClick={onClear} className="text-[11.5px] font-medium underline-offset-2 hover:underline" style={{ color: 'rgb(var(--accent))' }} data-filter-clear>Clear filters</button>}
        </div>
      )}
    </div>
  );
  return (
    // Opens out of the Filters chip, as every menu (DropReveal).
    <DropReveal open={open || other} card="mb-3 rounded-[calc(18px*var(--rk))]" data-filter-panel={other ? undefined : ''} data-dash-arrange={other ? '' : undefined}>
      {beside ? (
        <div className="grid">
          <Half on={!other}>{filters}</Half>
          <Half on={other}><div className="px-4 py-3">{beside.node}</div></Half>
        </div>
      ) : filters}
    </DropReveal>
  );
}

/** One of two panels in the same place: the one not shown still holds its height, out of sight and out of reach. */
function Half({ on, children }: { on: boolean; children: React.ReactNode }) {
  return (
    <div inert={!on} aria-hidden={!on} className="min-w-0 transition-[opacity,visibility] duration-200 [grid-area:1/1]" style={{ opacity: on ? 1 : 0, visibility: on ? 'visible' : 'hidden' }}>
      {children}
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
