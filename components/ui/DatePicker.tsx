'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useGlassDrop } from '@/components/glass/useGlassDrop';
import { localDay } from '@/lib/day';
import { dayAllowed, pickWeeks, readPick, shiftMonth, writePick, type PickKind, type Picked } from '@/lib/datePick';
import { springSnappy } from '@/lib/motion';

/**
 * The app's own calendar in place of the browser's, for every date, date-and-time and time field at once: it is
 * mounted once and opens on whichever field is tapped. The field stays the browser's, so typing in it, its limits
 * and the form it belongs to work as before; a pick is written into it and announced like a typed one.
 */
const FIELDS = 'input[type="date"], input[type="datetime-local"], input[type="time"]';
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = Array.from({ length: 12 }, (_, m) => new Date(2024, m, 1));
const GAP = 6;

const fieldAt = (t: EventTarget | null) => {
  const el = t instanceof Element ? t.closest<HTMLInputElement>(FIELDS) : null;
  return el && !el.disabled && !el.readOnly ? el : null;
};
function write(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

export function DatePicker() {
  const field = useRef<HTMLInputElement | null>(null);
  const [open, setOpen] = useState(false);
  /** Bumped for each field it opens on, so moving from one to the next starts afresh. */
  const [turn, setTurn] = useState(0);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);

  useEffect(() => {
    const show = (el: HTMLInputElement) => { if (field.current !== el) { field.current = el; setTurn((n) => n + 1); } setOpen(true); };
    const click = (e: MouseEvent) => { const el = fieldAt(e.target); if (el) show(el); };
    // The keys the browser's own calendar opens with.
    const key = (e: KeyboardEvent) => {
      const el = fieldAt(e.target);
      if (el && (e.key === 'F4' || e.key === ' ' || (e.altKey && e.key === 'ArrowDown'))) { e.preventDefault(); show(el); }
    };
    document.addEventListener('click', click);
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('click', click); document.removeEventListener('keydown', key, true); };
  }, []);

  if (!ready) return null;
  return createPortal(<Picker key={turn} open={open} field={field} onClose={() => setOpen(false)} />, document.body);
}

