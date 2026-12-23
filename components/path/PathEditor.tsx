'use client';

import { Choice } from '@/components/ui/Select';
import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { ACCOUNT_VALUES, accountLabel } from '@/lib/domain';
import { GRADE_LETTERS } from '@/lib/grade';
import { spring } from '@/lib/motion';
import {
  METRIC_LABEL, METRICS, OP_LABEL, OPS,
  type Budget, type Commitment, type Criterion, type CriterionKind, type Metric, type PathMeta, type StepView,
} from '@/lib/path';
import { KIND_HELP, KIND_ORDER, criterionSentence, stepHints, stepSummary, suggestLabel } from '@/lib/pathEditor';

interface Draft {
  /** The editor's own key for the step (a new one has no id yet). */
  key: string;
  id?: string;
  title: string;
  why: string;
  next_action: string;
  criteria: Criterion[];
  commitments: Commitment[];
  budget: Budget | null;
  completed_at: string | null;
  due_on: string;
}

const uid = () => Math.random().toString(36).slice(2, 10);

const toDraft = (s: StepView): Draft => ({
  key: s.id, id: s.id, title: s.title, why: s.why, next_action: s.next_action ?? '',
  criteria: s.criteria.map((c) => ({ ...c, filter: c.filter ? { ...c.filter } : undefined })),
  commitments: s.commitments.map((c) => ({ ...c, guard: { ...c.guard } })),
  budget: s.budget ? { ...s.budget } : null, completed_at: s.completed_at, due_on: s.due_on ?? '',
});
const blankStep = (): Draft => ({ key: uid(), title: '', why: '', next_action: '', criteria: [], commitments: [], budget: null, completed_at: null, due_on: '' });

/** A new criterion of a kind, with sensible starting values. */
const fresh = (kind: Criterion['kind'], keep: Pick<Criterion, 'id' | 'label' | 'short'>): Criterion =>
  kind === 'auto' ? { ...keep, kind, metric: 'count', op: '>=', target: 10 }
    : kind === 'number' ? { ...keep, kind, op: '>=', target: 10, start: 0, step: 1, unit: '' }
      : kind === 'checklist' ? { ...keep, kind, items: [{ id: 'i1', text: '' }] }
        : { ...keep, kind: 'manual', proof: 'note' };

const chipStyle = (on: boolean) => (on
  ? { borderColor: 'rgb(var(--accent) / 0.55)', color: 'rgb(var(--accent))', background: 'rgb(var(--accent) / 0.1)' }
  : { borderColor: 'var(--glass-stroke)', color: 'var(--text-dim)' });

/** A row of on/off chips; none picked means "all" (said in the row's own label). */
function Chips<T extends string>({ all, picked, onChange, label = (v: T) => v }: {
  all: readonly T[]; picked: T[] | undefined; onChange: (next: T[]) => void; label?: (v: T) => string;
}) {
  const set = new Set(picked ?? []);
  return (
    <div className="flex flex-wrap gap-1.5">
      {all.map((v) => {
        const on = set.has(v);
        return (
          <button key={v} type="button" aria-pressed={on} onClick={() => { if (on) set.delete(v); else set.add(v); onChange([...set]); }}
            className="rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors" style={chipStyle(on)}>
            {on ? '✓ ' : ''}{label(v)}
          </button>
        );
      })}
    </div>
  );
}

/** A yes/no that reads as a chip: the same language as the rows beside it. */
function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} title={hint}
      className="rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors" style={chipStyle(on)}>
      {on ? '✓ ' : ''}{label}
    </button>
  );
}

const small = 'glass rounded-[calc(10px*var(--rk))] px-2.5 py-1.5 text-[12px] outline-none';
const caps = 'text-[10.5px] font-semibold uppercase tracking-[0.08em]';
const linkBtn = 'text-[11.5px] font-medium';
const tight = '!px-3 !py-1.5 !text-[12px]';

