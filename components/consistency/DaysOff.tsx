'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { Overlay } from '@/components/ui/Overlay';
import { quickBreaks, type Break } from '@/lib/daysOff';

const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
export const spanOf = (b: Break) => (b.from === b.to ? fmt(b.from) : `${fmt(b.from)} – ${fmt(b.to)}`);

/** Consistency → Streak: the days you take off, which the streaks skip (lib/daysOff). */
export function DaysOff({ today, breaks, onChange }: { today: string; breaks: Break[]; onChange: (b: Break[]) => void }) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = async (next: Break[]) => {
    setError(null);
    const r = await fetch('/api/consistency/off', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ breaks: next }) }).catch(() => null);
    const j = await r?.json().catch(() => null) as { breaks?: Break[]; error?: string } | null;
    if (!r?.ok || !j?.breaks) { setError(j?.error ?? 'Not saved.'); return false; }
    onChange(j.breaks);
    return true;
  };
  const add = async (b: Break) => {
    if (breaks.some((x) => x.from <= b.from && x.to >= b.to)) { setError('Those days are already off.'); return; }
    if (await save([...breaks, b])) setName('');
  };
  const ahead = breaks.filter((b) => b.to >= today);
  return (
    <div className="mt-3">
      <button type="button" className="bar-ctl" data-bar="action" onClick={() => setOpen(true)} data-days-off-open>
        Days off{ahead.length ? ` · ${ahead[0].from <= today ? `until ${fmt(ahead[0].to)}` : spanOf(ahead[0])}` : ''}
      </button>
      <Overlay open={open} onClose={() => setOpen(false)} className="w-[min(46rem,calc(100vw-2rem))] rounded-[calc(24px*var(--rk))] p-6">
        <div data-days-off>
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-[18px] font-semibold tracking-tight">Days off</h2>
              <p className="mt-1 text-[12.5px]" style={{ color: 'var(--text-dim)' }}>Your streaks skip these days: they add nothing and break nothing. A day you trade counts as usual, even inside a break.</p>
            </div>
            <Button onClick={() => setOpen(false)}>Done</Button>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {quickBreaks(today).map((b) => (
              <Button key={b.name} onClick={() => void add(b)} data-days-off-quick={b.name}>{b.name === 'Day off' ? 'Today' : `${b.name} (${spanOf(b)})`}</Button>
            ))}
          </div>
          <form className="mt-4 grid items-end gap-3 sm:grid-cols-[1fr_1fr_1.3fr_auto]" onSubmit={(e) => { e.preventDefault(); void add({ from, to, name: name.trim() || 'Day off' }); }}>
            <Field label="First day"><Input type="date" required value={from} onChange={(e) => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); }} data-days-off-from /></Field>
            <Field label="Last day"><Input type="date" required min={from} value={to} onChange={(e) => setTo(e.target.value)} data-days-off-to /></Field>
            <Field label="Called"><Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Holiday, travel…" data-days-off-name /></Field>
            <Button type="submit" variant="primary" data-days-off-add>Add</Button>
          </form>
          {error && <p className="mt-2 text-[12px]" role="alert" style={{ color: 'rgb(var(--outcome-loss))' }}>{error}</p>}
          <ul className="mt-4 max-h-[40vh] space-y-1.5 overflow-y-auto text-[13px]">
            {breaks.length === 0 && <li style={{ color: 'var(--text-dim)' }}>None yet. Weekends and market holidays are already skipped.</li>}
            {[...breaks].reverse().map((b, i) => (
              <li key={`${b.from}${b.to}${i}`} className="flex items-center gap-3" data-days-off-row={b.from}>
                <span className="font-medium">{b.name}</span>
                <span className="tabular-nums" style={{ color: 'var(--text-dim)' }}>{spanOf(b)}</span>
                <button type="button" className="ml-auto text-[12px] underline underline-offset-2" style={{ color: 'var(--text-dim)' }}
                  onClick={() => void save(breaks.filter((x) => x !== b))} aria-label={`Remove ${b.name}, ${spanOf(b)}`}>Remove</button>
              </li>
            ))}
          </ul>
        </div>
      </Overlay>
    </div>
  );
}
