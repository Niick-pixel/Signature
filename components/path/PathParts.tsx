'use client';
/**
 * The pieces of the Path that came with several paths (056): the row of paths, the picker for a new one,
 * the rows a number and a checklist are kept on, a step's date, and marking a step done by hand.
 */
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Overlay } from '@/components/ui/Overlay';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { Reveal } from '@/components/ui/Motion';
import { useConfirm } from '@/components/ui/Confirm';
import { dueText, daysUntil, withUnit, type PathMeta, type StepView } from '@/lib/path';
import { PATH_TEMPLATES, type TemplateId } from '@/lib/pathTemplates';
import { localDay } from '@/lib/day';

export interface PathTab { meta: PathMeta; progress: number; done: number; total: number }

const json = (body: unknown) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const goTo = (router: ReturnType<typeof useRouter>, id: string) => router.push(`/path?p=${encodeURIComponent(id)}`);

/** Every path as a tab with how far along it is, and "+ New path". */
export function PathTabs({ tabs, current, onNew }: { tabs: PathTab[]; current: string; onNew: () => void }) {
  const router = useRouter();
  return (
    <nav className="mt-3 flex flex-wrap items-center gap-2" data-path-tabs aria-label="Paths">
      {tabs.map((t) => {
        const on = t.meta.id === current;
        return (
          <button key={t.meta.id} type="button" data-path-tab={t.meta.id} aria-current={on ? 'page' : undefined}
            onClick={() => { if (!on) goTo(router, t.meta.id); }}
            className="glass lg-card group relative flex min-w-[9.5rem] flex-col gap-1.5 overflow-hidden rounded-[calc(16px*var(--rk))] px-3.5 py-2 text-left transition-transform active:scale-[0.98]"
            style={on ? { borderColor: 'rgb(var(--accent) / 0.55)', boxShadow: '0 0 0 1px rgb(var(--accent) / 0.25)' } : undefined}>
            <span className="flex items-center gap-1.5 text-[12.5px] font-medium" style={{ color: on ? 'var(--text)' : 'var(--text-dim)' }}>
              <span className="truncate">{t.meta.name}</span>
              {t.meta.is_primary && <span className="rounded-full px-1.5 text-[9.5px] font-semibold uppercase tracking-[0.06em]"
                style={{ color: 'rgb(var(--accent))', background: 'rgb(var(--accent) / 0.12)' }} title="The banner follows this path">Main</span>}
            </span>
            <span className="flex items-center gap-2">
              <span className="h-1 flex-1 overflow-hidden rounded-full" style={{ background: 'var(--glass-fill-strong)' }}>
                <span className="block h-full rounded-full" style={{ width: `${Math.round(t.progress * 100)}%`, background: 'rgb(var(--accent))', transition: 'width 600ms var(--ease-out-soft)' }} />
              </span>
              <span className="text-[10.5px] tabular-nums" style={{ color: 'var(--text-faint)' }}>{t.done}/{t.total}</span>
            </span>
          </button>
        );
      })}
      <button type="button" onClick={onNew} data-path-new
        className="glass lg-card self-stretch rounded-[calc(16px*var(--rk))] px-4 py-3 text-[12px] font-semibold transition-transform active:scale-[0.98]"
        style={{ color: 'var(--text)' }}>+ New path</button>
    </nav>
  );
}