function Picker({ open, field, onClose }: { open: boolean; field: { readonly current: HTMLInputElement | null }; onClose: () => void }) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  // Under the field, or over it when there is no room; never past the window's edge. Before the glass: it flies to where this puts it.
  useLayoutEffect(() => {
    if (!el || !open || !field.current) return;
    const r = field.current.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
    const below = r.bottom + GAP + h <= window.innerHeight - 8;
    el.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - w - 8))}px`;
    el.style.top = `${below ? r.bottom + GAP : Math.max(8, r.top - GAP - h)}px`;
  }, [el, open, field]);
  const { attach, liquid, liquidProps, exit } = useGlassDrop(open, { kind: 'menu', from: field });
  const ref = useCallback((n: HTMLDivElement | null) => { setEl(n); attach(n); }, [attach]);

  // A press in it is not a press outside the window or menu its field is in, and the field keeps the focus.
  useEffect(() => {
    if (!el) return;
    const stay = (e: Event) => { e.stopPropagation(); if (e.type === 'mousedown') e.preventDefault(); };
    el.addEventListener('pointerdown', stay); el.addEventListener('mousedown', stay);
    return () => { el.removeEventListener('pointerdown', stay); el.removeEventListener('mousedown', stay); };
  }, [el]);

  useEffect(() => {
    if (!open) return;
    const inside = (t: EventTarget | null) => t instanceof Node && (el?.contains(t) || field.current?.contains(t));
    const away = (e: Event) => { if (!inside(e.target)) onClose(); };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
      if (e.key === 'Enter' || e.key === 'Tab') onClose();
      // Typing the date: the calendar has nothing more to offer, and must not keep the next Escape for itself.
      if (field.current?.contains(e.target as Node) && /^([0-9]|Backspace|Delete)$/.test(e.key)) onClose();
    };
    const scroll = (e: Event) => { if (!inside(e.target)) onClose(); };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('focusin', away);
    document.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', onClose);
    window.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', away, true); document.removeEventListener('focusin', away);
      document.removeEventListener('scroll', scroll, true); window.removeEventListener('resize', onClose); window.removeEventListener('keydown', key, true);
    };
  }, [open, el, field, onClose]);

  return (
    <AnimatePresence>
      {open && field.current && (
        <motion.div ref={ref} role="dialog" aria-label={field.current.type === 'time' ? 'Choose a time' : 'Choose a date'} data-date-picker {...liquidProps}
          initial={liquid ? false : { opacity: 0, scale: 0.95, y: -6 }} animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={liquid ? exit : { opacity: 0, scale: 0.97, y: -4, transition: { duration: 0.12 } }} transition={springSnappy}
          className="glass fixed z-[140] rounded-[calc(18px*var(--rk))]" style={{ background: 'var(--bg-raised)', color: 'var(--text)' }}>
          <Body field={field.current} onClose={onClose} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Body({ field, onClose }: { field: HTMLInputElement; onClose: () => void }) {
  const kind = field.type as PickKind;
  const today = localDay();
  const [value, setValue] = useState(field.value);
  const at = readPick(kind, value);
  const [view, setView] = useState(() => { const d = at.day ?? today; return { year: Number(d.slice(0, 4)), month: Number(d.slice(5, 7)) - 1 }; });
  const [months, setMonths] = useState(false);
  // Typed in the field while it is open: the calendar follows.
  useEffect(() => {
    const sync = () => {
      setValue(field.value);
      const d = readPick(field.type as PickKind, field.value).day;
      if (d && Number(d.slice(0, 4)) > 1900) setView({ year: Number(d.slice(0, 4)), month: Number(d.slice(5, 7)) - 1 });
    };
    field.addEventListener('input', sync);
    return () => field.removeEventListener('input', sync);
  }, [field]);

  const pick = (p: Partial<Picked>, done: boolean) => { write(field, writePick(kind, { ...at, ...p })); if (done) onClose(); };
  const quiet = { color: 'var(--text-dim)' };
  const cell = 'grid place-items-center rounded-[calc(10px*var(--rk))] text-[12.5px] tabular-nums outline-none transition-colors hover:bg-[var(--glass-fill-strong)] focus-visible:ring-2 focus-visible:ring-[rgb(var(--accent)/0.6)] disabled:pointer-events-none disabled:opacity-35';
  const chosen = { background: 'rgb(var(--accent))', color: 'var(--on-accent)', fontWeight: 700 };
  const arrow = (d: 'back' | 'on') => (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d === 'back' ? 'M7.5 2.5 4 6l3.5 3.5' : 'M4.5 2.5 8 6 4.5 9.5'} /></svg>
  );

  return (
    <div className="flex">
      {kind !== 'time' && (
        <div className="w-[17.5rem] p-3.5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <button type="button" className={`${cell} size-8`} style={quiet} onClick={() => setView((v) => shiftMonth(v, months ? -12 : -1))} aria-label={months ? 'Year before' : 'Month before'} data-pick-back>{arrow('back')}</button>
            <button type="button" className="rounded-full px-3 py-1 text-[13px] font-semibold hover:bg-[var(--glass-fill-strong)]" onClick={() => setMonths((m) => !m)} aria-expanded={months} data-pick-title>
              {months ? view.year : new Date(view.year, view.month, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
            </button>
            <button type="button" className={`${cell} size-8`} style={quiet} onClick={() => setView((v) => shiftMonth(v, months ? 12 : 1))} aria-label={months ? 'Year after' : 'Month after'} data-pick-on>{arrow('on')}</button>
          </div>
          {months ? (
            <div className="grid h-[15.25rem] grid-cols-3 gap-1.5">
              {MONTHS.map((d, m) => (
                <button key={m} type="button" className={cell} style={m === view.month ? chosen : undefined} onClick={() => { setView({ ...view, month: m }); setMonths(false); }}>
                  {d.toLocaleDateString(undefined, { month: 'short' })}
                </button>
              ))}
            </div>
          ) : (
            <div className="grid h-[15.25rem] grid-cols-7 content-between justify-items-center">
              {DOW.map((d) => <span key={d} className="grid h-6 place-items-center text-[10.5px] font-semibold" style={quiet}>{d}</span>)}
              {pickWeeks(view.year, view.month).map(({ day, inMonth }) => (
                <button key={day} type="button" className={`${cell} size-[2.1rem]`} data-pick-day={day} aria-pressed={day === at.day} aria-current={day === today ? 'date' : undefined}
                  disabled={!dayAllowed(day, field.min, field.max)} onClick={() => pick({ day }, kind === 'date')}
                  aria-label={new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                  style={day === at.day ? chosen : { color: inMonth ? undefined : 'var(--text-dim)', opacity: inMonth ? undefined : 0.6, boxShadow: day === today ? 'inset 0 0 0 1.5px rgb(var(--accent) / 0.7)' : undefined }}>
                  {Number(day.slice(8))}
                </button>
              ))}
            </div>
          )}
          <div className="mt-2.5 flex items-center justify-between border-t pt-2.5 text-[12px] font-semibold" style={{ borderColor: 'var(--glass-stroke)' }}>
            {field.required ? <span /> : <button type="button" className="rounded-full px-2.5 py-1 hover:bg-[var(--glass-fill-strong)]" style={quiet} onClick={() => { write(field, ''); onClose(); }} data-pick-clear>Clear</button>}
            <button type="button" className="rounded-full px-2.5 py-1 hover:bg-[var(--glass-fill-strong)]" disabled={!dayAllowed(today, field.min, field.max)}
              onClick={() => pick({ day: today }, kind === 'date')} data-pick-today>Today</button>
          </div>
        </div>
      )}
      {kind !== 'date' && (
        <div className={`flex w-[15rem] flex-col p-3.5 ${kind === 'time' ? '' : 'border-l'}`} style={{ borderColor: 'var(--glass-stroke)' }} data-pick-time>
          {([['AM', 0], ['PM', 12]] as const).map(([name, from]) => (
            <div key={name} className="mb-2">
              <div className="mb-1 text-[10.5px] font-semibold" style={quiet}>{name}</div>
              <div className="grid grid-cols-6 gap-1">
                {Array.from({ length: 12 }, (_, i) => from + i).map((h) => (
                  <button key={h} type="button" className={`${cell} h-7`} style={h === at.hour ? chosen : undefined} aria-pressed={h === at.hour} data-pick-hour={h} onClick={() => pick({ hour: h, day: at.day ?? today }, false)}>{h % 12 || 12}</button>
                ))}
              </div>
            </div>
          ))}
          <div className="mb-1 text-[10.5px] font-semibold" style={quiet}>Minutes</div>
          <div className="grid grid-cols-6 gap-1">
            {Array.from({ length: 12 }, (_, i) => i * 5).map((m) => (
              <button key={m} type="button" className={`${cell} h-7`} style={m === at.minute ? chosen : undefined} aria-pressed={m === at.minute} data-pick-minute={m} onClick={() => pick({ minute: m, hour: at.hour ?? 9, day: at.day ?? today }, false)}>{String(m).padStart(2, '0')}</button>
            ))}
          </div>
          <div className="mt-auto flex justify-end pt-2.5">
            <button type="button" className="rounded-full px-3 py-1 text-[12px] font-semibold hover:bg-[var(--glass-fill-strong)]" onClick={onClose} data-pick-done>Done</button>
          </div>
        </div>
      )}
    </div>
  );
}