/** A labelled line inside a criterion: the label on the left, what it sets on the right. */
function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5 sm:grid-cols-[10rem_1fr] sm:items-start">
      <div className="pt-1 text-[11.5px] font-medium" style={{ color: 'var(--text-dim)' }}>
        {label}
        {hint && <div className="text-[10.5px] font-normal leading-snug" style={{ color: 'var(--text-faint)' }}>{hint}</div>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A numbered part of a step: what it is, how you know it is done, what you promise on it. */
function Part({ n, title, hint, children, ...rest }: { n: number; title: string; hint: string; children: React.ReactNode } & Record<`data-${string}`, string>) {
  return (
    <section className="space-y-3" {...rest}>
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[10.5px] font-semibold tabular-nums"
          style={{ background: 'rgb(var(--accent) / 0.14)', color: 'rgb(var(--accent))' }}>{n}</span>
        <div>
          <h3 className="text-[13.5px] font-semibold tracking-tight">{title}</h3>
          <p className="text-[11.5px] leading-snug" style={{ color: 'var(--text-faint)' }}>{hint}</p>
        </div>
      </div>
      <div className="space-y-3 sm:pl-[1.875rem]">{children}</div>
    </section>
  );
}

/**
 * Everything on a path, editable — in the order it is thought through. First the path itself (its name,
 * what it is for, whether steps open one at a time, a date). Then the steps: an outline on the left to see,
 * reorder and add them, and the one picked on the right in three numbered parts — what the step is, how you
 * will know it is done, and what you promise while on it. A measure starts from four plain choices, each
 * explained with an example, and is said back as a sentence as you set it; every row of chips says what
 * none picked means. A step keeps its progress through an edit as long as it keeps its id; finished steps
 * can be reopened (which reopens every step after them, so the order holds).
 */
export function PathEditor({ steps, path, onDone }: { steps: StepView[]; path?: PathMeta; onDone: () => void }) {
  const [drafts, setDrafts] = useState<Draft[]>(() => (steps.length ? steps.map(toDraft) : [blankStep()]));
  const [at, setAt] = useState<string>(() => drafts[0]?.key ?? '');
  const [name, setName] = useState(path?.name ?? '');
  const [why, setWhy] = useState(path?.why ?? '');
  const [mode, setMode] = useState<PathMeta['mode']>(path?.mode ?? 'ordered');
  const [target, setTarget] = useState(path?.target_date ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const touch = <T,>(set: (v: T) => void) => (v: T) => { set(v); setDirty(true); };

  const patch = (key: string, p: Partial<Draft>) => { setDirty(true); setDrafts((d) => d.map((x) => (x.key === key ? { ...x, ...p } : x))); };
  const move = (key: string, by: number) => {
    setDirty(true);
    setDrafts((d) => {
      const i = d.findIndex((x) => x.key === key); const j = i + by; if (i < 0 || j < 0 || j >= d.length) return d;
      const next = [...d]; [next[i], next[j]] = [next[j], next[i]]; return next;
    });
  };
  const remove = (key: string) => {
    setDirty(true);
    const i = drafts.findIndex((x) => x.key === key);
    const next = drafts.filter((x) => x.key !== key);
    setDrafts(next);
    if (at === key) setAt(next[Math.max(0, i - 1)]?.key ?? '');
  };
  const addStep = () => { const s = blankStep(); setDirty(true); setDrafts((d) => [...d, s]); setAt(s.key); };

  async function save() {
    setSaving(true); setError(null);
    const res = await fetch('/api/path', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(path ? { path_id: path.id, path: { name, why, mode, target_date: target || null } } : {}),
        steps: drafts.map(({ completed_at: _c, key: _k, due_on, criteria, ...d }) => ({
          ...d, due_on: due_on || null,
          // A measure left unnamed is named from what it counts, so the Path never shows a blank line.
          criteria: criteria.map((c) => (c.label.trim() ? c : { ...c, label: suggestLabel(c) })),
        })),
      }),
    });
    setSaving(false);
    if (!res.ok) { setError((await res.json().catch(() => ({}))).error ?? 'Could not save.'); return; }
    onDone();
  }
  async function reopen(id: string) {
    await fetch('/api/path/reopen', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
    setDrafts((d) => {
      const i = d.findIndex((x) => x.id === id);
      return d.map((x, j) => ((mode === 'free' ? j === i : j >= i) ? { ...x, completed_at: null } : x));
    });
  }

  const current = drafts.find((d) => d.key === at) ?? drafts[0];

  return (
    <div className="space-y-5 pb-6" data-path-editor>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Edit path</h1>
          <p className="mt-1 max-w-[46rem] text-[12.5px]" style={{ color: 'var(--text-dim)' }}>
            Set up the path, then each step in turn: what it is, how you will know it is done, and what you promise while you are on it.
          </p>
        </div>
        <div className="flex gap-2">
          <Button onClick={onDone}>Cancel</Button>
          <Button variant="primary" onClick={() => void save()} disabled={saving} data-path-save>{saving ? 'Saving…' : 'Save path'}</Button>
        </div>
      </header>
      {error && <p className="text-[12px]" style={{ color: 'rgb(var(--outcome-loss))' }} role="alert">{error}</p>}

      {path && (
        <section className="glass lg-card rounded-[calc(20px*var(--rk))] p-5" data-path-meta>
          <div className={caps} style={{ color: 'var(--text-faint)' }}>The path</div>
          <div className="mt-3 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            <div className="space-y-2">
              <Input value={name} onChange={(e) => touch(setName)(e.target.value)} placeholder="Name it — Funded trader, Full-time by 2030…" aria-label="Path name" data-path-name />
              <textarea value={why} onChange={(e) => touch(setWhy)(e.target.value)} rows={2} aria-label="What it is for"
                placeholder="What it is for — the bigger goal, in a line or two"
                className="glass w-full resize-none rounded-[calc(12px*var(--rk))] px-3 py-2 text-[12.5px] outline-none" data-path-why />
            </div>
            <div className="space-y-3">
              <div>
                <div className="mb-1.5 text-[11.5px] font-medium" style={{ color: 'var(--text-dim)' }}>How the steps open</div>
                <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="How the steps open">
                  {(['ordered', 'free'] as const).map((m) => {
                    const on = mode === m;
                    return (
                      <button key={m} type="button" role="radio" aria-checked={on} onClick={() => touch(setMode)(m)} data-path-mode={m}
                        className="rounded-[calc(14px*var(--rk))] border px-3 py-2 text-left transition-colors"
                        style={on ? { borderColor: 'rgb(var(--accent) / 0.6)', background: 'rgb(var(--accent) / 0.08)' } : { borderColor: 'var(--glass-stroke)' }}>
                        <span className="block text-[12.5px] font-medium" style={{ color: on ? 'rgb(var(--accent))' : 'var(--text)' }}>{m === 'free' ? 'Any order' : 'One at a time'}</span>
                        <span className="mt-0.5 block text-[10.5px] leading-snug" style={{ color: 'var(--text-faint)' }}>
                          {m === 'free' ? 'Every step is open at once.' : 'The next opens when this one is done.'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <label className="flex items-center gap-3 text-[11.5px] font-medium" style={{ color: 'var(--text-dim)' }}>
                <span>Aim to finish by <span className="font-normal" style={{ color: 'var(--text-faint)' }}>(optional)</span></span>
                <Input type="date" className="ml-auto w-[11rem]" value={target} onChange={(e) => touch(setTarget)(e.target.value)} data-path-target-date />
              </label>
            </div>
          </div>
        </section>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[17rem_1fr]">
        {/* The outline: every step at a glance, in order; pick one to set it up. */}
        {/* Sticky on a wrapper: .glass makes its own box position: relative, which would turn top-4 into an offset. */}
        <div className="lg:sticky lg:top-4">
        <nav className="glass lg-card space-y-1 rounded-[calc(20px*var(--rk))] p-3" aria-label="Steps" data-path-outline>
          <div className={`${caps} px-2 pb-1 pt-1`} style={{ color: 'var(--text-faint)' }}>Steps {mode === 'free' ? '· any order' : '· in order'}</div>
          {drafts.map((d, i) => {
            const on = d.key === current?.key;
            const hints = stepHints(d);
            return (
              <div key={d.key} className="group relative">
                <button type="button" onClick={() => setAt(d.key)} aria-current={on ? 'step' : undefined} data-path-outline-step={i + 1}
                  className="flex w-full items-start gap-2.5 rounded-[calc(12px*var(--rk))] px-2 py-2 pr-14 text-left transition-colors"
                  style={on ? { background: 'rgb(var(--accent) / 0.1)' } : undefined}>
                  <span className="mt-px grid size-5 shrink-0 place-items-center rounded-full text-[10.5px] font-semibold tabular-nums"
                    style={d.completed_at ? { background: 'rgb(var(--outcome-win) / 0.16)', color: 'rgb(var(--outcome-win))' }
                      : on ? { background: 'rgb(var(--accent))', color: 'var(--on-accent)' } : { background: 'var(--glass-fill-strong)', color: 'var(--text-dim)' }}>
                    {d.completed_at ? '✓' : i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-medium" style={{ color: d.title.trim() ? 'var(--text)' : 'var(--text-faint)' }}>{d.title.trim() || 'Untitled step'}</span>
                    <span className="block truncate text-[10.5px]" style={{ color: hints.length ? 'rgb(var(--accent))' : 'var(--text-faint)' }}>
                      {hints.length ? hints[0] : stepSummary(d)}
                    </span>
                  </span>
                </button>
                <span className="absolute right-1.5 top-2 flex gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                  <button type="button" aria-label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => move(d.key, -1)}
                    className="grid size-6 place-items-center rounded-full text-[11px] disabled:opacity-30" style={{ background: 'var(--glass-fill-strong)' }}>↑</button>
                  <button type="button" aria-label={`Move step ${i + 1} down`} disabled={i === drafts.length - 1} onClick={() => move(d.key, 1)}
                    className="grid size-6 place-items-center rounded-full text-[11px] disabled:opacity-30" style={{ background: 'var(--glass-fill-strong)' }}>↓</button>
                </span>
              </div>
            );
          })}
          <button type="button" onClick={addStep} data-path-add-step
            className="mt-1 w-full rounded-[calc(12px*var(--rk))] border border-dashed px-3 py-2 text-left text-[12px] font-medium"
            style={{ borderColor: 'rgb(var(--accent) / 0.45)', color: 'rgb(var(--accent))' }}>+ Add a step</button>
        </nav>
        </div>

        {/* Every step stays mounted (what was typed keeps its place); only the one picked shows. */}
        <div className="min-w-0">
          {drafts.map((d, i) => (
            <StepCard key={d.key} d={d} index={i} count={drafts.length} hidden={d.key !== current?.key}
              patch={(p) => patch(d.key, p)} onMove={(by) => move(d.key, by)} onRemove={() => remove(d.key)}
              onReopen={d.completed_at && d.id ? () => void reopen(d.id!) : undefined}
              onNext={i < drafts.length - 1 ? () => setAt(drafts[i + 1].key) : addStep} last={i === drafts.length - 1} />
          ))}
        </div>
      </div>

      {/* Saving is always in reach, however long the step. */}
      <AnimatePresence>
        {dirty && (
          <motion.div initial={{ y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 24, opacity: 0 }} transition={spring}
            className="pointer-events-none sticky bottom-4 z-20 flex justify-center" data-path-savebar>
            <div className="glass pointer-events-auto flex items-center gap-3 rounded-full py-1.5 pl-4 pr-1.5 text-[12px]" style={{ boxShadow: 'var(--shadow-panel)' }}>
              <span style={{ color: 'var(--text-dim)' }}>{drafts.length} step{drafts.length === 1 ? '' : 's'} · not saved yet</span>
              <Button onClick={onDone} className={tight}>Discard</Button>
              <Button variant="primary" onClick={() => void save()} disabled={saving} className={tight}>{saving ? 'Saving…' : 'Save path'}</Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function StepCard({ d, index, count, hidden, patch, onMove, onRemove, onReopen, onNext, last }: {
  d: Draft; index: number; count: number; hidden: boolean; last: boolean;
  patch: (p: Partial<Draft>) => void; onMove: (by: number) => void; onRemove: () => void; onReopen?: () => void; onNext: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [promises, setPromises] = useState(d.commitments.length > 0 || d.budget != null);
  const setCriteria = (criteria: Criterion[]) => patch({ criteria });
  const hints = useMemo(() => stepHints(d), [d]);
  const picking = adding || !d.criteria.length;

  return (
    <section hidden={hidden} className="glass lg-card space-y-6 rounded-[calc(20px*var(--rk))] p-5" data-path-step-editor={index + 1}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[12px] font-semibold tabular-nums" style={{ color: 'var(--text-faint)' }}>
          Step {index + 1} of {count}{d.completed_at ? ' · done' : ''}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button onClick={() => onMove(-1)} disabled={index === 0} aria-label="Move up" className={tight}>↑ Earlier</Button>
          <Button onClick={() => onMove(1)} disabled={index === count - 1} aria-label="Move down" className={tight}>↓ Later</Button>
          {onReopen && <Button onClick={onReopen} className={tight}>Reopen</Button>}
          <Button variant="danger" onClick={onRemove} disabled={count === 1} className={tight}>Remove step</Button>
        </div>
      </div>

      <Part n={1} title="What is this step?" hint="A name you will recognise at a glance, and why it matters.">
        <Input value={d.title} onChange={(e) => patch({ title: e.target.value })} placeholder="Name it — Backtest sample, Pass the demo eval…" aria-label="Step name" data-path-step-title />
        <textarea value={d.why} onChange={(e) => patch({ why: e.target.value })} rows={2} placeholder="Why this step (optional)" aria-label="Why this step"
          className="glass w-full resize-none rounded-[calc(12px*var(--rk))] px-3 py-2 text-[12.5px] outline-none" />
        <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
          <Input value={d.next_action} onChange={(e) => patch({ next_action: e.target.value })} aria-label="Next action"
            placeholder="The next thing to do (optional — worked out from part 2 when empty)" />
          <label className="flex items-center gap-2 text-[11.5px]" style={{ color: 'var(--text-faint)' }}>
            Aim for
            <input type="date" className={small} value={d.due_on} onChange={(e) => patch({ due_on: e.target.value })} data-path-step-due />
          </label>
        </div>
      </Part>

      <Part n={2} title="How will you know it is done?" hint="Add one or more. The step is done when all of them are met — or when you mark it done yourself." data-path-done-when>
        {d.criteria.map((c, k) => (
          <CriterionCard key={c.id} c={c}
            onChange={(next) => setCriteria(d.criteria.map((x, j) => (j === k ? next : x)))}
            onRemove={() => setCriteria(d.criteria.filter((_, j) => j !== k))} />
        ))}
        {picking ? (
          <div className="space-y-2" data-path-add-criterion>
            <div className="text-[11.5px] font-medium" style={{ color: 'var(--text-dim)' }}>{d.criteria.length ? 'Add another — how is it measured?' : 'Pick how it is measured:'}</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {KIND_ORDER.map((kind) => (
                <button key={kind} type="button" data-path-add-kind={kind}
                  onClick={() => { setCriteria([...d.criteria, fresh(kind, { id: uid(), label: '' })]); setAdding(false); }}
                  className="rounded-[calc(14px*var(--rk))] border px-3.5 py-2.5 text-left" style={{ borderColor: 'var(--glass-stroke)' }}>
                  <span className="block text-[12.5px] font-medium">+ {KIND_HELP[kind].title}</span>
                  <span className="mt-0.5 block text-[11px] leading-snug" style={{ color: 'var(--text-dim)' }}>{KIND_HELP[kind].blurb}</span>
                  <span className="mt-1 block text-[10.5px] italic" style={{ color: 'var(--text-faint)' }}>e.g. {KIND_HELP[kind].example}</span>
                </button>
              ))}
            </div>
            {d.criteria.length > 0 && <button type="button" className={linkBtn} style={{ color: 'var(--text-faint)' }} onClick={() => setAdding(false)}>Cancel</button>}
          </div>
        ) : (
          <button type="button" className={linkBtn} style={{ color: 'rgb(var(--accent))' }} onClick={() => setAdding(true)} data-path-add-criterion-open>+ Another way to measure it</button>
        )}
      </Part>

      <Part n={3} title="Promises while you are on it" hint="Optional. What you will not do until this step is done — logging it anyway breaks the promise, and it stays in the record.">
        {!promises ? (
          <button type="button" className={linkBtn} style={{ color: 'rgb(var(--accent))' }} onClick={() => setPromises(true)} data-path-promises-open>+ Add a promise or an eval budget</button>
        ) : (
          <>
            {d.commitments.map((c, k) => {
              const setM = (p: Partial<Commitment>) => patch({ commitments: d.commitments.map((x, j) => (j === k ? { ...x, ...p } : x)) });
              return (
                <div key={c.id} className="space-y-2.5 rounded-[calc(14px*var(--rk))] border p-3" style={{ borderColor: 'var(--glass-stroke)' }}>
                  <div className="flex items-center gap-2">
                    <span className="shrink-0 text-[12px] font-medium" style={{ color: 'var(--text-dim)' }}>I will not…</span>
                    <input className={`${small} min-w-0 flex-1`} value={c.text} onChange={(e) => setM({ text: e.target.value })} placeholder="buy a paid eval until the demo is passed" aria-label="The promise" />
                    <button type="button" className={linkBtn} style={{ color: 'rgb(var(--outcome-loss))' }}
                      onClick={() => patch({ commitments: d.commitments.filter((_, j) => j !== k) })}>Remove</button>
                  </div>
                  <Row label="It breaks when I log" hint="Pick any that apply.">
                    <div className="space-y-2">
                      <Chips all={ACCOUNT_VALUES} picked={c.guard.accounts as typeof ACCOUNT_VALUES[number][] | undefined}
                        onChange={(accounts) => setM({ guard: { ...c.guard, accounts } })} label={(v) => `a ${accountLabel(v)} trade`} />
                      <div className="flex flex-wrap gap-1.5">
                        <Toggle on={Boolean(c.guard.evalPurchase)} onChange={(v) => setM({ guard: { ...c.guard, evalPurchase: v || undefined } })} label="any eval purchase" />
                        <Toggle on={Boolean(c.guard.overBudget)} onChange={(v) => setM({ guard: { ...c.guard, overBudget: v || undefined } })} label="a purchase past this step's budget" />
                      </div>
                    </div>
                  </Row>
                </div>
              );
            })}
            <button type="button" className={linkBtn} style={{ color: 'rgb(var(--accent))' }}
              onClick={() => patch({ commitments: [...d.commitments, { id: uid(), text: '', guard: {} }] })}>+ A promise</button>
            <div className="rounded-[calc(14px*var(--rk))] border p-3" style={{ borderColor: 'var(--glass-stroke)' }}>
              <div className="text-[12px] font-medium" style={{ color: 'var(--text-dim)' }}>Eval budget</div>
              {d.budget ? (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px]">
                  <span>At most</span>
                  <input className={`${small} w-16`} inputMode="numeric" value={d.budget.max_evals} aria-label="Most evals"
                    onChange={(e) => patch({ budget: { ...d.budget!, max_evals: Number(e.target.value.replace(/\D/g, '')) || 0 } })} />
                  <span>evals and $</span>
                  <input className={`${small} w-24`} inputMode="numeric" value={d.budget.max_dollars} aria-label="Most dollars"
                    onChange={(e) => patch({ budget: { ...d.budget!, max_dollars: Number(e.target.value.replace(/[^\d.]/g, '')) || 0 } })} />
                  <span style={{ color: 'var(--text-faint)' }}>while on this step</span>
                  <button type="button" className={`${linkBtn} ml-auto`} style={{ color: 'rgb(var(--outcome-loss))' }} onClick={() => patch({ budget: null })}>Remove</button>
                </div>
              ) : (
                <button type="button" className={`${linkBtn} mt-1`} style={{ color: 'rgb(var(--accent))' }}
                  onClick={() => patch({ budget: { max_evals: 1, max_dollars: 150 } })}>+ Set a budget</button>
              )}
            </div>
          </>
        )}
      </Part>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4" style={{ borderColor: 'var(--glass-stroke)' }}>
        <span className="text-[11.5px]" style={{ color: hints.length ? 'rgb(var(--accent))' : 'var(--text-faint)' }} data-path-step-hints>
          {hints.length ? hints.join(' · ') : 'This step is set up.'}
        </span>
        <Button onClick={onNext} className={tight}>{last ? '+ Add the next step' : 'Next step →'}</Button>
      </div>
    </section>
  );
}

/** One way a step is measured: its kind, said back as a sentence, and the few things it needs, each labelled. */
function CriterionCard({ c, onChange, onRemove }: { c: Criterion; onChange: (c: Criterion) => void; onRemove: () => void }) {
  const setC = (p: Partial<Criterion>) => onChange({ ...c, ...p });
  const setF = (p: Partial<NonNullable<Criterion['filter']>>) => setC({ filter: { ...(c.filter ?? {}), ...p } });
  const [more, setMore] = useState(Boolean(c.short));
  const numberIn = (v: string) => Number(v.replace(/[^\d.-]/g, '')) || 0;
  const addItem = () => setC({ items: [...(c.items ?? []), { id: `i${uid()}`, text: '' }] });
  return (
    <div className="space-y-3 rounded-[calc(14px*var(--rk))] border p-3.5" style={{ borderColor: 'var(--glass-stroke)' }} data-path-criterion-card={c.kind}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className={caps} style={{ color: 'rgb(var(--accent))' }}>{KIND_HELP[c.kind].title}</div>
          <div className="mt-0.5 text-[12.5px] font-medium" data-path-criterion-sentence>{criterionSentence(c, accountLabel)}</div>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <Choice className={small} value={c.kind} data-path-criterion-kind aria-label="How it is measured"
            onChange={(e) => onChange(fresh(e.target.value as CriterionKind, { id: c.id, label: c.label, short: c.short }))}>
            {KIND_ORDER.map((kd) => <option key={kd} value={kd}>{KIND_HELP[kd].title}</option>)}
          </Choice>
          <button type="button" className={linkBtn} style={{ color: 'rgb(var(--outcome-loss))' }} onClick={onRemove}>Remove</button>
        </div>
      </div>

      {c.kind === 'auto' ? (
        <>
          <Row label="Count">
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              <Choice className={small} value={c.metric ?? 'count'} onChange={(e) => setC({ metric: e.target.value as Metric })} aria-label="What is counted">
                {METRICS.map((m) => <option key={m} value={m}>{METRIC_LABEL[m]}</option>)}
              </Choice>
              <Choice className={small} value={c.op ?? '>='} onChange={(e) => setC({ op: e.target.value as Criterion['op'] })} aria-label="Compared how">
                {OPS.map((o) => <option key={o} value={o}>{OP_LABEL[o]}</option>)}
              </Choice>
              <input className={`${small} w-20`} inputMode="decimal" value={c.target ?? 0} aria-label="Target"
                onChange={(e) => setC({ target: numberIn(e.target.value) })} />
            </div>
          </Row>
          <Row label="From these accounts" hint="None picked: every account.">
            <Chips all={ACCOUNT_VALUES} picked={c.filter?.accounts as typeof ACCOUNT_VALUES[number][] | undefined}
              onChange={(accounts) => setF({ accounts })} label={accountLabel} />
          </Row>
          <Row label="With these grades" hint="None picked: every grade.">
            <Chips all={GRADE_LETTERS} picked={c.filter?.grades as typeof GRADE_LETTERS[number][] | undefined}
              onChange={(grades) => setF({ grades })} />
          </Row>
          <Row label="Only trades" hint="None picked: no limit.">
            <div className="flex flex-wrap gap-1.5">
              <Toggle on={c.filter?.rubric === 'current'} onChange={(v) => setF({ rubric: v ? 'current' : undefined })} label="on the current rubric" />
              <Toggle on={Boolean(c.filter?.preGraded)} onChange={(v) => setF({ preGraded: v || undefined })} label="graded before the outcome" />
              <Toggle on={Boolean(c.filter?.followed)} onChange={(v) => setF({ followed: v || undefined })} label="that followed the rules" />
              <Toggle on={c.filter?.since === 'step_start'} onChange={(v) => setF({ since: v ? 'step_start' : undefined })} label="logged since this step began" />
            </div>
          </Row>
        </>
      ) : c.kind === 'number' ? (
        <div className="space-y-2" data-path-number-editor>
          <Row label="Counted in" hint="$, hours, kg… (optional)">
            <input className={`${small} w-32`} value={c.unit ?? ''} placeholder="Unit" aria-label="Unit" data-path-number-unit
              onChange={(e) => setC({ unit: e.target.value.slice(0, 16) })} />
          </Row>
          <Row label="Starts at → aims for">
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              <input className={`${small} w-24`} inputMode="decimal" value={c.start ?? 0} aria-label="Starts at"
                onChange={(e) => setC({ start: numberIn(e.target.value) })} />
              <span style={{ color: 'var(--text-faint)' }}>→</span>
              <Choice className={small} value={c.op ?? '>='} onChange={(e) => setC({ op: e.target.value as Criterion['op'] })} aria-label="Compared how">
                {OPS.map((o) => <option key={o} value={o}>{OP_LABEL[o]}</option>)}
              </Choice>
              <input className={`${small} w-24`} inputMode="decimal" value={c.target ?? 0} aria-label="Target" data-path-number-target
                onChange={(e) => setC({ target: numberIn(e.target.value) })} />
            </div>
          </Row>
          <Row label="Each + or − tap moves it by">
            <input className={`${small} w-20`} inputMode="decimal" value={c.step ?? 1} aria-label="Step for the buttons"
              onChange={(e) => setC({ step: Math.abs(Number(e.target.value.replace(/[^\d.]/g, ''))) || 1 })} />
          </Row>
        </div>
      ) : c.kind === 'checklist' ? (
        <div className="space-y-1.5" data-path-checklist-editor>
          {(c.items ?? []).map((it, m) => (
            <div key={it.id} className="flex items-center gap-2">
              <span aria-hidden className="size-3.5 shrink-0 rounded-[4px] border" style={{ borderColor: 'var(--glass-stroke)' }} />
              <input className={`${small} flex-1`} value={it.text} placeholder={`Thing ${m + 1} to tick`} data-path-checklist-item
                onChange={(e) => setC({ items: (c.items ?? []).map((x, q) => (q === m ? { ...x, text: e.target.value } : x)) })}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addItem(); } }} />
              <button type="button" className="text-[11px]" style={{ color: 'rgb(var(--outcome-loss))' }} aria-label="Remove item"
                onClick={() => setC({ items: (c.items ?? []).filter((_, q) => q !== m) })}>✕</button>
            </div>
          ))}
          <button type="button" className={linkBtn} style={{ color: 'rgb(var(--accent))' }} data-path-checklist-add onClick={addItem}>
            + Item <span style={{ color: 'var(--text-faint)' }}>(or Enter)</span>
          </button>
        </div>
      ) : (
        <Row label="Before you can tick it">
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Proof">
            {([['', 'nothing — a tick is enough'], ['note', 'a note'], ['screenshot_or_note', 'a screenshot or a note']] as const).map(([v, l]) => (
              <Toggle key={v} on={(c.proof ?? '') === v} onChange={() => setC({ proof: (v || undefined) as Criterion['proof'] })} label={l} />
            ))}
          </div>
        </Row>
      )}

      <Row label="Its name" hint="Shown on the Path. Left empty, it is named for you.">
        <input className={`${small} w-full`} value={c.label} onChange={(e) => setC({ label: e.target.value })} placeholder={suggestLabel(c)} aria-label="Its name" />
      </Row>
      {more ? (
        <Row label="In the top banner" hint="A few words beside the count.">
          <input className={`${small} w-full sm:w-64`} value={c.short ?? ''} onChange={(e) => setC({ short: e.target.value || undefined })} placeholder="graded before outcome" aria-label="Banner words" />
        </Row>
      ) : (
        <button type="button" className={linkBtn} style={{ color: 'var(--text-faint)' }} onClick={() => setMore(true)}>+ Words for the top banner</button>
      )}
    </div>
  );
}