/** What the path is for, the date it aims at, how far along it is — and what can be done to the path itself. */
export function PathInfo({ meta, progress, onEdit }: { meta: PathMeta; progress: number; onEdit: () => void }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [error, setError] = useState<string | null>(null);
  const today = localDay();
  const act = async (body: Record<string, unknown>) => {
    setError(null);
    const res = await fetch('/api/path/paths', json(body));
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { setError(out.error ?? 'Could not do that.'); return null; }
    return out;
  };
  return (
    <section className="glass lg-card flex flex-wrap items-center gap-x-6 gap-y-3 rounded-[calc(22px*var(--rk))] px-5 py-4" data-path-info>
      <div className="min-w-[14rem] flex-1">
        {meta.why ? <p className="max-w-[48rem] text-[12.5px] leading-snug" style={{ color: 'var(--text-dim)' }}>{meta.why}</p>
          : <button type="button" className="text-[12px]" style={{ color: 'var(--text-faint)' }} onClick={onEdit}>Why this path? Add a line in Edit.</button>}
        <div className="mt-2 flex items-center gap-3">
          <div className="h-1.5 w-full max-w-[22rem] overflow-hidden rounded-full" style={{ background: 'var(--glass-fill-strong)' }}>
            <div className="h-full rounded-full" style={{ width: `${Math.round(progress * 100)}%`, background: 'rgb(var(--accent))', transition: 'width 700ms var(--ease-out-soft)' }} />
          </div>
          <span className="text-[11.5px] tabular-nums" style={{ color: 'var(--text-faint)' }} data-path-percent>{Math.round(progress * 100)}%</span>
          <span className="text-[11px]" style={{ color: 'var(--text-faint)' }}>{meta.mode === 'free' ? 'Any order' : 'In order'}</span>
        </div>
      </div>
      {meta.target_date && (
        <div className="text-right" data-path-target>
          <div className="text-[20px] font-semibold tabular-nums">{Math.max(0, daysUntil(meta.target_date, today))}</div>
          <div className="text-[11px]" style={{ color: 'var(--text-faint)' }}>
            {daysUntil(meta.target_date, today) >= 0 ? 'days to' : 'days past'} {new Date(`${meta.target_date}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-3 text-[11.5px]">
        {!meta.is_primary && (
          <button type="button" data-path-make-main style={{ color: 'rgb(var(--accent))' }}
            onClick={async () => { if (await act({ action: 'primary', id: meta.id })) router.refresh(); }}
            title="The banner, the morning check-in and the trade form follow the main path">Make main</button>
        )}
        <button type="button" data-path-duplicate style={{ color: 'var(--text-dim)' }}
          onClick={async () => { const out = await act({ action: 'create', from: meta.id }); if (out?.path) goTo(router, out.path.id); }}>Duplicate</button>
        {!meta.is_primary && (
          <button type="button" data-path-delete style={{ color: 'rgb(var(--outcome-loss))' }}
            onClick={async () => {
              const ok = await confirm({ title: `Delete “${meta.name}”?`, body: 'Its steps and their progress go with it. Promises it held are released; the record of any broken stays.', action: 'Delete path' });
              if (ok && await act({ action: 'delete', id: meta.id })) router.push('/path');
            }}>Delete</button>
        )}
      </div>
      {error && <p className="w-full text-[11.5px]" style={{ color: 'rgb(var(--outcome-loss))' }}>{error}</p>}
    </section>
  );
}

/** Pick how to start a new path: a template, or a copy of this one. */
export function NewPathSheet({ open, onClose, current }: { open: boolean; onClose: () => void; current: PathMeta }) {
  const router = useRouter();
  const [pick, setPick] = useState<TemplateId | 'copy'>('life_goal');
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const placeholder = pick === 'copy' ? `${current.name} (copy)` : PATH_TEMPLATES.find((t) => t.id === pick)?.name ?? 'New path';

  async function create() {
    setBusy(true); setError(null);
    const body = { action: 'create', name: name.trim() || undefined, target_date: target || undefined, ...(pick === 'copy' ? { from: current.id } : { template: pick }) };
    const res = await fetch('/api/path/paths', json(body));
    setBusy(false);
    const out = await res.json().catch(() => ({}));
    if (!res.ok || !out.path) { setError(out.error ?? 'Could not create it.'); return; }
    setName(''); setTarget(''); onClose();
    router.push(`/path?p=${encodeURIComponent(out.path.id)}&edit=1`);
  }

  const card = (id: TemplateId | 'copy', title: string, blurb: string, mode: string) => (
    <button key={id} type="button" data-path-template={id} onClick={() => setPick(id)}
      className="rounded-[calc(16px*var(--rk))] border px-4 py-3 text-left transition-colors"
      style={pick === id ? { borderColor: 'rgb(var(--accent) / 0.6)', background: 'rgb(var(--accent) / 0.08)' } : { borderColor: 'var(--glass-stroke)' }}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13px] font-medium">{title}</span>
        <span className="text-[10px] uppercase tracking-[0.06em]" style={{ color: 'var(--text-faint)' }}>{mode}</span>
      </div>
      <div className="mt-1 text-[11.5px] leading-snug" style={{ color: 'var(--text-dim)' }}>{blurb}</div>
    </button>
  );

  return (
    <Overlay open={open} onClose={onClose} className="max-h-[calc(100vh-4rem)] w-[min(44rem,calc(100vw-2rem))] overflow-y-auto rounded-[calc(26px*var(--rk))] p-6"
      scrim={{ opacity: 0.5 }} surface="color-mix(in srgb, var(--bg-raised) 97%, transparent)">
      <div className="space-y-4" data-path-new-sheet>
        <div>
          <h2 className="text-[17px] font-semibold tracking-tight">A new path</h2>
          <p className="mt-1 text-[12.5px]" style={{ color: 'var(--text-dim)' }}>
            For anything with steps: a setup to master, a habit, a challenge, or a goal that lives outside the app. Start from one of these and change everything after.
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {PATH_TEMPLATES.map((t) => card(t.id, t.name, t.blurb, t.mode === 'free' ? 'any order' : 'in order'))}
          {card('copy', `Copy “${current.name}”`, 'The same steps and promises, none of the progress.', current.mode === 'free' ? 'any order' : 'in order')}
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <label className="block text-[11px] font-medium uppercase tracking-[0.06em]" style={{ color: 'var(--text-faint)' }}>
            Name
            <Input className="mt-1.5" value={name} onChange={(e) => setName(e.target.value)} placeholder={placeholder} data-path-new-name />
          </label>
          <label className="block text-[11px] font-medium uppercase tracking-[0.06em]" style={{ color: 'var(--text-faint)' }}>
            Aim for (optional)
            <Input className="mt-1.5" type="date" value={target} onChange={(e) => setTarget(e.target.value)} data-path-new-date />
          </label>
        </div>
        {error && <p className="text-[12px]" style={{ color: 'rgb(var(--outcome-loss))' }}>{error}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => void create()} disabled={busy} data-path-new-create>{busy ? 'Creating…' : 'Create path'}</Button>
        </div>
      </div>
    </Overlay>
  );
}

/** A step's date: where it stands, never a warning. */
export function DueChip({ step }: { step: StepView }) {
  if (!step.due_on || step.status === 'done') return null;
  const d = daysUntil(step.due_on, localDay());
  return (
    <span data-path-due className="rounded-full border px-2 py-0.5 text-[10.5px] tabular-nums"
      title={new Date(`${step.due_on}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
      style={d < 0 ? { borderColor: 'rgb(var(--accent) / 0.45)', color: 'rgb(var(--accent))' } : { borderColor: 'var(--glass-stroke)', color: 'var(--text-faint)' }}>
      {dueText(step.due_on, localDay())}
    </span>
  );
}

async function progress(body: Record<string, unknown>): Promise<string | null> {
  const res = await fetch('/api/path/progress', json(body));
  if (res.ok) return null;
  return (await res.json().catch(() => ({}))).error ?? 'Could not save.';
}

/** A number kept by hand: −/+ by its step, or set it outright, every change logged. */
export function NumberRow({ step, p, onChanged }: { step: StepView; p: StepView['progress'][number]; onChanged: () => void }) {
  const c = p.criterion;
  const state = step.manual_state[c.id];
  const last = state?.log?.[state.log.length - 1];
  const prev = state?.log && state.log.length > 1 ? state.log[state.log.length - 2].value : c.start ?? 0;
  const [setting, setSetting] = useState(false);
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const by = c.step ?? 1;
  const send = async (body: Record<string, unknown>) => {
    setBusy(true); setError(null);
    const e = await progress({ step_id: step.id, criterion_id: c.id, ...body });
    setBusy(false);
    if (e) { setError(e); return; }
    setSetting(false); setValue(''); setNote(''); onChanged();
  };
  const pill = 'grid h-6 min-w-6 place-items-center rounded-full border px-2 text-[11.5px] font-medium tabular-nums disabled:opacity-40';
  return (
    <div data-path-criterion={p.met ? 'met' : 'open'} data-path-number={c.id} className="text-[12.5px]">
      <div className="flex items-center justify-between gap-3">
        <span style={{ color: p.met ? 'var(--text)' : 'var(--text-dim)' }}>{p.met ? '✓ ' : ''}{c.label}</span>
        <span className="flex shrink-0 items-center gap-1.5">
          <button type="button" className={pill} style={{ borderColor: 'var(--glass-stroke)' }} disabled={busy} data-path-minus
            onClick={() => void send({ delta: -by })} aria-label={`Minus ${withUnit(by, c.unit)}`}>−</button>
          <span className="tabular-nums font-medium" style={{ color: p.met ? 'rgb(var(--outcome-win))' : 'var(--text)' }} data-path-value>{p.display}</span>
          <button type="button" className={pill} style={{ borderColor: 'rgb(var(--accent) / 0.5)', color: 'rgb(var(--accent))' }} disabled={busy} data-path-plus
            onClick={() => void send({ delta: by })} aria-label={`Plus ${withUnit(by, c.unit)}`}>+</button>
          <button type="button" className="text-[11px]" style={{ color: 'var(--text-faint)' }} onClick={() => setSetting((s) => !s)} data-path-set>{setting ? 'Cancel' : 'Set'}</button>
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full" style={{ background: 'var(--glass-fill-strong)' }}>
        <div className="h-full rounded-full" style={{ width: `${Math.round((p.fraction ?? 0) * 100)}%`, background: p.met ? 'rgb(var(--outcome-win))' : 'rgb(var(--accent))', transition: 'width 600ms var(--ease-out-soft)' }} />
      </div>
      {last && (
        <div className="mt-1 text-[11px] tabular-nums" style={{ color: 'var(--text-faint)' }}>
          Last: {last.value - prev >= 0 ? '+' : '−'}{withUnit(Math.abs(last.value - prev), c.unit)} · {new Date(last.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}{last.note ? ` · “${last.note}”` : ''}
        </div>
      )}
      <Reveal open={setting}>
        <form className="mt-2 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (value.trim()) void send({ value: Number(value), note }); }}>
          <Input className="w-32" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.-]/g, ''))} placeholder={`Now (${c.unit || 'value'})`} data-path-set-value />
          <Input className="min-w-[10rem] flex-1" value={note} onChange={(e) => setNote(e.target.value)} placeholder="A note (optional)" />
          <Button variant="primary" type="submit" disabled={busy || !value.trim()} data-path-set-save>Save</Button>
        </form>
      </Reveal>
      {error && <p className="mt-1 text-[11.5px]" style={{ color: 'rgb(var(--outcome-loss))' }}>{error}</p>}
    </div>
  );
}

/** A checklist: each thing ticked on its own. */
export function ChecklistRow({ step, p, onChanged }: { step: StepView; p: StepView['progress'][number]; onChanged: () => void }) {
  const c = p.criterion;
  const checked = new Set(step.manual_state[c.id]?.checked ?? []);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <div data-path-criterion={p.met ? 'met' : 'open'} data-path-checklist={c.id} className="text-[12.5px]">
      <div className="flex items-baseline justify-between gap-3">
        <span style={{ color: p.met ? 'var(--text)' : 'var(--text-dim)' }}>{p.met ? '✓ ' : ''}{c.label}</span>
        <span className="shrink-0 tabular-nums font-medium" style={{ color: p.met ? 'rgb(var(--outcome-win))' : 'var(--text)' }}>{p.display}</span>
      </div>
      <ul className="mt-1.5 space-y-1">
        {(c.items ?? []).map((it) => {
          const on = checked.has(it.id);
          return (
            <li key={it.id}>
              <button type="button" disabled={busy != null} data-path-item={it.id} aria-pressed={on}
                onClick={async () => { setBusy(it.id); setError(null); const e = await progress({ step_id: step.id, criterion_id: c.id, item: it.id, checked: !on }); setBusy(null); if (e) setError(e); else onChanged(); }}
                className="flex w-full items-center gap-2 rounded-[calc(10px*var(--rk))] px-1.5 py-1 text-left transition-colors hover:bg-[var(--glass-fill)]">
                <span aria-hidden className="grid size-4 shrink-0 place-items-center rounded-[5px] border text-[10px]"
                  style={on ? { borderColor: 'rgb(var(--accent))', background: 'rgb(var(--accent))', color: 'var(--bg)' } : { borderColor: 'var(--glass-stroke)' }}>{on ? '✓' : ''}</span>
                <span style={{ color: on ? 'var(--text-faint)' : 'var(--text)', textDecoration: on ? 'line-through' : undefined }}>{it.text}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {error && <p className="mt-1 text-[11.5px]" style={{ color: 'rgb(var(--outcome-loss))' }}>{error}</p>}
    </div>
  );
}

/** Mark a step done by hand (my call, with a note if I want one), or reopen a done one. */
export function StepDone({ step, mode, onChanged }: { step: StepView; mode: PathMeta['mode']; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const send = async (done: boolean) => {
    setError(null);
    const res = await fetch('/api/path/step', json({ id: step.id, done, note: note.trim() || undefined }));
    if (!res.ok) { setError((await res.json().catch(() => ({}))).error ?? 'Could not save.'); return; }
    setOpen(false); setNote(''); onChanged();
  };
  if (step.status === 'locked') return null;
  if (step.status === 'done') {
    return (
      <div className="flex flex-wrap items-baseline gap-2 pt-1 text-[11.5px]" data-path-done-row>
        {step.done_note && <span style={{ color: 'var(--text-dim)' }}>“{step.done_note}”</span>}
        <button type="button" data-path-reopen style={{ color: 'var(--text-faint)' }} className="underline-offset-2 hover:underline"
          title={mode === 'free' ? 'Reopen this step' : 'Reopen this step and every step after it'} onClick={() => void send(false)}>Reopen</button>
      </div>
    );
  }
  return (
    <div className="pt-1" data-path-done-row>
      <button type="button" data-path-mark-done className="text-[11.5px] font-medium" style={{ color: 'rgb(var(--accent))' }}
        onClick={() => setOpen((o) => !o)}>{open ? 'Cancel' : step.complete ? 'Mark done' : step.progress.length ? 'Mark done anyway' : 'Mark done'}</button>
      <Reveal open={open}>
        <div className="mt-2 space-y-2">
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} data-path-done-note
            placeholder={step.progress.length && !step.complete ? 'Why it counts as done (optional, kept with the step)' : 'A note (optional)'}
            className="glass w-full resize-none rounded-[calc(12px*var(--rk))] px-3 py-2 text-[12.5px] outline-none" />
          <Button variant="primary" onClick={() => void send(true)} data-path-done-save>Mark done</Button>
        </div>
      </Reveal>
      {error && <p className="mt-1 text-[11.5px]" style={{ color: 'rgb(var(--outcome-loss))' }}>{error}</p>}
    </div>
  );
}
